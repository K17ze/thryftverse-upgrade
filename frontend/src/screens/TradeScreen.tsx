import React, { useRef } from 'react';
import { View, Text, StyleSheet, Keyboard, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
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
  describeTradeBlockReason,
  sanitizeTradePriceInput,
  sanitizeTradeQuantityInput,
  CO_OWN_MAX_UNITS,
  TradeSide,
  TradeEligibility,
  estimateFill,
  computeDepthWithinBand,
  isBookFresh,
  isEligibilityEvidenceCurrent } from '../utils/tradeFlow';
import { parseApiError } from '../lib/apiClient';
import { OFFLINE_WRITE_QUEUED_CODE } from '../lib/offlineQueue';
import { loadCoOwnSellAvailability, loadCoOwnTradeInitialData, getCoOwnSellOrderCap } from '../utils/coOwnSellAvailability';
import { getCoOwnBuyOrderCap, shouldUseThinMarketConcierge } from '../utils/coOwnTradeTicket';
import { getCoOwnFeeReviewBlock, resolveCoOwnFeeEvidence } from '../utils/coOwnFeeEvidence';
import { parseCoOwnPreviewGbp, parseCoOwnPreviewMoney } from '../utils/coOwnPreviewMoney';
import { coOwnEligibilityRecovery } from '../utils/coOwnComplianceDenials';
import { acceptActiveRiskDisclosure, RiskDisclosureUnavailableError } from '../services/complianceApi';
import { BottomSheet } from '../components/BottomSheet';
import {
  fetchCoOwnAssetById,
  fetchCoOwnEligibility,
  fetchCoOwnPolicy,
  previewCoOwnOrder,
  reserveCoOwnOrder,
  type CoOwnEligibilityResult,
  type MarketCoOwnAsset } from '../services/marketApi';
import { describeProtectionPrice } from '../../../packages/domain/coownProtectedBand';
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
  type CoOwnTicketOrderType,
  type CoOwnTicketDuration } from '../components/coown';
import { CoOwnNumericText } from '../components/ui/CoOwnNumericText';
import { createStableId } from '../utils/createStableId';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { useConnectivity } from '../hooks/useConnectivity';
import { FEE_RATE_PERCENT_DIGITS, formatCoOwnQuoteGbp, formatRatePercent } from '../utils/currency';
import { ageSecondsFromTimestamp, formatQuoteAge } from '../utils/quoteAge';
import { formatFullCount } from '../utils/numberFormat';
import { formatFullDate } from '../utils/dateFormat';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { useCoOwnFeatureFlags } from '../hooks/useCoOwnFeatureFlags';
import { track } from '../analytics/track';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useCoOwnOrderBookStream } from '../hooks/useCoOwnOrderBookStream';
import { COOWN_DEFAULT_TIME_IN_FORCE } from '../../../packages/contracts/coown.js';


type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'Trade'>;

/* The side and order-type selectors carry copy, so they belong to the render.
 * Built at module scope they were read once when this file was imported: a
 * language change left the segment controls showing the previous language until
 * the app restarted. */
type Translate = ReturnType<typeof useAppTranslation>['t'];

function tradeSideOptions(t: Translate): Array<{ value: TradeSide; label: string; accessibilityLabel: string }> {
  return [
    { value: 'buy', label: t('trade.side.buy'), accessibilityLabel: t('trade.side.buyA11y') },
    { value: 'sell', label: t('trade.side.sell'), accessibilityLabel: t('trade.side.sellA11y') },
  ];
}

// Phase 2.5: order-type selector options
function orderTypeOptions(t: Translate): Array<{ value: CoOwnTicketOrderType; label: string; accessibilityLabel: string }> {
  return [
    { value: 'protected_instant', label: t('trade.orderType.protectedInstant'), accessibilityLabel: t('trade.orderType.protectedInstantA11y') },
    { value: 'limit', label: t('trade.orderType.limit'), accessibilityLabel: t('trade.orderType.limitA11y') },
  ];
}

/** Prefer the backend's four-decimal string; accept a valid legacy number. */
function exactGbp(str?: string | null, num?: number): number | undefined {
  return parseCoOwnPreviewGbp(str, num) ?? undefined;
}

export default function TradeScreen() {
  useScreenCaptureProtection();
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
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
  // Bumped when a denial recovery resolves (disclosure accepted, or the
  // screen regains focus from the verification flow) so the advisory probe
  // re-reads and the alert clears against the new decision instead of the
  // stale denial.
  const [eligibilityRefreshNonce, setEligibilityRefreshNonce] = React.useState(0);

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
  const [yourUnits, setYourUnits] = React.useState<number | null>(null);
  const [sellableUnits, setSellableUnits] = React.useState<number | null>(null);
  const [isRefreshingSellAvailability, setIsRefreshingSellAvailability] = React.useState(false);
  const holdingsRequestTokenRef = useRef(0);
  const hasFocusedTradeRef = useRef(false);
  const [isLoading, setIsLoading] = React.useState(true);
  const [assetLoadErrorScopeKey, setAssetLoadErrorScopeKey] = React.useState<object | null>(null);
  const [assetLoadAttempt, setAssetLoadAttempt] = React.useState(0);
  const [assetLoadScopeKey, setAssetLoadScopeKey] = React.useState<object | null>(null);
  const [eligibilityScopeKey, setEligibilityScopeKey] = React.useState<object | null>(null);

  const tradeAssetId = route.params?.assetId;
  const tradeScopeIdentity = JSON.stringify([tradeAssetId ?? null, currentUser?.id ?? null, assetLoadAttempt]);
  const [tradeScope, setTradeScope] = React.useState(() => ({ identity: tradeScopeIdentity, key: {} }));
  const currentTradeScope = tradeScope.identity === tradeScopeIdentity
    ? tradeScope
    : { identity: tradeScopeIdentity, key: {} };
  if (tradeScope !== currentTradeScope) {
    // Render-phase state adjustment is committed atomically with the new
    // route/account. It avoids mutating a ref during a potentially aborted
    // concurrent render while keeping the guard synchronous.
    setTradeScope(currentTradeScope);
  }
  const tradeScopeKey = currentTradeScope.key;
  // Route params can change before the loading effect runs. Never let the
  // previous instrument or account's data remain actionable for the new scope.
  const hasCurrentAsset = Boolean(
    tradeAssetId && asset?.id === tradeAssetId && assetLoadScopeKey === tradeScopeKey,
  );
  const hasCurrentLoadError = Boolean(tradeAssetId && assetLoadErrorScopeKey === tradeScopeKey);
  const currentOwnedUnits = assetLoadScopeKey === tradeScopeKey ? yourUnits : null;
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
    if (!tradeAssetId) { setIsLoading(false); setAssetLoadErrorScopeKey(null); return; }
    let cancelled = false;
    const holdingsRequestToken = ++holdingsRequestTokenRef.current;
    setIsLoading(true);
    setAssetLoadErrorScopeKey(null);

    loadCoOwnTradeInitialData(tradeAssetId, currentUser?.id)
      .then(({ asset: fetchedAsset, holdings }) => {
        if (cancelled) return;
        if (fetchedAsset.id !== tradeAssetId) {
          setAssetLoadErrorScopeKey(tradeScopeKey);
          return;
        }
        setAsset(fetchedAsset);
        if (holdingsRequestToken === holdingsRequestTokenRef.current) {
          // Holdings are only required for selling. A missing balance blocks
          // sells through the existing fail-closed state, while a valid asset
          // response remains usable for buys.
          setYourUnits(holdings?.ownedUnits ?? null);
          setSellableUnits(holdings?.sellableUnits ?? null);
        }
        setAssetLoadScopeKey(tradeScopeKey);
      })
      .catch(() => {
        if (cancelled) return;
        // Asset detail is required for either side of the trade.
        setAssetLoadErrorScopeKey(tradeScopeKey);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
      if (holdingsRequestToken === holdingsRequestTokenRef.current) holdingsRequestTokenRef.current += 1;
    };
  }, [tradeAssetId, currentUser?.id, assetLoadAttempt, tradeScopeKey]);

  // A sell reservation is created before the confirmation screen. Refresh on
  // return so the ticket does not reuse the pre-reservation sell balance.
  const refreshSellAvailability = React.useCallback(async () => {
    const userId = currentUser?.id;
    const assetId = tradeAssetId;
    if (!userId || !assetId) return;
    const token = ++holdingsRequestTokenRef.current;
    setIsRefreshingSellAvailability(true);
    setYourUnits(null);
    setSellableUnits(null);
    try {
      const availability = await loadCoOwnSellAvailability(userId, assetId);
      if (
        token !== holdingsRequestTokenRef.current
        || useStore.getState().currentUser?.id !== userId
      ) return;
      setYourUnits(availability.ownedUnits);
      setSellableUnits(availability.sellableUnits);
    } catch {
      if (token === holdingsRequestTokenRef.current) {
        setYourUnits(null);
        setSellableUnits(null);
      }
    } finally {
      if (token === holdingsRequestTokenRef.current) setIsRefreshingSellAvailability(false);
    }
  }, [currentUser?.id, tradeAssetId]);

  useFocusEffect(React.useCallback(() => {
    if (!hasFocusedTradeRef.current) {
      hasFocusedTradeRef.current = true;
      return undefined;
    }
    void refreshSellAvailability();
    return () => {
      holdingsRequestTokenRef.current += 1;
      setIsRefreshingSellAvailability(false);
    };
  }, [refreshSellAvailability]));

  // Fetch server-authoritative eligibility for the loaded asset. The result
  // is advisory — it powers the disabled state and reason copy. The backend
  // re-evaluates eligibility transactionally at order placement, so a stale
  // or tampered value here can never authorise a trade. Re-fetches when the
  // server-issued expiry lapses while the screen is mounted.
  React.useEffect(() => {
    if (!tradeAssetId) return;
    let cancelled = false;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let expiryTimer: ReturnType<typeof setTimeout> | null = null;

    const loadEligibility = () => {
      fetchCoOwnEligibility(tradeAssetId)
        .then((result) => {
          if (cancelled) return;
          setEligibilityResult(result);
          setEligibilityScopeKey(tradeScopeKey);
          const expiresAtMs = Date.parse(result.expiresAt);
          const remainingMs = expiresAtMs - Date.now();
          // Drop the advisory result at its server expiry even if the next
          // request is delayed or the component receives no other updates.
          if (expiryTimer) clearTimeout(expiryTimer);
          expiryTimer = setTimeout(() => {
            if (cancelled) return;
            setEligibilityResult(null);
            setEligibilityScopeKey(null);
          }, Number.isFinite(remainingMs) ? Math.max(0, remainingMs) : 0);
          // Re-fetch shortly after expiry; malformed expiries use a bounded
          // retry rather than producing a zero-delay loop.
          const nextDelay = Number.isFinite(remainingMs)
            ? Math.max(10_000, Math.min(remainingMs + 2_000, 60 * 60_000))
            : 30_000;
          if (refreshTimer) clearTimeout(refreshTimer);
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
      if (expiryTimer) clearTimeout(expiryTimer);
    };
  }, [tradeAssetId, currentUser?.id, assetLoadAttempt, tradeScopeKey, eligibilityRefreshNonce]);

  // ── Compliance-denial recovery ──
  // The restricted alert is a dead end unless the denial is
  // self-resolvable: the KYC family routes to identity verification (a
  // pushed screen — Back returns to this ticket); the risk-disclosure
  // code opens the same accept flow AssetDetailScreen runs — the consent
  // mutation records the server-side user_consents row that satisfies the
  // eligibility gate, and the local flag is only a UX cache. The mapping
  // keys off the probe's machine codes, never its prose
  // (coOwnComplianceDenials); non-resolvable denials (sanctions, trading
  // disabled, jurisdiction, limits) keep the alert text-only.
  const updateCoOwnCompliance = useStore((s) => s.updateCoOwnCompliance);
  const coOwnCompliance = useStore((s) => s.coOwnCompliance);
  const [riskDisclosureVisible, setRiskDisclosureVisible] = React.useState(false);
  const [riskAckSubmitting, setRiskAckSubmitting] = React.useState(false);
  const hasFocusedEligibilityRef = React.useRef(false);

  // Returning from a recovery flow (identity verification) re-fetches the
  // advisory probe so a resolved denial clears promptly instead of waiting
  // out the 5-minute TTL.
  useFocusEffect(React.useCallback(() => {
    if (!hasFocusedEligibilityRef.current) {
      hasFocusedEligibilityRef.current = true;
      return undefined;
    }
    setEligibilityRefreshNonce((nonce) => nonce + 1);
    return undefined;
  }, []));

  const handleAcceptRiskDisclosure = React.useCallback(async () => {
    if (riskAckSubmitting) return;
    const userId = currentUser?.id;
    if (!userId) {
      show(t('trade.error.signInRequired'), 'error');
      return;
    }
    setRiskAckSubmitting(true);
    try {
      const { document } = await acceptActiveRiskDisclosure(userId, {
        assetId: tradeAssetId,
        surface: 'trade_risk_disclosure',
      });
      updateCoOwnCompliance({
        riskDisclosureAccepted: true,
        riskDisclosureDocumentId: document.id,
        riskDisclosureVersion: document.version,
      });
      setRiskDisclosureVisible(false);
      // Re-read the advisory probe now so the alert clears against the
      // recorded consent rather than the denial that preceded it.
      setEligibilityRefreshNonce((nonce) => nonce + 1);
    } catch (error) {
      const parsed = parseApiError(error, t('trade.riskAck.failed'));
      if (parsed.code === OFFLINE_WRITE_QUEUED_CODE) {
        // The consent write was queued for replay — the honest state is
        // "not yet recorded": the flag stays unset and the sheet stays
        // open. The server records consent when the queue flushes.
        show(parsed.message, 'info');
      } else {
        show(
          error instanceof RiskDisclosureUnavailableError
            ? error.message
            : t('trade.riskAck.failed'),
          'error'
        );
      }
    } finally {
      setRiskAckSubmitting(false);
    }
  }, [currentUser?.id, riskAckSubmitting, show, t, tradeAssetId, updateCoOwnCompliance]);

  const marketPrice = asset ? asset.unitPriceGbp : 0;
  // The API currently returns the platform fee schedule on each asset. Keep
  // missing/null distinct from a valid 0% rate so a partial contract response
  // cannot silently become a priced quote.
  const feeEvidence = resolveCoOwnFeeEvidence(asset?.tradingFeeRate);
  const feeRate = feeEvidence.rate;
  const quoteFeeRate = feeEvidence.calculationRate;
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
  // The same protected-market rule the browser client and the API gate use:
  // packages/domain/coownProtectedBand.js. A buy with no ask side is a primary offering, so its
  // bound is measured from the issue price; a sell with no bid side gets no bound rather than an
  // invented one.
  const protection = describeProtectionPrice({
    side,
    bestBidGbp: bestBid,
    bestAskGbp: bestAsk,
    assetReferenceGbp: side === 'buy' && isPrimaryOffering ? marketPrice : null,
  });
  const protectedReferencePrice = protection.referenceGbp ?? 0;
  const protectedLimitPrice = protection.boundGbp ?? 0;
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
    // The same four structured rights fields (economic/voting/exit/fee), read
    // directly. Building display-labelled rows to throw the labels away produced
    // four hard-coded English strings for a boolean, and left `label` unused.
    return [
      asset.rights?.economicRights,
      asset.rights?.votingRights,
      asset.rights?.exitRights,
      asset.rights?.feeRights,
    ].some((answer) => !answer);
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
      feeRate: quoteFeeRate }),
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
    if (currentOwnedUnits === null) return undefined;
    const unitsAfter = side === 'buy' ? currentOwnedUnits + quote.quantity : currentOwnedUnits - quote.quantity;
    const outstandingUnits = asset?.totalUnits ?? 0;
    const ownershipPct = outstandingUnits > 0 ? (unitsAfter / outstandingUnits) * 100 : 0;
    return { unitsAfter, ownershipPct, outstandingUnits };
  }, [side, quote.quantity, currentOwnedUnits, asset?.totalUnits]);

  // Advisory only — the backend re-evaluates eligibility transactionally before any money mutation.
  // Map the server-evidenced result into the TradeEligibility shape consumed by the UI helpers.
  const eligibility: TradeEligibility = (() => {
    if (!asset) return { ok: false, message: t('trade.error.assetNotFound') };
    if (!isEligibilityEvidenceCurrent(
      eligibilityResult,
      eligibilityScopeKey,
      tradeScopeKey,
    ) || !eligibilityResult) return { ok: false, message: t('trade.error.reconnectToReview') };
    if (eligibilityResult.eligible) return { ok: true };
    return { ok: false, message: eligibilityResult.message ?? t('trade.error.notEligible') };
  })();
  // The ONE recovery the restricted alert may offer, keyed off the
  // probe's machine codes (never its prose): null when the evidence
  // isn't current, when the asset itself hasn't loaded (the alert's
  // message would be the asset's, not the decision's), or when no code
  // in the list has an in-app fix.
  const denialRecovery = React.useMemo(() => {
    if (eligibility.ok || !asset) return null;
    if (!isEligibilityEvidenceCurrent(eligibilityResult, eligibilityScopeKey, tradeScopeKey)) {
      return null;
    }
    return coOwnEligibilityRecovery(eligibilityResult?.reasonCodes);
  }, [asset, eligibility.ok, eligibilityResult, eligibilityScopeKey, tradeScopeKey]);
  // The age comes from the shared primitive, which is the only place that
  // decides whether an age reads as seconds, minutes, hours or days. The band
  // used to write `${bookAgeSeconds}s ago` itself: an eleven-minute quote read
  // as "660s ago" in every language.
  const bookAgeSeconds = ageSecondsFromTimestamp(orderBook?.serverTimestamp);
  const bookAgeLabel = bookAgeSeconds == null ? null : formatQuoteAge(bookAgeSeconds, t, 'compact');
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
  const canSubmit = feeRate !== null
    && isTradeSubmitEnabled({ assetFound: !!asset, eligibility, quote, maxUnits: maxOrderUnits })
    && !hasIncompleteRights
    && canUseMarketSource
    && !isOffline
    && (side !== 'sell' || (sellableUnits !== null && sellableUnits > 0 && quote.quantity <= sellableUnits));
  const submitDisabledReason = React.useMemo(() => {
    if (!featureFlags.canPlaceOrders) return t('trade.blocked.tradingUnavailable');
    const feeReviewBlockKey = getCoOwnFeeReviewBlock(feeRate);
    if (feeReviewBlockKey) return t(feeReviewBlockKey);
    if (side === 'sell' && sellableUnits === null) {
      return isRefreshingSellAvailability ? t('trade.blocked.checkingSell') : t('trade.blocked.sellAvailabilityUnavailable');
    }
    if (side === 'sell' && sellableUnits === 0) return t('trade.blocked.noSellableUnits');
    if (side === 'sell' && sellableUnits !== null && quote.quantity > sellableUnits) {
      return t('trade.blocked.maxSellableUnits', { max: formatFullCount(sellableUnits) });
    }
    const tradeReason = getTradeSubmitDisabledReason({ assetFound: !!asset, eligibility, quote, hasIncompleteRights, maxUnits: maxOrderUnits });
    if (tradeReason) return describeTradeBlockReason(tradeReason, t);
    if (featureFlags.maxOrderSize !== null && quote.quantity > featureFlags.maxOrderSize) {
      return t('trade.blocked.maxPerOrder', { max: formatFullCount(featureFlags.maxOrderSize) });
    }
    if (isOffline) return t('trade.error.reconnectToReview');
    if (isPrimaryOffering && side === 'buy') {
      if (isForegroundStale || orderBookError) return t('trade.blocked.primaryAllocationUnavailable');
      if (orderBook && orderBook.source !== 'live') return t('trade.error.liveDataUnavailable');
      if (orderBook && orderBook.reconciliationState !== 'reconciled') return t('trade.error.reconciliationInProgress');
      return null;
    }
    if (orderBookError) return t('trade.blocked.quoteError');
    if (hasSequenceGap) return t('trade.blocked.sequenceGap');
    if (orderBook?.source !== 'live') return t('trade.error.liveDataUnavailable');
    if (orderBook.reconciliationState !== 'reconciled') return t('trade.error.reconciliationInProgress');
    if (!isBookFresh(orderBook, Date.now(), orderBook?.stalenessThresholdSeconds)) return t('trade.error.timestampUnavailable');
    return null;
  }, [asset, eligibility, feeRate, hasIncompleteRights, isForegroundStale, isOffline, isPrimaryOffering, lastSequence, orderBook, quote, orderBookError, side, sellableUnits, isRefreshingSellAvailability, hasSequenceGap, featureFlags.canPlaceOrders, featureFlags.maxOrderSize, t]);

  // The dock names the side the user is committing to. The title and its
  // accessible name used to splice the raw enum string into user-facing copy,
  // which no translation can reach and which read as a developer label.
  const reviewTitle = t(side === 'buy' ? 'trade.review.buy' : 'trade.review.sell');
  const reviewA11y = submitDisabledReason
    ? t(side === 'buy' ? 'trade.review.buyWithReason' : 'trade.review.sellWithReason', { reason: submitDisabledReason })
    : reviewTitle;

  // Protected-instant orders need executable opposite depth. Limit orders
  // can rest in an empty book, so they always retain the review path.
  const isThinMarket = shouldUseThinMarketConcierge({
    side,
    orderMode: ticketOrderType,
    isPrimaryOffering,
    bidLevelCount: visibleBook.bids.length,
    askLevelCount: visibleBook.asks.length,
  });

  const haptic = useHaptic();

  const handleSubmit = async () => {
    if (isSubmittingOrder) return;

    // Repeat the financial contract guard at the mutation boundary. Button
    // disabled state is presentation only and can be bypassed by a stale or
    // same-tick callback.
    const feeReviewBlockKey = getCoOwnFeeReviewBlock(feeRate);
    if (feeReviewBlockKey) {
      show(t(feeReviewBlockKey), 'error');
      return;
    }

    const decision = evaluateTradeSubmit({
      orderMode, side, quantityInput, limitPriceInput: String(effectiveLimitPrice), marketPrice,
      feeRate: quoteFeeRate,
      assetFound: !!asset, eligibility, maxSellUnits: sellableUnits ?? 0, maxUnits: maxOrderUnits });

    if (!decision.ok) {
      show(decision.reason ? describeTradeBlockReason(decision.reason, t) : t('trade.error.prepareFailed'), 'error');
      return;
    }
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
      const previewMoney = parseCoOwnPreviewMoney({
        grossNotionalGbpStr: preview.estimatedFill.grossNotionalGbpStr,
        grossNotional: preview.estimatedFill.grossNotional,
        feeGbpStr: preview.feeGbpStr,
        fee: preview.fee,
        totalGbpStr: preview.totalGbpStr,
        total: preview.total,
        avgFillPriceGbpStr: preview.estimatedFill.avgFillPriceGbpStr,
        avgFillPrice: preview.estimatedFill.avgFillPrice,
        worstPriceGbpStr: preview.estimatedFill.worstPriceGbpStr,
        worstPrice: preview.estimatedFill.worstPrice,
      });
      if (!previewMoney) {
        show(t('trade.error.previewUnverified'), 'error');
        return;
      }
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
        totalValue: previewMoney.grossNotional,
        fee: previewMoney.fee,
        netValue: previewMoney.total,
        orderMode,
        ticketOrderType,
        // P0.1: pass the backend order type and protection price
        backendOrderType,
        limitPriceGbp: effectiveLimitPrice,
        protectionPriceGbp: backendOrderType === 'protected_market' ? effectiveLimitPrice : undefined,
        averageFillPriceGbp: previewMoney.averageFillPrice,
        worstPriceGbp: previewMoney.worstPrice,
        estimatedFilledUnits: preview.estimatedFill.filledUnits,
        estimatedRemainingUnits: preview.estimatedFill.remainingUnits,
        reservationId: reserved.id,
        reservationExpiresAt: reserved.expiresAt,
        previewValidUntil: preview.validUntil,
        maxReserved1ze: reserved.reserved1zeUnits / 1000,
        marketDataTimestamp: orderBook?.serverTimestamp
          ?? asset.marketSnapshot?.sourceAsOf
          ?? asset.marketSnapshot?.asOf,
        feeRate: feeRate ?? undefined,
        ticketDuration,
      });
      idempotencyKeyRef.current = null;
    } catch (error) {
      // The fallback is what a reader sees when the backend sent no usable
      // message, so it is catalogue copy, not a code literal.
      const parsed = parseApiError(error, t('trade.error.prepareFailed'));
      show(parsed.message, 'error');
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) { navigation.goBack(); return; }
    navigation.navigate('AssetDetail', { assetId: tradeAssetId ?? '' });
  }, [navigation, tradeAssetId]);

  const sellAvailabilityRetryControl = side === 'sell' && sellableUnits === null ? (
    <Pressable
      onPress={() => { void refreshSellAvailability(); }}
      disabled={isRefreshingSellAvailability}
      accessibilityRole="button"
      accessibilityLabel={t('trade.retry.sellA11y')}
      accessibilityState={{ disabled: isRefreshingSellAvailability, busy: isRefreshingSellAvailability }}
      style={({ pressed }) => [styles.sellAvailabilityRetry, { opacity: isRefreshingSellAvailability ? 0.5 : pressed ? 0.65 : 1 }]}
    >
      <Text style={[styles.sellAvailabilityRetryText, { color: colors.brand }]}>
        {isRefreshingSellAvailability ? t('trade.retry.checking') : t('common:buttons.retry')}
      </Text>
    </Pressable>
  ) : null;

  // ── Loading state ──
  const isMarketLoading = Boolean(tradeAssetId && !hasCurrentLoadError && !orderBook && !orderBookError);
  const isRouteAssetLoading = Boolean(tradeAssetId && !hasCurrentAsset && !hasCurrentLoadError);
  if (isLoading || isMarketLoading || isRouteAssetLoading) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
        header={
          <FlagshipHeader
            title={t('trade.title')}
            onBack={handleBack}
          />
        }
      >
        <CoOwnTradeSkeleton />
      </FlagshipScreen>
    );
  }

  // ── Error state ──
  if (!tradeAssetId || hasCurrentLoadError || !asset || asset.id !== tradeAssetId) {
    const hasAssetRoute = Boolean(tradeAssetId);
    return (
      <FlagshipScreen
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
        header={
          <FlagshipHeader
            title={t('trade.title')}
            onBack={handleBack}
          />
        }
      >
        {/* A failed load is the product-wide error state: the canvas already
            says it in the reader's language, so this screen does not rewrite
            it. Only the genuinely different state — a trade route that was
            opened without an item to trade — gets its own words. */}
        <CoOwnStateCanvas
          variant="error"
          title={hasAssetRoute ? undefined : t('trade.screen.linkUnavailableTitle')}
          subtitle={hasAssetRoute ? undefined : t('trade.screen.linkMissingReference')}
          actionLabel={hasAssetRoute ? t('common:buttons.retry') : t('detail.canvas.back')}
          onAction={hasAssetRoute
            ? () => setAssetLoadAttempt((attempt) => attempt + 1)
            : () => navigation.navigate('CoOwnHub')}
        />
      </FlagshipScreen>
    );
  }

  const executableUnits = side === 'buy'
    ? visibleBook.asks.reduce((total, level) => total + level.size, 0)
    : visibleBook.bids.reduce((total, level) => total + level.size, 0);
  const maxUnits = side === 'sell'
    ? Math.min(maxOrderUnits, getCoOwnSellOrderCap(
      sellableUnits,
      executableUnits,
      ticketOrderType === 'limit',
    ))
    : getCoOwnBuyOrderCap(ticketOrderType, maxOrderUnits, executableUnits);
  // 1ZE is the canonical settlement unit. GBP/TVUSD are secondary references.
  const settlementLabel = '1ZE';

  return (
    <FlagshipScreen
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      header={
        <FlagshipHeader
          title={side === 'buy' ? t('money.actions.buyUnits') : t('money.actions.sellUnits')}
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
            options={tradeSideOptions(t).map((opt) => ({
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
                <Text style={[styles.alertTitle, { color: colors.dangerText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('trade.alerts.restrictedTitle')}</Text>
              </View>
              <Text style={[styles.alertText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{eligibility.message}</Text>
              {/* One recovery, only where the denial is self-resolvable
                  (the machine code decides — coOwnComplianceDenials):
                  verify identity for the KYC family, accept the risk
                  disclosure for the disclosure code. Sanctions, trading
                  disabled, jurisdiction and limit denials have no in-app
                  fix and stay text. */}
              {denialRecovery === 'verify_identity' && (
                <AnimatedPressable
                  onPress={() => navigation.navigate('Verification')}
                  style={[styles.alertRecoveryBtn, { borderColor: colors.dangerBorder }]}
                  accessibilityRole="button"
                  accessibilityLabel={t('trade.alerts.verifyIdentityA11y')}
                  scaleValue={0.97}
                  hapticFeedback="light"
                >
                  <Text style={[styles.alertRecoveryText, { color: colors.dangerText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {t('trade.alerts.verifyIdentity')}
                  </Text>
                </AnimatedPressable>
              )}
              {denialRecovery === 'accept_risk_disclosure' && (
                <AnimatedPressable
                  onPress={() => setRiskDisclosureVisible(true)}
                  style={[styles.alertRecoveryBtn, { borderColor: colors.dangerBorder }]}
                  accessibilityRole="button"
                  accessibilityLabel={t('trade.alerts.acceptDisclosureA11y')}
                  scaleValue={0.97}
                  hapticFeedback="light"
                >
                  <Text style={[styles.alertRecoveryText, { color: colors.dangerText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {t('trade.alerts.acceptDisclosure')}
                  </Text>
                </AnimatedPressable>
              )}
            </View>
          </View>
        )}

        {/* Rights incomplete alert — spec 10 §9.3: TBC blocks trading on live instruments */}
        {hasIncompleteRights && (
          <View>
            <View style={[styles.alertCard, { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder }]}>
              <View style={styles.alertRow}>
                <AppIcon name="document" size="sm" color="warningText" decorative />
                <Text style={[styles.alertTitle, { color: colors.warningText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('trade.alerts.rightsIncompleteTitle')}</Text>
              </View>
              <Text style={[styles.alertText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {t('trade.alerts.rightsIncompleteBody', { tbc: t('trade.rights.tbc') })}
              </Text>
              {/* WS5: surface TBC reason and ETA when the backend provides them. */}
              {asset?.rights?.tbcReason ? (
                <Text style={[styles.alertText, { color: colors.textSecondary, marginTop: Space.xs }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {t('trade.alerts.reason', { reason: asset.rights.tbcReason })}
                </Text>
              ) : null}
              {asset?.rights?.tbcEtaDate ? (
                <Text style={[styles.alertText, { color: colors.textSecondary, marginTop: Space.xs }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {t('trade.alerts.expectedBy', { date: formatFullDate(asset.rights.tbcEtaDate) })}
                </Text>
              ) : (
                <Text style={[styles.alertText, { color: colors.textMuted, marginTop: Space.xs }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {t('trade.alerts.noConfirmationDate')}
                </Text>
              )}
            </View>
          </View>
        )}

        {featureFlags.isPaperMode && (
          <View style={[styles.paperBanner, { backgroundColor: colors.brandSubtle, borderColor: colors.brandBorder }]}>
            <AppIcon name="school-outline" size="xs" color="brand" decorative />
            <Text style={[styles.paperBannerText, { color: colors.textSecondary }]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('trade.paperBanner')}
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
              ? t('trade.band.primaryAllocation')
              : marketIsAuthoritative
                // The age is a slot inside the sentence. `isBookFresh` already
                // requires a readable server timestamp, so a missing age here is
                // defensive only — but the band does not state an update time it
                // cannot evidence.
                ? (bookAgeLabel == null
                  ? t(orderBookStreaming ? 'trade.band.liveDepthNoAge' : 'trade.band.liveSnapshotNoAge')
                  : t(orderBookStreaming ? 'trade.band.liveDepth' : 'trade.band.liveSnapshot', { age: bookAgeLabel }))
                : orderBookError
                  ? t('trade.blocked.quoteError')
                  : hasSequenceGap
                    ? t('trade.blocked.sequenceGap')
                    : t('trade.blocked.notExecutable')}
          </Text>
          {orderBookError ? (
            <AnimatedPressable
              onPress={() => { void refetchOrderBook(); }}
              accessibilityRole="button"
              accessibilityLabel={t('trade.band.retryA11y')}
              style={styles.marketRetry}
              activeOpacity={0.65}
            >
              <Text style={[styles.marketRetryText, { color: colors.textPrimary }]}>{t('common:buttons.retry')}</Text>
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
            unitPriceLabel={formatCoOwnQuoteGbp(orderMode === 'limit' ? effectiveLimitPrice : headlineMarketPrice)}
            grossLabel={<CoOwnNumericText value={quote.grossValue} unit="GBP" size="priceList" align="right" />}
            feeLabel={feeRate === null ? t('money.composer.unavailable') : <CoOwnNumericText value={quote.fee} unit="GBP" size="priceList" align="right" />}
            totalLabel={feeRate === null ? t('money.composer.unavailable') : <CoOwnNumericText value={quote.netValue} unit="GBP" size="priceLarge" align="right" />}
            totalCaption={feeRate === null
              ? t('trade.caption.feeScheduleUnavailable')
              : t(side === 'buy' ? 'money.composer.captionIncludingFee' : 'money.composer.captionAfterFee', { rate: formatRatePercent(feeRate, FEE_RATE_PERCENT_DIGITS) })}
            feeRate={feeRate}
            settlementLabel={settlementLabel}
            escrowPartner={asset?.escrowPartner ?? null}
            escrowTermsUrl={asset?.escrowTermsUrl ?? null}
            settlementEtaHours={asset?.settlementEtaHours ?? null}
            availableUnits={executableUnits}
            sellableUnits={sellableUnits}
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
              <Text style={[styles.inputLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={1.4}>{t('trade.orderType.heading')}</Text>
              <AppSegmentControl
                options={orderTypeOptions(t)}
                value={ticketOrderType}
                onChange={setTicketOrderType}
                fullWidth
              />
            <Text style={[styles.marketHint, { color: colors.textMuted }]} numberOfLines={3} maxFontSizeMultiplier={1.4}>
              {/* One sentence per case. The earlier form spliced a side word into a
                  shared frame, which reads as a template and cannot be translated. */}
              {ticketOrderType === 'protected_instant'
                ? t(side === 'buy' ? 'trade.orderType.hintBuyInstant' : 'trade.orderType.hintSellInstant')
                : t(side === 'buy' ? 'trade.orderType.hintBuyLimit' : 'trade.orderType.hintSellLimit')}
            </Text>

            <View style={[styles.ticketDivider, { backgroundColor: colors.border }]} />

            {/* Quantity + availability context */}
            <View style={styles.ticketRow}>
              <View style={styles.ticketFieldWrap}>
                <Text style={[styles.inputLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={1.4}>{t('trade.fields.quantity')}</Text>
                <AppInput
                  value={quantityInput}
                  onChangeText={(v) => setQuantityInput(sanitizeTradeQuantityInput(v, maxOrderUnits))}
                  keyboardType="number-pad"
                  placeholder="1"
                  suffix={t('trade.fields.unitsSuffix')}
                  accessibilityLabel={t('trade.fields.quantityA11y')}
                />
                <View style={styles.quickPresetRow}>
                  {[1, 5, 10].filter((q) => q <= maxUnits || (side === 'buy' && maxUnits === 0)).map((preset) => (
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
                      accessibilityLabel={t('trade.fields.setUnitsA11y', { units: preset })}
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
                      accessibilityLabel={t('trade.fields.setMaxUnitsA11y', { max: formatFullCount(maxUnits) })}
                      scaleValue={0.97}
                    >
                      <Text
                        style={[
                          styles.quickPresetText,
                          { color: quantityInput === String(maxUnits) ? colors.brand : colors.textPrimary },
                        ]}
                      >
                        {t('trade.fields.maxChip')} ({maxUnits})
                      </Text>
                    </AnimatedPressable>
                  ) : null}
                </View>
              </View>
              <View style={styles.ticketContextCol}>
                <View style={styles.contextItem}>
                  <Text style={[styles.contextLabel, { color: colors.textMuted }]}>{t('money.composer.availableNow')}</Text>
                  <Text style={[styles.contextValue, { color: colors.textPrimary }]}>
                    {formatFullCount(executableUnits)}
                  </Text>
                </View>
                <View style={styles.contextItem}>
                  <Text style={[styles.contextLabel, { color: colors.textMuted }]}>{t('trade.fields.youOwn')}</Text>
                  <Text style={[styles.contextValue, { color: currentOwnedUnits != null && currentOwnedUnits > 0 ? colors.brand : colors.textPrimary }]}>
                    {currentOwnedUnits == null ? t('money.composer.unavailable') : formatFullCount(currentOwnedUnits)}
                  </Text>
                </View>
                <View style={styles.contextItem}>
                  <Text style={[styles.contextLabel, { color: colors.textMuted }]}>{t('trade.fields.fee')}</Text>
                  <Text style={[styles.contextValue, { color: colors.textPrimary }]}>{feeRate == null ? t('money.composer.unavailable') : formatRatePercent(feeRate, FEE_RATE_PERCENT_DIGITS)}</Text>
                </View>
              </View>
            </View>

            <View style={[styles.ticketDivider, { backgroundColor: colors.border }]} />

            {/* Every order is capped: protected instant is a marketable limit. */}
            <View style={styles.limitRow}>
              <Text style={[styles.inputLabel, { color: colors.textMuted }]} numberOfLines={1}>
                {ticketOrderType === 'protected_instant'
                  ? t(side === 'buy' ? 'trade.fields.priceLabelMax' : 'trade.fields.priceLabelMin')
                  : t('trade.fields.priceLabelLimit')}
              </Text>
              <View style={[styles.modePill, { backgroundColor: colors.brand }]}>
                <Text style={[styles.modePillText, { color: colors.background }]} numberOfLines={1}>
                  {t('trade.fields.capped')}
                </Text>
              </View>
            </View>
            <AppInput
              value={ticketOrderType === 'protected_instant'
                ? (protectedLimitPrice > 0 ? String(protectedLimitPrice) : '')
                : offerPriceInput}
              onChangeText={(v) => setOfferPriceInput(sanitizeTradePriceInput(v))}
              keyboardType="decimal-pad"
              placeholder={ticketOrderType === 'protected_instant'
                ? t('trade.fields.pricePlaceholderProtected')
                : t('trade.fields.pricePlaceholderLimit')}
              editable={ticketOrderType === 'limit'}
              accessibilityLabel={ticketOrderType === 'protected_instant'
                ? t(side === 'buy' ? 'trade.fields.priceA11yMax' : 'trade.fields.priceA11yMin')
                : t('trade.fields.priceA11yLimit')}
            />
            <Text style={[styles.marketHint, { color: colors.textMuted }]} numberOfLines={3}>
              {ticketOrderType === 'protected_instant'
                ? (protectedLimitPrice > 0
                  ? t(side === 'buy' ? 'trade.fields.fillHintBuyInstant' : 'trade.fields.fillHintSellInstant', {
                    units: quantityInput || '1',
                    price: formatCoOwnQuoteGbp(protectedLimitPrice) })
                  : t('trade.fields.fillHintProtectedWaiting'))
                : t(side === 'buy' ? 'trade.fields.fillHintLimitBuy' : 'trade.fields.fillHintLimitSell', {
                  units: quantityInput || '1',
                  price: formatCoOwnQuoteGbp(effectiveLimitPrice) })}
            </Text>

            {/* Duration — only for limit orders */}
            {ticketOrderType === 'limit' && (
              <>
                <View style={[styles.ticketDivider, { backgroundColor: colors.border }]} />
                <Text style={[styles.inputLabel, { color: colors.textMuted }]}>{t('money.composer.duration')}</Text>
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
                    accessibilityLabel={t('trade.duration.gfdA11y')}
                    accessibilityState={{ selected: ticketDuration === 'GFD' }}
                    scaleValue={0.97}
                    hapticFeedback="light"
                  >
                    <Text style={[styles.durationText, { color: ticketDuration === 'GFD' ? colors.background : colors.textSecondary }]}>
                      {t('money.composer.durationGfd')}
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
                    accessibilityLabel={t('trade.duration.gtc90A11y')}
                    accessibilityState={{ selected: ticketDuration === 'GTC90' }}
                    scaleValue={0.97}
                    hapticFeedback="light"
                  >
                    <Text style={[styles.durationText, { color: ticketDuration === 'GTC90' ? colors.background : colors.textSecondary }]}>
                      {t('money.composer.durationGtc90')}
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
              title={t('concierge.contactAction')}
              icon={<AppIcon name="inbox" size="compact" color="background" decorative />}
              onPress={() => navigation.navigate('HelpSupport')}
              variant="primary"
              size="lg"
              hapticFeedback="medium"
              accessibilityLabel={t('trade.conciergeA11y')}
              style={styles.submitBtn}
            />
            {sellAvailabilityRetryControl && (
              <View style={styles.sellAvailabilityRecovery}>
                <Text style={[styles.submitDisabledReason, { color: colors.textMuted }]}>
                  {isRefreshingSellAvailability ? t('trade.blocked.checkingSell') : t('trade.blocked.sellAvailabilityUnavailable')}
                </Text>
                {sellAvailabilityRetryControl}
              </View>
            )}
          </View>
        ) : (
          <View style={styles.submitDockWrap}>
            <AppButton
              title={reviewTitle}
              icon={<AppIcon concept="forward" variant="filled" size="compact" color="background" decorative />}
              onPress={handleSubmit}
              disabled={!canSubmit || isSubmittingOrder}
              variant="primary"
              size="lg"
              hapticFeedback="medium"
              accessibilityLabel={reviewA11y}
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
              <View style={styles.submitStatusWrap}>
                <Text style={[styles.submitDisabledReason, { color: colors.textMuted }]} numberOfLines={1}>
                  {submitDisabledReason}
                </Text>
                {sellAvailabilityRetryControl}
                {feeRate === null && (
                  <Pressable
                    onPress={() => setAssetLoadAttempt((attempt) => attempt + 1)}
                    disabled={isLoading}
                    accessibilityRole="button"
                    accessibilityLabel={t('trade.retry.feeA11y')}
                    accessibilityState={{ disabled: isLoading, busy: isLoading }}
                    style={({ pressed }) => [styles.sellAvailabilityRetry, { opacity: isLoading ? 0.5 : pressed ? 0.65 : 1 }]}
                  >
                    <Text style={[styles.sellAvailabilityRetryText, { color: colors.brand }]}>
                      {isLoading ? t('trade.retry.refreshing') : t('common:buttons.refresh')}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        )}
      </CoOwnStickyActionDock>

      {/* Risk-disclosure accept sheet — the RISK_DISCLOSURE_REQUIRED
          recovery. The same active-choice "I understand" gate and consent
          mutation AssetDetailScreen runs: accepting records the
          server-side user_consents row that satisfies the eligibility
          probe, so the alert clears on the probe re-read. The flag is a UX
          cache only — a failed write keeps the sheet open and unset. */}
      <BottomSheet
        visible={riskDisclosureVisible}
        onDismiss={() => setRiskDisclosureVisible(false)}
        snapPoint={0.7}
      >
        <CoOwnRiskDisclosure
          disclosures={asset?.riskDisclosures ?? null}
          acknowledged={coOwnCompliance.riskDisclosureAccepted}
          acknowledging={riskAckSubmitting}
          onAcknowledge={handleAcceptRiskDisclosure}
        />
      </BottomSheet>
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
  // The denial's recovery — one outlined text control inside the alert,
  // aligned to the card's content edge. Not a filled button: the alert is
  // the dominant object; the recovery is its escape hatch, not a CTA.
  alertRecoveryBtn: {
    alignSelf: 'flex-start',
    marginTop: Space.sm,
    paddingVertical: Space.xs,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    minHeight: Control.row,
    justifyContent: 'center' },
  alertRecoveryText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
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
  submitStatusWrap: {
    alignItems: 'center',
    gap: Space.xxs,
  },
  sellAvailabilityRetry: {
    minHeight: Control.row,
    minWidth: Control.row,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md,
  },
  sellAvailabilityRetryText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  sellAvailabilityRecovery: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xxs,
  },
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
