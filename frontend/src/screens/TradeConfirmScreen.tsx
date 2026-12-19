import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps, NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { RadiusRoleValue } from '../theme/surfaceRadiusRules';
import { AppButton } from '../components/ui/AppButton';
import { HoldToSubmitButton } from '../components/ui/HoldToSubmitButton';
import { useHaptic } from '../hooks/useHaptic';
import { useBiometricGate } from '../hooks/useBiometricGate';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { useToast } from '../context/ToastContext';
import { cancelCoOwnOrderReservation, placeCoOwnOrder, lookupCoOwnOrderByIdempotencyKey, fetchCoOwnAssetById } from '../services/marketApi';
import { isMutationOutcomeUnknown, parseApiError } from '../lib/apiClient';
import { OFFLINE_WRITE_QUEUED_CODE } from '../lib/offlineQueue';
import { useConnectivity } from '../hooks/useConnectivity';
import { useStore } from '../store/useStore';
import { makeStableId } from '../utils/createStableId';
import { FEE_RATE_PERCENT_DIGITS, formatCoOwnQuoteGbp, formatRatePercent, formatCoOwnIze } from '../utils/currency';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import {
  CoOwnTradeReceipt,
  CoOwnStickyActionDock,
  CoOwnRiskDisclosure,
} from '../components/coown';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { useInvalidateCoOwnAsset } from '../platform/server';
import { track } from '../analytics/track';
import { tradeConfirmationHold } from '../utils/tradeFlow';
import { readerLocale } from '../utils/readerLocale';
import { formatFullCount } from '../utils/numberFormat';


type Props = NativeStackScreenProps<RootStackParamList, 'TradeConfirm'>;

// CoOwnOrderHistory is typed as `undefined` in the shared RootStackParamList
// (navigation/types.ts — owned by another team). The history screen reads
// orderId / assetId / idempotencyKey from route.params at runtime to
// highlight the just-submitted order. Widen the route locally so this
// screen can pass those params type-safely without editing the shared types.
type OrderHistoryHighlightParams = {
  orderId?: string;
  assetId?: string;
  idempotencyKey?: string;
};
type LocalStackParamList = Omit<RootStackParamList, 'CoOwnOrderHistory'> & {
  CoOwnOrderHistory: OrderHistoryHighlightParams | undefined;
};

export default function TradeConfirmScreen({ navigation, route }: Props) {
  useScreenCaptureProtection();
  const {
    assetId,
    assetTitle,
    assetImageUrl,
    side,
    quantity,
    totalValue,
    fee,
    netValue,
    orderMode,
    ticketOrderType,
    // P0.1: backend order type for protected_market
    backendOrderType,
    limitPriceGbp,
    protectionPriceGbp,
    averageFillPriceGbp,
    worstPriceGbp,
    estimatedFilledUnits,
    estimatedRemainingUnits,
    reservationId,
    reservationExpiresAt,
    previewValidUntil,
    maxReserved1ze,
    marketDataTimestamp,
    feeRate: routeFeeRate,
    // F13: optional float figures (units) for the hold-to-submit policy
    publicFloatUnits: routePublicFloatUnits,
    circulatingUnits: routeCirculatingUnits,
    // Phase 2.5: duration (GFD / GTC90) forwarded from TradeScreen
    ticketDuration,
  } = route.params;
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const insets = useSafeAreaInsets();
  const { isVeryCompact: isCompactDock } = useBreakpoint();
  const haptic = useHaptic();
  const biometricGate = useBiometricGate();
  const { show } = useToast();
  // Whether the device currently believes it can reach the network is an input to how a dropped
  // response is classified — the same input every other money surface passes to the boundary.
  const { isOffline } = useConnectivity();
  const currentUser = useStore((state) => state.currentUser);
  const invalidateCoOwnAsset = useInvalidateCoOwnAsset();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReleasing, setIsReleasing] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [quoteChanged, setQuoteChanged] = useState(false);
  // F12/F13: contract-truth fields recovered from the authoritative asset
  // record when the route params do not carry them (see fetchMarketData).
  const [fetchedFeeRate, setFetchedFeeRate] = useState<number | null>(null);
  const [fetchedFloatUnits, setFetchedFloatUnits] = useState<number | null>(null);
  const [isRefreshingQuote, setIsRefreshingQuote] = useState(false);
  const reservationPlacedRef = React.useRef(false);
  const reservationReleasedRef = React.useRef(false);

  // Idempotency key per spec 10 §1: generated once per order attempt and reused
  // across retries so a network retry cannot post a duplicate order. A truly
  // new order only happens when the user navigates back to TradeScreen and
  // re-confirms, which mounts a fresh instance of this screen (fresh key).
  const idempotencyKeyRef = React.useRef<string | null>(null);
  if (!idempotencyKeyRef.current) {
    idempotencyKeyRef.current = `${currentUser?.id ?? 'anon'}-${assetId}-${side}-${makeStableId('key')}`;
  }

  const isBuy = side === 'buy';
  // F12: the fee rate presented to the user must be sourced, never
  // assumed. Prefer the rate forwarded with the quote; when the route
  // param is absent or invalid, fall back to the backend's per-asset
  // tradingFeeRate recovered by fetchMarketData. If neither is
  // available the fee is genuinely unknown — it is displayed as
  // unavailable and the commitment action is blocked (commitBlocked).
  const routeFeeRateValid = typeof routeFeeRate === 'number'
    && Number.isFinite(routeFeeRate)
    && routeFeeRate >= 0;
  const feeRate = routeFeeRateValid ? (routeFeeRate as number) : fetchedFeeRate;
  const feeUnavailable = feeRate == null;
  // 1ZE is the canonical settlement unit. GBP is a secondary reference.
  const settlementLabel = '1ZE';

  // Land the user on the order history with the submitted order highlighted
  // (orderId) and a route back to the asset (assetId). The history screen
  // reads these from route.params at runtime; the shared nav types are
  // widened locally (see LocalStackParamList above) so this stays type-safe.
  const orderHistoryNav = navigation as unknown as NativeStackNavigationProp<
    LocalStackParamList,
    'TradeConfirm'
  >;
  const goOrderHistory = (params: OrderHistoryHighlightParams) => {
    // Invalidate cached asset/orderBook/holdings so the order history screen
    // and any returning asset-detail view show fresh data after the trade.
    if (assetId) {
      invalidateCoOwnAsset(assetId, currentUser?.id);
    }
    orderHistoryNav.navigate('CoOwnOrderHistory', params);
  };

  // Match web: confirmed token obligation or more than 5% of the reported supply.
  const routeFloatUnits = [routePublicFloatUnits, routeCirculatingUnits]
    .find((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  const floatUnits = routeFloatUnits ?? fetchedFloatUnits ?? 0;
  const { requireHold, reasonKey: holdReasonKey } = tradeConfirmationHold({
    side, reservedIze: maxReserved1ze, units: quantity, totalUnits: floatUnits,
  });
  const holdReasonLabel = t(holdReasonKey);

  // Per spec 05 §3.2: receipt must show max reserved (full obligation).
  // For buys: total including fee. For sells: units being sold.
  // Never render a non-finite amount as if it were a real figure — a
  // missing quote field reads as an em-dash placeholder, and the
  // commitment path is separately blocked by `commitBlocked`.
  // The digits belong to the money module now - the same grouping every other surface of this app uses for
  // the platform's own unit, resolved from the reader's language. What stays here is this screen's own
  // rule, which the module does not own: a non-finite quote field reads as an em-dash, never as a figure.
  const maxReservedLabel = isBuy
    ? formatCoOwnIze(maxReserved1ze, 3)
    : Number.isFinite(quantity)
      ? t('trade.confirm.maxReservedUnits', { units: quantity })
      : '—';
  // U30: Protection price label for protected_market orders (max buy / min sell).
  const protectionPriceLabel = protectionPriceGbp != null && protectionPriceGbp > 0
    ? formatCoOwnQuoteGbp(protectionPriceGbp)
    : undefined;
  // U30: Duration label with human-readable expiry for resting limit orders.
  // The ticket names these durations as short chips with plain-language
  // accessible names; a receipt states them in full, as a record of what was
  // agreed rather than as a control label.
  const durationLabel = ticketOrderType === 'limit'
    ? t(ticketDuration === 'GTC90' ? 'trade.duration.gtc90A11y' : 'trade.duration.gfdA11y')
    : undefined;
  const reservationExpiryMs = Date.parse(reservationExpiresAt);
  const previewExpiryMs = Date.parse(previewValidUntil);
  const validUntilMs = Math.min(reservationExpiryMs, previewExpiryMs);
  const secondsRemaining = Number.isFinite(validUntilMs)
    ? Math.max(0, Math.ceil((validUntilMs - nowMs) / 1000))
    : 0;
  const isExpired = secondsRemaining <= 0;

  // F12: a financial commitment requires a complete quote — priced,
  // totalled, and time-bounded. Any missing required field means the
  // preview cannot be presented as authoritative, so the commitment
  // action is blocked alongside the unknown-fee case.
  const quoteComplete =
    Number.isFinite(quantity) && quantity > 0
    && Number.isFinite(totalValue) && totalValue >= 0
    && Number.isFinite(netValue) && netValue >= 0
    && Number.isFinite(fee) && fee >= 0
    && ((limitPriceGbp ?? 0) > 0
      || (protectionPriceGbp ?? 0) > 0
      || averageFillPriceGbp > 0)
    && Number.isFinite(validUntilMs)
    && (!isBuy || (Number.isFinite(maxReserved1ze) && maxReserved1ze > 0));
  const commitBlocked = feeUnavailable || !quoteComplete;

  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  // U31/U32 + F12/F13: fetch the authoritative asset record on mount.
  // It supplies three contract-truth inputs the route params cannot
  // guarantee:
  //   1. tradingFeeRate — fee-rate recovery when the ticket did not
  //      forward one (F12: a missing rate is never fabricated).
  //   2. totalUnits — outstanding supply, the public-float denominator
  //      for the hold-to-submit policy (F13).
  //   3. best bid/ask — revalidates the reserved price before commit.
  // The quote-change check is directional: only movement AGAINST the
  // order invalidates the quote (price up for a buy, down for a sell).
  // Favorable movement benefits the user and deliberately distant limit
  // prices are not rejection reasons, so symmetric detection is wrong.
  const mountedRef = React.useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const fetchMarketData = React.useCallback(async (): Promise<boolean> => {
    if (!assetId) return false;
    try {
      const fetchedAsset = await fetchCoOwnAssetById(assetId);
      if (!mountedRef.current) return true;
      if (
        fetchedAsset.tradingFeeRate != null
        && Number.isFinite(fetchedAsset.tradingFeeRate)
        && fetchedAsset.tradingFeeRate >= 0
      ) {
        setFetchedFeeRate(fetchedAsset.tradingFeeRate);
      }
      if (Number.isFinite(fetchedAsset.totalUnits) && fetchedAsset.totalUnits > 0) {
        setFetchedFloatUnits(fetchedAsset.totalUnits);
      }
      const reservedPrice = protectionPriceGbp ?? limitPriceGbp ?? 0;
      if (reservedPrice > 0) {
        const currentPrice = isBuy
          ? (fetchedAsset.bestAskGbp ?? fetchedAsset.unitPriceGbp)
          : (fetchedAsset.bestBidGbp ?? fetchedAsset.unitPriceGbp);
        if (currentPrice && currentPrice > 0) {
          const adverseDelta = isBuy
            ? (currentPrice - reservedPrice) / reservedPrice
            : (reservedPrice - currentPrice) / reservedPrice;
          if (adverseDelta > 0.02) {
            setQuoteChanged(true);
          }
        }
      }
      return true;
    } catch {
      // If the live fetch fails, the reservation expiry timer still
      // guards against stale quotes; a missing fee rate simply stays
      // unavailable and commitment remains blocked until a retry lands.
      return false;
    }
  }, [assetId, isBuy, limitPriceGbp, protectionPriceGbp]);

  useEffect(() => {
    void fetchMarketData();
  }, [fetchMarketData]);

  const releaseReservation = React.useCallback(async () => {
    if (reservationPlacedRef.current || reservationReleasedRef.current) return;
    reservationReleasedRef.current = true;
    try {
      await cancelCoOwnOrderReservation(assetId, reservationId);
    } catch {
      reservationReleasedRef.current = false;
    }
  }, [assetId, reservationId]);

  useEffect(() => () => {
    if (!reservationPlacedRef.current && !reservationReleasedRef.current) {
      void cancelCoOwnOrderReservation(assetId, reservationId);
    }
  }, [assetId, reservationId]);

  // Per spec 05 §3.2: market warning for illiquid assets.
  const marketWarning = t('trade.confirm.illiquidityWarning');

  const handleConfirm = async () => {
    if (isSubmitting) return;

    if (isExpired) {
      show(t('trade.confirm.state.quoteExpired'), 'info');
      return;
    }

    // U32: Do not auto-submit when the quote has changed since the reservation.
    // The user must return to the ticket for a fresh preview before committing.
    if (quoteChanged) {
      show(t('trade.confirm.state.quoteChanged'), 'info');
      return;
    }

    // F12: never commit a financial transaction with an unknown fee or an
    // incomplete quote — the receipt would misrepresent the obligation.
    // Defence in depth: the button is also disabled via commitBlocked.
    if (feeUnavailable) {
      show(t('trade.confirm.state.feeUnavailable'), 'info');
      return;
    }
    if (!quoteComplete) {
      show(t('trade.confirm.state.quoteIncomplete'), 'info');
      return;
    }

    if (!currentUser?.id) {
      show(t('trade.error.signInRequired'), 'error');
      return;
    }

    // Step-up auth: when the user enabled biometric protection and the
    // hardware is enrolled, committing money requires re-authentication —
    // the same gate Wallet, Payments, Withdraw and Convert already apply.
    // Hold-to-submit remains the commitment device when the gate is off or
    // the device has no enrolled biometric.
    if (biometricGate.isAvailable) {
      const authenticated = await biometricGate.authenticate(t('trade.confirm.biometricReason'));
      if (!authenticated) {
        show(biometricGate.error ?? t('trade.confirm.biometricRequired'), 'info');
        return;
      }
    }

    haptic.heavy();
    setIsSubmitting(true);

    try {
      // Reuse the same idempotency key for this order attempt on every retry
      // (spec 10 §1) — a replayed command must return the original result,
      // never post a duplicate order.
      // P0.1: Send protected_market with maxPriceGbp/minPriceGbp instead of
      // market + limitPriceGbp (which the backend rejects as contract-invalid).
      const effectiveBackendOrderType = backendOrderType ?? (ticketOrderType === 'protected_instant' ? 'protected_market' : orderMode);
      const remoteOrder = await placeCoOwnOrder(assetId, {
        userId: currentUser.id,
        side,
        units: quantity,
        orderType: effectiveBackendOrderType,
        ...(effectiveBackendOrderType === 'protected_market'
          ? (side === 'buy'
            ? { maxPriceGbp: protectionPriceGbp ?? limitPriceGbp }
            : { minPriceGbp: protectionPriceGbp ?? limitPriceGbp })
          : { limitPriceGbp }),
        reservationId,
        idempotencyKey: idempotencyKeyRef.current!,
        // Phase 2.5: forward the duration selector so the backend can set
        // the order's lifetime (GFD = end of day, GTC90 = 90 days).
        timeInForce: ticketDuration,
      });

      reservationPlacedRef.current = true;

      if (remoteOrder.order.status === 'rejected') {
        // U32: Rejection — show the engine's reason so the user knows why.
        const rejectReason = remoteOrder.order.remainingUnits != null && remoteOrder.order.remainingUnits > 0
          ? t('trade.confirm.outcome.rejectedUnfilled', { units: formatFullCount(remoteOrder.order.remainingUnits) })
          : t('trade.confirm.outcome.rejected');
        show(rejectReason, 'error');
        // Definitive rejection — a genuinely new order needs a new key.
        idempotencyKeyRef.current = null;
        reservationPlacedRef.current = false;
        await releaseReservation();
        return;
      }
      // U32: Distinguish immediate fill, resting balance, and partial fill
      // with explicit quantities so the user knows the exact outcome.
      if (remoteOrder.order.status === 'filled') {
        const filledQty = remoteOrder.order.filledUnits ?? quantity;
        show(t('trade.confirm.outcome.filled', { units: formatFullCount(filledQty) }), 'success');
      } else if (remoteOrder.order.status === 'partially_filled') {
        const filledQty = remoteOrder.order.filledUnits ?? 0;
        const restingQty = remoteOrder.order.remainingUnits ?? (quantity - filledQty);
        show(t('trade.confirm.outcome.partial', {
          filled: formatFullCount(filledQty),
          resting: formatFullCount(restingQty),
        }), 'info');
      } else {
        // 'open' — the full quantity is resting on the order book.
        const restingQty = remoteOrder.order.remainingUnits ?? quantity;
        show(t('trade.confirm.outcome.resting', { units: formatFullCount(restingQty) }), 'info');
      }
      if (remoteOrder.aml?.alertId) show(t('trade.confirm.outcome.amlFlag'), 'info');
      // Keep telemetry aligned with the server outcome. An open or partially
      // filled order is a placement, not an execution.
      if (remoteOrder.order.status === 'filled') {
        track('coown_order_filled', {
          asset_id: assetId,
          order_id: String(remoteOrder.order.id),
          units: quantity,
          price_gbp: remoteOrder.order.unitPriceGbp,
        });
      } else {
        track('coown_order_placed', {
          asset_id: assetId,
          side,
          units: quantity,
          price_gbp: remoteOrder.order.unitPriceGbp,
        });
      }
      // The order ledger is the source of truth for open, partial and filled
      // states. Land there so the user can see the server-confirmed outcome,
      // highlighted on the specific order — with assetId retained so the
      // history screen can offer a route back to the asset.
      goOrderHistory({ orderId: String(remoteOrder.order.id), assetId });
    } catch (error) {
      const parsedError = parseApiError(error, t('trade.error.submitFailed'));

      // Two branches were carrying three different endings. Each one needs a different answer, and
      // `isNetworkError` cannot tell them apart — it reports the transport, not the outcome.
      if (parsedError.code === OFFLINE_WRITE_QUEUED_CODE) {
        // The command never left the device and the client has queued it for automatic replay with
        // this same idempotency key. Nothing was declined and nothing is unknown yet, so the key is
        // kept, the reservation is held, and the user is told what was actually done: saved, not
        // submitted. A lookup now would find no record and read as "not placed", which would be a
        // claim about an order the queue has not yet sent.
        show(parsedError.message, 'info');
        return;
      }

      if (!isMutationOutcomeUnknown(parsedError, isOffline)) {
        // A refusal: the server understood the command and declined it. That is a blocking answer,
        // and the key stays so a retry after the cause is fixed still dedupes against the same
        // command (the backend's own idempotency dedup relies on this).
        show(parsedError.message, 'error');
        return;
      }

      // The response was lost, not the answer refused: the transport dropped, a 5xx arrived without
      // an answer, or the server said this key is still committing. An order may already be live, so
      // it is reconciled against the server's own record before anything is said about it (§11).
      try {
        const lookup = await lookupCoOwnOrderByIdempotencyKey(
          assetId,
          idempotencyKeyRef.current!,
        );
        if (lookup.status === 'acknowledged') {
          // The idempotency lookup returned the server's actual order
          // status. Mirror that status instead of treating acknowledgement
          // as execution.
          if (lookup.order.status === 'rejected') {
            show(t('trade.confirm.outcome.rejected'), 'error');
          } else if (lookup.order.status === 'filled') {
            show(t('trade.confirm.outcome.filledConfirmed'), 'success');
          } else if (lookup.order.status === 'partially_filled') {
            show(t('trade.confirm.outcome.partialConfirmed'), 'info');
          } else {
            show(t('trade.confirm.outcome.restingConfirmed'), 'info');
          }
          goOrderHistory({ orderId: String(lookup.order.id), assetId });
          return;
        }
        if (lookup.status === 'processing') {
          show(t('trade.confirm.outcome.unknown'), 'info');
          // Outcome unknown — pass the idempotency key so the history screen
          // can locate the order once the server finishes processing it.
          goOrderHistory({ idempotencyKey: idempotencyKeyRef.current!, assetId });
          return;
        }
        // safe_to_retry — the corrected co-own lookup never emits this from a
        // missing row: the order POST inserts its command and its order in ONE
        // transaction behind the asset FOR UPDATE lock, so a still-committing
        // order is invisible AND can still land (absence is never proof —
        // lookupCoOwnOrderByIdempotencyKey maps every absence to 'processing').
        // If an adapter ever reports this anyway, refuse to claim the order
        // was not placed: state the unknown and hand the key to the history
        // reader, exactly as the processing branch does.
        show(t('trade.confirm.outcome.unknown'), 'info');
        goOrderHistory({ idempotencyKey: idempotencyKeyRef.current!, assetId });
      } catch {
        // The lookup could not answer either. The order may still be live, so the honest statement
        // is that the result is unconfirmed — not that the trading engine is down, which is a claim
        // about the server this reading cannot support. The idempotency key goes with the reader so
        // the ledger can locate the order once it lands.
        show(t('trade.confirm.outcome.unknown'), 'info');
        goOrderHistory({ idempotencyKey: idempotencyKeyRef.current!, assetId });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (isReleasing) return;
    setIsReleasing(true);
    await releaseReservation();
    setIsReleasing(false);
    navigation.goBack();
  };

  // F12: explicit retry path — re-fetch the asset record so a missing
  // fee rate (or the float denominator) can be recovered without leaving
  // the screen. If the rate is still unknown afterwards, the only
  // remaining path is a fresh quote from the ticket.
  const handleRetryQuoteData = async () => {
    if (isRefreshingQuote) return;
    setIsRefreshingQuote(true);
    const ok = await fetchMarketData();
    setIsRefreshingQuote(false);
    if (!ok) {
      show(t('trade.confirm.state.quoteRefreshFailed'), 'info');
    }
  };

  const handleBack = handleCancel;

  return (
    <FlagshipScreen
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      header={
        <FlagshipHeader
          title={t('trade.confirm.title')}
          subtitle={t(isBuy ? 'trade.confirm.subtitleBuy' : 'trade.confirm.subtitleSell')}
          onBack={handleBack}
        />
      }
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, Space.md) + (isCompactDock ? 180 : 132) },
        ]}
      >
        {/* Trade receipt — product identity, order details, totals */}
        <CoOwnTradeReceipt
          imageUri={assetImageUrl}
          title={assetTitle ?? t('trade.confirm.unnamedAsset')}
          side={side}
          orderType={ticketOrderType}
          units={quantity}
          filledUnits={estimatedFilledUnits}
          remainingUnits={estimatedRemainingUnits}
          limitPriceLabel={ticketOrderType === 'limit' ? formatCoOwnQuoteGbp(limitPriceGbp) : undefined}
          protectionPriceLabel={protectionPriceLabel}
          durationLabel={durationLabel}
          avgFillPriceLabel={averageFillPriceGbp > 0 ? formatCoOwnQuoteGbp(averageFillPriceGbp) : t('money.composer.noImmediateFill')}
          worstPriceLabel={worstPriceGbp > 0 ? formatCoOwnQuoteGbp(worstPriceGbp) : t('money.composer.noImmediateFill')}
          grossLabel={formatCoOwnQuoteGbp(totalValue)}
          feeLabel={formatCoOwnQuoteGbp(fee)}
          totalLabel={formatCoOwnQuoteGbp(netValue)}
          totalCaption={feeUnavailable
            ? t('money.composer.captionQuoteFeeUnavailable')
            : t(isBuy ? 'money.composer.captionIncludingFee' : 'money.composer.captionAfterFee', {
              rate: formatRatePercent(feeRate as number, FEE_RATE_PERCENT_DIGITS),
            })}
          settlementLabel={settlementLabel}
          status={isExpired ? 'expired' : 'preview'}
          timestamp={marketDataTimestamp
            ? t('trade.confirm.countdown', {
              seconds: secondsRemaining,
              time: new Date(marketDataTimestamp).toLocaleTimeString(readerLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            })
            : t('trade.confirm.countdownPrimary', { seconds: secondsRemaining })}
          maxReservedLabel={maxReservedLabel}
          marketWarning={marketWarning}

        />

        {/* Remainder behavior — plain-language summary of what happens to
            unfilled units, so the user knows the outcome before confirming. */}
        <View style={[styles.remainderCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.remainderHeader, { color: colors.textMuted }]}>
            {t(ticketOrderType === 'limit' ? 'trade.confirm.orderKindResting' : 'trade.confirm.orderKindImmediate')}
          </Text>
          {/* The same sentences the ticket used to describe what the order does,
              so the commitment step and the drafting step say the same thing. */}
          <Text style={[styles.remainderText, { color: colors.textSecondary }]}>
            {ticketOrderType === 'limit'
              ? t(isBuy ? 'trade.fields.fillHintLimitBuy' : 'trade.fields.fillHintLimitSell', {
                units: formatFullCount(quantity),
                price: formatCoOwnQuoteGbp(limitPriceGbp),
              })
              : protectionPriceLabel
                ? t(isBuy ? 'trade.fields.fillHintBuyInstant' : 'trade.fields.fillHintSellInstant', {
                  units: formatFullCount(quantity),
                  price: protectionPriceLabel,
                })
                : t('trade.fields.fillHintProtectedWaiting')}
          </Text>
        </View>

        {/* Quote expired — a disabled button alone dead-ends the user.
            Name the path back to a fresh quote explicitly. */}
        {isExpired && (
          <View style={[styles.quoteChangedCard, { backgroundColor: colors.surfaceAlt, borderColor: colors.borderSubtle }]}>
            <Text style={[styles.remainderHeader, { color: colors.textPrimary }]}>
              {t('trade.confirm.state.quoteExpiredTitle')}
            </Text>
            <Text style={[styles.remainderText, { color: colors.textSecondary }]}>
              {t('trade.confirm.state.quoteExpiredBody')}
            </Text>
          </View>
        )}

        {/* U32: Quote changed notice — the market has moved beyond the
            protection band since the reservation was made. The user must
            return to the ticket for a fresh preview before committing. */}
        {quoteChanged && !isExpired && (
          <View style={[styles.quoteChangedCard, { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder }]}>
            <Text style={[styles.remainderHeader, { color: colors.warningText }]}>
              {t('trade.confirm.state.quoteChangedTitle')}
            </Text>
            <Text style={[styles.remainderText, { color: colors.textSecondary }]}>
              {t('trade.confirm.state.quoteChangedBody')}
            </Text>
          </View>
        )}

        {/* F12: Fee unavailable / incomplete quote — never present an
            unknown fee as authoritative, and never dead-end the user:
            the retry path re-fetches the asset record, and failing that
            the ticket produces a fresh quote. */}
        {commitBlocked && !isExpired && (
          <View style={[styles.quoteChangedCard, { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder }]}>
            <Text style={[styles.remainderHeader, { color: colors.warningText }]}>
              {t(feeUnavailable ? 'money.composer.feeUnavailable' : 'trade.confirm.blocked.incompleteTitle')}
            </Text>
            <Text style={[styles.remainderText, { color: colors.textSecondary }]}>
              {t(feeUnavailable ? 'trade.confirm.blocked.feeUnknownBody' : 'trade.confirm.blocked.fieldsMissingBody')}
            </Text>
            {feeUnavailable && (
              <AppButton
                title={t('trade.confirm.retryQuoteAction')}
                variant="secondary"
                size="sm"
                onPress={handleRetryQuoteData}
                loading={isRefreshingQuote}
                style={styles.retryBtn}
                accessibilityLabel={t('trade.confirm.retryQuoteA11y')}
              />
            )}
          </View>
        )}

        {/* Risk disclosure */}
        <View style={styles.riskWrap}>
          <CoOwnRiskDisclosure />
        </View>
      </ScrollView>

      {/* Sticky action dock — confirm / cancel */}
      <CoOwnStickyActionDock>
        <View style={[styles.dockRow, isCompactDock && styles.dockRowCompact]}>
          <AppButton
            title={t('common:buttons.cancel')}
            variant="secondary"
            size="lg"
            style={[styles.cancelBtn, isCompactDock && styles.cancelBtnCompact]}
            onPress={handleCancel}
            hapticFeedback="medium"
            accessibilityLabel={t('trade.confirm.cancelA11y')}
          />
          <HoldToSubmitButton
            requireHold={requireHold}
            title={t(isBuy ? 'trade.confirm.ctaBuy' : 'trade.confirm.ctaSell')}
            iconName={isBuy ? 'arrow-up-circle-outline' : 'arrow-down-circle-outline'}
            // Direction-coloured commit — the final action carries the
            // same green/red grammar as the ticket and book, so the
            // direction is unmistakable at the point of commitment.
            accentColor={isBuy ? colors.coownUp : colors.coownDown}
            onSubmit={handleConfirm}
            disabled={isSubmitting || isReleasing || isExpired || quoteChanged || commitBlocked}
            accessibilityLabel={isExpired
              ? t('trade.confirm.hint.quoteExpired')
              : quoteChanged
                ? t('trade.confirm.hint.quoteChanged')
                : feeUnavailable
                  ? t('trade.confirm.hint.feeUnavailable')
                  : !quoteComplete
                    ? t('trade.confirm.hint.quoteIncomplete')
                    : requireHold
                      ? t(isBuy ? 'trade.confirm.holdBuyA11y' : 'trade.confirm.holdSellA11y', {
                        reason: holdReasonLabel,
                        seconds: secondsRemaining,
                      })
                      : t(isBuy ? 'trade.confirm.buyA11y' : 'trade.confirm.sellA11y', { seconds: secondsRemaining })}
          />
        </View>
      </CoOwnStickyActionDock>
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  // ── Content padding — 24pt top for calm breathing room ──
  // Per spec 11_COOWN: "24pt between sections." The confirmation surface
  // should feel calm and deliberate — this is the final decision point.
  content: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg,
  },
  // ── Risk disclosure — 32pt from the receipt for clear separation ──
  // Per spec 11_COOWN: "Financial disclosures should be reachable before
  // order confirmation." The risk disclosure is visually separated from
  // the receipt to ensure the user reviews it before confirming.
  riskWrap: {
    marginTop: Space.xl,
  },
  // ── Remainder card — plain-language fill behavior before confirmation ──
  // Mirrors the receipt card grammar (hairline border, surface fill) so it
  // reads as part of the review surface, not a decorative alert.
  remainderCard: {
    marginTop: Space.lg,
    borderRadius: RadiusRoleValue.contentBlock,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.xs,
  },
  remainderHeader: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  remainderText: {
    fontSize: TypographyV2.bodyCopy.size,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    letterSpacing: TypographyV2.bodyCopy.letterSpacing,
  },
  // ── Quote changed card — warning surface when the market has moved ──
  // Mirrors the remainder card grammar but uses warning semantic colors
  // so it reads as a distinct, actionable notice — not a decorative alert.
  quoteChangedCard: {
    marginTop: Space.lg,
    borderRadius: RadiusRoleValue.contentBlock,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.xs,
  },
  // ── Retry — compact secondary action inside the fee-unavailable card ──
  retryBtn: {
    alignSelf: 'flex-start',
    marginTop: Space.xs,
  },
  // ── Dock row — calm, professional confirm/cancel actions ──
  // Per spec 11_COOWN: "Buy/sell action is impossible to confuse."
  // Cancel is secondary (quiet), Confirm is primary (dominant).
  // 8pt gap between buttons. Compact mode stacks vertically.
  dockRow: {
    width: '100%',
    minWidth: 0,
    flexDirection: 'row',
    gap: Space.sm,
  },
  dockRowCompact: {
    flexDirection: 'column-reverse',
  },
  cancelBtn: {
    flex: 1,
    minWidth: 0,
  },
  cancelBtnCompact: {
    flex: 0,
    width: '100%',
  },
  confirmBtn: {
    flex: 1.5,
    minWidth: 0,
  },
  confirmBtnCompact: {
    flex: 0,
    width: '100%',
  },
});
