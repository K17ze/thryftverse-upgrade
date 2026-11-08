import React, { useRef } from 'react';
import { View, Text, StyleSheet, Keyboard } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import {
  buildTradeQuote,
  evaluateTradeSubmit,
  isTradeSubmitEnabled,
  getTradeSubmitDisabledReason,
  sanitizeTradePriceInput,
  sanitizeTradeQuantityInput,
  CO_OWN_FEE_RATE,
  CO_OWN_MAX_UNITS,
  TradeSide,
  TradeEligibility,
  estimateFill,
  computeDepthWithinBand,
  isBookFresh } from '../utils/tradeFlow';
import { parseApiError } from '../lib/apiClient';
import {
  fetchCoOwnAssetById,
  fetchCoOwnHoldings,
  fetchCoOwnEligibility,
  fetchCoOwnPolicy,
  previewCoOwnOrder,
  reserveCoOwnOrder,
  type CoOwnEligibilityResult,
  type MarketCoOwnAsset } from '../services/marketApi';
import { AppButton } from '../components/ui/AppButton';
import { AppInput } from '../components/ui/AppInput';
import { AppSegmentControl } from '../components/ui/AppSegmentControl';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { Control, DockConstants, FontFamily, LetterSpacing, Numeric, Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { RadiusRoleValue } from '../theme/surfaceRadiusRules';
import { useHaptic } from '../hooks/useHaptic';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import {
  CoOwnTradeComposer,
  CoOwnTradeSkeleton,
  CoOwnStateCanvas,
  CoOwnStickyActionDock,
  CoOwnRiskDisclosure,
  CoOwnConciergeCTA,
  CoOwnOfflineBanner,
  CoOwnReconciliationBanner,
  CoOwnValueStrip,
  CANONICAL_RIGHTS_LABELS,
  type CoOwnRightsRow,
  type CoOwnTicketOrderType,
  type CoOwnTicketDuration } from '../components/coown';
import { CoOwnNumericText } from '../components/ui/CoOwnNumericText';
import { createStableId } from '../utils/createStableId';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { useConnectivity } from '../hooks/useConnectivity';
import { formatCoOwnGbp } from '../utils/currency';
import { parseGbpToMinor, minorToGbp } from '../utils/money';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { useCoOwnFeatureFlags } from '../hooks/useCoOwnFeatureFlags';
import { track } from '../analytics/track';
import { t } from '../i18n';
import { useCoOwnOrderBookStream } from '../hooks/useCoOwnOrderBookStream';
import { COOWN_DEFAULT_TIME_IN_FORCE } from '../../../packages/contracts/coown.js';


type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'Trade'>;

const TRADE_SIDE_OPTIONS: Array<{ value: TradeSide; label: string; accessibilityLabel: string }> = [
  { value: 'buy', label: t('trade.side.buy'), accessibilityLabel: t('trade.side.buyA11y') },
  { value: 'sell', label: t('trade.side.sell'), accessibilityLabel: t('trade.side.sellA11y') },
];

// Phase 2.5: order-type selector options
const ORDER_TYPE_OPTIONS: Array<{ value: CoOwnTicketOrderType; label: string; accessibilityLabel: string }> = [
  { value: 'protected_instant', label: t('trade.orderType.protectedInstant'), accessibilityLabel: t('trade.orderType.protectedInstantA11y') },
  { value: 'limit', label: t('trade.orderType.limit'), accessibilityLabel: t('trade.orderType.limitA11y') },
];

/** P0.8: Prefer exact decimal string from backend, fall back to number.
 * Routes monetary values through BigInt minor-unit parsing to eliminate
 * IEEE 754 representation errors introduced by JSON.parse on numbers. */
function exactGbp(str?: string | null, num?: number): number | undefined {
  if (str != null && str !== '') {
    return minorToGbp(parseGbpToMinor(str));
  }
  return num;
}

export default function TradeScreen() {
  useScreenCaptureProtection();
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const { colors } = useAppTheme();
  const { show } = useToast();
  const insets = useSafeAreaInsets();
  const scrollBottomPadding = Math.max(insets.bottom, Space.md) + DockConstants.singleActionHeight;
  const { isOffline } = useConnectivity();
  const featureFlags = useCoOwnFeatureFlags();

  const currentUser = useStore((state) => state.currentUser);

  // Advisory only — the backend re-evaluates eligibility transactionally before any money mutation.
  // The server is the source of truth; this state only drives the disabled UI + reason copy.
  const [eligibilityResult, setEligibilityResult] = React.useState<CoOwnEligibilityResult | null>(null);
  const [maxOrderUnits, setMaxOrderUnits] = React.useState(CO_OWN_MAX_UNITS);

  React.useEffect(() => {
    let active = true;
    fetchCoOwnPolicy().then((policy) => {
      if (active && Number.isInteger(policy.maxOrderUnits) && policy.maxOrderUnits > 0) setMaxOrderUnits(policy.maxOrderUnits);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const [side, setSide] = React.useState<TradeSide>(route.params?.side ?? 'buy');
  const [quantityInput, setQuantityInput] = React.useState('1');
  const [offerPriceInput, setOfferPriceInput] = React.useState(
    route.params?.limitPrice ? String(route.params.limitPrice) : ''
  );
  const [isSubmittingOrder, setIsSubmittingOrder] = React.useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  // Phase 2.5: exchange-grade order type + duration
  const [ticketOrderType, setTicketOrderType] = React.useState<CoOwnTicketOrderType>(
    route.params?.limitPrice ? 'limit' : 'protected_instant'
  );
  const [ticketDuration, setTicketDuration] = React.useState<CoOwnTicketDuration>(COOWN_DEFAULT_TIME_IN_FORCE);

  const [asset, setAsset] = React.useState<MarketCoOwnAsset | null>(null);
  const [yourUnits, setYourUnits] = React.useState(0);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isError, setIsError] = React.useState(false);

  const tradeAssetId = route.params?.assetId;
  const {
    orderBook,
    isStreaming: orderBookStreaming,
    hasGap: hasSequenceGap,
    hasError: orderBookError,
    lastSequence,
    isForegroundStale,
    refetch: refetchOrderBook,
  } = useCoOwnOrderBookStream(tradeAssetId ?? null);

  // AppState foreground revalidation, sequence tracking, and the
  // setIsForegroundStale(false) transition are owned by the shared hook so
  // Asset Detail and Trade never open competing realtime subscriptions.

  React.useEffect(() => {
    if (!tradeAssetId) { setIsLoading(false); setIsError(true); return; }
    let cancelled = false;
    setIsLoading(true);
    setIsError(false);

    Promise.all([
      fetchCoOwnAssetById(tradeAssetId),
      currentUser?.id ? fetchCoOwnHoldings(currentUser.id) : Promise.resolve([]),
    ])
      .then(([fetchedAsset, holdings]) => {
        if (cancelled) return;
        setAsset(fetchedAsset);
        const holding = holdings.find((h) => h.assetId === tradeAssetId);
        setYourUnits(holding?.unitsOwned ?? 0);
      })
      .catch((err) => {
        if (cancelled) return;
        const parsed = parseApiError(err, t('trade.error.unableLoadAsset'));
        show(parsed.message, 'error');
        setIsError(true);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => { cancelled = true; };
  }, [tradeAssetId, currentUser?.id, show]);

  // Fetch server-authoritative eligibility for the loaded asset. The result
  // is advisory — it powers the disabled state and reason copy. The backend
  // re-evaluates eligibility transactionally at order placement, so a stale
  // or tampered value here can never authorise a trade. Re-fetches when the
  // server-issued expiry lapses while the screen is mounted.
  React.useEffect(() => {
    if (!tradeAssetId) return;
    let cancelled = false;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;

    const loadEligibility = () => {
      fetchCoOwnEligibility(tradeAssetId)
        .then((result) => {
          if (cancelled) return;
          setEligibilityResult(result);
          const remainingMs = Date.parse(result.expiresAt) - Date.now();
          // Re-fetch shortly after expiry, with a small floor so we never
          // spin a tight loop on a malformed timestamp.
          const nextDelay = Math.max(10_000, Math.min(remainingMs + 2_000, 60 * 60_000));
          refreshTimer = setTimeout(loadEligibility, nextDelay);
        })
        .catch(() => {
          if (cancelled) return;
          // On failure, fall back to a restrictive local state so the UI
          // shows a disabled button with a generic reason. The backend
          // remains the authoritative gate at execution time.
          setEligibilityResult(null);
          refreshTimer = setTimeout(loadEligibility, 30_000);
        });
    };

    loadEligibility();
    return () => {
      cancelled = true;
      if (refreshTimer) clearTimeout(refreshTimer);
    };
  }, [tradeAssetId]);

  const marketPrice = asset ? asset.unitPriceGbp : 0;
  const feeRate = asset?.tradingFeeRate ?? CO_OWN_FEE_RATE;
  const isPrimaryOffering = Boolean(
    asset
    && asset.availableUnits > 0
    && (asset.offeringStatus === 'offering'
      || (asset.offeringStatus == null && asset.marketStatus === 'pre_market'))
  );
  // P0.1: protected_instant is now a distinct order type — NOT mapped to 'market'.
  // The backend accepts 'protected_market' with maxPriceGbp (buy) / minPriceGbp (sell).
  const orderMode: 'market' | 'limit' = ticketOrderType === 'protected_instant' ? 'market' : 'limit';
  const bestBid = exactGbp(orderBook?.bids[0]?.unitPriceGbpStr, orderBook?.bids[0]?.unitPriceGbp) ?? 0;
  const bestAsk = exactGbp(orderBook?.asks[0]?.unitPriceGbpStr, orderBook?.asks[0]?.unitPriceGbp) ?? 0;
  const protectedReferencePrice = side === 'buy'
    ? (bestAsk > 0 ? bestAsk : isPrimaryOffering ? marketPrice : 0)
    : bestBid;
  const protectedLimitPrice = protectedReferencePrice > 0
    ? Number((protectedReferencePrice * (side === 'buy' ? 1.02 : 0.98)).toFixed(4))
    : 0;
  const enteredLimitPrice = Number(offerPriceInput);
  const effectiveLimitPrice = ticketOrderType === 'protected_instant'
    ? protectedLimitPrice
    : Number.isFinite(enteredLimitPrice) ? enteredLimitPrice : 0;
  // P0.1: The backend order type for protected_instant is 'protected_market'.
  // It uses maxPriceGbp (buy) / minPriceGbp (sell), NOT limitPriceGbp.
  const backendOrderType = ticketOrderType === 'protected_instant' ? 'protected_market' : 'limit';

  // Spec 10 §9.3: "TBC only for prelaunch preview; blocks trading on live."
  // If any rights row is TBC, trading is blocked — even if navigated directly.
  const hasIncompleteRights = React.useMemo(() => {
    if (!asset) return false;
    // GAP 3 fix: derive per-label rows from the structured rights fields
    // on `asset.rights` (economic/voting/exit/fee) rather than a
    // non-existent `asset.rightsRows` array. Mirrors AssetDetailScreen.
    const structuredRightsMap: Record<string, string | null> = {
      'Distributions': asset.rights?.economicRights ?? null,
      'Voting rights': asset.rights?.votingRights ?? null,
      'Exit & proceeds': asset.rights?.exitRights ?? null,
      'Operating costs': asset.rights?.feeRights ?? null };
    const rightsRows: CoOwnRightsRow[] = CANONICAL_RIGHTS_LABELS.map((label) => {
      const structured = structuredRightsMap[label] ?? null;
      if (structured) {
        return { label, answer: structured, isTbc: false };
      }
      return { label, answer: t('trade.rights.tbc'), isTbc: true };
    });
    return rightsRows.some((r) => r.isTbc);
  }, [asset]);

  const visibleBook = React.useMemo(() => {
    const bids = (orderBook?.bids ?? []).map((level) => ({
      price: exactGbp(level.unitPriceGbpStr, level.unitPriceGbp) ?? 0,
      size: level.units,
    }));
    const asks = (orderBook?.asks ?? []).map((level) => ({
      price: exactGbp(level.unitPriceGbpStr, level.unitPriceGbp) ?? 0,
      size: level.units,
    }));
    // During the primary offering the backend can fill from available float
    // even when no secondary asks exist. Include that executable source in
    // the local estimate so the ticket does not incorrectly become a
    // concierge-only flow.
    if (isPrimaryOffering && side === 'buy' && asset) {
      asks.push({ price: marketPrice, size: asset.availableUnits });
      asks.sort((a, b) => a.price - b.price);
    }
    return { bids, asks };
  }, [asset, isPrimaryOffering, marketPrice, orderBook, side]);

  // Compute the fill estimate before the quote so that protected_instant
  // orders can use the order-book walk's average fill price as the headline
  // price instead of the static reference price. The quantity is derived
  // directly from the input (same parse as buildTradeQuote's internal logic).
  const fillEstimate = React.useMemo(
    () => estimateFill(side, Math.floor(Number(quantityInput)) || 0, visibleBook),
    [side, quantityInput, visibleBook]
  );

  // For protected_instant, the headline quote should reflect the expected
  // fill from the live order book, not the static reference price. When the
  // book has executable depth, use the fill estimate's average price. Fall
  // back to the reference price when the book is empty or no units fill.
  const headlineMarketPrice = ticketOrderType === 'protected_instant' && fillEstimate.unitsFilled > 0
    ? fillEstimate.avgFillPrice
    : marketPrice;

  const quote = React.useMemo(
    () => buildTradeQuote({
      orderMode,
      side,
      quantityInput,
      limitPriceInput: effectiveLimitPrice > 0 ? String(effectiveLimitPrice) : '',
      marketPrice: headlineMarketPrice,
      feeRate }),
    [effectiveLimitPrice, feeRate, headlineMarketPrice, quantityInput, side]
  );

  const protectionPrice = quote.hasLimitPrice ? quote.limitPrice : 0;

  const depthContext = React.useMemo(() => {
    const { depthUnits, midPrice } = computeDepthWithinBand(side, visibleBook);
    return {
      orderUnits: quote.quantity,
      depthUnits,
      slippageBeyondDepth: fillEstimate.slippageBeyondDepth,
      midPrice };
  }, [side, visibleBook, quote.quantity, fillEstimate.slippageBeyondDepth]);

  const postTradePreview = React.useMemo(() => {
    const unitsAfter = side === 'buy' ? yourUnits + quote.quantity : yourUnits - quote.quantity;
    const outstandingUnits = asset?.totalUnits ?? 0;
    const ownershipPct = outstandingUnits > 0 ? (unitsAfter / outstandingUnits) * 100 : 0;
    return { unitsAfter, ownershipPct, outstandingUnits };
  }, [side, quote.quantity, yourUnits, asset?.totalUnits]);

  // Advisory only — the backend re-evaluates eligibility transactionally before any money mutation.
  // Map the server-evidenced result into the TradeEligibility shape consumed by the UI helpers.
  const eligibility: TradeEligibility = (() => {
    if (!asset) return { ok: false, message: t('trade.error.assetNotFound') };
    if (!eligibilityResult) return { ok: false, message: t('trade.error.reconnectToReview') };
    if (eligibilityResult.eligible) return { ok: true };
    return { ok: false, message: eligibilityResult.message ?? t('trade.error.notEligible') };
  })();
  const bookAgeSeconds = orderBook?.serverTimestamp
    ? Math.floor((Date.now() - new Date(orderBook.serverTimestamp).getTime()) / 1000)
    : 0;
  const marketIsAuthoritative = orderBook?.source === 'live'
    && orderBook.reconciliationState === 'reconciled'
    && isBookFresh(orderBook, Date.now(), orderBook?.stalenessThresholdSeconds)
    && !isForegroundStale
    && !hasSequenceGap
    && lastSequence !== null
    && !orderBookError;
  const isPrimaryOfferingBuy = Boolean(
    asset
    && isPrimaryOffering
    && side === 'buy'
    && asset.availableUnits > 0
    && !isForegroundStale
    && !orderBookError
    && (!orderBook || (orderBook.source === 'live' && orderBook.reconciliationState === 'reconciled'))
  );
  const canUseMarketSource = isPrimaryOfferingBuy || marketIsAuthoritative;
  const canSubmit = isTradeSubmitEnabled({ assetFound: !!asset, eligibility, quote, maxUnits: maxOrderUnits })
    && !hasIncompleteRights
    && canUseMarketSource
    && !isOffline;
  const submitDisabledReason = React.useMemo(() => {
    if (!featureFlags.canPlaceOrders) return 'Trading temporarily unavailable';
    const tradeReason = getTradeSubmitDisabledReason({ assetFound: !!asset, eligibility, quote, hasIncompleteRights, maxUnits: maxOrderUnits });
    if (tradeReason) return tradeReason;
    if (featureFlags.maxOrderSize !== null && quote.quantity > featureFlags.maxOrderSize) {
      return `Maximum ${featureFlags.maxOrderSize} units per order`;
    }
    if (isOffline) return t('trade.error.reconnectToReview');
    if (isPrimaryOffering && side === 'buy') {
      if (isForegroundStale || orderBookError) return 'Primary allocation unavailable — refreshing…';
      if (orderBook && orderBook.source !== 'live') return t('trade.error.liveDataUnavailable');
      if (orderBook && orderBook.reconciliationState !== 'reconciled') return t('trade.error.reconciliationInProgress');
      return null;
    }
    if (orderBookError) return 'Live market unavailable — refreshing…';
    if (hasSequenceGap) return 'Market data interrupted — refreshing…';
    if (orderBook?.source !== 'live') return t('trade.error.liveDataUnavailable');
    if (orderBook.reconciliationState !== 'reconciled') return t('trade.error.reconciliationInProgress');
    if (!isBookFresh(orderBook, Date.now(), orderBook?.stalenessThresholdSeconds)) return t('trade.error.timestampUnavailable');
    return null;
  }, [asset, eligibility, hasIncompleteRights, isForegroundStale, isOffline, isPrimaryOffering, lastSequence, orderBook, quote, orderBookError, side, hasSequenceGap, featureFlags.canPlaceOrders, featureFlags.maxOrderSize]);

  // Thin market: no opposite side → substitute "Review order" with "Request quote"
  const isThinMarket = !isPrimaryOffering && (
    (side === 'buy' && visibleBook.asks.length === 0)
    || (side === 'sell' && visibleBook.bids.length === 0)
  );

  const haptic = useHaptic();

  const handleSubmit = async () => {
    if (isSubmittingOrder) return;

    const decision = evaluateTradeSubmit({
      orderMode, side, quantityInput, limitPriceInput: String(effectiveLimitPrice), marketPrice,
      feeRate,
      assetFound: !!asset, eligibility, maxSellUnits: yourUnits, maxUnits: maxOrderUnits });

    if (!decision.ok) { show(decision.message, 'error'); return; }
    if (!asset) { show(t('trade.error.assetNotFound'), 'error'); return; }

    if (!currentUser?.id) { show(t('trade.error.signInRequired'), 'error'); return; }
    if (!canUseMarketSource || (!isPrimaryOfferingBuy && !orderBook)) {
      show(t('trade.error.liveDataPaused'), 'error');
      return;
    }

    track('coown_trade_started', { asset_id: asset.id, side });

    setIsSubmittingOrder(true);
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createStableId('reserve');
    }
    const idempotencyKey = idempotencyKeyRef.current;
    try {
      // P0.1: Send protected_market with maxPriceGbp/minPriceGbp instead of
      // market + limitPriceGbp (which the backend rejects as contract-invalid).
      const command = {
        userId: currentUser.id,
        side,
        units: quote.quantity,
        orderType: backendOrderType,
        ...(backendOrderType === 'protected_market'
          ? (side === 'buy'
            ? { maxPriceGbp: effectiveLimitPrice }
            : { minPriceGbp: effectiveLimitPrice })
          : { limitPriceGbp: effectiveLimitPrice }) } as const;
      const previewResponse = await previewCoOwnOrder(asset.id, command);
      const preview = previewResponse.preview;
      if (!preview.eligibility.allowed) {
        show(preview.eligibility.message || t('trade.error.notEligible'), 'error');
        return;
      }
      // P0.8: Route preview monetary values through exact BigInt parsing
      // to eliminate IEEE 754 representation errors from the wire format.
      const previewGrossNotional = exactGbp(preview.estimatedFill.grossNotionalGbpStr, preview.estimatedFill.grossNotional) ?? 0;
      const previewFee = exactGbp(preview.feeGbpStr, preview.fee) ?? 0;
      const previewTotal = exactGbp(preview.totalGbpStr, preview.total) ?? 0;
      const previewAvgFillPrice = exactGbp(preview.estimatedFill.avgFillPriceGbpStr, preview.estimatedFill.avgFillPrice) ?? 0;
      const previewWorstPrice = exactGbp(preview.estimatedFill.worstPriceGbpStr, preview.estimatedFill.worstPrice) ?? 0;
      const reservationResponse = await reserveCoOwnOrder(asset.id, {
        ...command,
        idempotencyKey });
      const reserved = reservationResponse.reservation;
      haptic.medium();
      // Reservation succeeded — not an order placement. The order is only
      // submitted from TradeConfirm, which emits `coown_order_placed`.
      track('coown_order_reserved', {
        asset_id: asset.id,
        side,
        units: quote.quantity,
        price_gbp: effectiveLimitPrice,
      });
      navigation.navigate('TradeConfirm', {
        assetId: asset.id,
        assetTitle: asset.title,
        assetImageUrl: asset.imageUrl,
        side,
        quantity: quote.quantity,
        totalValue: previewGrossNotional,
        fee: previewFee,
        netValue: previewTotal,
        orderMode,
        ticketOrderType,
        // P0.1: pass the backend order type and protection price
        backendOrderType,
        limitPriceGbp: effectiveLimitPrice,
        protectionPriceGbp: backendOrderType === 'protected_market' ? effectiveLimitPrice : undefined,
        averageFillPriceGbp: previewAvgFillPrice,
        worstPriceGbp: previewWorstPrice,
        estimatedFilledUnits: preview.estimatedFill.filledUnits,
        estimatedRemainingUnits: preview.estimatedFill.remainingUnits,
        reservationId: reserved.id,
        reservationExpiresAt: reserved.expiresAt,
        previewValidUntil: preview.validUntil,
        maxReserved1ze: reserved.reserved1zeUnits / 1000,
        marketDataTimestamp: orderBook?.serverTimestamp
          ?? asset.marketSnapshot?.sourceAsOf
          ?? asset.marketSnapshot?.asOf,
        feeRate,
        // Phase 2.5: duration (GFD / GTC90) for resting limit orders. The
        // shared RootStackParamList is owned by another team and does not yet
        // declare this field; the cast preserves type-safety for the known
        // params while forwarding the duration to the confirm screen.
        ticketDuration,
      } as RootStackParamList['TradeConfirm']);
      idempotencyKeyRef.current = null;
    } catch (error) {
      const parsed = parseApiError(error, 'Unable to prepare this order');
      show(parsed.message, 'error');
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) { navigation.goBack(); return; }
    navigation.navigate('AssetDetail', { assetId: tradeAssetId ?? '' });
  }, [navigation, tradeAssetId]);

  // ── Loading state ──
  const isMarketLoading = Boolean(tradeAssetId && !orderBook && !orderBookError);
  if (isLoading || isMarketLoading) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
        header={
          <FlagshipHeader
            title="Trade"
            onBack={handleBack}
          />
        }
      >
        <CoOwnTradeSkeleton />
      </FlagshipScreen>
    );
  }

  // ── Error state ──
  if (isError || !asset) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
        header={
          <FlagshipHeader
            title="Trade"
            onBack={handleBack}
          />
        }
      >
        <CoOwnStateCanvas
          variant="error"
          title="Item not found"
          subtitle="This Co-Own item may have been delisted."
          actionLabel="Back to Co-Own"
          onAction={() => navigation.navigate('CoOwnHub')}
        />
      </FlagshipScreen>
    );
  }

  const executableUnits = side === 'buy'
    ? visibleBook.asks.reduce((total, level) => total + level.size, 0)
    : visibleBook.bids.reduce((total, level) => total + level.size, 0);
  const maxUnits = side === 'sell'
    ? Math.min(maxOrderUnits, yourUnits, executableUnits || yourUnits)
    : Math.min(maxOrderUnits, executableUnits);
  // 1ZE is the canonical settlement unit. GBP/TVUSD are secondary references.
  const settlementLabel = '1ZE';

  return (
    <FlagshipScreen
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      header={
        <FlagshipHeader
          title={side === 'buy' ? 'Buy units' : 'Sell units'}
          subtitle={asset.title}
          onBack={handleBack}
        />
      }
    >
      <CoOwnOfflineBanner isOffline={isOffline} />
      <CoOwnReconciliationBanner
        isActive={Boolean(orderBook && orderBook.reconciliationState !== 'reconciled')}
      />

      {/* Compact value strip — spec 03 §3.2: last/bid/ask/spread one line.
          The "Last" cell shows the last settled trade price from the
          backend snapshot (or the legacy lastTradePriceGbp field). When
          no trade has settled yet, the cell is omitted so the strip shows
          "No trades yet" rather than mislabelling the reference price. */}
      {(() => {
        const lastTradePrice = asset.marketSnapshot?.lastExecutionPriceGbp ?? asset.lastTradePriceGbp ?? null;
        const lastTradeAt = asset.marketSnapshot?.lastExecutionAt ?? null;
        const lastAgeSeconds = lastTradeAt
          ? Math.max(0, Math.floor((Date.now() - new Date(lastTradeAt).getTime()) / 1000))
          : null;
        return lastTradePrice != null ? (
          <CoOwnValueStrip
            last={{ price: lastTradePrice, ageSeconds: lastAgeSeconds }}
            nav={asset.appraisalValueGbp && asset.totalUnits > 0 ? {
              pricePerUnit: asset.appraisalValueGbp / asset.totalUnits,
              valuedAt: asset.appraisalValuedAt ?? '—',
              method: asset.appraisalValuer ?? '—' } : undefined}
            premiumPct={asset.appraisalValueGbp && asset.totalUnits > 0
              ? ((asset.unitPriceGbp - (asset.appraisalValueGbp / asset.totalUnits)) / (asset.appraisalValueGbp / asset.totalUnits)) * 100
              : null}
          />
        ) : (
          <CoOwnValueStrip
            nav={asset.appraisalValueGbp && asset.totalUnits > 0 ? {
              pricePerUnit: asset.appraisalValueGbp / asset.totalUnits,
              valuedAt: asset.appraisalValuedAt ?? '—',
              method: asset.appraisalValuer ?? '—' } : undefined}
            premiumPct={asset.appraisalValueGbp && asset.totalUnits > 0
              ? ((asset.unitPriceGbp - (asset.appraisalValueGbp / asset.totalUnits)) / (asset.appraisalValueGbp / asset.totalUnits)) * 100
              : null}
          />
        );
      })()}

      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.content, { paddingBottom: scrollBottomPadding }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={Keyboard.dismiss}
      >
        {/* Buy/Sell selector — direction-tinted segments (broker
            convention): the active side takes the semantic direction
            colour so the order direction is legible at a glance and
            never colour-only (labels stay explicit). */}
        <View>
          <AppSegmentControl
            options={TRADE_SIDE_OPTIONS.map((opt) => ({
              ...opt,
              activeBackgroundColor: opt.value === 'buy' ? colors.coownUpSubtle : colors.coownDownSubtle,
              activeTextColor: opt.value === 'buy' ? colors.coownUp : colors.coownDown,
            }))}
            value={side}
            onChange={setSide}
            fullWidth
            style={styles.sideSwitcher}
          />
        </View>

        {/* Compliance alert */}
        {!eligibility.ok && (
          <View>
            <View style={[styles.alertCard, { backgroundColor: colors.dangerSubtle, borderColor: colors.dangerBorder }]}>
              <View style={styles.alertRow}>
                <AppIcon concept="warning" size="sm" color="dangerText" decorative />
                <Text style={[styles.alertTitle, { color: colors.dangerText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>Trading restricted</Text>
              </View>
              <Text style={[styles.alertText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{eligibility.message}</Text>
            </View>
          </View>
        )}

        {/* Rights incomplete alert — spec 10 §9.3: TBC blocks trading on live instruments */}
        {hasIncompleteRights && (
          <View>
            <View style={[styles.alertCard, { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder }]}>
              <View style={styles.alertRow}>
                <AppIcon name="document" size="sm" color="warningText" decorative />
                <Text style={[styles.alertTitle, { color: colors.warningText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>Rights incomplete</Text>
              </View>
              <Text style={[styles.alertText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                This instrument has rights rows marked "To be confirmed". Trading is blocked until all rights are confirmed.
              </Text>
              {/* WS5: surface TBC reason and ETA when the backend provides them. */}
              {asset?.rights?.tbcReason ? (
                <Text style={[styles.alertText, { color: colors.textSecondary, marginTop: Space.xs }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  Reason: {asset.rights.tbcReason}
                </Text>
              ) : null}
              {asset?.rights?.tbcEtaDate ? (
                <Text style={[styles.alertText, { color: colors.textSecondary, marginTop: Space.xs }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  Expected by {new Date(asset.rights.tbcEtaDate).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                </Text>
              ) : (
                <Text style={[styles.alertText, { color: colors.textMuted, marginTop: Space.xs }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  No confirmation date available.
                </Text>
              )}
            </View>
          </View>
        )}

        {featureFlags.isPaperMode && (
          <View style={[styles.paperBanner, { backgroundColor: colors.brandSubtle, borderColor: colors.brandBorder }]}>
            <AppIcon name="school-outline" size="xs" color="brand" decorative />
            <Text style={[styles.paperBannerText, { color: colors.textSecondary }]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              Paper trading — no real money is at risk. Orders simulate the full flow.
            </Text>
          </View>
        )}

        <View style={[
          styles.illustrativeBanner,
          {
            backgroundColor: canUseMarketSource ? colors.successSubtle : colors.warningSubtle,
            borderColor: canUseMarketSource ? colors.successBorder : colors.warningBorder },
        ]}>
          <AppIcon
            name={canUseMarketSource ? 'pulse-outline' : 'pause-circle-outline'}
            size="xs"
            color={canUseMarketSource ? 'successText' : 'warningText'}
            decorative
          />
          <Text style={[styles.illustrativeBannerText, { color: colors.textSecondary }]} numberOfLines={3} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {isPrimaryOfferingBuy
              ? 'Primary allocation price · executable units available'
              : marketIsAuthoritative
              ? `${orderBookStreaming ? 'Live depth' : 'Live snapshot'} · updated ${bookAgeSeconds}s ago`
              : orderBookError
                ? 'Live market unavailable — refreshing…'
                  : hasSequenceGap
                    ? 'Market data interrupted — refreshing…'
                    : 'Trading paused. Displayed depth is not an executable quote.'}
          </Text>
          {orderBookError ? (
            <AnimatedPressable
              onPress={() => { void refetchOrderBook(); }}
              accessibilityRole="button"
              accessibilityLabel="Retry live market data"
              style={styles.marketRetry}
              activeOpacity={0.65}
            >
              <Text style={[styles.marketRetryText, { color: colors.textPrimary }]}>Retry</Text>
            </AnimatedPressable>
          ) : null}
        </View>

        {/* Trade composer — product identity, availability, quote, reservation, expandable details */}
        <View>
          <CoOwnTradeComposer
            imageUri={asset.imageUrl}
            title={asset.title}
            side={side}
            mode={orderMode}
            units={quote.quantity}
            unitPriceLabel={formatCoOwnGbp(orderMode === 'limit' ? effectiveLimitPrice : headlineMarketPrice)}
            grossLabel={<CoOwnNumericText value={quote.grossValue} unit="GBP" size="priceList" align="right" />}
            feeLabel={<CoOwnNumericText value={quote.fee} unit="GBP" size="priceList" align="right" />}
            totalLabel={<CoOwnNumericText value={quote.netValue} unit="GBP" size="priceLarge" align="right" />}
            totalCaption={side === 'buy' ? `Including ${(feeRate * 100).toFixed(2).replace(/\.00$/, '')}% fee` : `After ${(feeRate * 100).toFixed(2).replace(/\.00$/, '')}% fee`}
            feeRate={feeRate}
            settlementLabel={settlementLabel}
            escrowPartner={asset?.escrowPartner ?? null}
            escrowTermsUrl={asset?.escrowTermsUrl ?? null}
            settlementEtaHours={asset?.settlementEtaHours ?? null}
            availableUnits={executableUnits}
            sellableUnits={yourUnits}
            maxUnits={maxUnits}
            orderType={ticketOrderType}
            protectionPrice={protectionPrice}
            fillEstimate={{
              avgFillPrice: fillEstimate.avgFillPrice,
              worstPrice: fillEstimate.worstPrice,
              unitsFilled: fillEstimate.unitsFilled,
              slippageBeyondDepth: fillEstimate.slippageBeyondDepth,
              gross: fillEstimate.gross }}
            depthContext={depthContext}
            duration={ticketDuration}
            postTradePreview={postTradePreview}
            rightsVersion={asset.rights?.version ? `v${asset.rights.version}` : undefined}
            // P0.3: Pass the book source so the composer shows truth language
            bookSource={orderBookError ? 'development-fallback' : (orderBook?.source ?? 'development-fallback')}
          >
            {/* ── Unified order ticket ──
                Integrated directly above the quote breakdown so input precedes output.
                Flat canvas composition with hairline separators per Anti-AI policy. */}
            <View style={styles.ticketCard}>
              {/* Order type */}
              <Text style={[styles.inputLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={1.4}>Order type</Text>
              <AppSegmentControl
                options={ORDER_TYPE_OPTIONS}
                value={ticketOrderType}
                onChange={setTicketOrderType}
                fullWidth
              />
            <Text style={[styles.marketHint, { color: colors.textMuted }]} numberOfLines={3} maxFontSizeMultiplier={1.4}>
              {ticketOrderType === 'protected_instant'
                ? `${side === 'buy' ? 'Buy' : 'Sell'} available units within your price limit. Any unfilled amount is canceled.`
                : `${side === 'buy' ? 'Buy' : 'Sell'} at your limit or ${side === 'buy' ? 'lower' : 'higher'}. The order stays open until filled or expired.`}
            </Text>

            <View style={[styles.ticketDivider, { backgroundColor: colors.border }]} />

            {/* Quantity + availability context */}
            <View style={styles.ticketRow}>
              <View style={styles.ticketFieldWrap}>
                <Text style={[styles.inputLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={1.4}>Quantity</Text>
                <AppInput
                  value={quantityInput}
                  onChangeText={(v) => setQuantityInput(sanitizeTradeQuantityInput(v, maxOrderUnits))}
                  keyboardType="number-pad"
                  placeholder="1"
                  suffix="units"
                  accessibilityLabel="Trade quantity"
                />
                <View style={styles.quickPresetRow}>
                  {[1, 5, 10].filter((q) => q <= maxUnits || maxUnits === 0).map((preset) => (
                    <AnimatedPressable
                      key={preset}
                      onPress={() => {
                        haptic.light();
                        setQuantityInput(String(preset));
                      }}
                      style={[
                        styles.quickPresetChip,
                        {
                          backgroundColor: quantityInput === String(preset) ? colors.brandSubtle : colors.surfaceAlt,
                          borderColor: quantityInput === String(preset) ? colors.brand : colors.border,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`Set ${preset} units`}
                      scaleValue={0.97}
                    >
                      <Text
                        style={[
                          styles.quickPresetText,
                          { color: quantityInput === String(preset) ? colors.brand : colors.textPrimary },
                        ]}
                      >
                        {preset}
                      </Text>
                    </AnimatedPressable>
                  ))}
                  {maxUnits > 0 ? (
                    <AnimatedPressable
                      onPress={() => {
                        haptic.light();
                        setQuantityInput(String(maxUnits));
                      }}
                      style={[
                        styles.quickPresetChip,
                        {
                          backgroundColor: quantityInput === String(maxUnits) ? colors.brandSubtle : colors.surfaceAlt,
                          borderColor: quantityInput === String(maxUnits) ? colors.brand : colors.border,
                        },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`Set maximum ${maxUnits} units`}
                      scaleValue={0.97}
                    >
                      <Text
                        style={[
                          styles.quickPresetText,
                          { color: quantityInput === String(maxUnits) ? colors.brand : colors.textPrimary },
                        ]}
                      >
                        Max ({maxUnits})
                      </Text>
                    </AnimatedPressable>
                  ) : null}
                </View>
              </View>
              <View style={styles.ticketContextCol}>
                <View style={styles.contextItem}>
                  <Text style={[styles.contextLabel, { color: colors.textMuted }]}>Executable</Text>
                  <Text style={[styles.contextValue, { color: colors.textPrimary }]}>
                    {executableUnits}
                  </Text>
                </View>
                <View style={styles.contextItem}>
                  <Text style={[styles.contextLabel, { color: colors.textMuted }]}>You own</Text>
                  <Text style={[styles.contextValue, { color: yourUnits > 0 ? colors.brand : colors.textPrimary }]}>
                    {yourUnits}
                  </Text>
                </View>
                <View style={styles.contextItem}>
                  <Text style={[styles.contextLabel, { color: colors.textMuted }]}>Fee</Text>
                  <Text style={[styles.contextValue, { color: colors.textPrimary }]}>{(feeRate * 100).toFixed(2).replace(/\.00$/, '')}%</Text>
                </View>
              </View>
            </View>

            <View style={[styles.ticketDivider, { backgroundColor: colors.border }]} />

            {/* Every order is capped: protected instant is a marketable limit. */}
            <View style={styles.limitRow}>
              <Text style={[styles.inputLabel, { color: colors.textMuted }]} numberOfLines={1}>
                {ticketOrderType === 'protected_instant'
                  ? (side === 'buy' ? 'Maximum price per unit · GBP' : 'Minimum price per unit · GBP')
                  : 'Limit price · GBP'}
              </Text>
              <View style={[styles.modePill, { backgroundColor: colors.brand }]}>
                <Text style={[styles.modePillText, { color: colors.background }]} numberOfLines={1}>
                  Capped
                </Text>
              </View>
            </View>
            <AppInput
              value={ticketOrderType === 'protected_instant'
                ? (protectedLimitPrice > 0 ? String(protectedLimitPrice) : '')
                : offerPriceInput}
              onChangeText={(v) => setOfferPriceInput(sanitizeTradePriceInput(v))}
              keyboardType="decimal-pad"
              placeholder={ticketOrderType === 'protected_instant' ? 'Waiting for live ask or bid' : 'Enter limit price'}
              editable={ticketOrderType === 'limit'}
              accessibilityLabel={ticketOrderType === 'protected_instant'
                ? (side === 'buy' ? 'Maximum price per unit in GBP' : 'Minimum price per unit in GBP')
                : 'Limit price in GBP'}
            />
            <Text style={[styles.marketHint, { color: colors.textMuted }]} numberOfLines={3}>
              {ticketOrderType === 'protected_instant'
                ? (protectedLimitPrice > 0
                  ? `${side === 'buy' ? 'Buy up to' : 'Sell up to'} ${quantityInput || 1} units. ${side === 'buy' ? 'Maximum' : 'Minimum'} price per unit: ${formatCoOwnGbp(protectedLimitPrice)}. Any unfilled quantity is cancelled immediately.`
                  : 'Waiting for a live quote to set your price limit.')
                : `${side === 'buy' ? 'Buy' : 'Sell'} ${quantityInput || 1} units at ${formatCoOwnGbp(effectiveLimitPrice)} or ${side === 'buy' ? 'lower' : 'higher'}. The order stays open until expiry.`}
            </Text>

            {/* Duration — only for limit orders */}
            {ticketOrderType === 'limit' && (
              <>
                <View style={[styles.ticketDivider, { backgroundColor: colors.border }]} />
                <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Duration</Text>
                <View style={styles.durationRow}>
                  <AnimatedPressable
                    onPress={() => setTicketDuration('GFD')}
                    style={[
                      styles.durationChip,
                      {
                        backgroundColor: ticketDuration === 'GFD' ? colors.brand : colors.surfaceAlt,
                        borderColor: colors.border },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Good for day"
                    accessibilityState={{ selected: ticketDuration === 'GFD' }}
                    scaleValue={0.97}
                    hapticFeedback="light"
                  >
                    <Text style={[styles.durationText, { color: ticketDuration === 'GFD' ? colors.background : colors.textSecondary }]}>
                      GFD
                    </Text>
                  </AnimatedPressable>
                  <AnimatedPressable
                    onPress={() => setTicketDuration('GTC90')}
                    style={[
                      styles.durationChip,
                      {
                        backgroundColor: ticketDuration === 'GTC90' ? colors.brand : colors.surfaceAlt,
                        borderColor: colors.border },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Good till cancelled, 90 days"
                    accessibilityState={{ selected: ticketDuration === 'GTC90' }}
                    scaleValue={0.97}
                    hapticFeedback="light"
                  >
                    <Text style={[styles.durationText, { color: ticketDuration === 'GTC90' ? colors.background : colors.textSecondary }]}>
                      GTC 90d
                    </Text>
                  </AnimatedPressable>
                </View>
              </>
            )}
          </View>
        </CoOwnTradeComposer>
      </View>

        {/* Phase 6: Concierge CTA — shown when the market is thin (no opposite side) */}
        {visibleBook.asks.length === 0 && side === 'buy' && (
          <View>
            <CoOwnConciergeCTA
              reason="no_opposite_side"
              assetTitle={asset?.title}
              onRequestQuote={() => navigation.navigate('HelpSupport')}
              onContactConcierge={() => navigation.navigate('HelpSupport')}
            />
          </View>
        )}
        {visibleBook.bids.length === 0 && side === 'sell' && (
          <View>
            <CoOwnConciergeCTA
              reason="no_opposite_side"
              assetTitle={asset?.title}
              onRequestQuote={() => navigation.navigate('HelpSupport')}
              onContactConcierge={() => navigation.navigate('HelpSupport')}
            />
          </View>
        )}

        {/* Risk disclosure */}
        <View>
          <CoOwnRiskDisclosure />
        </View>
      </KeyboardAwareScrollView>

      {/* Sticky action dock — thin-market substitution per spec §05 */}
      <CoOwnStickyActionDock>
        {isThinMarket ? (
          <View style={styles.thinMarketDock}>
            <AppButton
              title="Contact concierge"
              icon={<AppIcon name="inbox" size="compact" color="background" decorative />}
              onPress={() => navigation.navigate('HelpSupport')}
              variant="primary"
              size="lg"
              hapticFeedback="medium"
              accessibilityLabel="Contact concierge for thin market assistance"
              style={styles.submitBtn}
            />
          </View>
        ) : (
          <View style={styles.submitDockWrap}>
            <AppButton
              title={`Review ${side} order`}
              icon={<AppIcon concept="forward" variant="filled" size="compact" color="background" decorative />}
              onPress={handleSubmit}
              disabled={!canSubmit || isSubmittingOrder}
              variant="primary"
              size="lg"
              hapticFeedback="medium"
              accessibilityLabel={`Review ${side} order${submitDisabledReason ? ` — ${submitDisabledReason}` : ''}`}
              // Direction-tinted CTA (broker convention): buy=green,
              // sell=red. `colors.background` text reads on both the
              // light-pastel dark-theme and deep light-theme direction
              // tokens.
              style={[
                styles.submitBtn,
                {
                  backgroundColor: side === 'buy' ? colors.coownUp : colors.coownDown,
                  borderColor: side === 'buy' ? colors.coownUp : colors.coownDown,
                },
              ]}
            />
            {!canSubmit && submitDisabledReason && (
              <Text style={[styles.submitDisabledReason, { color: colors.textMuted }]} numberOfLines={1}>
                {submitDisabledReason}
              </Text>
            )}
          </View>
        )}
      </CoOwnStickyActionDock>
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  // ── Content padding — 24pt top for calm breathing room ──
  // Per spec 11_COOWN: "24pt between sections." The trade surface should
  // feel calm and deliberate, not cramped.
  content: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg },
  // ── Buy/Sell selector — 24pt section spacing after ──
  sideSwitcher: {
    marginBottom: Space.lg },
  // ── Alert card — calm, professional warning surface ──
  // Per spec 11_COOWN: "Clean, calm, trustworthy." Alert uses subtle
  // semantic background, not aggressive red. 24pt section spacing.
  alertCard: {
    borderRadius: RadiusRoleValue.contentBlock,
    padding: Space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: Space.lg },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginBottom: Space.xs,
    minWidth: 0,
    flexShrink: 1 },
  // Alert title uses bodyEmphasis (15/21/600) for clear hierarchy.
  alertTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    flexShrink: 1,
    minWidth: 0 },
  // Alert text uses body (14/20/400) for readable explanation.
  alertText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.body.letterSpacing },
  paperBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    marginBottom: Space.sm },
  paperBannerText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  // ── Illustrative banner — calm market status indicator ──
  // Per spec 11_COOWN: "Calm presentation." Subtle background, not aggressive.
  // Uses semantic colors (success/warning) only for status truth.
  // 24pt section spacing after.
  illustrativeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: Space.lg },
  illustrativeBannerText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing },
  marketRetry: {
    minHeight: Control.row,
    justifyContent: 'center',
    paddingHorizontal: Space.xs },
  marketRetryText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // ── Unified order ticket — the one dominant panel ──
  // Per AGENTS.md §4: one dominant non-media panel above the fold.
  // Per spec 11_COOWN: "One-dimensional decision surface." Calm, clear,
  // trustworthy. 24pt section spacing. Generous internal padding (24pt).
  // Hairline border, not heavy chrome.
  ticketCard: {
    paddingVertical: Space.sm,
    gap: Space.md },
  // ── Ticket divider — hairline separator between sections ──
  // Per AGENTS.md stroke grammar: separators are hairline.
  ticketDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Space.sm },
  ticketRow: {
    flexDirection: 'row',
    gap: Space.md },
  ticketFieldWrap: {
    flex: 1,
    gap: Space.xs },
  // ── Context column — compact market context beside quantity ──
  // Per spec 11_COOWN: "Calm, clear, professional." Context values use
  // Numeric.numericMeta (13/18/600) with tabular-nums for stable alignment.
  ticketContextCol: {
    width: Space.xxl * 2 + Space.xs,
    gap: Space.sm,
    paddingTop: Space.sm },
  contextItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center' },
  // Context labels use captionElevated for quiet hierarchy.
  contextLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // Context values use numericMeta with tabular-nums — per spec 11_COOWN:
  // "Monetary and unit quantities never change width erratically."
  contextValue: {
    fontSize: Numeric.numericMeta.size,
    lineHeight: Numeric.numericMeta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: Numeric.numericMeta.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  // ── Input labels — captionElevated for quiet, professional hierarchy ──
  // Per Design.md: "Labels: TypographyV2.meta."
  inputLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // ── Limit row — label + capped pill ──
  limitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minWidth: 0,
    gap: Space.sm },
  // Capped pill — semantic truth, not decoration. Shows the order is
  // price-protected, which is a material fact for the user.
  modePill: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: RadiusRoleValue.pillAvatar,
    flexShrink: 0 },
  modePillText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.bold,
    letterSpacing: LetterSpacing.wide + 0.28,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  // Quick preset chips — fast, one-tap unit selection
  quickPresetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xs,
    flexWrap: 'wrap',
  },
  quickPresetChip: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: RadiusRoleValue.pillAvatar,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickPresetText: {
    fontSize: TypographyV2.caption.size,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.caption.letterSpacing,
  },
  // Max link — quiet, professional quick-fill action. Tabular-nums.
  maxLink: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing,
    alignSelf: 'flex-start',
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  // Market hint — calm, professional explanation text.
  marketHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing },
  submitBtn: {
    flex: 1 },
  submitDockWrap: {
    width: '100%',
    gap: Space.xs },
  // ── Submit disabled reason — calm, professional feedback ──
  // Per spec 11_COOWN: "Financial error never resolves via toast alone."
  // Shows the reason inline below the button.
  submitDisabledReason: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textAlign: 'center' },
  thinMarketDock: {
    width: '100%' },
  // ── Duration selector — calm, professional chips ──
  // Per spec 11_COOWN: "Clean, calm, trustworthy." Selected state uses
  // colors.brand fill, unselected uses surfaceAlt. Tabular-nums for text.
  durationRow: {
    flexDirection: 'row',
    gap: Space.sm },
  durationChip: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderRadius: RadiusRoleValue.pillAvatar,
    borderWidth: StyleSheet.hairlineWidth },
  durationText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.body.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] } });
