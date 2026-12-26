import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { AppState, Platform } from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/types';
import { useQueryClient } from '@tanstack/react-query';
import {
  confirmPlatformPayPayment,
  PlatformPay,
  PlatformPayError,
} from '@stripe/stripe-react-native';
import { queryKeys } from '../../platform/server/queryKeys';
import { useBackendData } from '../../context/BackendDataContext';
import { useConnectivity } from '../useConnectivity';
import { useNotifications } from '../useNotifications';
import { isPaymentMethodAllowed } from '../../utils/capabilityPolicy';
import type { UserCountryCapabilities } from '../../services/capabilitiesApi';
import {
  createCommercePaymentIntent,
  createOnezeCheckoutIntent,
  createStripeOrderSheet,
  createOrder,
  completeOrderCheckout,
  cancelOrder,
  getOrder,
  getPaymentIntentStatus,
  type CommerceOrder,
} from '../../services/commerceApi';
import { isMutationOutcomeUnknown, parseApiError, ApiRequestError, isRecord } from '../../lib/apiClient';
import { waitForPaymentIntentSettlement } from '../../services/checkoutPaymentIntent';
import {
  type CheckoutStage,
  type CheckoutPostageOption,
  buildOrderSignature,
  checkoutSettlementOrderId,
  resolveCheckoutSubtotalGbp,
} from '../../utils/checkoutFlow';
import { checkoutTotalsDiverge, isCheckoutPricingValid } from '../../components/checkout/checkoutViewModels';
import { calculatePlatformChargeGbp } from '../../utils/currencyAuthoringFlows';
import { createStableId } from '../../utils/createStableId';
import {
  configureStripeMobile,
} from '../../platform/payments/stripeMobile';
import { presentStripePaymentSheet } from '../../services/paymentSheetFlow';
import { track, trackFunnelStep } from '../../analytics';
import { haptics } from '../../utils/haptics';
import { HapticPatterns } from '../../utils/hapticPatterns';
import type { Listing } from '../../domain';
import { namespaceT } from '../../i18n/i18n';

const safeMark = (name: string) => {
  if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
    performance.mark(name);
  }
};

// Backend ONEZE_UNITS_PER_IZE — server wallet amounts arrive in integer
// units; 1000 units = 1 1ZE.
const ONEZE_UNITS_PER_IZE = 1000;

/**
 * Payment-level issue that outlives a single attempt. Distinct from
 * `orderError` (the copy) — this drives which affordance is truthful:
 *  - 'insufficient_oneze' → wallet shortfall; card/top-up is the fix, not retry
 *  - 'released'           → terminal failure cancelled the order; "Buy again"
 *                           creates a fresh order with a fresh idempotency key
 *  - 'sold'               → listing left a purchasable state; terminal
 *  - 'seller_unavailable' → SELLER_RESTRICTED; terminal
 *  - 'reserved'           → LISTING_CHECKOUT_RESERVED; transient, retry ok
 */
export type CheckoutPaymentIssue =
  | 'insufficient_oneze'
  | 'released'
  | 'sold'
  | 'seller_unavailable'
  | 'reserved';

export interface OnezeShortfall {
  /** 1ZE the order requires (converted from server units when provided). */
  requiredIze: number | null;
  /** 1ZE the buyer holds. */
  availableIze: number | null;
}

/**
 * Extracts required/available 1ZE from a WALLET_INSUFFICIENT_BALANCE
 * payload. Tolerant by design: the settled contract carries
 * `requiredOnezeUnits` (integer units) and `onezeBalance` (1ZE amount);
 * the underlying ledger error carries `attemptedDelta`/`currentBalance`
 * (integer units).
 */
function parseOnezeShortfall(error: unknown): OnezeShortfall {
  if (!(error instanceof ApiRequestError) || !isRecord(error.details)) {
    return { requiredIze: null, availableIze: null };
  }
  const d = error.details;
  const unitsToIze = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v / ONEZE_UNITS_PER_IZE : null;
  const num = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;

  const requiredIze =
    unitsToIze(d.requiredOnezeUnits)
    ?? unitsToIze(d.requiredUnits)
    ?? num(d.requiredOneze)
    ?? (typeof d.attemptedDelta === 'number' ? unitsToIze(Math.abs(d.attemptedDelta)) : null);
  const availableIze =
    unitsToIze(d.availableOnezeUnits)
    ?? unitsToIze(d.currentBalance)
    ?? num(d.onezeBalance)
    ?? num(d.availableOneze);
  return { requiredIze, availableIze };
}

// The store's SavedPaymentMethod shape is not exported — this structural
// type mirrors the fields the payment flow reads.
type SavedPaymentMethodInput = {
  id?: number;
  type: 'card' | 'bank_account' | 'apple_pay' | 'google_pay';
  label: string;
  details?: string;
  isDefault?: boolean;
};

export interface UseCheckoutPaymentFlowOptions {
  itemId: string;
  item: Listing | undefined;
  /**
   * Units to buy (migration 392). Comes from the item page's quantity selector
   * through the Checkout route param; the server re-validates it against live
   * stock under a row lock, so a stale value is rejected, never silently sold.
   * Omitted → the server defaults to 1.
   */
  quantity?: number;
  /**
   * Declared same-seller bundle siblings (BundleBag → Checkout). Forwarded
   * to POST /orders as `bundleListingIds`; the server prices the seller's
   * bundle discount only against durable purchase evidence, so this is a
   * declaration of intent, never a price claim. Part of the order
   * signature — a changed set re-keys the order.
   */
  bundleListingIds?: readonly string[];
  /** Order-bound checkout: resume this existing order instead of creating
   *  one. The order is the target — never cancelled as "stale". */
  boundOrderId?: string;
  /** Listing-checkout reservation id for the bound order (analytics). */
  boundReservationId?: string;
  /** The hydrated bound order — required for eligibility when bound. */
  boundOrder?: CommerceOrder | null;
  userId: string | undefined;
  isHydrating: boolean;
  savedAddressId: number | undefined;
  savedPaymentMethod: SavedPaymentMethodInput | null;
  checkoutCapabilities: UserCountryCapabilities | null;
  postageOption: CheckoutPostageOption;
  /** Item verification add-on flag — persisted on the order at create/bind
   *  time and part of the order signature so toggling re-creates a stale
   *  order rather than mutating it. */
  verificationRequested: boolean;
  /** Seller coupon (migrations 428/429) validated at the coupon field —
   *  rides the created order; the server re-validates and counts the use
   *  inside the create transaction. Part of the order signature: changing
   *  the applied code re-keys the order rather than mutating it. */
  couponCode?: string | null;
  /** Delivery note (migration 431) — the buyer's optional instruction to the
   *  seller, written at checkout and carried by the created order. Part of
   *  the order signature: changing the note re-keys the order rather than
   *  mutating a placed one. */
  deliveryNote?: string | null;
  /** The applied coupon's deduction in GBP (redeem's own answer). The
   *  wallet-coverage eligibility gate compares against the POST-coupon
   *  total — the charge the buyer actually faces — not the pre-coupon
   *  gross, so a wallet that covers the discounted total is not wrongly
   *  demanded a card alongside it. Defaults to 0 (no coupon). */
  couponDiscountGbp?: number;
  useBalance: boolean;
  walletBalance: number;
  useOnezePayment: boolean;
  /** Buyer's 1ZE wallet balance in 1ZE (not GBP, not wallet units). */
  onezeBalance: number;
  /** Client-side GBP→1ZE conversion of the gross total — the eligibility
   *  pre-check. The server-side `requiredOnezeUnits` overrides this once
   *  known; the wallet debit is always computed server-side. */
  onezeRequiredEstimateIze?: number;
  setHasAttemptedPay: (value: boolean) => void;
  /**
   * Adopts a server-priced order as the totals source of truth. Called
   * when the server reprices mid-checkout (stale listing price, bundle
   * reprice, combined-postage change) so the displayed total always equals
   * the amount the payment intent will charge. Null releases the adopted
   * totals after confirmed cancellation of a listing-checkout order.
   */
  applyServerOrder?: (order: CommerceOrder | null) => void;
  /** Refreshes address-bound persisted quotes after the server rejects the
   * selected quote. This refreshes checkout data only; it never retries a
   * payment or treats the rejection as a settlement result. */
  refreshShippingQuotes?: () => void | Promise<void>;
  /** The buyer explicitly changed the destination on a resumed order. */
  forceBoundOrderRebind?: boolean;
  /** Current destination identity for the persisted shipping quote. */
  checkoutDestinationKey?: string | null;
}

/**
 * useCheckoutPaymentFlow — owns the checkout payment state machine: the
 * stage transitions, order idempotency refs, payment-intent settlement
 * polling, stale-order cancellation and the resume/reconciliation effects.
 * The screen keeps the selection state (address, payment method, postage)
 * and passes the derived eligibility in; this hook returns the stage plus
 * the pay/cancel/status actions the UI binds to.
 */
export function useCheckoutPaymentFlow({
  itemId,
  item,
  quantity,
  bundleListingIds,
  boundOrderId,
  boundReservationId,
  boundOrder,
  userId,
  isHydrating,
  savedAddressId,
  savedPaymentMethod,
  checkoutCapabilities,
  postageOption,
  verificationRequested,
  couponCode,
  deliveryNote,
  couponDiscountGbp,
  useBalance,
  walletBalance,
  useOnezePayment,
  onezeBalance,
  onezeRequiredEstimateIze,
  setHasAttemptedPay,
  applyServerOrder,
  refreshShippingQuotes,
  forceBoundOrderRebind = false,
  checkoutDestinationKey = null,
}: UseCheckoutPaymentFlowOptions) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const queryClient = useQueryClient();
  const { refreshListings } = useBackendData();
  const { isOffline } = useConnectivity();
  const { showError, showInfo } = useNotifications();

  const [stage, setStage] = useState<CheckoutStage>('idle');
  const [isCancellingOrder, setIsCancellingOrder] = useState(false);
  const [isCheckingPaymentStatus, setIsCheckingPaymentStatus] = useState(false);
  // The order-failure copy and the support correlation id of the request
  // that produced it — paired in one state so the reference can never
  // outlive the failure it was minted for. Null when the failure came from
  // no request or the backend echoed none (fail-closed: the failure surface
  // hides the reference line).
  const [orderErrorState, setOrderErrorState] = useState<{ message: string | null; correlationId: string | null }>({
    message: null,
    correlationId: null,
  });
  const orderError = orderErrorState.message;
  const orderErrorCorrelationId = orderErrorState.correlationId;
  /** Every plain order-error write keeps its existing semantics — a fresh
   *  copy from any source drops the previous reference. Only the pay-path
   *  catch pairs a copy with the failed request's id (below). */
  const setOrderError = useCallback((message: string | null) => {
    setOrderErrorState({ message, correlationId: null });
  }, []);
  // Order-bound dead end: set when the server reports the bound order's
  // reservation expired or the order left a payable state mid-attempt.
  const [boundOrderIssue, setBoundOrderIssue] = useState<'expired' | 'unavailable' | null>(null);
  // Payment-level issue — drives whether "Retry" is truthful or the CTA
  // must be "Buy again" / "switch to card" / nothing at all.
  const [paymentIssue, setPaymentIssue] = useState<CheckoutPaymentIssue | null>(null);
  const [onezeShortfall, setOnezeShortfall] = useState<OnezeShortfall | null>(null);
  // Server-authoritative 1ZE requirement — populated from the intent
  // response / WALLET_INSUFFICIENT_BALANCE payload. When set it gates the
  // 1ZE rail so a second insufficient attempt can't be submitted.
  const [onezeRequiredIze, setOnezeRequiredIze] = useState<number | null>(null);
  // The listing hold this checkout's order carries. Three facts, all from the
  // server: the deadline it wrote, the reservation row's status, and the
  // server's own answer about whether that deadline has passed (computed by the
  // database that owns the column, and the answer the pay path enforces with
  // 410 CHECKOUT_RESERVATION_EXPIRED). Both paths that can know it are adopted:
  // the order this session created (POST /orders returns the reservation it just
  // wrote, including checkout.expired) and a hydrated bound order (GET
  // /orders/:id serializes checkoutExpiresAt + reservationStatus +
  // reservationExpired). A field the payload does not carry stays null — the
  // notice then falls back to the handset clock rather than an invented answer.
  const [checkoutExpiresAt, setCheckoutExpiresAt] = useState<string | null>(null);
  const [reservationStatus, setReservationStatus] =
    useState<'active' | 'converted' | 'expired' | 'cancelled' | null>(null);
  const [reservationExpired, setReservationExpired] = useState<boolean | null>(null);

  useEffect(() => {
    if (!boundOrder) return;
    if (boundOrder.checkoutExpiresAt != null) setCheckoutExpiresAt(boundOrder.checkoutExpiresAt);
    if (boundOrder.reservationStatus !== undefined) {
      setReservationStatus(boundOrder.reservationStatus ?? null);
    }
    if (boundOrder.reservationExpired !== undefined) {
      setReservationExpired(boundOrder.reservationExpired ?? null);
    }
  }, [
    boundOrder?.checkoutExpiresAt,
    boundOrder?.reservationStatus,
    boundOrder?.reservationExpired,
  ]);

  const createdOrderIdRef = useRef<string | null>(null);
  const createdOrderSignatureRef = useRef<string | null>(null);
  const orderIdempotencyKeyRef = useRef<string | null>(null);
  // Selections last bound to the order via completeOrderCheckout — lets a
  // retry skip re-binding (a bound payment intent makes re-binding a 409).
  const boundCheckoutSignatureRef = useRef<string | null>(null);
  // A server reprice that returned invalid amounts must be retried for that
  // order even if a later hydrated projection's fields happen to match. A
  // valid PATCH clears this guard, preserving the normal bound-intent retry.
  const invalidBoundCheckoutOrderIdRef = useRef<string | null>(null);
  const pendingIntentIdRef = useRef<string | null>(null);
  const isSubmittingRef = useRef(false);
  const isCheckingStatusRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);
  const isMountedRef = useRef(true);
  const paymentAttemptRef = useRef(0);
  const navigationHandledRef = useRef(false);
  const stageRef = useRef<CheckoutStage>(stage);
  useEffect(() => { stageRef.current = stage; }, [stage]);

  // W30-A: the postage the buyer actually pays. A persisted quote carries
  // buyerPostageGbp (0 when the listing is seller-covered); carrier
  // fallbacks and pre-v2 quotes don't, so priceFromGbp remains the
  // estimate. The server recomputes postage at order write — this only
  // feeds signatures, totals estimates and the bound-order equality check.
  const buyerPostageGbp = postageOption.buyerPostageGbp ?? postageOption.priceFromGbp;
  const itemSubtotalGbp = resolveCheckoutSubtotalGbp({
    boundOrderSubtotalGbp: boundOrder?.subtotalGbp,
    unitPriceGbp: item?.price,
    quantity,
    isBundle: (bundleListingIds?.length ?? 0) > 1 || (boundOrder?.bundleListingIds?.length ?? 0) > 1,
  });

  const isSubmitting = stage === 'creating_order' || stage === 'opening_payment' || stage === 'authenticating' || stage === 'awaiting_payment';
  // unknown_outcome locks checkout interactions: the intent may already be
  // committed server-side, so the Pay button must stay disabled until
  // reconciliation resolves (audit F11).
  const isInteractionLocked = isSubmitting || isCancellingOrder || stage === 'unknown_outcome';

  // --- Eligibility ---
  const checkoutEligible = useMemo(() => {
    if (!userId) return false;
    // Offline: the Pay CTA must not submit into a guaranteed network failure
    // — the banner communicates state; eligibility blocks the attempt.
    if (isOffline) return false;
    // Order-bound: totals come from the order, not the listing.
    const subtotalGbp = itemSubtotalGbp;
    if (subtotalGbp == null) return false;
    if (isHydrating || isInteractionLocked) return false;
    if (!savedAddressId) return false;
    if (!postageOption.carrierId || !postageOption.quoteId) return false;
    const platformChargeGbp = boundOrder?.platformChargeGbp ?? calculatePlatformChargeGbp(subtotalGbp);
    const grossTotal = subtotalGbp + platformChargeGbp + buyerPostageGbp;
    // The wallet-coverage gate compares against the POST-coupon total — the
    // charge the buyer actually faces. A seller coupon already removes that
    // money, so a wallet that covers the discounted total must not be wrongly
    // demanded a saved card alongside it.
    const netTotal = Math.max(0, grossTotal - (couponDiscountGbp ?? 0));
    // Terminal payment issues disable Pay — the retry affordance lives on
    // the error card (Buy again / switch to card), not the footer.
    if (paymentIssue === 'sold' || paymentIssue === 'seller_unavailable') return false;
    // 1ZE wallet payment — no card payment method needed. The gate compares
    // like units: 1ZE balance against the server-provided requirement when
    // known, else the client-side GBP→1ZE estimate. Comparing the 1ZE
    // balance against a GBP total would silently under/over-gate.
    if (useOnezePayment) {
      const required = onezeRequiredIze ?? onezeRequiredEstimateIze;
      return required != null ? onezeBalance >= required : onezeBalance > 0;
    }
    // If balance covers the full total, payment method is not required.
    // (Order-bound checkout has no split-tender endpoint — wallet balance
    // cannot be applied there.)
    const balanceCoversFull = !boundOrderId && useBalance && walletBalance >= netTotal;
    if (!balanceCoversFull) {
      if (!savedPaymentMethod?.id) return false;
      if (!isPaymentMethodAllowed(checkoutCapabilities, savedPaymentMethod.type)) return false;
    }
    return true;
  }, [userId, isOffline, item, itemSubtotalGbp, boundOrder, boundOrderId, isHydrating, isInteractionLocked, savedAddressId, savedPaymentMethod?.id, postageOption.carrierId, postageOption.quoteId, checkoutCapabilities, savedPaymentMethod?.type, useBalance, walletBalance, buyerPostageGbp, couponDiscountGbp, useOnezePayment, onezeBalance, onezeRequiredIze, onezeRequiredEstimateIze, paymentIssue]);

  // --- Platform-pay (Apple Pay / Google Pay) eligibility ---
  // The wallet tender supplies its own payment credential at confirm time,
  // so it must NOT be gated on a saved card the way the card rail is.
  // Address + carrier + a payable order are still required; the 1ZE rail
  // is a different tender and disables the wallet CTA rather than letting
  // a branded button silently pay the wrong way.
  const platformPayEligible = useMemo(() => {
    if (!userId) return false;
    if (isOffline) return false;
    const subtotalGbp = itemSubtotalGbp;
    if (subtotalGbp == null) return false;
    if (isHydrating || isInteractionLocked) return false;
    if (!savedAddressId) return false;
    if (!postageOption.carrierId || !postageOption.quoteId) return false;
    if (paymentIssue === 'sold' || paymentIssue === 'seller_unavailable') return false;
    if (useOnezePayment) return false;
    return true;
  }, [userId, isOffline, item, itemSubtotalGbp, boundOrder, isHydrating, isInteractionLocked, savedAddressId, postageOption.carrierId, postageOption.quoteId, paymentIssue, useOnezePayment]);

  // --- Mount / unmount ---
  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      paymentAttemptRef.current += 1;
    };
  }, []);

  // --- Single settlement navigation helper ---
  const handleSettlementNavigation = useCallback(
    (
      result: 'succeeded' | 'pending',
      orderId: string,
      attemptId?: number
    ) => {
      if (navigationHandledRef.current) {
        return;
      }

      if (!isMountedRef.current) {
        return;
      }

      if (
        attemptId !== undefined &&
        paymentAttemptRef.current !== attemptId
      ) {
        return;
      }

      navigationHandledRef.current = true;

      // The order exists server-side in both settlement outcomes — the
      // listing is now sold/reserved. Propagate to every surface that
      // displays it: the cached listing detail, the seller's listings
      // pages, and the discovery feed store.
      const settledListingId = boundOrder?.listingId ?? itemId;
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(settledListingId) });
      const sellerId = boundOrder?.sellerId ?? item?.sellerId;
      if (sellerId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(sellerId) });
      }
      void refreshListings();

      if (result === 'succeeded') {
        // Purchase-complete compound haptic — the money moment (medium
        // impact → success notification). Single funnel: every settlement
        // path (intent poll, bound-order resume, wallet, 1ZE) lands here,
        // and navigationHandledRef dedupes repeat calls.
        HapticPatterns.purchaseComplete();
        navigation.replace('Success', { orderId });
      } else {
        navigation.replace('OrderDetail', { orderId });
      }
    },
    [navigation, queryClient, refreshListings, itemId, boundOrder?.listingId, boundOrder?.sellerId, item?.sellerId]
  );

  useFocusEffect(
    useCallback(() => {
      return () => {
        if (!navigationHandledRef.current) {
          track('checkout_abandoned', { item_id: boundOrder?.listingId ?? itemId, stage: stageRef.current });
        }
      };
    }, [itemId, boundOrder?.listingId])
  );

  // --- Cancel stale order (result-bearing) ---
  const cancelStaleOrder = useCallback(async (): Promise<boolean> => {
    const orderId = createdOrderIdRef.current;

    if (!orderId) {
      return true;
    }

    if (
      stage === 'opening_payment'
      || stage === 'awaiting_payment'
    ) {
      setOrderError(
        namespaceT('commerce')('checkout.error.paymentInProgressChange')
      );
      return false;
    }

    // Order-bound checkout: the provided order IS the checkout target, never
    // a stale order — selection changes are re-bound at pay time via
    // completeOrderCheckout instead of cancelling + recreating.
    if (boundOrderId && orderId === boundOrderId) {
      return true;
    }

    setIsCancellingOrder(true);
    setOrderError(null);

    try {
      await cancelOrder(orderId);

      createdOrderIdRef.current = null;
      createdOrderSignatureRef.current = null;
      orderIdempotencyKeyRef.current = null;
      pendingIntentIdRef.current = null;
      setCheckoutExpiresAt(null);
      applyServerOrder?.(null);

      // The cancelled order released its hold on the listing — invalidate
      // the cached detail, the seller's listings, and the feed so no
      // surface keeps showing a stale reserved/sold state.
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
      if (item?.sellerId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(item.sellerId) });
      }
      void refreshListings();

      return true;
    } catch {
      // The cancel may have raced a server-side cancellation (a terminal
      // payment failure already released the order). Refetch once — a dead
      // order can be cleared only when cancellation is confirmed. A paid
      // or fulfilled order must never be treated as a successful cancellation.
      try {
        const fresh = await getOrder(orderId);
        if (fresh?.status === 'cancelled') {
          createdOrderIdRef.current = null;
          createdOrderSignatureRef.current = null;
          orderIdempotencyKeyRef.current = null;
          pendingIntentIdRef.current = null;
          setCheckoutExpiresAt(null);
          applyServerOrder?.(null);
          return true;
        }
        if (fresh?.status !== 'created') {
          setOrderError(namespaceT('commerce')('checkout.error.orderProgressed'));
          return false;
        }
      } catch {
        // Refetch failed — report the retryable error below.
      }
      setOrderError(
        namespaceT('commerce')('checkout.error.orderCancelFailed')
      );
      return false;
    } finally {
      setIsCancellingOrder(false);
    }
  }, [stage, queryClient, itemId, boundOrderId, item?.sellerId, refreshListings, applyServerOrder]);

  // Clears every ref bound to a dead order — a released/cancelled order can
  // never be paid again, so the next attempt must mint a fresh order and a
  // fresh idempotency key rather than reuse the corpse.
  const resetDeadOrderRefs = useCallback(() => {
    createdOrderIdRef.current = null;
    createdOrderSignatureRef.current = null;
    orderIdempotencyKeyRef.current = null;
    boundCheckoutSignatureRef.current = null;
    invalidBoundCheckoutOrderIdRef.current = null;
    pendingIntentIdRef.current = null;
    setCheckoutExpiresAt(null);
  }, []);

  /**
   * Terminal payment failure handling. A 'failed'/'cancelled' commerce
   * intent compensates the still-'created' order to 'cancelled' server-side
   * (commerceCheckoutLifecycle) — retrying that order is a guaranteed
   * ORDER_NOT_PAYABLE dead end. The order is refetched once to confirm:
   * dead → released state + "Buy again"; still created → retryable error.
   * Bound orders can't be recreated — their dead end is the guard state.
   */
  const handleTerminalIntentFailure = useCallback(
    async (orderId: string, attemptId: number, failureCode: string | null) => {
      let orderReleased = false;
      try {
        const fresh = await getOrder(orderId);
        orderReleased = fresh?.status !== 'created';
      } catch {
        // Refetch failed — fall through to the retryable copy below.
      }
      if (!isMountedRef.current || paymentAttemptRef.current !== attemptId) return;

      setStage('payment_failed');
      pendingIntentIdRef.current = null;

      if (failureCode === 'WALLET_INSUFFICIENT_BALANCE') {
        if (orderReleased && !boundOrderId) resetDeadOrderRefs();
        setPaymentIssue('insufficient_oneze');
        setOrderError(namespaceT('commerce')('checkout.error.insufficientOneze'));
        return;
      }

      if (orderReleased) {
        if (boundOrderId) {
          setBoundOrderIssue('unavailable');
        } else {
          resetDeadOrderRefs();
          setPaymentIssue('released');
          setOrderError(namespaceT('commerce')('checkout.error.paymentReleased'));
        }
        return;
      }

      setPaymentIssue(null);
      setOrderError(namespaceT('commerce')('checkout.error.paymentFailed'));
      showError(
        namespaceT('commerce')('checkout.error.paymentFailedTitle'),
        namespaceT('commerce')('checkout.error.paymentFailed')
      );
    },
    [boundOrderId, resetDeadOrderRefs, showError]
  );

  // --- Handle Pay ---
  // `tender` selects the confirmation rail: 'card' presents the Stripe
  // PaymentSheet; 'platform_pay' confirms the same order's payment intent
  // through the native Apple Pay / Google Pay sheet. A named tender never
  // silently falls through to the card path (FRESH-04).
  const handlePay = useCallback(async (tender: 'card' | 'platform_pay' = 'card') => {
    if (isSubmittingRef.current) return;
    const tenderEligible = tender === 'platform_pay' ? platformPayEligible : checkoutEligible;
    if (!tenderEligible) {
      setHasAttemptedPay(true);
      showError(
        namespaceT('commerce')('checkout.error.cannotPayTitle'),
        namespaceT('commerce')('checkout.error.cannotPayBody')
      );
      return;
    }

    if (!userId) return;
    // Order-bound checkout needs the hydrated order; listing checkout needs
    // the listing. Never proceed on a missing source of truth.
    if (boundOrderId ? !boundOrder : !item) return;

    const listingId = boundOrder?.listingId ?? item?.id ?? itemId;
    // The order's stored totals are authoritative when bound — the listing
    // still shows the pre-offer list price.
    const itemPriceGbp = itemSubtotalGbp ?? 0;
    const PLATFORM_CHARGE = boundOrder?.platformChargeGbp ?? calculatePlatformChargeGbp(itemPriceGbp);
    const POSTAGE_FEE = buyerPostageGbp;
    const expectedTotalGbp = itemPriceGbp + PLATFORM_CHARGE + POSTAGE_FEE;

    // A wallet tender carries no stored payment method — the credential is
    // created at confirm time — and cannot split tender with wallet credit.
    const isPlatformPayTender = tender === 'platform_pay';
    const boundPaymentMethodId = useOnezePayment || isPlatformPayTender
      ? undefined
      : savedPaymentMethod?.id;

    const signature = buildOrderSignature({
      buyerId: userId,
      listingId,
      addressId: savedAddressId,
      paymentMethodId: boundPaymentMethodId,
      carrierId: postageOption.carrierId ?? undefined,
      quoteId: postageOption.quoteId,
      platformCharge: PLATFORM_CHARGE,
      postageFee: POSTAGE_FEE,
      walletDebit: !isPlatformPayTender && useBalance && !boundOrderId ? Math.min(walletBalance, itemPriceGbp + PLATFORM_CHARGE + POSTAGE_FEE) : undefined,
      paymentGatewayId: useOnezePayment ? 'oneze_internal' : isPlatformPayTender ? 'stripe_platform_pay' : undefined,
      verificationRequested,
      quantity,
      bundleListingIds,
      couponCode,
      deliveryNote,
    });

    const attemptId = ++paymentAttemptRef.current;
    navigationHandledRef.current = false;

    // A 'released' issue means the previous terminal failure cancelled the
    // order — this press is a "Buy again": drop every dead-order ref so a
    // fresh order is created under a fresh idempotency key.
    if (paymentIssue === 'released') {
      resetDeadOrderRefs();
    }

    isSubmittingRef.current = true;
    setOrderError(null);
    setPaymentIssue(null);

    try {
      // Never create or bind an order against an unusable client total. If a
      // listing order from an earlier attempt exists, release it first; a
      // failed cancellation keeps its refs and blocks this attempt.
      if (
        !isCheckoutPricingValid({
          subtotalGbp: itemPriceGbp,
          platformChargeGbp: PLATFORM_CHARGE,
          postageFeeGbp: POSTAGE_FEE,
          totalGbp: expectedTotalGbp,
        })
        || (boundOrder != null && !isCheckoutPricingValid(boundOrder))
      ) {
        if (!boundOrderId && createdOrderIdRef.current) {
          const cancelled = await cancelStaleOrder();
          if (
            !isMountedRef.current
            || paymentAttemptRef.current !== attemptId
          ) return;
          if (!cancelled) {
            setStage('payment_failed');
            stageRef.current = 'payment_failed';
            return;
          }
        }
        setOrderError(namespaceT('commerce')('checkout.checkoutRefreshError'));
        setStage('idle');
        stageRef.current = 'idle';
        return;
      }

      // Do not record a checkout start until its client-side total is usable.
      safeMark('checkout:start');
      track('checkout_started', {
        item_id: listingId,
        total: expectedTotalGbp,
        ...(boundReservationId ? { reservation_id: boundReservationId } : {}),
      });
      trackFunnelStep('checkout', 'checkout_started', { listing_id: listingId });

      let orderId: string;

      // Order-bound branch — the order already exists at the accepted-offer
      // price. Skip createOrder and the stale-order cancel entirely: bind the
      // buyer's current selections to the order (PATCH /orders/:id/checkout),
      // which is also the server's authoritative expiry/payability check.
      if (boundOrderId && boundOrder) {
        setStage('creating_order');
        const boundSignature = [
          boundOrderId,
          savedAddressId ?? 'none',
          useOnezePayment ? 'oneze_internal' : isPlatformPayTender ? 'platform_pay' : savedPaymentMethod?.id ?? 'none',
          postageOption.carrierId ?? 'none',
          postageOption.quoteId ?? 'none',
          checkoutDestinationKey ?? 'destination-unavailable',
          verificationRequested ? 'verified' : 'none',
        ].join('|');
        // Skip re-binding when the order already carries these selections —
        // required for the retry-after-cancelled-sheet path, where a bound
        // payment intent makes the PATCH a 409.
        const alreadyBound =
          boundCheckoutSignatureRef.current === boundSignature
          || (
            !forceBoundOrderRebind
            &&
            invalidBoundCheckoutOrderIdRef.current !== boundOrderId
            &&
            boundOrder.addressId != null
            && boundOrder.addressId === savedAddressId
            && boundOrder.shippingCarrierId === (postageOption.carrierId ?? null)
            && boundOrder.postageFeeGbp === POSTAGE_FEE
            && (boundOrder.paymentMethodId ?? null)
              === (boundPaymentMethodId ?? null)
            && (boundOrder.verificationRequested ?? false) === verificationRequested
          );
        if (!alreadyBound) {
          const boundCheckout = await completeOrderCheckout(boundOrderId, {
            addressId: savedAddressId!,
            paymentMethodId: boundPaymentMethodId,
            shippingQuoteId: postageOption.quoteId!,
            shippingCarrierId: postageOption.carrierId!,
            verificationRequested,
          });

          if (
            !isMountedRef.current
            || paymentAttemptRef.current !== attemptId
          ) {
            return;
          }

          // The PATCH repriced the order server-side. If the new total is
          // not the total the screen displayed, the intent would charge an
          // amount the buyer never saw — push the server's figures into
          // the order model, show an honest notice, and have the buyer
          // confirm again rather than silently charging the new price.
          const boundDisplayedTotal =
            boundOrder.subtotalGbp +
            boundOrder.platformChargeGbp +
            boundOrder.postageFeeGbp;
          if (!isCheckoutPricingValid(boundCheckout.checkout)) {
            // The order stays bound, but an invalid server amount is never
            // copied into the screen and cannot advance to intent creation.
            // Leave the signature unset so a retry repeats the authoritative
            // bind/reprice check instead of trusting this response.
            boundCheckoutSignatureRef.current = null;
            invalidBoundCheckoutOrderIdRef.current = boundOrderId;
            setOrderError(namespaceT('commerce')('checkout.checkoutRefreshError'));
            setStage('idle');
            stageRef.current = 'idle';
            return;
          }
          boundCheckoutSignatureRef.current = boundSignature;
          invalidBoundCheckoutOrderIdRef.current = null;
          if (
            checkoutTotalsDiverge(
              boundDisplayedTotal,
              boundCheckout.checkout.totalGbp,
            )
          ) {
            const repriced = boundCheckout.checkout;
            applyServerOrder?.({
              ...boundOrder,
              addressId: savedAddressId!,
              paymentMethodId: boundPaymentMethodId ?? null,
              shippingCarrierId: postageOption.carrierId,
              subtotalGbp: repriced.subtotalGbp,
              platformChargeGbp: repriced.platformChargeGbp,
              postageFeeGbp: repriced.postageFeeGbp,
              totalGbp: repriced.totalGbp,
              verificationRequested:
                repriced.verificationRequested ??
                boundOrder.verificationRequested,
            });
            setOrderError(
              namespaceT('commerce')('checkout.error.totalChangedReprice'),
            );
            setStage('idle');
            stageRef.current = 'idle';
            return;
          }
        }

        orderId = boundOrderId;
        createdOrderIdRef.current = orderId;
      // Reuse existing order if signature matches
      } else if (
        createdOrderIdRef.current
        && createdOrderSignatureRef.current === signature
      ) {
        orderId = createdOrderIdRef.current;
      } else {
        // Cancel any stale order first
        if (
          createdOrderIdRef.current
          && createdOrderSignatureRef.current !== signature
        ) {
          const cancelled = await cancelStaleOrder();

          if (!cancelled) {
            setStage('payment_failed');
            isSubmittingRef.current = false;
            return;
          }
        }

        if (
          !isMountedRef.current
          || paymentAttemptRef.current !== attemptId
        ) {
          return;
        }

        setStage('creating_order');
        if (!orderIdempotencyKeyRef.current) {
          orderIdempotencyKeyRef.current = createStableId('order');
        }
        const order = await createOrder({
          buyerId: userId,
          listingId,
          idempotencyKey: orderIdempotencyKeyRef.current,
          shippingQuoteId: postageOption.quoteId!,
          // Units chosen on the item page. The server re-validates against live
          // stock under a row lock (409 INSUFFICIENT_STOCK) and prices from the
          // quote, so this is a request, never an assumption.
          quantity: quantity !== undefined && quantity > 1 ? quantity : undefined,
          addressId: savedAddressId,
          paymentMethodId: boundPaymentMethodId,
          paymentGatewayId: useOnezePayment ? 'oneze_internal' : undefined,
          platformChargeGbp: PLATFORM_CHARGE,
          buyerProtectionFeeGbp: PLATFORM_CHARGE,
          postageFeeGbp: POSTAGE_FEE,
          shippingCarrierId: postageOption.carrierId ?? undefined,
          // Never send walletDebitGbp — POST /orders rejects any positive
          // value with WALLET_SPLIT_TENDER_UNSUPPORTED. The toggle is gated
          // off, but the dead path must not survive a future flag flip.
          // Item verification add-on flag (orders.verification_requested)
          verificationRequested,
          // W26-B: declared same-seller bundle siblings — the server
          // validates each against purchase evidence before pricing the
          // seller's bundle discount; undeclared/unevidenced ids simply
          // don't count.
          bundleListingIds: bundleListingIds && bundleListingIds.length > 0
            ? [...bundleListingIds]
            : undefined,
          // Seller coupon (migrations 428/429) — mobile checkout creates one
          // order per session, so the applied code rides it directly; the
          // server validates state/floor/use-cap inside this transaction.
          couponCode: couponCode ?? undefined,
          // Delivery note (migration 431) — rides the created order; the
          // server trims/normalises and stores it verbatim (null when empty).
          deliveryNote: deliveryNote?.trim() ? deliveryNote.trim() : undefined,
        });

        if (
          !isMountedRef.current
          || paymentAttemptRef.current !== attemptId
        ) {
          return;
        }

        orderId = order.id;
        createdOrderIdRef.current = orderId;
        createdOrderSignatureRef.current = signature;
        setCheckoutExpiresAt(order.checkoutExpiresAt ?? null);
        setReservationStatus(order.reservationStatus ?? null);
        setReservationExpired(order.reservationExpired ?? null);

        if (!isCheckoutPricingValid(order)) {
          // A server-created order with an unusable amount must not be adopted
          // or reused. Clear the signature before cancellation so a failed
          // cancel forces the next attempt back through cancelStaleOrder.
          createdOrderSignatureRef.current = null;
          const cancelled = await cancelStaleOrder();
          if (
            !isMountedRef.current
            || paymentAttemptRef.current !== attemptId
          ) return;
          if (!cancelled) {
            setStage('payment_failed');
            stageRef.current = 'payment_failed';
            return;
          }
          setOrderError(namespaceT('commerce')('checkout.checkoutRefreshError'));
          setStage('idle');
          stageRef.current = 'idle';
          return;
        }

        // The server priced this order from its own truth (current listing
        // price, quote postage, protection fee). If the stored total is
        // not the total this screen displayed, paying now would charge an
        // amount the buyer never saw — adopt the server order so every
        // displayed figure realigns, then have them confirm again.
        const displayedTotalGbp = expectedTotalGbp;
        if (checkoutTotalsDiverge(displayedTotalGbp, order.totalGbp)) {
          applyServerOrder?.(order);
          setOrderError(
            namespaceT('commerce')('checkout.error.totalChangedLock'),
          );
          setStage('idle');
          stageRef.current = 'idle';
          return;
        }
      }

      // Create payment intent
      setStage('opening_payment');

      // ── 1ZE wallet payment path ──
      // POST /payments/intents with gatewayId 'oneze_internal' settles
      // synchronously: the response status is authoritative. A shortfall
      // rejects with WALLET_INSUFFICIENT_BALANCE (handled in the catch).
      // No Stripe PaymentSheet exists for this rail.
      if (useOnezePayment) {
        const onezeResult = await createOnezeCheckoutIntent(orderId);
        const intent = onezeResult.intent;

        if (
          !isMountedRef.current
          || paymentAttemptRef.current !== attemptId
        ) {
          return;
        }

        pendingIntentIdRef.current = intent.id;
        // Server-provided requirement — the eligibility gate uses this
        // exact figure for subsequent attempts rather than the estimate.
        if (typeof onezeResult.requiredOnezeUnits === 'number' && Number.isFinite(onezeResult.requiredOnezeUnits)) {
          setOnezeRequiredIze(onezeResult.requiredOnezeUnits / ONEZE_UNITS_PER_IZE);
        }
        trackFunnelStep('checkout', 'payment_submitted', { order_id: orderId, method: 'oneze' });

        const intentStatus = intent.status?.trim().toLowerCase() ?? '';

        if (intentStatus === 'succeeded') {
          setStage('payment_succeeded');
          pendingIntentIdRef.current = null;
          isSubmittingRef.current = false;
          safeMark('checkout:complete');
          track('purchase_completed', { item_id: listingId, total: itemPriceGbp + PLATFORM_CHARGE + POSTAGE_FEE, payment_method: 'oneze' });
          trackFunnelStep('checkout', 'purchase_completed', { order_id: orderId });
          handleSettlementNavigation('succeeded', orderId, attemptId);
          return;
        }

        if (intentStatus === 'failed' || intentStatus === 'cancelled') {
          await handleTerminalIntentFailure(orderId, attemptId, intent.failureCode ?? null);
          return;
        }

        // Defensive fallback — an intent that returns non-terminal (older
        // builds leave oneze_internal in requires_confirmation) is polled
        // for the authoritative outcome instead of being parked.
        setStage('awaiting_payment');
        const settlementStatus = await waitForPaymentIntentSettlement(
          intent.id,
          () => isMountedRef.current && paymentAttemptRef.current === attemptId
        );

        if (settlementStatus === 'aborted') {
          return;
        }

        if (
          !isMountedRef.current
          || paymentAttemptRef.current !== attemptId
        ) {
          return;
        }

        if (settlementStatus === 'succeeded') {
          setStage('payment_succeeded');
          pendingIntentIdRef.current = null;
          isSubmittingRef.current = false;
          safeMark('checkout:complete');
          track('purchase_completed', { item_id: listingId, total: itemPriceGbp + PLATFORM_CHARGE + POSTAGE_FEE, payment_method: 'oneze' });
          trackFunnelStep('checkout', 'purchase_completed', { order_id: orderId });
          handleSettlementNavigation('succeeded', orderId, attemptId);
          return;
        }

        if (settlementStatus === 'pending') {
          setStage('payment_pending');
          isSubmittingRef.current = false;
          handleSettlementNavigation('pending', orderId, attemptId);
          return;
        }

        // Failed — surface the intent's failure code (insufficient balance
        // is a distinct truthful state, not a generic retry).
        let failureCode: string | null = null;
        try {
          failureCode = (await getPaymentIntentStatus(intent.id)).failureCode ?? null;
        } catch { /* keep null — generic terminal handling below */ }
        await handleTerminalIntentFailure(orderId, attemptId, failureCode);
        isSubmittingRef.current = false;
        return;
      }

      // ── Stripe card payment path ──
      const { intent, idempotent: intentReused } = await createCommercePaymentIntent({
        orderId,
        idempotencyKey: `payment_${orderId}`,
      });

      if (
        !isMountedRef.current
        || paymentAttemptRef.current !== attemptId
      ) {
        return;
      }

      pendingIntentIdRef.current = intent.id;

      // Bound-intent replay: the order already carries a payment intent
      // (one intent per order) — the server returned it instead of minting
      // a second one. Its status/gateway are authoritative: it may be
      // settled, in-flight, terminal, or on a non-Stripe rail (e.g. a
      // failed 1ZE attempt). Never assume a usable clientSecret exists.
      if (intentReused) {
        const boundStatus = intent.status?.trim().toLowerCase() ?? '';

        if (boundStatus === 'succeeded') {
          setStage('payment_succeeded');
          pendingIntentIdRef.current = null;
          isSubmittingRef.current = false;
          safeMark('checkout:complete');
          track('purchase_completed', { item_id: listingId, total: itemPriceGbp + PLATFORM_CHARGE + POSTAGE_FEE, payment_method: savedPaymentMethod?.type ?? 'wallet' });
          trackFunnelStep('checkout', 'purchase_completed', { order_id: orderId });
          handleSettlementNavigation('succeeded', orderId, attemptId);
          return;
        }

        if (boundStatus === 'failed' || boundStatus === 'cancelled') {
          await handleTerminalIntentFailure(orderId, attemptId, intent.failureCode ?? null);
          return;
        }

        if (intent.gatewayId !== 'stripe_americas') {
          // Non-Stripe bound intent (e.g. a 1ZE intent still settling):
          // there is no PaymentSheet to open — poll for the outcome.
          setStage('awaiting_payment');
          const boundSettlement = await waitForPaymentIntentSettlement(
            intent.id,
            () => isMountedRef.current && paymentAttemptRef.current === attemptId
          );

          if (boundSettlement === 'aborted') {
            return;
          }
          if (
            !isMountedRef.current
            || paymentAttemptRef.current !== attemptId
          ) {
            return;
          }
          if (boundSettlement === 'succeeded') {
            setStage('payment_succeeded');
            pendingIntentIdRef.current = null;
            isSubmittingRef.current = false;
            safeMark('checkout:complete');
            track('purchase_completed', { item_id: listingId, total: itemPriceGbp + PLATFORM_CHARGE + POSTAGE_FEE, payment_method: savedPaymentMethod?.type ?? 'wallet' });
            trackFunnelStep('checkout', 'purchase_completed', { order_id: orderId });
            handleSettlementNavigation('succeeded', orderId, attemptId);
            return;
          }
          if (boundSettlement === 'pending') {
            setStage('payment_pending');
            isSubmittingRef.current = false;
            handleSettlementNavigation('pending', orderId, attemptId);
            return;
          }
          await handleTerminalIntentFailure(orderId, attemptId, null);
          return;
        }
        // In-flight Stripe bound intent — the sheet endpoint resolves the
        // bound intent itself, so falling through re-opens its sheet.
      }

      const sheet = await createStripeOrderSheet(orderId);
      await configureStripeMobile(sheet.publishableKey);

      // ── Platform-pay tender (Apple Pay / Google Pay) ──
      // Confirms the order's bound payment intent through the native wallet
      // sheet — the wallet supplies the credential, so PaymentSheet is never
      // presented. Cancel and settlement semantics match the card path.
      if (isPlatformPayTender) {
        setStage('authenticating');
        trackFunnelStep('checkout', 'payment_submitted', { order_id: orderId });
        const walletTotal = itemPriceGbp + PLATFORM_CHARGE + POSTAGE_FEE;
        const confirmParams: PlatformPay.ConfirmParams = Platform.OS === 'ios'
          ? {
              applePay: {
                merchantCountryCode: sheet.merchantCountryCode,
                currencyCode: sheet.currency,
                merchantCapabilities: [PlatformPay.ApplePayMerchantCapability.Supports3DS],
                cartItems: [
                  {
                    paymentType: PlatformPay.PaymentType.Immediate,
                    label: boundOrder?.listingTitle ?? item?.title ?? namespaceT('commerce')('checkout.orderItemFallback'),
                    amount: itemPriceGbp.toFixed(2),
                  },
                  {
                    paymentType: PlatformPay.PaymentType.Immediate,
                    label: namespaceT('commerce')('checkout.footer.buyerProtectionShort'),
                    amount: PLATFORM_CHARGE.toFixed(2),
                  },
                  {
                    paymentType: PlatformPay.PaymentType.Immediate,
                    label: namespaceT('commerce')('checkout.delivery'),
                    amount: POSTAGE_FEE.toFixed(2),
                  },
                  {
                    paymentType: PlatformPay.PaymentType.Immediate,
                    label: sheet.merchantDisplayName,
                    amount: walletTotal.toFixed(2),
                  },
                ],
              },
            }
          : {
              googlePay: {
                merchantCountryCode: sheet.merchantCountryCode,
                currencyCode: sheet.currency,
                merchantName: sheet.merchantDisplayName,
                // Smallest currency unit — the sheet displays the same
                // total the payment intent will charge.
                amount: Math.round(walletTotal * 100),
                label: boundOrder?.listingTitle ?? item?.title ?? undefined,
                testEnv: sheet.publishableKey.startsWith('pk_test_'),
              },
            };
        const { error: walletConfirmError } = await confirmPlatformPayPayment(
          sheet.paymentIntentClientSecret,
          confirmParams,
        );
        if (walletConfirmError?.code === PlatformPayError.Canceled) {
          setStage('idle');
          setOrderError(null);
          pendingIntentIdRef.current = null;
          isSubmittingRef.current = false;
          return;
        }
        if (walletConfirmError) {
          throw new Error(walletConfirmError.message);
        }
      } else {
      // Shared PaymentSheet orchestration (services/paymentSheetFlow) —
      // identical init/present semantics for checkout and auction wins.
      const sheetOutcome = await presentStripePaymentSheet(sheet, {
        onSheetPresenting: () => {
          // Set authenticating stage — the PaymentSheet may trigger 3DS/SCA
          // challenge during presentation. This stage makes the authentication
          // step visible to the user (audit 09: canonical payment state).
          setStage('authenticating');
          trackFunnelStep('checkout', 'payment_submitted', { order_id: orderId });
        },
      });
      if (sheetOutcome === 'cancelled') {
        setStage('idle');
        setOrderError(null);
        pendingIntentIdRef.current = null;
        isSubmittingRef.current = false;
        return;
      }
      }

      if (
        !isMountedRef.current
        || paymentAttemptRef.current !== attemptId
      ) {
        return;
      }

      // Poll for settlement
      setStage('awaiting_payment');
      const settlementStatus = await waitForPaymentIntentSettlement(
        intent.id,
        () => isMountedRef.current && paymentAttemptRef.current === attemptId
      );

      if (settlementStatus === 'aborted') {
        return;
      }

      if (
        !isMountedRef.current
        || paymentAttemptRef.current !== attemptId
      ) {
        return;
      }

      if (settlementStatus === 'succeeded') {
        // Brief success state so the user sees confirmation before navigation
        // (audit 09: canonical payment state — succeeded is a visible state).
        setStage('payment_succeeded');
        pendingIntentIdRef.current = null;
        isSubmittingRef.current = false;
        // Performance mark: checkout flow complete (payment settled).
        safeMark('checkout:complete');
        track('purchase_completed', { item_id: listingId, total: itemPriceGbp + PLATFORM_CHARGE + POSTAGE_FEE, payment_method: savedPaymentMethod?.type ?? 'wallet' });
        trackFunnelStep('checkout', 'purchase_completed', { order_id: orderId });
        handleSettlementNavigation('succeeded', orderId, attemptId);
        return;
      }

      if (settlementStatus === 'pending') {
        setStage('payment_pending');
        isSubmittingRef.current = false;
        handleSettlementNavigation('pending', orderId, attemptId);
        return;
      }

      // Failed — terminal intents cancel the 'created' order server-side;
      // retrying it is a guaranteed dead end, so detect and release first.
      await handleTerminalIntentFailure(orderId, attemptId, null);
    } catch (error: unknown) {
      if (
        !isMountedRef.current
        || paymentAttemptRef.current !== attemptId
      ) {
        return;
      }

      const parsed = parseApiError(error);
      // One classification, the one every money mutation in this app uses. A 5xx arrives with a
      // status and without an answer: the rail may already have taken the money. `isNetworkError`
      // alone means "the server answered", which is the false reassurance that skips the settlement
      // poll below and invites a second charge for a payment that already went through.
      const outcomeUnknown = isMutationOutcomeUnknown(parsed, isOffline);
      // Every failure copy below describes a request that carried this
      // correlation id — pairing them lets the failure surface quote a real
      // support reference (null when the request carried none — fail-closed).
      const failWith = (message: string) => {
        setOrderErrorState({ message, correlationId: parsed.correlationId });
      };

      // Shipping quotes are short lived. If one expires between selection
      // and the order/bind request, repeating Pay with the same quote only
      // repeats the failure. Rehydrate the quote from the backend and let
      // the buyer review any changed delivery price before another attempt.
      // This branch runs before generic 409 handling and never creates or
      // retries a payment intent.
      if (
        parsed.code === 'SHIPPING_QUOTE_INVALID'
        || parsed.code === 'FALLBACK_QUOTE_NOT_CHARGEABLE'
        || parsed.code === 'SHIPPING_QUOTE_REQUIRED'
      ) {
        pendingIntentIdRef.current = null;
        // An explicit rejection from order creation means no order owns this
        // create key. A refreshed quote changes the payload, so replaying the
        // rejected key would correctly trigger an idempotency mismatch.
        if (!createdOrderIdRef.current) orderIdempotencyKeyRef.current = null;
        if (boundOrderId) {
          boundCheckoutSignatureRef.current = null;
          invalidBoundCheckoutOrderIdRef.current = boundOrderId;
        }
        setStage('payment_failed');
        stageRef.current = 'payment_failed';
        failWith(namespaceT('commerce')('checkout.shippingQuoteStale'));
        try {
          await refreshShippingQuotes?.();
        } catch {
          // Hydration owns its own visible error state. Keep checkout
          // blocked if it cannot obtain a current persisted quote.
        }
        return;
      }

      // ── Error-code switch — each server code maps to its truthful state
      // instead of collapsing into a generic retryable failure. ──
      switch (parsed.code) {
        // Seller-away pause — POST /orders rejects checkout while the
        // seller's holiday mode is active (409 SELLER_AWAY). Not a payment
        // failure: surface the pause verbatim with no retry affordance
        // (retry cannot succeed until the seller returns).
        case 'SELLER_AWAY': {
          setStage('idle');
          pendingIntentIdRef.current = null;
          // The server's verbatim pause copy lives on the parsed payload
          // (`error` field); `error.message` is transport text
          // (`Request failed (409) for …`) and must never reach the buyer.
          const message = parsed.message
            || namespaceT('commerce')('checkout.error.sellerAwayPause');
          failWith(message);
          return;
        }
        // Seller restricted mid-checkout — terminal, no retry can succeed.
        case 'SELLER_RESTRICTED': {
          setStage('payment_failed');
          pendingIntentIdRef.current = null;
          setPaymentIssue('seller_unavailable');
          failWith(namespaceT('commerce')('checkout.error.sellerRestricted'));
          return;
        }
        // Another checkout holds the listing reservation — transient.
        case 'LISTING_CHECKOUT_RESERVED': {
          setStage('payment_failed');
          pendingIntentIdRef.current = null;
          setPaymentIssue('reserved');
          failWith(namespaceT('commerce')('checkout.error.listingReserved'));
          return;
        }
        // 1ZE wallet shortfall — required vs available come from the
        // server payload; retry on this rail is pointless until the
        // balance changes, so the state is distinct from a generic failure.
        case 'WALLET_INSUFFICIENT_BALANCE': {
          setStage('payment_failed');
          pendingIntentIdRef.current = null;
          const shortfall = parseOnezeShortfall(error);
          if (shortfall.requiredIze != null) {
            setOnezeRequiredIze(shortfall.requiredIze);
          }
          setOnezeShortfall(shortfall);
          setPaymentIssue('insufficient_oneze');
          const requiredLabel = shortfall.requiredIze != null
            ? `${Math.ceil(shortfall.requiredIze).toLocaleString()} 1ZE`
            : null;
          const availableLabel = shortfall.availableIze != null
            ? `${Math.floor(shortfall.availableIze).toLocaleString()} 1ZE`
            : null;
          failWith(
            requiredLabel && availableLabel
              ? namespaceT('commerce')('checkout.error.insufficientOnezeDetailed', { required: requiredLabel, available: availableLabel })
              : namespaceT('commerce')('checkout.error.insufficientOneze')
          );
          return;
        }
        // Checkout reservation lapsed — the server already cancelled the
        // order. Bound orders surface the guard state; listing checkout
        // releases so "Buy again" mints a fresh order and reservation.
        case 'CHECKOUT_RESERVATION_EXPIRED': {
          setStage('payment_failed');
          pendingIntentIdRef.current = null;
          if (boundOrderId) {
            setBoundOrderIssue('expired');
          } else {
            resetDeadOrderRefs();
            setPaymentIssue('released');
            failWith(namespaceT('commerce')('checkout.error.reservationExpiredRetry'));
          }
          return;
        }
        // The order was repriced between checkout-lock and payment (bundle
        // contents or seller postage changed elsewhere). Refetch the order,
        // push its figures into the totals model, and have the buyer
        // re-confirm on the new amount — charging the stale total is
        // exactly what this code exists to prevent. If the order already
        // left 'created', fall through to the honest unavailable state.
        case 'BUNDLE_DISCOUNT_REPRICED': {
          const repriceTarget = boundOrderId ?? createdOrderIdRef.current;
          let refetched: CommerceOrder | null = null;
          try {
            if (repriceTarget) refetched = await getOrder(repriceTarget);
          } catch {
            refetched = null;
          }
          if (
            !isMountedRef.current
            || paymentAttemptRef.current !== attemptId
          ) {
            return;
          }
          pendingIntentIdRef.current = null;
          if (refetched && refetched.status === 'created') {
            applyServerOrder?.(refetched);
            setStage('idle');
            stageRef.current = 'idle';
            failWith(
              namespaceT('commerce')('checkout.error.totalChangedPrepare'),
            );
          } else {
            resetDeadOrderRefs();
            if (boundOrderId) {
              setBoundOrderIssue('unavailable');
              setStage('idle');
              stageRef.current = 'idle';
            } else {
              setStage('payment_failed');
              setPaymentIssue('released');
              failWith(namespaceT('commerce')('checkout.error.orderNotPayableRetry'));
            }
          }
          return;
        }
        // The replayed idempotency key carried a different payload — the
        // server refused it rather than minting a second order, which is
        // correct. Abandon the key so the next attempt mints a fresh one;
        // the order under the stale key stays server-side and will be
        // cancelled by the stale-order path or the expiry sweep.
        case 'IDEMPOTENCY_PAYLOAD_MISMATCH': {
          setStage('payment_failed');
          pendingIntentIdRef.current = null;
          orderIdempotencyKeyRef.current = null;
          failWith(namespaceT('commerce')('checkout.error.detailsChanged'));
          return;
        }
        default:
          break;
      }

      // Listing gone — 404 on create, or the 409 "cannot be purchased"
      // branch (which carries no code). Terminal: the Pay button is gated
      // off by the 'sold' issue and the copy must not offer a retry.
      if (
        (!boundOrderId && parsed.status === 404)
        || (parsed.status === 409 && /cannot be purchased/i.test(parsed.message))
      ) {
        setStage('payment_failed');
        pendingIntentIdRef.current = null;
        setPaymentIssue('sold');
        failWith(namespaceT('commerce')('checkout.error.itemUnavailableToBuy'));
        return;
      }

      // A bare 409 on the payment step is ambiguous: the order may have
      // left a payable state (paid elsewhere, cancelled) OR the payment
      // intent may already be bound — re-binding after a selection change
      // is rejected even though the order is still payable. Refetch before
      // declaring a dead end.
      if (
        parsed.status === 409
        && parsed.code !== 'SHIPPING_QUOTE_INVALID'
        && parsed.code !== 'FALLBACK_QUOTE_NOT_CHARGEABLE'
        && parsed.code !== 'CHECKOUT_DETAILS_REQUIRED'
        && parsed.code !== 'SHIPPING_QUOTE_REQUIRED'
      ) {
        const targetOrderId = boundOrderId ?? createdOrderIdRef.current;
        let stillPayable = false;
        if (targetOrderId) {
          try {
            const fresh = await getOrder(targetOrderId);
            stillPayable = fresh?.status === 'created';
          } catch {
            // Refetch failed — fall through to the retryable error below.
          }
        }
        if (!isMountedRef.current || paymentAttemptRef.current !== attemptId) return;
        setStage('payment_failed');
        pendingIntentIdRef.current = null;
        if (stillPayable) {
          // The order is still awaiting payment — only the bind was
          // rejected. Show a retryable error, not a terminal dead end.
          failWith(namespaceT('commerce')('checkout.error.detailsUpdateFailed'));
        } else if (boundOrderId) {
          setBoundOrderIssue('unavailable');
        } else {
          // The order left 'created' — released. The next press mints a
          // fresh order under a fresh idempotency key.
          resetDeadOrderRefs();
          setPaymentIssue('released');
          failWith(namespaceT('commerce')('checkout.error.orderReleasedRetry'));
        }
        return;
      }

      // A 410 without a code still means the reservation lapsed.
      if (parsed.status === 410) {
        setStage('payment_failed');
        pendingIntentIdRef.current = null;
        if (boundOrderId) {
          setBoundOrderIssue('expired');
        } else {
          resetDeadOrderRefs();
          setPaymentIssue('released');
          failWith(namespaceT('commerce')('checkout.error.reservationExpiredRetry'));
        }
        return;
      }

      if (outcomeUnknown && pendingIntentIdRef.current) {
        // Lost response during payment — the server may have committed.
        // Show unknown_outcome and poll for the authoritative status instead
        // of telling the user the payment failed (which invites unsafe retry).
        setStage('unknown_outcome');
        failWith(namespaceT('commerce')('checkout.error.checkingPayment'));
        showInfo(
          namespaceT('commerce')('checkout.error.checkingPaymentTitle'),
          namespaceT('commerce')('checkout.error.checkingPaymentBody')
        );
        const intentId = pendingIntentIdRef.current;
        const settlementStatus = await waitForPaymentIntentSettlement(
          intentId,
          () => isMountedRef.current && paymentAttemptRef.current === attemptId
        );
        if (
          !isMountedRef.current
          || paymentAttemptRef.current !== attemptId
        ) {
          return;
        }
        if (settlementStatus === 'succeeded') {
          setStage('payment_succeeded');
          pendingIntentIdRef.current = null;
          track('purchase_completed', { item_id: listingId, total: itemPriceGbp + PLATFORM_CHARGE + POSTAGE_FEE, payment_method: savedPaymentMethod?.type ?? 'wallet' });
          handleSettlementNavigation(
            'succeeded',
            checkoutSettlementOrderId(createdOrderIdRef.current, boundOrderId),
            attemptId
          );
          return;
        }
        if (settlementStatus === 'pending') {
          setStage('payment_pending');
          handleSettlementNavigation(
            'pending',
            checkoutSettlementOrderId(createdOrderIdRef.current, boundOrderId),
            attemptId
          );
          return;
        }
        // Confirmed failed — the order may already be cancelled; release it
        // rather than offering a retry that cannot succeed.
        await handleTerminalIntentFailure(
          checkoutSettlementOrderId(createdOrderIdRef.current, boundOrderId),
          attemptId,
          null
        );
      } else {
        setStage('payment_failed');
        // Copy, not outcome: only an undelivered request is described as a connection problem. A 5xx
        // has its own answer and gets the server's reason, or the honest payment-failure line.
        // `parsed.message` is the ladder's output — the server's authored text,
        // or the generic fallback when the server authored none. The raw
        // `error.message` is transport text (`Request failed (502) for
        // https://…`) and must never reach the buyer.
        const undelivered = isOffline || parsed.isNetworkError;
        const message = undelivered
          ? namespaceT('commerce')('checkout.error.offline')
          : (parsed.message || namespaceT('commerce')('checkout.error.paymentFailed'));
        failWith(message);
        showError(
          namespaceT('commerce')('checkout.error.paymentFailedTitle'),
          message
        );
      }
    } finally {
      isSubmittingRef.current = false;
    }
  }, [
    checkoutEligible,
    platformPayEligible,
    userId,
    item,
    itemSubtotalGbp,
    boundOrderId,
    boundOrder,
    boundReservationId,
    postageOption.carrierId,
    buyerPostageGbp,
    postageOption.quoteId,
    savedAddressId,
    savedPaymentMethod?.id,
    savedPaymentMethod?.type,
    showError,
    showInfo,
    handleSettlementNavigation,
    cancelStaleOrder,
    handleTerminalIntentFailure,
    resetDeadOrderRefs,
    paymentIssue,
    useBalance,
    walletBalance,
    useOnezePayment,
    verificationRequested,
    setHasAttemptedPay,
    applyServerOrder,
    refreshShippingQuotes,
    forceBoundOrderRebind,
    checkoutDestinationKey,
  ]);

  // Named-tender entry point for the Apple Pay / Google Pay buttons — keeps
  // the branded CTA on the platform-pay rail rather than overloading the
  // card handler at the call site (FRESH-04).
  const handlePlatformPay = useCallback(() => {
    void handlePay('platform_pay');
  }, [handlePay]);

  // --- Manual payment-status check (unknown_outcome recovery, audit F11) ---
  // A single authoritative status fetch — NOT a retry. Blindly re-submitting
  // here could double-charge: the original intent may already be committed
  // server-side. The reconciliation poll from the original attempt keeps
  // running in the background; this gives the user an explicit, safe way to
  // ask "what happened?" while they wait.
  const handleCheckPaymentStatus = useCallback(async () => {
    const intentId = pendingIntentIdRef.current;
    if (!intentId || isCheckingStatusRef.current) return;

    haptics.tap();
    isCheckingStatusRef.current = true;
    setIsCheckingPaymentStatus(true);
    const attemptId = paymentAttemptRef.current;

    try {
      const latest = await getPaymentIntentStatus(intentId);
      if (!isMountedRef.current || paymentAttemptRef.current !== attemptId) {
        return;
      }
      const status = latest.status.trim().toLowerCase();
      if (status === 'succeeded') {
        setStage('payment_succeeded');
        pendingIntentIdRef.current = null;
        const statusItemId = boundOrder?.listingId ?? item?.id;
        if (statusItemId) {
          const statusSubtotal = itemSubtotalGbp ?? 0;
          track('purchase_completed', {
            item_id: statusItemId,
            total: statusSubtotal
              + (boundOrder?.platformChargeGbp ?? calculatePlatformChargeGbp(statusSubtotal))
              + (boundOrder?.postageFeeGbp ?? buyerPostageGbp),
            payment_method: savedPaymentMethod?.type ?? 'wallet',
          });
        }
        handleSettlementNavigation(
          'succeeded',
          checkoutSettlementOrderId(createdOrderIdRef.current, boundOrderId),
          attemptId
        );
      } else if (status === 'failed' || status === 'cancelled') {
        await handleTerminalIntentFailure(
          checkoutSettlementOrderId(createdOrderIdRef.current, boundOrderId),
          attemptId,
          latest.failureCode ?? null
        );
      } else {
        // Still in flight at the gateway — keep the unknown_outcome banner.
        showInfo(
          namespaceT('commerce')('checkout.error.stillCheckingTitle'),
          namespaceT('commerce')('checkout.error.stillCheckingBank')
        );
      }
    } catch {
      if (isMountedRef.current && paymentAttemptRef.current === attemptId) {
        showInfo(
          namespaceT('commerce')('checkout.error.stillCheckingTitle'),
          namespaceT('commerce')('checkout.error.stillCheckingUnknown')
        );
      }
    } finally {
      isCheckingStatusRef.current = false;
      if (isMountedRef.current) {
        setIsCheckingPaymentStatus(false);
      }
    }
  }, [
    handleSettlementNavigation,
    handleTerminalIntentFailure,
    item,
    itemSubtotalGbp,
    boundOrder,
    boundOrderId,
    buyerPostageGbp,
    savedPaymentMethod?.type,
    showError,
    showInfo,
  ]);

  // --- AppState resume handling ---
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (
        appStateRef.current.match(/inactive|background/) &&
        nextAppState === 'active' &&
        pendingIntentIdRef.current
      ) {
        const intentId = pendingIntentIdRef.current;
        const orderId = checkoutSettlementOrderId(createdOrderIdRef.current, boundOrderId);
        const attemptId = paymentAttemptRef.current;

        void (async () => {
          try {
            const latest = await getPaymentIntentStatus(intentId);
            const status = latest.status.trim().toLowerCase();

            if (
              !isMountedRef.current
              || paymentAttemptRef.current !== attemptId
            ) {
              return;
            }

            if (status === 'succeeded' && orderId) {
              pendingIntentIdRef.current = null;
              handleSettlementNavigation('succeeded', orderId, attemptId);
            } else if (status === 'failed' || status === 'cancelled') {
              await handleTerminalIntentFailure(
                orderId ?? boundOrderId ?? '',
                attemptId,
                latest.failureCode ?? null
              );
            }
            // Pending: keep pending feedback, do not navigate twice
          } catch {
            // Keep pending state
          }
        })();
      }
      appStateRef.current = nextAppState;
    });

    return () => subscription.remove();
  }, [handleSettlementNavigation, handleTerminalIntentFailure, boundOrderId]);

  // Invalidates the in-flight payment attempt and clears the pending intent —
  // used by the close-confirmation flow when the user leaves mid-payment.
  const discardPendingPayment = useCallback(() => {
    paymentAttemptRef.current += 1;
    pendingIntentIdRef.current = null;
  }, []);

  return {
    stage,
    isSubmitting,
    isInteractionLocked,
    checkoutEligible,
    isCancellingOrder,
    isCheckingPaymentStatus,
    orderError,
    /** Support correlation id of the request that produced `orderError` —
     *  null when none exists (fail-closed: the failure surface hides the
     *  reference line). Set only by the pay path's catch, where the failed
     *  request is known. */
    orderErrorCorrelationId,
    setOrderError,
    boundOrderIssue,
    paymentIssue,
    onezeShortfall,
    /** Server-authoritative 1ZE requirement when known — overrides the
     *  client estimate for display and eligibility. */
    onezeRequiredIze,
    /** Server-issued listing-hold deadline for this checkout's order
     *  (checkout_expires_at / reservation expires_at), or null when the
     *  contract does not surface it — never a client-side guess. */
    checkoutExpiresAt,
    /** The reservation row's own status, as the backend recorded it. */
    reservationStatus,
    /** Whether that hold has lapsed — the backend's answer, measured by the
     *  database clock. Null only when the payload carries no answer. */
    reservationExpired,
    handlePay,
    /** The wallet tender (Apple Pay / Google Pay) does not require a saved
     *  card — separate eligibility so the card rail's saved-method gate does
     *  not suppress an otherwise valid wallet payment. */
    platformPayEligible,
    handlePlatformPay,
    cancelStaleOrder,
    handleCheckPaymentStatus,
    createdOrderIdRef,
    discardPendingPayment,
  };
}
