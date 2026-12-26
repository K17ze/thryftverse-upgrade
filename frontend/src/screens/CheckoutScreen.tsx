import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { CheckoutSellerPolicies } from '../components/checkout/CheckoutSellerPolicies';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
  Platform,
  AccessibilityInfo,
  findNodeHandle,
  Keyboard,
} from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { useA11yAudit } from '../hooks/useA11yAudit';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../theme/ThemeContext';
import { EmptyState } from '../components/EmptyState';
import { RootStackParamList } from '../navigation/types';
import { openProfile } from '../navigation/openProfile';
import { useStore } from '../store/useStore';
import { createDmConversationOnApi } from '../services/chatApi';
import { useNotifications } from '../hooks/useNotifications';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useConnectivity } from '../hooks/useConnectivity';
import { useWindowGutter } from '../hooks/useBreakpoint';
import { isPaymentMethodAllowed } from '../utils/capabilityPolicy';
import { calculatePlatformChargeGbp } from '../utils/currencyAuthoringFlows';
import { useBackendData } from '../context/BackendDataContext';
import { PaymentStateBanner } from '../components/checkout/PaymentStateBanner';
import { CheckoutProgressOverlay } from '../components/checkout/CheckoutProgressOverlay';
import { CheckoutSkeleton } from '../components/checkout/CheckoutSkeleton';
import { CheckoutHeader } from '../components/checkout/CheckoutHeader';
import { CheckoutGuardScaffold } from '../components/checkout/CheckoutGuardScaffold';
import { CheckoutGuardState } from '../components/checkout/CheckoutGuardState';
import { CheckoutPartialDataBanner } from '../components/checkout/CheckoutPartialDataBanner';
import { CheckoutSelectionSection } from '../components/checkout/CheckoutSelectionSection';
import { CheckoutBalanceSection } from '../components/checkout/CheckoutBalanceSection';
import {
  CheckoutCouponSection,
  type AppliedCoupon,
} from '../components/checkout/CheckoutCouponSection';
import { CheckoutDeliveryNoteSection } from '../components/checkout/CheckoutDeliveryNoteSection';
import { redeemCoupon } from '../services/commerceApi';
import { CheckoutVerificationSection } from '../components/checkout/CheckoutVerificationSection';
import { CheckoutOrderError } from '../components/checkout/CheckoutOrderError';
import { CheckoutCapabilityError } from '../components/checkout/CheckoutCapabilityError';
import { CheckoutReservationNotice } from '../components/checkout/CheckoutReservationNotice';
import { CheckoutFooter } from '../components/checkout/CheckoutFooter';
import { computeIncludedVatGbp } from '../components/checkout/vatDisclosure';
import { CheckoutSheets } from '../components/checkout/CheckoutSheets';
import { isPlatformPaySupported } from '@stripe/stripe-react-native';
import { isStripeMobileReady, subscribeStripeMobileReady } from '../platform/payments/stripeMobile';
import {
  buildShippingQuoteDestinationKey, checkoutStageLabel, isSelectableShippingQuote,
  resolveCheckoutPostageFee, resolveCheckoutSubtotalGbp,
  resolveReviewDeliveryPresentation,
  resolveSelectedShippingQuoteForDestination, sellerCoveredPostageLabel,
} from '../utils/checkoutFlow';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { CommerceDetailOfflineBanner } from '../components/commerce/detail';
import { haptics } from '../utils/haptics';
import { getListingCoverUri } from '../utils/media';
import { Space, FontFamily } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { useCheckoutData } from '../hooks/checkout/useCheckoutData';
import { toIze, groupedNumber } from '../utils/currency';
import { useCheckoutHydration } from '../hooks/checkout/useCheckoutHydration';
import { useCheckoutPaymentFlow } from '../hooks/checkout/useCheckoutPaymentFlow';
import { useCheckoutSelectionActions } from '../hooks/checkout/useCheckoutSelectionActions';
import { useSellerTrust } from '../platform/product/useListingQueries';
import { formatShortDate } from '../utils/dateFormat';
import {
  resolveCheckoutSellerPolicyReview,
  resolveCheckoutReturnPolicy,
  resolveCheckoutReturnsTrustLabel,
  resolveCheckoutReturnsDisclosure,
  resolveCheckoutProtectionTrust,
  isCheckoutCardBackedTender,
  buildPartialDataPrompts,
  resolveCheckoutCommitState,
  resolveCheckoutBundleLedger,
  computeCheckoutRowErrors,
  computeCheckoutStepCompletion,
  getCheckoutAddressSubtitle,
  getCheckoutPayLabel,
} from '../components/checkout/checkoutViewModels';
import { useScreenCaptureProtection } from '../platform/screenCapture';

type RouteT = RouteProp<RootStackParamList, 'Checkout'>;
type NavT = NativeStackNavigationProp<RootStackParamList>;

// POST /orders rejects walletDebitGbp > 0 (WALLET_SPLIT_TENDER_UNSUPPORTED)
// — keep the balance-at-checkout section off until the order contract
// supports split tender. Full-order 1ZE payment stays available via the
// payment-method option.
const CHECKOUT_SPLIT_TENDER_ENABLED = false;

export default function CheckoutScreen() {
  const a11yRef = useRef<React.ComponentRef<typeof SafeAreaView>>(null);
  useA11yAudit(a11yRef, 'CheckoutScreen');
  useScreenCaptureProtection();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const { itemId, orderId, reservationId, quantity, bundleListingIds } = route.params ?? {};
  const { colors, isDark } = useAppTheme();
  const { t: checkoutT } = useAppTranslation('commerce');
  const reducedMotionEnabled = useReducedMotion();
  // Window-size content gutter (eBay EBAY-003): every checkout region
  // self-pads at the 16pt keyline (Space.md), so the wrapper adds only the
  // delta to the resolved window gutter — header, form and pay footer all
  // land on the widened rail while compact stays byte-identical.
  const windowGutter = useWindowGutter();
  const gutterDelta = Math.max(0, windowGutter - Space.md);
  const { isOffline } = useConnectivity();
  const { listings } = useBackendData();

  // Theme-aware color overrides for the static styles. The static
  // StyleSheet contains only non-color properties; colors are applied
  // via this themed proxy so the screen is fully dark-mode compatible.
  const t = useMemo(() => ({
    container: { backgroundColor: colors.background },
    termsText: { color: colors.textMuted },
  }), [colors]);
  const currentUser = useStore((state) => state.currentUser);
  const savedAddress = useStore((state) => state.savedAddress);
  const saveAddress = useStore((state) => state.saveAddress);
  const clearSavedAddress = useStore((state) => state.clearSavedAddress);
  const savedPaymentMethod = useStore((state) => state.savedPaymentMethod);
  const savePaymentMethod = useStore((state) => state.savePaymentMethod);
  const clearSavedPaymentMethod = useStore((state) => state.clearSavedPaymentMethod);
  const upsertConversation = useStore((state) => state.upsertConversation);

  // Measured footer height drives the scroll padding so large-text checkout
  // (200% dynamic type — S21-01) never hides content behind the sticky
  // summary/pay column. 0 = not yet measured; falls back to the legacy inset.
  const [footerHeight, setFooterHeight] = useState(0);
  // iOS does not resize the root window when the keyboard opens, so an
  // absolutely positioned dock can be covered. Lift it by the overlap.
  // Android uses adjustResize — no inset (avoid double-shifting the CTA).
  const [keyboardInset, setKeyboardInset] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const show = Keyboard.addListener('keyboardWillShow', (e) => {
      setKeyboardInset(e.endCoordinates.height);
    });
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardInset(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const [addCardSheetVisible, setAddCardSheetVisible] = useState(false);
  const [paymentSelectorVisible, setPaymentSelectorVisible] = useState(false);
  const [deliverySelectorVisible, setDeliverySelectorVisible] = useState(false);
  const [breakdownSheetVisible, setBreakdownSheetVisible] = useState(false);
  // Item verification add-on — a request flag on the order (no fee; the
  // backend exposes no verification price). For order-bound checkout the
  // stored order flag is the source of truth (hydrated below).
  const [verificationRequested, setVerificationRequested] = useState(false);
  // A resumed order restores its server-bound destination on first entry.
  // Once the buyer explicitly opens address editing, subsequent focus
  // hydration follows the newly selected saved address instead.
  const [preferSavedAddressForOrder, setPreferSavedAddressForOrder] = useState(false);
  const addressBeforeEditRef = useRef<{ id: number | null; postcode: string } | null>(null);
  useEffect(() => {
    addressBeforeEditRef.current = null;
    setPreferSavedAddressForOrder(false);
  }, [orderId]);
  useFocusEffect(useCallback(() => {
    const before = addressBeforeEditRef.current;
    if (!before) return;
    addressBeforeEditRef.current = null;
    const after = {
      id: savedAddress?.id ?? null,
      postcode: savedAddress?.postalCode?.replace(/\s+/g, '').toUpperCase() ?? '',
    };
    if (before.id !== after.id || before.postcode !== after.postcode) {
      setPreferSavedAddressForOrder(true);
    }
  }, [savedAddress?.id, savedAddress?.postalCode]));
  const { showError } = useNotifications();
  const { formatFromFiat, fxRates } = useFormattedPrice();

  const item = listings.find((l) => l.id === itemId);

  const {
    isHydrating,
    isRefreshing,
    boundOrder,
    applyServerOrder,
    boundOrderLoadFailed,
    boundOrderNotPayable,
    backendAddresses,
    backendPaymentMethods,
    setBackendPaymentMethods,
    addressError,
    paymentError,
    setPaymentError,
    shippingError,
    capabilityError,
    checkoutCapabilities,
    postageOption,
    setPostageOption,
    shippingQuotes,
    shippingQuoteDestinationKey,
    reviewTree,
    reviewTreeQuoteId,
    hydrateCheckout,
    handleRefreshCheckout,
  } = useCheckoutHydration({
    itemId,
    orderId,
    item,
    quantity,
    bundleListingIds,
    userId: currentUser?.id,
    savedAddressId: savedAddress?.id,
    savedAddressPostcode: savedAddress?.postalCode,
    preferSavedAddressForOrder,
    savedPaymentMethodId: savedPaymentMethod?.id,
    saveAddress,
    clearSavedAddress,
    savePaymentMethod,
    clearSavedPaymentMethod,
  });

  const selectedQuoteDestinationKey = buildShippingQuoteDestinationKey({
    buyerId: currentUser?.id,
    listingId: boundOrder?.listingId ?? item?.id ?? itemId,
    addressId: savedAddress?.id,
    postcode: savedAddress?.postalCode,
    declaredValueGbp: resolveCheckoutSubtotalGbp({
      boundOrderSubtotalGbp: boundOrder?.subtotalGbp,
      unitPriceGbp: item?.price,
      quantity,
      isBundle: (bundleListingIds?.length ?? 0) > 1 || (boundOrder?.bundleListingIds?.length ?? 0) > 1,
    }),
  });
  const currentDestinationQuotes = selectedQuoteDestinationKey != null
    && shippingQuoteDestinationKey === selectedQuoteDestinationKey
    ? shippingQuotes
    : [];

  const sellerPolicyReview = resolveCheckoutSellerPolicyReview(postageOption.quoteId, currentDestinationQuotes, boundOrder);

  // Returns disclosure for the trust cluster and the cost-breakdown sheet —
  // sourced from the order's frozen quote_snapshot (order-bound) or the
  // selected shipping quote's policy (listing-bound), never a universal
  // claim. Bundles carry per-item policies that can differ across the group,
  // so both disclosures stay off there and the seller-policy section carries
  // the per-storefront detail.
  const checkoutReturnPolicy = resolveCheckoutReturnPolicy(postageOption.quoteId, currentDestinationQuotes, boundOrder);
  const checkoutReturnsIsBundle =
    (bundleListingIds?.length ?? 0) > 1 ||
    (boundOrder?.bundleListingIds?.length ?? 0) > 1;
  const returnsTrustLabel = resolveCheckoutReturnsTrustLabel(checkoutReturnPolicy.policy, {
    isBundle: checkoutReturnsIsBundle,
  });
  const returnsPolicyDisclosure = resolveCheckoutReturnsDisclosure(checkoutReturnPolicy.policy, {
    isBundle: checkoutReturnsIsBundle,
  });

  // Wallet balance for balance-at-checkout toggle.
  // useOnezePayment — when true, the buyer pays the full order total
  // directly from their 1ZE wallet via the oneze_internal gateway.
  const {
    walletBalance,
    onezeBalance,
    useBalance,
    setUseBalance,
    useOnezePayment,
    setUseOnezePayment,
    balanceLoading,
    balanceError,
    reloadBalance,
  } = useCheckoutData({
    currentUserId: currentUser?.id,
    item,
    postagePriceGbp: postageOption.buyerPostageGbp ?? postageOption.priceFromGbp,
  });

  // Inline validation — set when the user taps Pay but fields are missing.
  // Errors clear automatically as fields become valid (computed from state).
  const [hasAttemptedPay, setHasAttemptedPay] = useState(false);

  // 1ZE requirement estimate — the same GBPâ†’1ZE conversion the wallet
  // debit applies (at-par via the FX bridge). The server-provided
  // `onezeRequiredIze` overrides this once an intent response carries it.
  const estimatedSubtotalGbp = resolveCheckoutSubtotalGbp({
    boundOrderSubtotalGbp: boundOrder?.subtotalGbp,
    unitPriceGbp: item?.price,
    quantity,
    isBundle: (bundleListingIds?.length ?? 0) > 1 || (boundOrder?.bundleListingIds?.length ?? 0) > 1,
  }) ?? 0;
  const estimatedGrossGbp = estimatedSubtotalGbp
    + (boundOrder?.platformChargeGbp ?? calculatePlatformChargeGbp(estimatedSubtotalGbp))
    + (boundOrder?.postageFeeGbp ?? postageOption.buyerPostageGbp ?? postageOption.priceFromGbp);
  const onezeRequiredEstimate = useMemo(
    () => toIze(estimatedGrossGbp, 'GBP', fxRates),
    [estimatedGrossGbp, fxRates]
  );

  // Seller coupon (migrations 428/429) — validated through the server's
  // redeem endpoint (its message IS the copy); the applied code rides the
  // created order, where the server re-validates and counts the use inside
  // the create transaction. Part of the order signature: applying or
  // swapping the code re-keys the order rather than mutating it.
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const applyCoupon = useCallback(
    async (code: string): Promise<{ ok: boolean; error?: string }> => {
      if (couponBusy) return { ok: false };
      setCouponBusy(true);
      try {
        const redemption = await redeemCoupon(code, estimatedSubtotalGbp);
        setAppliedCoupon({
          code: redemption.code,
          discountPct: redemption.discountPct,
          discountGbp: redemption.discountGbp,
        });
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : undefined };
      } finally {
        setCouponBusy(false);
      }
    },
    [couponBusy, estimatedSubtotalGbp]
  );
  const removeCoupon = useCallback(() => setAppliedCoupon(null), []);
  // Delivery note (migration 431) — the buyer's optional instruction to the
  // seller. Written before the order exists; it rides the created order and
  // is part of its signature (changing it re-keys a stale order, never
  // mutates a placed one). Hidden once an order is bound — like the coupon.
  const [deliveryNote, setDeliveryNote] = useState('');

  const {
    stage,
    isSubmitting,
    isInteractionLocked,
    checkoutEligible,
    isCheckingPaymentStatus,
    orderError,
    orderErrorCorrelationId,
    boundOrderIssue,
    paymentIssue,
    onezeRequiredIze,
    checkoutExpiresAt,
    reservationStatus,
    reservationExpired,
    handlePay: payForCheckout,
    platformPayEligible,
    handlePlatformPay: payWithPlatformWallet,
    cancelStaleOrder,
    handleCheckPaymentStatus,
    createdOrderIdRef,
    discardPendingPayment,
  } = useCheckoutPaymentFlow({
    itemId: itemId ?? '',
    item,
    quantity,
    bundleListingIds,
    boundOrderId: orderId,
    boundReservationId: reservationId,
    boundOrder,
    userId: currentUser?.id,
    isHydrating,
    savedAddressId: savedAddress?.id,
    savedPaymentMethod,
    checkoutCapabilities,
    postageOption,
    verificationRequested,
    couponCode: appliedCoupon?.code ?? null,
    couponDiscountGbp: appliedCoupon?.discountGbp ?? 0,
    deliveryNote,
    useBalance,
    walletBalance,
    useOnezePayment,
    onezeBalance,
    onezeRequiredEstimateIze: onezeRequiredEstimate,
    setHasAttemptedPay,
    applyServerOrder,
    refreshShippingQuotes: hydrateCheckout,
    forceBoundOrderRebind: preferSavedAddressForOrder,
    checkoutDestinationKey: selectedQuoteDestinationKey,
  });

  // Order-bound checkout: hydrate the stored verification flag once the
  // bound order arrives. Local toggles win afterwards — boundOrder only
  // changes on refetch.
  const boundOrderVerification = boundOrder?.verificationRequested;
  useEffect(() => {
    if (boundOrderVerification != null) {
      setVerificationRequested(boundOrderVerification);
    }
  }, [boundOrderVerification]);

  // --- Item verification add-on toggle ---
  // Same selection-change contract as address/payment/delivery: clear
  // inline validation and cancel a stale in-flight order before the flag
  // is committed (the flag is part of the order signature).
  const handleVerificationToggle = useCallback(async () => {
    if (isInteractionLocked) return;
    haptics.tap();
    setHasAttemptedPay(false);
    if (createdOrderIdRef.current) {
      const cancelled = await cancelStaleOrder();
      if (!cancelled) return;
    }
    setVerificationRequested((v) => !v);
  }, [isInteractionLocked, createdOrderIdRef, cancelStaleOrder]);

  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
    variant: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', confirmLabel: checkoutT('common:buttons.confirm'), cancelLabel: checkoutT('common:buttons.cancel'), onConfirm: () => {}, variant: 'default' });

  const selectedDeliveryQuote = resolveSelectedShippingQuoteForDestination(
    currentDestinationQuotes, postageOption.quoteId, shippingQuoteDestinationKey, selectedQuoteDestinationKey,
  );
  const hasCurrentDelivery = !isHydrating && !!selectedDeliveryQuote;
  // D2 v1 — the server-composed review-section tree applies only while the
  // buyer's selected quote IS the quote the tree was composed from. A tree
  // describing a different carrier (or a quote without a persisted id) must
  // never override the row's own facts — fail closed to today's render.
  const reviewTreeForSection = reviewTree != null
    && selectedDeliveryQuote?.quoteId != null
    && selectedDeliveryQuote.quoteId === reviewTreeQuoteId
    ? reviewTree
    : undefined;
  const quoteExpiry = selectedDeliveryQuote?.expiresAt;
  const [, setQuoteClock] = useState(Date.now);
  useEffect(() => {
    const remaining = quoteExpiry ? Date.parse(quoteExpiry) - Date.now() : 0;
    if (!Number.isFinite(remaining) || remaining <= 0) return;
    const timeout = setTimeout(() => setQuoteClock(Date.now()), remaining + 25);
    return () => clearTimeout(timeout);
  }, [quoteExpiry]);
  const availableDeliveryCount = currentDestinationQuotes.filter((quote) => isSelectableShippingQuote(quote)).length;
  const canChangePostage = Boolean(!isOffline && savedAddress?.id && (!hasCurrentDelivery || availableDeliveryCount > 1));
  const allowCardPayments = isPaymentMethodAllowed(checkoutCapabilities, 'card');
  const handleAddressEditStart = useCallback(() => {
    addressBeforeEditRef.current = {
      id: savedAddress?.id ?? null,
      postcode: savedAddress?.postalCode?.replace(/\s+/g, '').toUpperCase() ?? '',
    };
  }, [savedAddress?.id, savedAddress?.postalCode]);

  // Selection-change actions: each clears inline validation, cancels any
  // stale in-flight order, then navigates or opens a sheet.
  const {
    isSelectingPayment,
    isSelectingDelivery,
    handleAddressPress,
    handleSelectPaymentMethod,
    handleAddCardSuccess,
    handlePaymentPress,
    handleDeliveryPress,
    handleSelectDeliveryOption,
  } = useCheckoutSelectionActions({
    userId: currentUser?.id,
    checkoutContextKey: JSON.stringify([currentUser?.id, orderId, itemId]),
    savedAddress,
    onAddressEditStart: handleAddressEditStart,
    savedPaymentMethodId: savedPaymentMethod?.id,
    canChangePostage,
    allowCardPayments,
    hasCapabilities: !!checkoutCapabilities,
    paymentMethodsCount: backendPaymentMethods.length,
    createdOrderIdRef,
    cancelStaleOrder,
    savePaymentMethod,
    setBackendPaymentMethods,
    setPaymentError,
    setHasAttemptedPay,
    setPaymentSelectorVisible,
    setAddCardSheetVisible,
    setDeliverySelectorVisible,
    setPostageOption,
    selectedQuoteId: postageOption.quoteId,
    shippingQuotes: currentDestinationQuotes,
    interactionLocked: isInteractionLocked || isHydrating,
  });

  const handleDeliveryReview = useCallback(() => {
    if (!canChangePostage || isInteractionLocked || isHydrating || isSelectingDelivery) return;
    handleDeliveryPress();
    if (availableDeliveryCount === 0) void handleRefreshCheckout();
  }, [canChangePostage, isInteractionLocked, isHydrating, isSelectingDelivery,
    handleDeliveryPress, availableDeliveryCount, handleRefreshCheckout]);

  // Every payment entry point observes the delivery-selection lock, including
  // the inline retry action after a dismissed delivery sheet.
  const handlePay = useCallback(async () => {
    if (isSelectingDelivery || isHydrating) return;
    if (selectedDeliveryQuote && isSelectableShippingQuote(selectedDeliveryQuote)) {
      await payForCheckout();
    } else {
      handleDeliveryReview();
    }
  }, [isSelectingDelivery, isHydrating, selectedDeliveryQuote, payForCheckout, handleDeliveryReview]);
  const handlePlatformPay = useCallback(() => {
    if (!isSelectingDelivery && !isHydrating && selectedDeliveryQuote && isSelectableShippingQuote(selectedDeliveryQuote)) {
      return payWithPlatformWallet();
    }
  }, [isSelectingDelivery, isHydrating, selectedDeliveryQuote, payWithPlatformWallet]);

  // Order-bound checkout (accepted offer / resumed order): the order is the
  // source of truth for price — the listing is paused server-side after a
  // seller accepts, so feed-cached fields only fill presentation gaps the
  // order snapshot lacks (title, media). orderId wins over itemId when both
  // route params are present.
  const orderListing = boundOrder ? listings.find((l) => l.id === boundOrder.listingId) : undefined;
  const displayItem = useMemo(() => {
    if (!orderId) return item;
    if (!boundOrder) return undefined;
    return {
      id: boundOrder.listingId,
      title: boundOrder.listingTitle || orderListing?.title || checkoutT('checkout.orderedItem'),
      images: orderListing?.images ?? (boundOrder.listingImageUrl ? [boundOrder.listingImageUrl] : []),
      price: boundOrder.subtotalGbp,
      sellerId: boundOrder.sellerId,
      seller: boundOrder.seller ?? orderListing?.seller ?? null,
    };
  }, [orderId, item, boundOrder, orderListing, checkoutT]);

  // --- Close handler ---
  const handleClose = useCallback(() => {
    if (isSubmitting || stage === 'unknown_outcome') {
      setConfirmSheet({
        visible: true,
        title: checkoutT('checkout.paymentInProgress'),
        message: checkoutT('checkout.paymentInProgressBody'),
        confirmLabel: checkoutT('checkout.leave'),
        cancelLabel: checkoutT('checkout.stay'),
        onConfirm: () => {
          discardPendingPayment();
          navigation.goBack();
        },
        variant: 'danger',
      });
      return;
    }
    navigation.goBack();
  }, [isSubmitting, stage, navigation, discardPendingPayment, checkoutT]);

  // --- Message seller ---
  const handleMessageSeller = useCallback(async () => {
    if (!displayItem) return;
    const sellerId = displayItem.sellerId || displayItem.seller?.id || '';
    if (!sellerId) return;
    try {
      const conversation = await createDmConversationOnApi({
        recipientUserId: sellerId,
        itemId: displayItem.id,
      });
      upsertConversation(conversation);
      navigation.navigate('Chat', {
        conversationId: conversation.id,
        focusQuery: displayItem.title,
        partnerUserId: sellerId,
        itemId: displayItem.id,
      });
    } catch {
      showError(checkoutT('checkout.messageSellerError'));
    }
  }, [displayItem, navigation, upsertConversation, showError, checkoutT]);

  // --- Self-purchase check ---
  const isSelfPurchase = useMemo(() => {
    if (!displayItem || !currentUser?.id) return false;
    const sellerId = displayItem.sellerId || displayItem.seller?.id;
    return sellerId === currentUser.id;
  }, [displayItem, currentUser?.id]);

  // --- Seller holiday mode ---
  // POST /orders hard-rejects checkout for an effectively-away seller
  // (409 SELLER_AWAY) — the trust query mirrors that state so the buyer
  // is told up front instead of discovering it after pressing Pay.
  // Order-bound checkout (paying for an accepted offer created before
  // the seller went away) is NOT blocked: the order already exists and
  // its dispatch deadline shifts to after the seller's return — the
  // delivery row carries that expectation instead of a hard guard.
  const checkoutSellerId = displayItem?.sellerId || displayItem?.seller?.id || undefined;
  const { data: checkoutSellerTrust } = useSellerTrust(checkoutSellerId);
  const sellerAway = checkoutSellerTrust?.holidayMode === true;
  const sellerBackLabel = sellerAway && checkoutSellerTrust?.holidayModeUntil
    ? formatShortDate(checkoutSellerTrust.holidayModeUntil)
    : null;

  // --- Partial data state (§14) ---
  // Computed before early returns so the useMemo hook order is stable
  // regardless of which guard branch fires (Rules of Hooks).
  const addressLoaded = backendAddresses.length > 0 || !!savedAddress?.id;
  const paymentLoaded = backendPaymentMethods.length > 0 || !!savedPaymentMethod?.id;

  const partialDataPrompts = useMemo(() => buildPartialDataPrompts({
    isHydrating,
    isInteractionLocked,
    shippingError,
    addressLoaded,
    paymentLoaded,
    hasCarrier: !!postageOption.carrierId,
    onRetryHydrate: () => void hydrateCheckout(),
    onAddAddress: () => handleAddressPress(),
    onAddPayment: () => {
      haptics.tap();
      if (!allowCardPayments && checkoutCapabilities) {
        navigation.navigate('Payments');
        return;
      }
      if (backendPaymentMethods.length > 1) {
        setPaymentSelectorVisible(true);
      } else {
        setAddCardSheetVisible(true);
      }
    },
  }), [
    isHydrating,
    isInteractionLocked,
    shippingError,
    addressLoaded,
    paymentLoaded,
    postageOption.carrierId,
    hydrateCheckout,
    handleAddressPress,
    allowCardPayments,
    checkoutCapabilities,
    navigation,
    backendPaymentMethods.length,
  ]);

  // Accessibility: payment/order errors must take screen-reader focus — the
  // error card sits mid-scroll and a screen reader would otherwise miss the
  // failure entirely. Focus moves to the error text (the announcement is the
  // fallback for platforms where focus fails). Sheets announce their own
  // title+message on open — and BottomSheet moves focus to sheet content via
  // useModalFocusManagement — so the modal context switch is explicit
  // (audit P3-15).
  const orderErrorRef = useRef<Text>(null);
  useEffect(() => {
    if (orderError) {
      AccessibilityInfo.announceForAccessibility(orderError);
      const node = findNodeHandle(orderErrorRef.current);
      if (node) {
        AccessibilityInfo.setAccessibilityFocus(node);
      }
    }
  }, [orderError]);

  useEffect(() => {
    if (confirmSheet.visible && confirmSheet.title) {
      AccessibilityInfo.announceForAccessibility(`${confirmSheet.title}. ${confirmSheet.message}`);
    }
  }, [confirmSheet.visible, confirmSheet.title, confirmSheet.message]);

  // Device-level platform-pay support — queried once on mount. Lives above
  // every early return: hooks must run unconditionally.
  const [platformPaySupported, setPlatformPaySupported] = useState(false);
  const stripeReady = React.useSyncExternalStore(subscribeStripeMobileReady, isStripeMobileReady, () => false);
  useEffect(() => {
    if (!stripeReady) return;
    let cancelled = false;
    // Web/SSR-safe: the shim resolves false where the native module is absent.
    void isPlatformPaySupported()
      .then((supported) => {
        if (!cancelled) setPlatformPaySupported(supported === true);
      })
      .catch(() => {
        if (!cancelled) setPlatformPaySupported(false);
      });
    return () => { cancelled = true; };
  }, [stripeReady]);

  // --- Render ---

  // Order-bound guards resolve before any listing-derived state: the order
  // is the source of truth and its listing may be paused (buyer-invisible).
  if (orderId && !currentUser) {
    // Hydration is gated on userId — a signed-out buyer can never load the
    // bound order, so show the sign-in guard instead of an endless skeleton.
    return (
      <CheckoutGuardScaffold onClose={() => navigation.goBack()} closeAccessibilityLabel={checkoutT('checkout.closeCheckout')}>
        <CheckoutGuardState
          icon="lock-closed-outline"
          title={checkoutT('checkout.signInToCheckout')}
          body={checkoutT('checkout.signInBody')}
          ctaLabel={checkoutT('checkout.signIn')}
          onCtaPress={() => navigation.navigate('Login')}
        />
      </CheckoutGuardScaffold>
    );
  }

  if (orderId && (boundOrderNotPayable || boundOrderIssue)) {
    const deadEnd = boundOrderIssue === 'expired'
      ? {
          icon: 'time-outline' as const,
          title: checkoutT('checkout.offerExpiredTitle'),
          body: checkoutT('checkout.offerExpiredBody'),
        }
      : {
          icon: 'alert-circle-outline' as const,
          title: checkoutT('checkout.orderNotPayableTitle'),
          body: checkoutT('checkout.orderNotPayableBody'),
        };
    return (
      <CheckoutGuardScaffold onClose={() => navigation.goBack()} closeAccessibilityLabel={checkoutT('checkout.closeCheckout')}>
        <CheckoutGuardState
          icon={deadEnd.icon}
          title={deadEnd.title}
          body={deadEnd.body}
          ctaLabel={checkoutT('checkout.goBack')}
          onCtaPress={() => navigation.goBack()}
        />
      </CheckoutGuardScaffold>
    );
  }

  if (orderId && boundOrderLoadFailed) {
    return (
      <CheckoutGuardScaffold onClose={() => navigation.goBack()} closeAccessibilityLabel={checkoutT('checkout.closeCheckout')}>
        <CheckoutGuardState
          icon="cloud-offline-outline"
          title={checkoutT('checkout.orderLoadFailedTitle')}
          body={checkoutT('checkout.orderLoadFailedBody')}
          ctaLabel={checkoutT('checkout.tryAgain')}
          onCtaPress={() => void hydrateCheckout()}
        />
      </CheckoutGuardScaffold>
    );
  }

  if (!displayItem) {
    // Order-bound: the order fetch is still in flight — keep the skeleton
    // geometry rather than flashing an "unavailable" state.
    if (orderId) {
      return (
        <SafeAreaView style={[styles.container, t.container]} edges={['top']}>
          <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
          <CheckoutSkeleton colors={colors} />
        </SafeAreaView>
      );
    }
    return (
      <CheckoutGuardScaffold onClose={() => navigation.goBack()} closeAccessibilityLabel={checkoutT('checkout.closeCheckout')}>
        <EmptyState
          icon="warning-outline"
          title={checkoutT('checkout.itemUnavailable')}
          subtitle={checkoutT('checkout.listingNoLongerPurchasable')}
          ctaLabel={checkoutT('checkout.goBack')}
          onCtaPress={() => navigation.goBack()}
        />
      </CheckoutGuardScaffold>
    );
  }

  if (!currentUser) {
    return (
      <CheckoutGuardScaffold onClose={() => navigation.goBack()} closeAccessibilityLabel={checkoutT('checkout.closeCheckout')}>
        <CheckoutGuardState
          icon="lock-closed-outline"
          title={checkoutT('checkout.signInToCheckout')}
          body={checkoutT('checkout.signInBody')}
          ctaLabel={checkoutT('checkout.signIn')}
          onCtaPress={() => navigation.navigate('Login')}
        />
      </CheckoutGuardScaffold>
    );
  }

  if (isSelfPurchase) {
    return (
      <CheckoutGuardScaffold onClose={() => navigation.goBack()} closeAccessibilityLabel={checkoutT('checkout.closeCheckout')}>
        <CheckoutGuardState
          icon="person-circle-outline"
          title={checkoutT('checkout.cannotPurchaseOwnListing')}
          body={checkoutT('checkout.cannotBuyOwnItem')}
          ctaLabel={checkoutT('checkout.goBack')}
          onCtaPress={() => navigation.goBack()}
        />
      </CheckoutGuardScaffold>
    );
  }

  // Seller away — a new order cannot be created (409 SELLER_AWAY), so
  // the whole checkout surface is a factual pause state rather than a
  // Pay button that can only fail. The return date is shown only when
  // the seller published one. Order-bound checkout skips this guard:
  // the order already exists and remains payable.
  if (sellerAway && !orderId) {
    return (
      <CheckoutGuardScaffold onClose={() => navigation.goBack()} closeAccessibilityLabel={checkoutT('checkout.closeCheckout')}>
        <CheckoutGuardState
          icon="sunny-outline"
          title={checkoutT('checkout.sellerAwayTitle')}
          body={
            sellerBackLabel
              ? checkoutT('checkout.sellerAwayBodyDated', { date: sellerBackLabel })
              : checkoutT('checkout.sellerAwayBody')
          }
          ctaLabel={checkoutT('checkout.goBack')}
          onCtaPress={() => navigation.goBack()}
        />
      </CheckoutGuardScaffold>
    );
  }

  // ── Loading skeleton ──
  // Show a skeleton that matches the final layout geometry when hydrating
  // with no cached data (first load). Per AGENTS.md §14: "Skeletons should
  // resemble the final layout. Do not use a generic centred spinner."
  if (isHydrating && !savedAddress?.id && !savedPaymentMethod?.id && backendAddresses.length === 0) {
    return (
      <SafeAreaView style={[styles.container, t.container]} edges={['top']}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
        <CheckoutSkeleton colors={colors} />
      </SafeAreaView>
    );
  }

  const resolvedSeller = displayItem.seller ?? {
    id: displayItem.sellerId || '',
    username: null,
    avatar: null,
    rating: null,
    reviewCount: null,
    location: null,
  };

  // The bound order's stored platform charge is authoritative; the listing
  // path derives it from the item price as before.
  const orderSubtotal = resolveCheckoutSubtotalGbp({
    boundOrderSubtotalGbp: boundOrder?.subtotalGbp,
    unitPriceGbp: displayItem.price,
    quantity,
    isBundle: (bundleListingIds?.length ?? 0) > 1 || (boundOrder?.bundleListingIds?.length ?? 0) > 1,
  }) ?? displayItem.price;
  const bundleLedger = resolveCheckoutBundleLedger(boundOrder);
  const PLATFORM_CHARGE = boundOrder?.platformChargeGbp ?? calculatePlatformChargeGbp(orderSubtotal);
  // The client-side total remains visible in the breakdown, but only a fee stored on the
  // bound order evidences the protection claim.
  const protectionTrust = resolveCheckoutProtectionTrust({ boundOrder });
  // The card-encryption row follows the funding source the payment row itself displays: a 1ZE
  // wallet tender presents no card credentials at all, and a bank account settles off the
  // card rails, so neither may be described as an encrypted-card payment.
  const cardBackedTender = isCheckoutCardBackedTender(savedPaymentMethod, { walletTender: useOnezePayment });
  // A current destination-scoped persisted quote previews its latest postage
  // price immediately, including for resumed orders. If no quote is ready,
  // retain the stored order fee as a display fallback. Pay still PATCHes a
  // bound order and blocks intent creation if the server total differs.
  const POSTAGE_FEE = resolveCheckoutPostageFee({
    selectedQuote: selectedDeliveryQuote,
    boundOrderPostageFeeGbp: boundOrder?.postageFeeGbp,
    fallbackPostageFeeGbp: postageOption.buyerPostageGbp ?? postageOption.priceFromGbp,
  });
  // D2 review R1 — the ONE postage-precedence decision, shared with the
  // server-composed review tree's delivery node (resolveReviewDelivery-
  // Presentation), so the flag-off render and the tree path state the same
  // covered fact and can never diverge. The bound order's frozen model wins
  // over the live quote's payer; no bound order defers to the quote alone.
  const postageSellerCovered = resolveReviewDeliveryPresentation(
    { sellerCovered: postageOption.sellerCovered },
    boundOrder ? { postageModel: boundOrder.postageModel } : null,
  ).covered;
  const hasPostageAmount = hasCurrentDelivery || Number.isFinite(boundOrder?.postageFeeGbp);
  const pendingPriceLabel = checkoutT('checkout.postage.pendingPrice');
  const postageDisplayLabel = !hasPostageAmount ? pendingPriceLabel
    : postageSellerCovered ? sellerCoveredPostageLabel()
      : formatFromFiat(POSTAGE_FEE, 'GBP');
  // Money source of truth: a bound order's subtotal is the server-locked
  // price (e.g. an accepted offer), not the listing's current price —
  // displaying displayItem.price here would misquote the order total.
  const GROSS_TOTAL = orderSubtotal + PLATFORM_CHARGE + POSTAGE_FEE;
  // Seller-coupon deduction (migrations 428/429) — redeem's own answer, the
  // same figure the breakdown prints and the order create re-validates. The
  // charged total is GROSS minus this (the server's couponAppliedTotalGbp),
  // so the displayed pay figure must net it too — otherwise the breakdown's
  // savings line is not deducted from its own total and the buyer is quoted
  // more than the order actually charges. The VAT row stays a disclosure of
  // the tax already inside the GROSS price (never part of the arithmetic,
  // frozen server-side); the wallet caps against the post-coupon figure —
  // the coupon has already removed that money, so the balance cannot cover it.
  const couponDiscountGbp =
    appliedCoupon && appliedCoupon.discountGbp > 0 ? appliedCoupon.discountGbp : 0;
  const netBeforeWallet = Math.max(0, GROSS_TOTAL - couponDiscountGbp);
  // VAT-included disclosure. Prices are VAT-inclusive GBP, so this is a disclosure
  // ONLY — it never enters GROSS_TOTAL or TOTAL and never changes a charge. The
  // same integer-pence helper the backend freezes into the quote snapshot, so the
  // footer, the breakdown sheet and the receipt all state the same tax component.
  // Plain derived value, like GROSS_TOTAL beside it, not a hook: this line sits
  // after the guard returns (seller-away, hydrating skeleton), and a hook below an
  // early return breaks hook ordering between renders (react-hooks/rules-of-hooks).
  const VAT_INCLUDED_LABEL = hasPostageAmount
    ? formatFromFiat(computeIncludedVatGbp(GROSS_TOTAL).taxIncludedGbp, 'GBP')
    : pendingPriceLabel;
  // Wallet split-tender has no order-bound endpoint — hide the toggle and
  // never subtract balance from an order-bound total. The cap is the
  // post-coupon figure: the seller's discount has already removed that money.
  const balanceApplied = useBalance && !orderId ? Math.min(walletBalance, netBeforeWallet) : 0;
  const TOTAL = Math.max(0, netBeforeWallet - balanceApplied);
  const totalDisplayLabel = hasPostageAmount ? formatFromFiat(TOTAL, 'GBP') : pendingPriceLabel;
  const walletAppliedLabel = hasPostageAmount && useBalance && balanceApplied > 0
    ? formatFromFiat(balanceApplied, 'GBP') : undefined;

  const addressNeedsSave = savedAddress && !savedAddress.id;
  const addressSubtitle = getCheckoutAddressSubtitle(savedAddress);

  // Whether a digital wallet (Apple Pay / Google Pay) is available as a
  // one-tap primary CTA. Per 2026 UX research: "Place Google Pay at the top
  // of the list of payment options, above manual entry fields." When a
  // wallet is available it becomes the primary CTA and the card button
  // becomes secondary ("Pay with card"), creating a clear hierarchy that
  // surfaces biometric one-tap payment before manual card entry.
  //
  // The capability flag says the merchant/gateway allows the tender — the
  // device check says this device can actually present it (a card in
  // Wallet, Google Pay provisioned). A capability-only "Pay with Apple Pay"
  // CTA on an unprovisioned device is a false promise — gate on both.
  // The capability check FAILS CLOSED (explicit `false` fallback): when the
  // capability fetch failed, checkoutCapabilities is null and the branded
  // tender CTA must not render next to the "could not verify payment
  // capabilities" banner — an affordance the surface can't back.
  const walletAvailable = !isSubmitting && platformPaySupported && (
    (Platform.OS === 'ios' && isPaymentMethodAllowed(checkoutCapabilities, 'apple_pay', false))
    || (Platform.OS === 'android' && isPaymentMethodAllowed(checkoutCapabilities, 'google_pay', false))
  );

  // Single source for the commit gate — shared by the label, the state shape
  // and the dock, so disabled copy and a disabled affordance cannot diverge.
  const payDisabled = !checkoutEligible || !hasCurrentDelivery
    || isInteractionLocked || isSelectingDelivery;
  const commitState = resolveCheckoutCommitState({
    stage,
    isSubmitting,
    isCheckingPaymentStatus,
    payDisabled,
  });

  const payLabel = getCheckoutPayLabel({
    stage,
    isSubmitting,
    payDisabled,
    useOnezePayment,
    onezeRequiredIze: onezeRequiredIze ?? onezeRequiredEstimate,
    orderReleased: paymentIssue === 'released',
    walletAvailable,
    formattedTotal: formatFromFiat(TOTAL, 'GBP'),
  });

  const { paymentStepComplete } = computeCheckoutStepCompletion({
      hasSavedAddressId: !!savedAddress?.id,
      hasCarrier: hasCurrentDelivery,
      useOnezePayment,
      onezeBalance,
      onezeRequiredIze: onezeRequiredIze ?? onezeRequiredEstimate,
      // The wallet must cover the post-coupon total — the charge the buyer
      // actually faces — not the pre-coupon gross.
      walletCoverageTotalGbp: netBeforeWallet,
      savedPaymentMethod,
      checkoutCapabilities,
      // Order-bound checkout has no split-tender — the wallet toggle is
      // hidden and must not mark the payment step complete.
      useBalance: useBalance && !orderId,
      walletBalance,
      checkoutEligible,
    });

  const {
    suppressAddressError,
    suppressPaymentError,
    suppressShippingError,
    inlineAddressError,
    inlinePaymentError,
  } = computeCheckoutRowErrors({
    partialDataIcon: partialDataPrompts[0]?.icon,
    partialDataIcons: partialDataPrompts.map((prompt) => prompt.icon),
    hasCarrier: !!postageOption.carrierId,
    hasAttemptedPay,
    hasSavedAddressId: !!savedAddress?.id,
    paymentStepComplete,
    useOnezePayment,
    hasSavedPaymentMethodId: !!savedPaymentMethod?.id,
  });

  // When any sheet is open, everything behind it (header, scroll content,
  // pay footer) is hidden from screen readers — not just the ScrollView —
  // so TalkBack cannot reach Pay while a sheet covers it (audit M2). The
  // sheets stay OUTSIDE this container: BottomSheet renders in-tree, so
  // hiding an ancestor would hide the sheet itself.
  const anySheetVisible = addCardSheetVisible || paymentSelectorVisible || deliverySelectorVisible || breakdownSheetVisible || confirmSheet.visible;

  return (
    <SafeAreaView ref={a11yRef} style={[styles.container, t.container]} edges={['top']}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />

      <View
        style={styles.a11yContentWrap}
        accessibilityElementsHidden={anySheetVisible}
        importantForAccessibility={anySheetVisible ? 'no-hide-descendants' : 'auto'}
      >
      <View style={{ flex: 1, paddingHorizontal: gutterDelta }}>
      {/* 1. Compact close header */}
      <CheckoutHeader onClose={handleClose} closeAccessibilityLabel={checkoutT('checkout.closeCheckout')} />

      <CommerceDetailOfflineBanner isOffline={isOffline} />

      {/* No progress stepper here. The CommitmentScreen shell (COMPOSITION_
          GUIDE.md) is header → item truth → selection rows → commit bar; the
          three "Delivery / Payment / Review" states the old dot row restated
          are already legible in the selection rows themselves (filled brand
          icon + value vs. empty state), and the reference commit surfaces
          (Stripe PaymentSheet in Coinbase 14.42.24 per REA; Depop's checkout)
          draw no stepper at all. A centred dot-and-label trio above the item
          was chrome over the money and a duplicated-heading tell (§4). */}

      {/* Partial-data inline prompt (§14). Quiet, friendly — the checkout is
          still usable. Distinct from full error states. */}
      {partialDataPrompts.map((prompt) => (
        <CheckoutPartialDataBanner
          key={prompt.region}
          icon={prompt.icon}
          message={prompt.message}
          regionLabel={prompt.regionLabel}
          actionLabel={prompt.action.label}
          onAction={prompt.action.onPress}
        />
      ))}

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: (footerHeight > 0 ? footerHeight + Space.md : 300) + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <AppRefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefreshCheckout}
            tintColor={colors.textMuted}
            colors={[colors.textMuted]}
          />
        }
      >
        {/* 1. Transaction status first — payment progress and order errors
            are the most decision-relevant content while a purchase is in
            flight, so they lead the scroll surface instead of sitting below
            the fold under the selection rows. */}
        {stage !== 'idle' ? (
          <PaymentStateBanner
            stage={stage}
            label={checkoutStageLabel(stage)}
            colors={colors}
            reducedMotion={reducedMotionEnabled}
            actionLabel={
              stage === 'unknown_outcome'
                ? isCheckingPaymentStatus
                  ? checkoutT('checkout.checkingStatus')
                  : checkoutT('checkout.checkPaymentStatus')
                : undefined
            }
            onAction={stage === 'unknown_outcome' ? handleCheckPaymentStatus : undefined}
            actionDisabled={isCheckingPaymentStatus}
          />
        ) : null}

        {orderError ? (
          <CheckoutOrderError
            ref={orderErrorRef}
            message={orderError}
            correlationId={orderErrorCorrelationId}
            // Terminal issues never offer a retry that cannot succeed —
            // 'sold'/'seller_unavailable' get no action; 'released' gets a
            // "Buy again" that mints a fresh order; an insufficient 1ZE
            // balance gets the card switch, not a doomed wallet retry.
            showRetry={
              stage === 'payment_failed'
              && paymentIssue !== 'sold'
              && paymentIssue !== 'seller_unavailable'
              && (paymentIssue === 'insufficient_oneze' || hasCurrentDelivery || canChangePostage)
              && !(paymentIssue === 'insufficient_oneze' && !useOnezePayment)
            }
            onRetry={
              paymentIssue === 'insufficient_oneze'
                ? () => { haptics.tap(); setUseOnezePayment(false); setHasAttemptedPay(false); }
                : handlePay
            }
            retryLabel={
              paymentIssue === 'released'
                && hasCurrentDelivery
                ? checkoutT('checkout.buyAgain')
                : paymentIssue === 'insufficient_oneze'
                  ? checkoutT('checkout.payByCard')
                  : !hasCurrentDelivery ? checkoutT('deliverySelector.retry')
                  : checkoutT('checkout.retryPayment')
            }
          />
        ) : null}

        {capabilityError ? (
          <CheckoutCapabilityError
            message={capabilityError}
            onRetry={() => void hydrateCheckout()}
          />
        ) : null}

        {/* 2–5. Product/seller summary + delivery/payment selection rows */}
        <CheckoutSelectionSection
          title={displayItem.title}
          imageUrl={getListingCoverUri(displayItem.images, '')}
          seller={{
            id: resolvedSeller.id,
            username: resolvedSeller.username,
            avatar: resolvedSeller.avatar,
            // Seller trust facts for the eBay item-card feedback line —
            // the trust query wins over the order snapshot's seller stub.
            rating: checkoutSellerTrust?.rating ?? (resolvedSeller as { rating?: number | null }).rating ?? null,
            reviewCount: checkoutSellerTrust?.reviewCount ?? (resolvedSeller as { reviewCount?: number | null }).reviewCount ?? null,
          }}
          priceLabel={formatFromFiat(orderSubtotal, 'GBP')}
          quantity={boundOrder?.quantity ?? quantity}
          onPressSeller={
            resolvedSeller.id
              ? () => { haptics.tap(); openProfile(navigation, resolvedSeller.id, currentUser?.id); }
              : undefined
          }
          onPressMessage={resolvedSeller.id ? () => { haptics.tap(); handleMessageSeller(); } : undefined}
          returnsLabel={returnsTrustLabel}
          protection={protectionTrust}
          cardBackedTender={cardBackedTender}
          addressRow={{
            label: checkoutT('checkout.deliveryAddress'),
            title: savedAddress ? savedAddress.name : checkoutT('checkout.noAddress'),
            subtitle: addressSubtitle,
            actionLabel: savedAddress ? checkoutT('checkout.change') : checkoutT('checkout.add'),
            onPress: handleAddressPress,
            icon: 'location-outline',
            isFilled: !!savedAddress,
            warningText: addressNeedsSave ? checkoutT('checkout.needsSavingBeforePayment') : undefined,
            errorText: suppressAddressError ? undefined : (inlineAddressError ?? addressError ?? undefined),
            accessibilityLabel: savedAddress
              ? checkoutT('checkout.a11y.deliveryAddressFull', {
                  name: savedAddress.name,
                  street: savedAddress.streetAddress,
                  city: savedAddress.city,
                  postcode: savedAddress.postalCode,
                  country: savedAddress.country,
                })
              : checkoutT('checkout.a11y.addDeliveryAddress'),
            accessibilityHint: checkoutT('checkout.a11y.addressHint'),
          }}
          deliveryRow={{
            label: checkoutT('checkout.delivery'),
            title: hasCurrentDelivery ? postageOption.label : checkoutT('checkout.delivery'),
            subtitle: hasCurrentDelivery
              ? `${postageOption.etaLabel}${postageOption.liveQuote ? '' : ` (${checkoutT('checkout.estimated')})`}${postageOption.tracking ? ` · ${checkoutT('checkout.tracking')}` : ''}`
              : !savedAddress?.id ? checkoutT('checkout.postage.addressForQuote') : undefined,
            actionLabel: canChangePostage && !hasCurrentDelivery ? checkoutT('common:buttons.retry') : postageDisplayLabel,
            onPress: canChangePostage && !isInteractionLocked && !isHydrating && !isSelectingDelivery
              ? handleDeliveryReview : undefined,
            icon: 'box',
            isFilled: hasCurrentDelivery,
            // Order-bound checkout for an away seller: the order stays
            // payable but dispatch waits for the seller's return — the
            // ETA label still describes transit time, so the away shift
            // is stated here rather than baked into a fabricated date.
            warningText: sellerAway
              ? sellerBackLabel
                ? checkoutT('checkout.sellerAwayShipsAfter', { date: sellerBackLabel })
                : checkoutT('checkout.sellerAwayShipsAfterNoDate')
              : undefined,
            errorText: !suppressShippingError && !isHydrating
              ? shippingError ?? (savedAddress?.id && !hasCurrentDelivery ? checkoutT('checkout.shippingQuoteStale') : undefined)
              : undefined,
            accessibilityLabel: hasCurrentDelivery ? checkoutT('checkout.a11y.deliveryOption', {
              label: postageOption.label,
              eta: postageOption.etaLabel,
              quote: postageOption.liveQuote
                ? checkoutT('deliverySelector.live')
                : checkoutT('deliverySelector.estimated'),
              price: postageDisplayLabel,
            }) : canChangePostage ? checkoutT('deliverySelector.retry') : undefined,
            accessibilityHint: canChangePostage ? checkoutT('checkout.a11y.changeDelivery') : undefined,
          }}
          paymentRow={{
            label: checkoutT('checkout.paymentMethod'),
            title: useOnezePayment
              ? checkoutT('checkout.onezeWallet')
              : savedPaymentMethod
                ? savedPaymentMethod.label
                : checkoutT('checkout.noPaymentMethod'),
            subtitle: useOnezePayment
              ? checkoutT('checkout.onezeAvailable', { amount: onezeBalance.toLocaleString(undefined, { maximumFractionDigits: 0 }) })
              : savedPaymentMethod?.details ?? undefined,
            actionLabel: useOnezePayment ? checkoutT('checkout.cardTender') : savedPaymentMethod ? checkoutT('checkout.change') : checkoutT('checkout.add'),
            onPress: useOnezePayment
              ? () => { haptics.tap(); setUseOnezePayment(false); setHasAttemptedPay(false); }
              : handlePaymentPress,
            icon: useOnezePayment ? 'wallet-outline' : (savedPaymentMethod?.type === 'apple_pay' ? 'logo-apple' : 'card-outline'),
            isFilled: useOnezePayment || !!savedPaymentMethod,
            warningText:
              !useOnezePayment && !savedPaymentMethod && !allowCardPayments && checkoutCapabilities
                ? checkoutT('checkout.cardsUnavailableRegion')
                : undefined,
            errorText: suppressPaymentError ? undefined : (inlinePaymentError ?? paymentError ?? undefined),
            accessibilityLabel: useOnezePayment
              ? checkoutT('checkout.a11y.onezePayment', { balance: groupedNumber(onezeBalance, 2) })
              : savedPaymentMethod
                ? checkoutT('checkout.a11y.paymentMethodRow', {
                    label: savedPaymentMethod.label,
                    details: savedPaymentMethod.details ? `, ${savedPaymentMethod.details}` : '',
                  })
                : checkoutT('checkout.a11y.addPaymentMethod'),
            accessibilityHint: checkoutT('checkout.a11y.paymentHint'),
          }}
          onezeOption={hasPostageAmount && onezeBalance > 0 && !balanceLoading && !useOnezePayment
            ? {
                onezeBalance,
                // 1ZE-denominated requirement — the option renders this as
                // "N 1ZE needed", so it must be a 1ZE amount, not GBP.
                neededAmount: onezeRequiredIze ?? onezeRequiredEstimate,
                onPress: () => { haptics.tap(); setUseOnezePayment(true); setHasAttemptedPay(false); if (useBalance) setUseBalance(false); },
              }
            : undefined}
          // D2 v1 — server-composed review section (default-off backend
          // flag). Present only when the selected quote correlates with the
          // tree's; otherwise today's render path runs untouched.
          reviewTree={reviewTreeForSection}
          reviewFormatPrice={(gbp: number) => formatFromFiat(gbp, 'GBP')}
        />

        {/* Balance load failure — the position fetch failed, so the 1ZE
            option and wallet toggle stay hidden rather than rendering
            fabricated zeros. An inline error + retry takes their place. */}
        {balanceError ? (
          <CheckoutCapabilityError
            message={balanceError}
            onRetry={reloadBalance}
          />
        ) : null}

        {/* 5aa. Item verification add-on — a request flag on the order, no
            charge (the backend exposes no verification price). Rendered
            with the selection-adjacent toggles so it reads as part of the
            checkout configuration, not a marketing upsell. */}
        <CheckoutVerificationSection
          visible
          enabled={verificationRequested}
          onToggle={() => void handleVerificationToggle()}
        />

        {/* 6a. Balance-at-checkout toggle — kept inline so the user can
            apply wallet credit before reviewing the compact total in the
            sticky footer. Hidden when 1ZE payment is selected (1ZE is the
            full payment source, no split-tender needed). Gated off
            entirely until the order contract supports split tender —
            POST /orders rejects walletDebitGbp > 0 with
            WALLET_SPLIT_TENDER_UNSUPPORTED, so an offered toggle would be
            a guaranteed-failure dead path. */}
        {CHECKOUT_SPLIT_TENDER_ENABLED ? (
          <CheckoutBalanceSection
            visible={walletBalance > 0 && !balanceLoading && !useOnezePayment && !orderId}
            useBalance={useBalance}
            balanceLabel={formatFromFiat(walletBalance, 'GBP')}
            savingsAmount={useBalance && balanceApplied > 0 ? formatFromFiat(balanceApplied, 'GBP') : undefined}
            onToggle={() => {
              haptics.tap();
              setUseBalance((v) => !v);
              setHasAttemptedPay(false);
            }}
          />
        ) : null}

        {/* 6a-c. Seller coupon (migrations 428/429) — validated through the
            server's redeem endpoint; the applied code rides the created
            order. Hidden on an order-bound checkout: the coupon is priced at
            create time, and a bound order already carries its economics. */}
        {!orderId ? (
          <CheckoutCouponSection
            appliedCoupon={appliedCoupon}
            busy={couponBusy}
            onApply={applyCoupon}
            onRemove={removeCoupon}
          />
        ) : null}

        {/* 6a-d. Delivery note (migration 431) — the buyer's optional
            instruction to the seller (TikTok Shop delivery-instruction
            grammar, OBSERVED via REA). Create-time only, like the coupon:
            a bound order already carries its note, and the note is fixed at
            creation — changing it re-keys the order, never mutates it. */}
        {!orderId ? (
          <CheckoutDeliveryNoteSection value={deliveryNote} onChange={setDeliveryNote} />
        ) : null}

        {/* 6b. Listing-hold deadline — the server holds the item for the
            reservation TTL written with this order, measured from the database
            clock that also enforces it. Rendered from the payload's own answer
            (expiresAt + reservation status + the backend's expired flag); the
            notice renders nothing when none of them exists — a guessed
            countdown is worse than none. */}
        <CheckoutReservationNotice
          expiresAt={checkoutExpiresAt}
          reservationStatus={reservationStatus}
          reservationExpired={reservationExpired}
        />

        <CheckoutSellerPolicies
          key={postageOption.quoteId ?? boundOrder?.id ?? 'no-policy'}
          snapshot={sellerPolicyReview.snapshot}
          reviewing={sellerPolicyReview.source === 'quote'}
        />

        <Text style={[styles.termsText, t.termsText]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {checkoutT('checkout.terms')}
        </Text>
      </ScrollView>

      {/* 8. Sticky compact order summary + trust badges + Pay footer */}
      <CheckoutFooter
        itemLabel={formatFromFiat(orderSubtotal, 'GBP')}
        deliveryLabel={postageDisplayLabel}
        protectionLabel={formatFromFiat(PLATFORM_CHARGE, 'GBP')}
        verificationLabel={verificationRequested ? checkoutT('checkout.free') : undefined}
        vatIncludedLabel={VAT_INCLUDED_LABEL}
        walletAppliedLabel={walletAppliedLabel}
        totalLabel={totalDisplayLabel}
        onPressSummary={() => setBreakdownSheetVisible(true)}
        payLabel={payLabel}
        payDisabled={payDisabled}
        isSubmitting={isSubmitting}
        commitState={commitState}
        keyboardInset={keyboardInset}
        walletAvailable={walletAvailable}
        // Branded tender CTAs fail closed: unverified capabilities (null
        // after a failed fetch) mean no wallet button — never a promise the
        // surface can't back (P2).
        showApplePay={Platform.OS === 'ios' && platformPaySupported && isPaymentMethodAllowed(checkoutCapabilities, 'apple_pay', false) && !isSubmitting}
        showGooglePay={Platform.OS === 'android' && platformPaySupported && isPaymentMethodAllowed(checkoutCapabilities, 'google_pay', false) && !isSubmitting}
        onPay={handlePay}
        onWalletPay={handlePlatformPay}
        walletPayDisabled={!platformPayEligible || !hasCurrentDelivery || isInteractionLocked || isSelectingDelivery}
        reducedMotion={reducedMotionEnabled}
        onHeightChange={setFooterHeight}
      />

      {/* Non-blocking progress overlay — keeps checkout visible (§14) */}
      {(stage === 'creating_order' || stage === 'opening_payment' || stage === 'authenticating') && (
        <CheckoutProgressOverlay
          label={checkoutStageLabel(stage)}
          colors={colors}
        />
      )}
      </View>
      </View>

      {/* Sheets */}
      <CheckoutSheets
        addCardSheetVisible={addCardSheetVisible}
        onDismissAddCard={() => setAddCardSheetVisible(false)}
        onAddCardSuccess={handleAddCardSuccess}
        paymentSelectorVisible={paymentSelectorVisible}
        onDismissPaymentSelector={() => setPaymentSelectorVisible(false)}
        paymentMethods={backendPaymentMethods}
        selectedPaymentMethodId={savedPaymentMethod?.id}
        onSelectPaymentMethod={handleSelectPaymentMethod}
        isSelectingPayment={isSelectingPayment}
        onShowAddCard={() => {
          setPaymentSelectorVisible(false);
          setAddCardSheetVisible(true);
        }}
        deliverySelectorVisible={deliverySelectorVisible}
        deliveryBusy={isInteractionLocked || isHydrating}
        deliveryApplying={isSelectingDelivery}
        deliveryDestination={savedAddress?.id
          ? [savedAddress.city, savedAddress.postalCode].filter(Boolean).join(' ')
          : undefined}
        deliveryError={shippingError ?? capabilityError}
        onRefreshDelivery={handleRefreshCheckout}
        onDismissDeliverySelector={() => setDeliverySelectorVisible(false)}
        shippingQuotes={currentDestinationQuotes}
        selectedQuoteId={postageOption.quoteId}
        onSelectDeliveryOption={(quote) => void handleSelectDeliveryOption(quote)}
        breakdownSheetVisible={breakdownSheetVisible}
        onDismissBreakdown={() => setBreakdownSheetVisible(false)}
        breakdown={{
          itemTitle: displayItem.title,
          itemLabel: formatFromFiat(bundleLedger.itemSubtotalGbp ?? orderSubtotal, 'GBP'),
          protectionLabel: formatFromFiat(PLATFORM_CHARGE, 'GBP'),
          deliveryRowLabel: `${checkoutT('checkout.delivery')}${hasCurrentDelivery && !postageOption.liveQuote ? ` (${checkoutT('checkout.estimated')})` : ''}`,
          deliveryLabel: postageDisplayLabel,
          vatIncludedLabel: VAT_INCLUDED_LABEL,
          verificationLabel: verificationRequested ? checkoutT('checkout.free') : undefined,
          bundleSavingLabel: bundleLedger.bundleSavingGbp > 0
            ? formatFromFiat(bundleLedger.bundleSavingGbp, 'GBP')
            : undefined,
          bundleSavingPct: bundleLedger.bundleSavingPct ?? undefined,
          // Coupon money line (migrations 428/429) — redeem's own deduction;
          // the charged total is the order's.
          couponSavingLabel: appliedCoupon && appliedCoupon.discountGbp > 0
            ? formatFromFiat(appliedCoupon.discountGbp, 'GBP')
            : undefined,
          walletAppliedLabel,
          useBalance,
          totalLabel: totalDisplayLabel,
          returnsDisclosure: returnsPolicyDisclosure,
          // The protection note asserts coverage — only claim it when the
          // same evidence object that feeds the trust cluster exists.
          showProtectionNote: protectionTrust != null,
        }}
        confirmSheet={confirmSheet}
        onDismissConfirm={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  // Wraps all behind-the-sheet content so one accessibilityElementsHidden
  // flag covers header, scroll view and pay footer. flex:1 keeps the
  // geometry identical to the screen root it fills.
  a11yContentWrap: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
  },
  termsText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.meta.lineHeight,
    textAlign: 'center',
    paddingTop: Space.md,
  },
});
