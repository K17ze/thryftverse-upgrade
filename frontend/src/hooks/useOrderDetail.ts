import { useState, useCallback, useRef, useEffect, useLayoutEffect } from 'react';
import type { MutableRefObject } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../platform/server/queryKeys';
import { useBackendData } from '../context/BackendDataContext';
import {
  normaliseOrderStatus,
  isTerminalStatus,
} from '../utils/orderDetailLogic';
import {
  type CommerceOrder,
  type OrderAuthentication,
  type OrderLedgerEntry,
  type OrderParcelEvent,
  getOrder,
  getOrderAuthentication,
  getOrderLedger,
  getOrderParcelEvents,
  cancelOrder,
  deliverOrder,
} from '../services/commerceApi';
import { getOrderReview, type OrderReview } from '../services/reviewApi';
import { isMutationOutcomeUnknown, parseApiError } from '../lib/apiClient';
import { useConnectivity } from './useConnectivity';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useToast } from '../context/ToastContext';
import { useStore } from '../store/useStore';

export type OrderMutation = 'cancel' | 'ship' | 'deliver' | 'refund' | null;

// deliverOrder's escrow-hold reasons → the toast that reports each one. The
// reason codes are the contract; the words live in the orders namespace.
const DELIVERY_HELD_TOAST_KEYS = {
  VERIFICATION_PENDING: 'detail.toastDeliveryConfirmedHeldVerificationPending',
  OPEN_DISPUTE: 'detail.toastDeliveryConfirmedHeldOpenDispute',
  LEDGER_UNAVAILABLE: 'detail.toastDeliveryConfirmedHeldLedgerUnavailable',
} as const;

export interface UseOrderDetailResult {
  backendOrder: CommerceOrder | null;
  parcelEvents: OrderParcelEvent[];
  hasReview: boolean;
  /**
   * The full review row when one exists. `isAuto`/`autoReason` mark
   * platform-generated feedback — surfaces must render it truthfully
   * ("Left automatically — no review submitted"), never as a
   * buyer-authored review.
   */
  orderReview: OrderReview | null;
  /**
   * Live authentication-pipeline state for orders where the buyer requested
   * verification. Null when not requested or the read is unavailable — the
   * durable `verificationRequested` flag on the order still applies.
   */
  orderAuthentication: OrderAuthentication | null;
  /**
   * The order's posted money-movement ledger (GET /orders/:orderId/ledger).
   * `null` is "no readable projection" — the read is in flight, gated
   * (403/404), or its first read failed; an array, even empty, is the
   * projection having answered. The Money movement section mounts only on
   * an answer it can render honestly (orderMoneyMovementVisible).
   */
  orderLedger: OrderLedgerEntry[] | null;
  isInitialLoading: boolean;
  isRefreshing: boolean;
  loadError: string | null;
  parcelError: string | null;
  orderMutation: OrderMutation;
  isMountedRef: MutableRefObject<boolean>;
  refreshOrder: (isManual?: boolean) => Promise<CommerceOrder | null | undefined>;
  handleCancel: () => Promise<void>;
  handleDeliver: () => Promise<void>;
}

export function useOrderDetail(orderId: string): UseOrderDetailResult {
  const { t } = useAppTranslation('orders');
  const { show } = useToast();
  const queryClient = useQueryClient();
  const { refreshListings } = useBackendData();
  const loadSupportTicketsForOrderFromApi = useStore((state) => state.loadSupportTicketsForOrderFromApi);

  const [backendOrder, setBackendOrder] = useState<CommerceOrder | null>(null);
  const [backendOrderOwner, setBackendOrderOwner] = useState<string | null>(null);
  const [parcelEvents, setParcelEvents] = useState<OrderParcelEvent[]>([]);
  const [parcelEventsOwner, setParcelEventsOwner] = useState<string | null>(null);
  const [hasReview, setHasReview] = useState(false);
  const [orderReview, setOrderReview] = useState<OrderReview | null>(null);
  const [reviewOwner, setReviewOwner] = useState<string | null>(null);
  const [orderAuthentication, setOrderAuthentication] = useState<OrderAuthentication | null>(null);
  const [authenticationOwner, setAuthenticationOwner] = useState<string | null>(null);
  const [orderLedger, setOrderLedger] = useState<OrderLedgerEntry[] | null>(null);
  const [orderLedgerOwner, setOrderLedgerOwner] = useState<string | null>(null);
  const [completedRefreshOwner, setCompletedRefreshOwner] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshingOwner, setRefreshingOwner] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadErrorOwner, setLoadErrorOwner] = useState<string | null>(null);
  const [parcelError, setParcelError] = useState<string | null>(null);
  const [parcelErrorOwner, setParcelErrorOwner] = useState<string | null>(null);
  const [orderMutation, setOrderMutation] = useState<OrderMutation>(null);
  const [isFocused, setIsFocused] = useState(false);
  // The device's own answer about the wire — the same input every money
  // mutation's unknown-outcome classification reads (the wallet family
  // threads it through identically).
  const { isOffline } = useConnectivity();

  const isMountedRef = useRef(true);
  const refreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Focus refresh, polling, manual refresh, and post-mutation refreshes can
  // overlap. Only the newest complete refresh may publish its projections.
  const refreshGenerationRef = useRef(0);
  const refreshInFlightRef = useRef(false);
  const currentOrderIdRef = useRef(orderId);
  // Mirror of the last fetched order for use inside stable callbacks. Reading
  // `backendOrder` state directly would make fetchOrder's identity change on
  // every successful fetch — the useFocusEffect below would then re-fire while
  // focused, refetching order + parcels + review in an infinite loop.
  const backendOrderRef = useRef<CommerceOrder | null>(null);

  // Route params can change while React Navigation reuses this screen.
  // Commit the new request scope before async continuations resume; mutating
  // this ref during render would let an abandoned concurrent render cancel
  // live work. Owner tags hide old projections in the transition render.
  useLayoutEffect(() => {
    if (currentOrderIdRef.current === orderId) return;
    currentOrderIdRef.current = orderId;
    refreshGenerationRef.current += 1;
    refreshInFlightRef.current = false;
    backendOrderRef.current = null;
    setIsRefreshing(false);
    setRefreshingOwner(null);
  }, [orderId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (refreshIntervalRef.current) {
        clearInterval(refreshIntervalRef.current);
      }
    };
  }, []);

  // --- Fetch order ---
  const fetchOrder = useCallback(async (generation: number) => {
    try {
      const order = await getOrder(orderId);
      if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
      backendOrderRef.current = order;
      setBackendOrder(order);
      setBackendOrderOwner(orderId);
      setLoadError(null);
      setLoadErrorOwner(null);
      return order;
    } catch (error) {
      if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
      if (!backendOrderRef.current) {
        setLoadError(t('detail.loadFailed'));
      } else {
        setLoadError(t('detail.refreshFailed'));
      }
      setLoadErrorOwner(orderId);
      return null;
    }
  }, [orderId, t]);

  // --- Fetch parcel events ---
  const fetchParcelEvents = useCallback(async (generation: number) => {
    try {
      const events = await getOrderParcelEvents(orderId);
      if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
      setParcelEvents(events);
      setParcelEventsOwner(orderId);
      setParcelError(null);
      setParcelErrorOwner(orderId);
    } catch {
      if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
      setParcelError(t('detail.trackingUnavailable'));
      setParcelErrorOwner(orderId);
    }
  }, [orderId, t]);

  // --- Fetch review state ---
  const fetchReview = useCallback(async (generation: number) => {
    try {
      const review = await getOrderReview(orderId);
      if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
      // Only a buyer-authored review counts — platform auto-feedback is a
      // supersedable placeholder, matching the list payload's NOT is_auto
      // semantics. The full row is still exposed so surfaces can label it.
      setHasReview(review !== null && review.isAuto !== true);
      setOrderReview(review);
      setReviewOwner(orderId);
    } catch {
      // Review endpoint may not exist for all orders yet; default to false.
      if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
      setHasReview(false);
      setOrderReview(null);
      setReviewOwner(orderId);
    }
  }, [orderId]);

  // --- Fetch verification pipeline state (only when the order asked for it) ---
  const fetchAuthentication = useCallback(async (order: CommerceOrder | null | undefined, generation: number) => {
    if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
    // A failed getOrder returns null while retaining the current order. Keep
    // its last authentication projection instead of treating the missing
    // response as proof that verification was never requested.
    if (!order) return;
    if (!order.verificationRequested) {
      setOrderAuthentication(null);
      setAuthenticationOwner(orderId);
      return;
    }
    try {
      const authentication = await getOrderAuthentication(orderId);
      if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
      setOrderAuthentication(authentication);
      setAuthenticationOwner(orderId);
    } catch {
      // A failed status read must not degrade the order surface — the
      // section renders the durable flag's honest "requested" state.
      if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
      setOrderAuthentication(null);
      setAuthenticationOwner(orderId);
    }
  }, [orderId]);

  // --- Fetch the order's money-movement ledger (party-gated) ---
  const fetchOrderLedger = useCallback(async (order: CommerceOrder | null | undefined, generation: number) => {
    if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
    // A failed getOrder returns null while retaining the current order. The
    // ledger read waits for a real order — the endpoint 404s without one.
    if (!order) return;
    try {
      const entries = await getOrderLedger(orderId);
      if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
      // null is the absence verdict (403/404 — the section stays hidden);
      // an array, even empty, is the projection having answered.
      setOrderLedger(entries);
      setOrderLedgerOwner(orderId);
    } catch {
      // A failed ledger read must not degrade the order surface. Keep the
      // last readable projection — a flaky poll must not blank money the
      // reader has already seen — and never invent movements for the failure.
      if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;
    }
  }, [orderId]);

  // --- Full refresh ---
  const refreshOrder = useCallback(async (isManual: boolean = false) => {
    if (!isMountedRef.current || currentOrderIdRef.current !== orderId) return;
    // Manual refresh intentionally supersedes stale polls. Timer polls are
    // gated separately so a slow request cannot be perpetually superseded by
    // the next interval tick.
    const generation = ++refreshGenerationRef.current;
    refreshInFlightRef.current = true;
    if (isManual) {
      setIsRefreshing(true);
      setRefreshingOwner(orderId);
    }

    const orderPromise = fetchOrder(generation);
    const [orderResult] = await Promise.all([
      orderPromise,
      fetchParcelEvents(generation),
      fetchReview(generation),
      orderPromise.then((order) => fetchAuthentication(order, generation)),
      // The ledger rides the order's own refresh cycle so a refund or an
      // escrow release posted mid-session lands here without a re-mount
      // (AGENTS.md §37.6 — the mutation propagates to its full surface set).
      orderPromise.then((order) => fetchOrderLedger(order, generation)),
    ]);

    if (!isMountedRef.current || currentOrderIdRef.current !== orderId || refreshGenerationRef.current !== generation) return;

    refreshInFlightRef.current = false;
    setIsRefreshing(false);
    setCompletedRefreshOwner(orderId);

    return orderResult;
  }, [fetchOrder, fetchParcelEvents, fetchReview, fetchAuthentication, fetchOrderLedger, orderId]);

  // --- Focus-aware refresh ---
  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      void (async () => {
        await refreshOrder(false);
        void loadSupportTicketsForOrderFromApi(orderId);
      })();

      return () => {
        // A blurred order screen should not accept responses in the background;
        // focus will start a fresh authoritative read when it returns.
        if (isMountedRef.current) setIsFocused(false);
        refreshGenerationRef.current += 1;
        refreshInFlightRef.current = false;
        if (isMountedRef.current) {
          setIsRefreshing(false);
          setRefreshingOwner(null);
        }
        if (refreshIntervalRef.current) {
          clearInterval(refreshIntervalRef.current);
          refreshIntervalRef.current = null;
        }
      };
    }, [refreshOrder, orderId, loadSupportTicketsForOrderFromApi])
  );

  // --- Polling interval based on order status ---
  useEffect(() => {
    if (!isFocused || backendOrderOwner !== orderId || !backendOrder) return;

    const normalisedStatus = normaliseOrderStatus(backendOrder.status);
    const isTerminal = isTerminalStatus(normalisedStatus);
    const intervalMs = isTerminal ? 300_000 : 30_000;

    if (refreshIntervalRef.current) {
      clearInterval(refreshIntervalRef.current);
    }

    refreshIntervalRef.current = setInterval(() => {
      if (!refreshInFlightRef.current) void refreshOrder(false);
    }, intervalMs);

    return () => {
      if (refreshIntervalRef.current) {
        clearInterval(refreshIntervalRef.current);
        refreshIntervalRef.current = null;
      }
    };
  }, [backendOrder?.status, backendOrderOwner, orderId, refreshOrder, isFocused]);

  // --- Mutation handlers ---

  const handleCancel = useCallback(async () => {
    if (orderMutation) return;
    setOrderMutation('cancel');
    try {
      await cancelOrder(orderId);
      show(t('detail.toastCancelled'), 'info');
      // Cancelling releases the order's hold on the listing — propagate so
      // the cached listing detail, the seller's listings pages, and the
      // discovery feed show it as available again rather than a stale
      // reserved/sold state.
      if (backendOrder?.listingId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(backendOrder.listingId) });
      }
      if (backendOrder?.sellerId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(backendOrder.sellerId) });
      }
      void refreshListings();
      await refreshOrder(false);
    } catch (error) {
      const parsed = parseApiError(error);
      if (isMutationOutcomeUnknown(parsed, isOffline)) {
        // §37.7 — the response was lost after send. The cancel may have
        // committed: never an error toast (that invites a re-tap that can
        // only meet the route's status guard) and never a success (no
        // evidence yet). The order read is the resolution — the refresh
        // below and the status poll converge to the order's real state.
        show(t('detail.toastCancelChecking'), 'info');
        void refreshOrder(false);
      } else if (parsed.status === 409) {
        // The route answered — but a cancel refusal can also state the goal
        // is already reached: the order was cancelled by this request's lost
        // twin or by another surface. Read the order back before wording the
        // refusal; if the read confirms the cancellation the state speaks for
        // itself and no error is invented. Anything else keeps the server's
        // own wording.
        const refreshed = await refreshOrder(false);
        if (refreshed?.status === 'cancelled') {
          show(t('detail.toastCancelled'), 'info');
        } else {
          show(parsed.message, 'error');
        }
      } else {
        show(parsed.message, 'error');
      }
    } finally {
      if (isMountedRef.current) setOrderMutation(null);
    }
  }, [orderMutation, orderId, show, refreshOrder, backendOrder, queryClient, refreshListings, t, isOffline]);

  const handleDeliver = useCallback(async () => {
    if (orderMutation) return;
    setOrderMutation('deliver');
    try {
      const result = await deliverOrder(orderId);
      if (result.escrowHeld) {
        // Receipt is recorded but the seller is not paid yet — saying only
        // "Delivery confirmed" would imply the order is settled.
        show(t(DELIVERY_HELD_TOAST_KEYS[result.holdReason]), 'info');
      } else {
        show(t('detail.toastDeliveryConfirmed'), 'success');
      }
      await refreshOrder(false);
    } catch (error) {
      const parsed = parseApiError(error);
      if (isMutationOutcomeUnknown(parsed, isOffline)) {
        // §37.7 — deliver releases escrowed money, and a lost response after
        // send may follow a committed release. Never an error toast (it
        // invites a re-tap and misreports a settled order as failed) and
        // never a success (no evidence yet). The route is idempotent
        // server-side, so the read-back is safe either way: the refresh
        // below and the status poll converge to the order's real state.
        show(t('detail.toastDeliveryChecking'), 'info');
        void refreshOrder(false);
      } else {
        show(parsed.message, 'error');
      }
    } finally {
      if (isMountedRef.current) setOrderMutation(null);
    }
  }, [orderMutation, orderId, show, refreshOrder, t, isOffline]);

  return {
    backendOrder: backendOrderOwner === orderId ? backendOrder : null,
    parcelEvents: parcelEventsOwner === orderId ? parcelEvents : [],
    hasReview: reviewOwner === orderId ? hasReview : false,
    orderReview: reviewOwner === orderId ? orderReview : null,
    orderAuthentication: authenticationOwner === orderId ? orderAuthentication : null,
    orderLedger: orderLedgerOwner === orderId ? orderLedger : null,
    isInitialLoading: completedRefreshOwner !== orderId && loadErrorOwner !== orderId,
    isRefreshing: refreshingOwner === orderId && isRefreshing && refreshInFlightRef.current,
    loadError: loadErrorOwner === orderId ? loadError : null,
    parcelError: parcelErrorOwner === orderId ? parcelError : null,
    orderMutation,
    isMountedRef,
    refreshOrder,
    handleCancel,
    handleDeliver,
  };
}
