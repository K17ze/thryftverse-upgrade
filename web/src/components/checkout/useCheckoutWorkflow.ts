import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useListing } from '@/lib/hooks/queries';
import { useSellerBundlePcts, useSellerTrustSummary } from '@/lib/hooks/pdp-queries';
import { liveBundlePlan } from '@/lib/commerce/bundlePricing';
import { useStore } from '@/lib/store/useStore';
import { useBagListings } from '@/lib/store/useBagListings';
import { useSession } from '@/lib/session/SessionProvider';
import { useCheckoutInstruments } from '@/components/checkout/useCheckoutInstruments';
import { useOrderVerification } from '@/lib/hooks/order-queries';
import { useCheckoutDeliveryState } from '@/components/checkout/useCheckoutDeliveryState';
import { useCheckoutPaymentExecution } from '@/components/checkout/useCheckoutPaymentExecution';
import { reviewedOrderTotals } from '@/components/checkout/checkoutPaymentReview';
import {
  bundleDiscountFor,
  sellerGroups,
} from '@/lib/data/fixtures';
import { AUTHENTICATION_THRESHOLD_GBP } from '@/lib/data/fixtures-commerce';
import {
  checkoutTotalsWithDelivery,
  buildPartialDataPrompt,
  computeCheckoutSteps,
  resolveCheckoutSellerPolicyReview,
  type DeliverySelection,
  type SellerPolicyReviewVm,
} from '@/components/checkout/checkoutViewModel';
import { DISPATCH_SLA_DAYS } from '@/lib/commerce/dispatch';
import { listingCapabilities } from '@/lib/commerce/capabilities';
import { DATA_MODE } from '@/lib/api/client';
import { withReturnTo } from '@/components/auth/returnTo';
import * as commerceService from '@/lib/api/services/commerce';
import * as sellerHubService from '@/lib/api/services/sellerHub';
import { parseApiError } from '@/lib/api/http';
import type { Address, Listing, PaymentMethod } from '@/lib/contracts/domain';
import { useCheckoutAutoSeeding } from '@/components/checkout/useCheckoutAutoSeeding';
import { useWalletData, type WalletData } from '@/components/wallet/useWalletData';
import { walletKeys } from '@/components/wallet/walletKeys';
import { GBP_PER_USD, round2 } from '@/components/wallet/convertViewModel';
import type { CheckoutDeliveryQuote } from '@/lib/data/fixtures-checkout';

const round = (n: number) => Math.round(n * 100) / 100;
const NO_BAG_ENTRIES: { listingId: string }[] = [];

export function useCheckoutWorkflow() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const itemId = params.get('item');
  const resumeOrderId = params.get('order');

  const bag = useStore((s) => s.bag);
  const removeFromBag = useStore((s) => s.removeFromBag);
  const { user, isGuest, sessionLoading } = useSession();

  // Guest wall — orders are account-bound, so guests route to auth before
  // the payment step like /profile and the conversation panel do. The
  // checkout URL rides ?next= so sign-in lands back on the same basket.
  useEffect(() => {
    if (sessionLoading || !isGuest) return;
    const qs = params.toString();
    router.replace(withReturnTo('/auth', qs ? `/checkout?${qs}` : '/checkout'));
  }, [isGuest, sessionLoading, params, router]);

  const {
    addresses,
    defaultAddress,
    paymentMethods,
    isLoading: instrumentsLoading,
    addressesError,
    paymentMethodsError,
    refetchInstruments,
    addAddress: addInstrumentAddress,
    addPaymentMethod,
  } = useCheckoutInstruments();

  const { data: wallet } = useWalletData();
  const izeSettled = wallet?.ize ? Math.max(0, wallet.ize.settled - wallet.ize.reserved) : 0;

  const {
    data: boundOrder,
    isLoading: orderLoading,
    isError: orderLoadFailed,
    refetch: refetchBoundOrder,
  } = useQuery({
    queryKey: ['order', resumeOrderId],
    queryFn: ({ signal }) => commerceService.fetchOrderById(resumeOrderId!, signal),
    enabled: DATA_MODE === 'live' && !!resumeOrderId,
  });

  const { data: single, isLoading: itemLoading } = useListing(
    itemId ?? boundOrder?.listingId ?? '',
  );

  // O3: a bound order that already carries verification has a produced (or
  // in-flight) record — fetch it so the section can say WHICH path applies
  // (remote_check verify-then-dispatch vs pre_verified) instead of guessing.
  const boundVerificationQuery = useOrderVerification(boundOrder?.id ?? '', {
    expected: boundOrder?.verificationRequested === true,
  });
  const boundVerification =
    DATA_MODE === 'live' ? (boundVerificationQuery.data ?? null) : null;

  const sellerTrustQuery = useSellerTrustSummary(single?.sellerId);
  const sellerTrust = sellerTrustQuery.data;
  const sellerTrustPending = DATA_MODE === 'live' && !!itemId && sellerTrustQuery.isLoading;

  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  const bagResolved = useBagListings(
    itemId || resumeOrderId ? NO_BAG_ENTRIES : bag,
  );

  const items = useMemo<Listing[]>(() => {
    if (resumeOrderId) {
      return single ? [single] : [];
    }
    if (itemId) {
      return single && listingCapabilities(single, user?.id, sellerTrust).canBuy ? [single] : [];
    }
    return bagResolved.items;
  }, [resumeOrderId, itemId, single, bagResolved.items, user?.id, sellerTrust]);

  const groups = useMemo(() => sellerGroups(items), [items]);

  // W26-B: the live bundle ledger — each seller's pct comes from
  // GET /sellers/:id (server-authoritative); liveBundlePlan projects the
  // exact integer-pence math POST /orders runs, so the displayed saving
  // is the number the order write will charge. A seller with no pct
  // emits no line at all.
  const itemSellerIds = useMemo(
    () => items.map((l) => l.sellerId),
    [items],
  );
  const {
    pctBySeller: bundlePcts,
    minItemsBySeller: bundleMinItems,
    // W30-A: the seller-level combined-postage opt-ins — the ledger's
    // "Combined postage" lines only exist off this server-published map.
    combinedBySeller,
  } = useSellerBundlePcts(itemSellerIds);
  const liveBundle = useMemo(
    () =>
      DATA_MODE === 'live'
        ? // Each seller's published min-item threshold gates its line —
          // the projection never claims a saving below the seller's own
          // tier (the server stays the authority at order-write).
          liveBundlePlan(items, bundlePcts, bundleMinItems)
        : null,
    [items, bundlePcts, bundleMinItems],
  );

  const [addressId, setAddressId] = useState<string | null>(null);
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<DeliverySelection>({});
  const [verificationRequested, setVerificationRequested] = useState(false);
  const [useOneze, setUseOneze] = useState(false);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [addAddressOpen, setAddAddressOpen] = useState(false);
  const [addCardOpen, setAddCardOpen] = useState(false);
  const [addressSaveError, setAddressSaveError] = useState<string | null>(null);
  // Delivery-selection lock (native isSelectingDelivery): true while the
  // delivery option sheet is open — every pay entry point observes it so
  // a pay tap can't bind a quote the buyer is mid-way through changing.
  const [isSelectingDelivery, setIsSelectingDelivery] = useState(false);

  const selectedAddress = useMemo(
    () => addresses.find((a) => a.id === addressId) ?? null,
    [addresses, addressId],
  );
  const liveAddressNumericId =
    DATA_MODE === 'live' && selectedAddress ? Number(selectedAddress.id) : Number.NaN;

  const {
    setQuoteRefreshKey,
    liveQuotes,
    quotePolicies,
    parcels,
    effectiveDelivery,
    liveQuotesReady,
  } = useCheckoutDeliveryState({
    items,
    groups,
    user,
    selectedAddress,
    liveAddressNumericId,
    boundOrder,
    delivery,
    combinedPostage: combinedBySeller,
  });

  const instrumentsReady = DATA_MODE === 'live' ? !instrumentsLoading : hydrated;
  useCheckoutAutoSeeding({
    instrumentsReady,
    addresses,
    defaultAddress,
    paymentMethods,
    boundOrder,
    setAddressId,
    setPaymentId,
    setDelivery,
    setVerificationRequested,
  });

  const loading = itemId
    ? itemLoading || sellerTrustPending || instrumentsLoading
    : resumeOrderId
      ? orderLoading || itemLoading || instrumentsLoading
      : !hydrated || bagResolved.isLoading || instrumentsLoading;

  const totals = useMemo(() => {
    const t = checkoutTotalsWithDelivery(items, effectiveDelivery, {
      allowDefault: DATA_MODE !== 'live',
      // W27-D + W30-A: live postage is billed per item (one order per
      // listing, each binding its own quote) — seller-covered items
      // bill £0 and a combined-postage group bills its max single-item
      // quote, exactly as lib/orderPricing.ts prices the order write.
      liveQuotes: DATA_MODE === 'live' ? liveQuotes : undefined,
      combinedPostage: combinedBySeller,
    });
    if (boundOrder) {
      // The bound order's subtotal is NET of any bundle discount — the
      // items line shows the gross list price so the discount stays a
      // visible deduction, not a quietly lower subtotal.
      const itemsSum =
        boundOrder.listSubtotalGbp ??
        (typeof boundOrder.subtotalGbp === 'number'
          ? round(boundOrder.subtotalGbp + (boundOrder.bundleDiscountGbp ?? 0))
          : t.items);
      const protectionFee = boundOrder.buyerProtectionFeeGbp ?? t.protectionFee;
      return {
        ...t,
        items: itemsSum,
        protectionFee,
        total: round(itemsSum + protectionFee + t.shippingFee),
      };
    }
    // Live + real seller pct: the protection fee prices on the discounted
    // subtotal (server parity — lib/orderPricing.ts).
    if (DATA_MODE === 'live' && liveBundle && liveBundle.discountGbp > 0) {
      return {
        ...t,
        protectionFee: liveBundle.protectionFeeGbp,
        total: round(t.items + liveBundle.protectionFeeGbp + t.shippingFee),
      };
    }
    return t;
  }, [items, effectiveDelivery, boundOrder, liveBundle, liveQuotes, combinedBySeller]);

  // The discount the server will price — a bound order carries its own
  // persisted amount; a live multi-item checkout projects the seller's
  // published pct; fixture keeps the demo BUNDLE_RULE. Never a client
  // guess.
  const bundleDiscount = useMemo(() => {
    if (boundOrder) return boundOrder.bundleDiscountGbp ?? 0;
    if (DATA_MODE === 'live') return liveBundle?.discountGbp ?? 0;
    return bundleDiscountFor(items);
  }, [boundOrder, items, liveBundle]);

  // Seller coupon (migrations 428/429) — validated through the server's
  // redeem endpoint (its message IS the copy); the applied code rides the
  // FIRST order create, where the server re-validates and counts the use.
  // The displayed deduction is redeem's own answer over the items value —
  // a projection; the charged total is the order's.
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountPct: number;
    discountGbp: number;
  } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);

  const applyCoupon = useCallback(
    async (code: string): Promise<{ ok: boolean; error?: string }> => {
      if (couponBusy) return { ok: false, error: 'One moment…' };
      setCouponBusy(true);
      try {
        const redemption = await sellerHubService.redeemCoupon(code, totals.items);
        setAppliedCoupon({
          code: redemption.code,
          discountPct: redemption.discountPct,
          discountGbp: redemption.discountGbp,
        });
        return { ok: true };
      } catch (error) {
        return { ok: false, error: parseApiError(error).message };
      } finally {
        setCouponBusy(false);
      }
    },
    [couponBusy, totals.items],
  );

  const removeCoupon = useCallback(() => setAppliedCoupon(null), []);

  const couponDiscount =
    DATA_MODE === 'live' && appliedCoupon ? appliedCoupon.discountGbp : 0;
  const payableTotal = round(totals.total - bundleDiscount - couponDiscount);

  // O3: auto-inclusion is a SERVER verdict, never re-derived on the client.
  // Live sources, in order: the verification rule block the backend
  // publishes on checkout payloads (order-bound confirmations), the
  // persisted orders.verification_requested flag on a bound order (proof
  // the check is already on this order), and the produced record's path.
  // A fresh checkout has no server verdict before POST /orders, so the
  // toggle stays an honest opt-in and never claims "Included" off the
  // fixture threshold. Fixture mode keeps the local threshold because
  // there is no server.
  const serverVerification =
    DATA_MODE === 'live' ? (boundOrder?.verification ?? null) : null;
  const autoVerified =
    DATA_MODE === 'live'
      ? serverVerification?.autoIncluded === true ||
        boundOrder?.verificationRequested === true
      : items.some((l) => l.price >= AUTHENTICATION_THRESHOLD_GBP);
  const verification = verificationRequested || autoVerified;
  // The published floor only renders when the server reported it — a bound
  // order without the block gets threshold-free copy instead.
  const verificationThresholdGbp =
    DATA_MODE === 'live'
      ? serverVerification?.thresholdGbp
      : AUTHENTICATION_THRESHOLD_GBP;
  const verificationPath =
    DATA_MODE === 'live'
      ? (boundVerification?.path ?? serverVerification?.path ?? null)
      : null;

  const onezeRequired = round(payableTotal / GBP_PER_USD);
  const walletOption =
    wallet?.ize && wallet.ize.settled > 0
      ? {
          available: wallet.ize.settled,
          needed: onezeRequired,
          selected: useOneze,
          onSelect: () => setUseOneze(true),
        }
      : undefined;

  const hasWalletTender = !!walletOption;
  useEffect(() => {
    if (DATA_MODE === 'live' && hasWalletTender) setUseOneze(true);
  }, [hasWalletTender]);

  // Immutable seller-policy evidence bound to each parcel's selected
  // quote (source 'quote'), falling back to the resumed order's snapshot
  // (source 'order') — one block per distinct snapshot, matching the
  // native resolveCheckoutSellerPolicyReview chain per artifact.
  const sellerPolicyReviews = useMemo<SellerPolicyReviewVm[]>(() => {
    const seen = new Set<string>();
    const out: SellerPolicyReviewVm[] = [];
    for (const parcel of parcels) {
      const selectedQuoteId =
        parcel.selected && parcel.selected.quoteId.trim().length > 0
          ? parcel.selected.quoteId
          : null;
      const review = resolveCheckoutSellerPolicyReview(
        selectedQuoteId,
        quotePolicies,
        boundOrder,
      );
      if (!review.snapshot) continue;
      const dedupeKey = `${review.snapshot.storefrontId}:${review.snapshot.revision}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push({
        key:
          review.source === 'quote'
            ? (selectedQuoteId ?? 'quote')
            : (boundOrder?.id ?? 'order'),
        snapshot: review.snapshot,
        reviewing: review.source === 'quote',
      });
    }
    return out;
  }, [parcels, quotePolicies, boundOrder]);

  const selectedPayment = paymentMethods.find((p) => p.id === paymentId) ?? null;
  const steps = computeCheckoutSteps({
    hasAddress: !!addressId,
    parcelsHaveDelivery: parcels.every((p) => p.sellerCovered || !!p.selected),
    selectedPayment,
    useOnezeWallet: useOneze,
    onezeSettled: izeSettled,
    onezeRequired,
  });

  const debitOnezePocket = (amount: number) => {
    qc.setQueryData<WalletData>(walletKeys.all(user?.id), (w) =>
      w?.ize ? { ...w, ize: { ...w.ize, settled: round2(w.ize.settled - amount) } } : w,
    );
  };

  const canPay =
    items.length > 0 &&
    !!addressId &&
    liveQuotesReady &&
    !isSelectingDelivery &&
    (useOneze ? izeSettled >= onezeRequired : DATA_MODE !== 'live' && !!paymentId);

  const {
    payStage,
    orderId,
    payError,
    payOutcome,
    checkOrderStatus,
    dismissPayOutcome,
    handlePay: executePay,
  } = useCheckoutPaymentExecution({
    canPay,
    payableTotal,
    reviewedTotals: reviewedOrderTotals(
      items,
      liveQuotes,
      new Map(parcels.map((parcel) => [parcel.sellerId, parcel.selected?.carrierId])),
      liveBundle?.netPriceByListingId,
      combinedBySeller,
      DATA_MODE !== 'live',
    ),
    items,
    parcels,
    liveQuotes,
    combinedPostage: combinedBySeller,
    selectedAddress,
    liveAddressNumericId,
    paymentId,
    useOneze,
    onezeRequired,
    verification,
    couponCode: DATA_MODE === 'live' ? appliedCoupon?.code ?? null : null,
    boundOrder,
    user,
    itemId,
    removeFromBag,
    qc,
    router,
    debitOnezePocket,
  });

  const paying = payStage !== null;

  // The delivery-selection lock guards every pay entry point (native
  // handlePay/handlePlatformPay) — canPay disables the CTAs, this guard
  // stops the retry/keyboard paths from firing mid-selection too.
  const handlePay = useCallback(() => {
    if (isSelectingDelivery) return;
    void executePay();
  }, [isSelectingDelivery, executePay]);

  const partialDataPrompt = buildPartialDataPrompt({
    isLoading: loading,
    addressLoaded: addresses.length > 0,
    paymentLoaded: paymentMethods.length > 0 || !!walletOption,
    onAddAddress: () => setAddAddressOpen(true),
    onAddPayment: () => setAddCardOpen(true),
  });

  const dispatchDays = items.reduce(
    (max, l) =>
      Math.max(
        max,
        typeof l.dispatchSlaDays === 'number' && l.dispatchSlaDays > 0
          ? Math.round(l.dispatchSlaDays)
          : DISPATCH_SLA_DAYS,
      ),
    DISPATCH_SLA_DAYS,
  );

  const handleSelectDelivery = (sellerId: string, quote: CheckoutDeliveryQuote) => {
    setDelivery((prev) => ({ ...prev, [sellerId]: quote }));
  };

  const handleSelectPayment = (id: string | null) => {
    setPaymentId(id);
    setUseOneze(false);
  };

  const handleRetryQuotes = () => {
    setQuoteRefreshKey((k) => k + 1);
  };

  const handleSaveAddress = (a: Omit<Address, 'id' | 'isDefault'>, makeDefault?: boolean) => {
    setAddressSaveError(null);
    void addInstrumentAddress(a, makeDefault ?? false)
      .then((saved) => setAddressId(saved.id))
      .catch(() =>
        setAddressSaveError(
          'Address couldn’t be saved — check your connection and try again.',
        ),
      );
  };

  const handleSaveCard = (p: Omit<PaymentMethod, 'id' | 'isDefault'>) => {
    if (DATA_MODE === 'live') return;
    const saved = addPaymentMethod(p);
    setPaymentId(saved.id);
    setUseOneze(false);
  };

  return {
    router,
    itemId,
    resumeOrderId,
    items,
    loading,
    orderLoadFailed,
    boundOrder,
    orderId,
    refetchBoundOrder,
    steps,
    partialDataPrompt,
    addresses,
    addressId,
    setAddressId,
    selectedAddress,
    addressesError,
    refetchInstruments,
    addressSaveError,
    parcels,
    handleSelectDelivery,
    handleRetryQuotes,
    sellerPolicyReviews,
    isSelectingDelivery,
    onDeliveryOpenChange: setIsSelectingDelivery,
    paymentMethods,
    paymentId,
    useOneze,
    handleSelectPayment,
    walletOption,
    paymentMethodsError,
    verificationRequested,
    setVerificationRequested,
    autoVerified,
    verificationThresholdGbp,
    verificationPath,
    totals,
    bundleDiscount,
    // Coupon (migrations 428/429) — live-mode state the OrderSummary rail
    // renders and the pay path carries on the first order.
    appliedCoupon: DATA_MODE === 'live' ? appliedCoupon : null,
    couponDiscount,
    couponBusy,
    applyCoupon,
    removeCoupon,
    bundleBySeller: liveBundle?.bySeller ?? null,
    // W30-A: the server-published combined-postage opt-ins — OrderSummary
    // and BreakdownSheet render "Combined postage" only off this map.
    combinedBySeller,
    effectiveDelivery,
    liveQuotes,
    verification,
    canPay: canPay && payOutcome !== 'review',
    paying,
    payStage,
    onezeRequired,
    payableTotal,
    payError,
    payOutcome,
    checkOrderStatus,
    dismissPayOutcome,
    dispatchDays,
    handlePay,
    breakdownOpen,
    setBreakdownOpen,
    addAddressOpen,
    setAddAddressOpen,
    addCardOpen,
    setAddCardOpen,
    handleSaveAddress,
    handleSaveCard,
  };
}
