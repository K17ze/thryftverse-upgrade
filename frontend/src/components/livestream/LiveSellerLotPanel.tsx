/**
 * LiveSellerLotPanel — the lot command surface for a live broadcast:
 * current lot snapshot, real lot-engine transitions (open / close /
 * cancel / settle / next), settlement status, and the queue footer — the
 * count of lots up next (opening the queue sheet) and the mid-stream add
 * affordance (opening the queue sheet's picker).
 */
import React from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import type { LiveLotAggregate, LotSettlementStatus } from '../../services/liveShoppingApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { lotStatusLabel, lotStatusColor, settlementLabel } from './liveSellerUtils';
import { resolveLotCheckoutHold } from './livestreamUtils';
import { formatTime } from '../../utils/dateFormat';
import { useSellerStyles } from './liveSellerStyles';

interface LiveSellerLotPanelProps {
  currentLot: LiveLotAggregate;
  nextLot: LiveLotAggregate | null;
  currentLotIndex: number;
  lotsCount: number;
  remainingLots: number;
  settlementStatus: LotSettlementStatus | null;
  lotActionPending: boolean;
  settlePending: boolean;
  endingStream: boolean;
  /** The show's configured bidding window (seconds) — stated on a
   *  scheduled lot as the window it will open with. Null (resumed session,
   *  no setup submitted) states nothing. */
  configuredWindowSeconds?: number | null;
  onOpenLot: () => void;
  onCloseLot: () => void;
  onCancelLot: () => void;
  onNextLot: () => void;
  onSettleLot: () => void;
  /** Opens the end-stream confirmation — the screen owns the sheet; this
   *  never ends the stream directly. */
  onRequestEnd: () => void;
  /** Opens the queue sheet on the queue — the screen owns the sheet. */
  onRequestQueue: () => void;
  /** Opens the queue sheet on the add-a-listing picker — the screen owns
   *  the sheet; this never schedules a lot directly. */
  onRequestAddLot: () => void;
}

export function LiveSellerLotPanel({
  currentLot,
  nextLot,
  currentLotIndex,
  lotsCount,
  remainingLots,
  settlementStatus,
  lotActionPending,
  settlePending,
  endingStream,
  configuredWindowSeconds,
  onOpenLot,
  onCloseLot,
  onCancelLot,
  onNextLot,
  onSettleLot,
  onRequestEnd,
  onRequestQueue,
  onRequestAddLot }: LiveSellerLotPanelProps) {
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const styles = useSellerStyles();
  const { t } = useAppTranslation('liveSeller');
  // The hold wording belongs to the commerce namespace, shared with the buyer's
  // dock, the offers rows and the order surfaces: one vocabulary for one fact,
  // with the seller-side half naming the other party's obligation.
  const { t: tCommerce } = useAppTranslation('commerce');

  /** The buyer's checkout window on a lot this host settled, resolved by the same
   *  rule the buyer's own dock uses — `resolveLotCheckoutHold` → `resolveHoldLiveness`,
   *  server answer first, device clock only where the read stated no answer at
   *  all. A lot whose read stated no hold renders no line.
   *
   *  The shape is the one Depop's receipt uses from the other side of the same
   *  transaction: its hold copy is chosen from the server's hold state and its
   *  reason string (`oqo.java:396-433` reading `dispute_raised` / `awaiting_delivery`
   *  against the `OnHoldReason.kt` wire values decompiled as `z1l.java:19-23`) and
   *  the date is only ever *formatted* for display — never weighed against the
   *  device's clock to decide what is true. */
  const hold = currentLot.status === 'sold' ? resolveLotCheckoutHold(currentLot, Date.now()) : null;
  const holdLine = hold?.state === 'held' && hold.expiresAt
    ? tCommerce('order.holdSellerUntil', { time: formatTime(hold.expiresAt) })
    : hold?.state === 'lapsed'
      ? tCommerce('order.holdSellerLapsed')
      : null;

  const canOpen = currentLot.status === 'scheduled';
  const canClose = currentLot.status === 'open' || currentLot.status === 'closing';
  const lotClosed = ['sold', 'passed', 'cancelled'].includes(currentLot.status);
  // An order link means settlement already ran — whoever initiated it —
  // so the Settle action must not resurface.
  const needsSettle = currentLot.status === 'sold'
    && !currentLot.orderId
    && (settlementStatus == null || settlementStatus === 'none');
  const allDone = lotClosed && !nextLot;

  // Live bid telemetry — real `live.bid.placed` merges only. When the lot
  // resumed mid-round the price already carries the high bid but the bid
  // count was never observed, so nothing is claimed about it.
  const bidLine = (() => {
    if (currentLot.status !== 'open' && currentLot.status !== 'closing') return null;
    const bidCount = currentLot.bidCount;
    if (typeof bidCount === 'number' && bidCount > 0) {
      return t('lot.bidCount', { count: bidCount });
    }
    if (bidCount == null && currentLot.highBidMinor > 0) return t('lot.highBid');
    return t('lot.noBids');
  })();

  // Terminal outcome — the server sweep can close a lot under the host;
  // the label names the result instead of leaving a dead action.
  const statusText = (() => {
    if (currentLot.status === 'passed' && currentLot.closeReason === 'reserve_not_met') {
      return t('lot.passedReserve');
    }
    if (currentLot.status === 'passed' && currentLot.closeReason === 'no_bids') {
      return t('lot.passedNoBids');
    }
    return lotStatusLabel(currentLot.status, t);
  })();

  // The lot's configured terms, stated before the hammer: the buy-now and
  // reserve the schedule wrote (fail-closed — null renders no segment; the
  // viewer projection deliberately carries neither reserve), and the
  // window — the configured window while the lot is scheduled, the
  // authoritative deadline once it is open (closes_at moves with
  // anti-snipe extensions, so the deadline shown is the server's).
  const termsLine = (() => {
    if (['sold', 'passed', 'cancelled'].includes(currentLot.status)) return null;
    const segments: string[] = [];
    if (currentLot.buyNowPriceMinor != null && currentLot.buyNowPriceMinor > 0) {
      segments.push(t('lot.termsBuyNow', { price: formatFromFiat(currentLot.buyNowPriceMinor / 100, 'GBP') }));
    }
    if (currentLot.reservePriceMinor != null) {
      segments.push(t('lot.termsReserve', { price: formatFromFiat(currentLot.reservePriceMinor / 100, 'GBP') }));
    }
    if (currentLot.status === 'scheduled' && configuredWindowSeconds != null) {
      segments.push(t('lot.termsWindow', { minutes: configuredWindowSeconds / 60 }));
    } else if (
      (currentLot.status === 'open' || currentLot.status === 'closing')
      && currentLot.closesAt
    ) {
      segments.push(t('lot.termsClosesAt', { time: formatTime(currentLot.closesAt) }));
    }
    return segments.length > 0 ? segments.join(' · ') : null;
  })();
  const settleText = settlementLabel(settlementStatus, t)
    ?? (currentLot.orderId ? t('lot.settleOrderCreated') : null);

  return (
    <View style={[styles.lotPanel, { borderColor: colors.border }]}>
      <View style={styles.lotPanelTop}>
        {currentLot.snapshot?.imageUrl ? (
          <CachedImage
            uri={currentLot.snapshot.imageUrl}
            style={styles.lotPanelThumb}
            contentFit="cover"
            accessible={false}
          />
        ) : null}
        <View style={styles.lotPanelInfo}>
          <Text style={[styles.lotPanelTitle, { color: colors.textPrimary }]} numberOfLines={1}>
            {currentLot.snapshot?.title ?? t('lot.fallbackTitle', { number: currentLot.lotNumber })}
          </Text>
          <View style={styles.lotPanelMetaRow}>
            <Text style={[styles.lotPanelPrice, { color: colors.textPrimary }]}>
              {formatFromFiat((currentLot.highBidMinor > 0 ? currentLot.highBidMinor : currentLot.startPriceMinor) / 100, 'GBP')}
            </Text>
            <Text style={[styles.lotPanelStatus, { color: lotStatusColor(currentLot.status, colors) }]}>
              {statusText}
            </Text>
          </View>
          {termsLine ? (
            <Text style={[styles.lotPanelSettle, { color: colors.textSecondary }]}>
              {termsLine}
            </Text>
          ) : null}
          {bidLine ? (
            <Text style={[styles.lotPanelSettle, { color: colors.textSecondary }]}>
              {bidLine}
            </Text>
          ) : null}
          {settleText ? (
            <Text style={[styles.lotPanelSettle, { color: colors.textSecondary }]}>
              {settleText}
            </Text>
          ) : null}
        </View>
        <Text style={[styles.lotPanelIndex, { color: colors.textMuted }]}>
          {currentLotIndex + 1}/{lotsCount}
        </Text>
      </View>

      {holdLine ? (
        <Text
          style={[styles.lotPanelSettle, { color: hold?.state === 'lapsed' ? colors.dangerText : colors.textSecondary }]}
        >
          {holdLine}
        </Text>
      ) : null}

      {/* Actions — real lot engine transitions only */}
      <View style={styles.lotActionsRow}>
        {canOpen && (
          <AnimatedPressable
            onPress={onOpenLot}
            disabled={lotActionPending}
            style={[styles.lotActionBtn, { backgroundColor: colors.brand }]}
            hapticFeedback="medium"
            accessibilityRole="button"
            accessibilityLabel={t('lot.openBidding')}
            accessibilityState={{ busy: lotActionPending }}
          >
            {lotActionPending ? (
              <ActivityIndicator size="small" color={colors.textInverse} />
            ) : (
              <Text style={[styles.lotActionText, { color: colors.textInverse }]}>{t('lot.openBidding')}</Text>
            )}
          </AnimatedPressable>
        )}
        {canClose && (
          <>
            <AnimatedPressable
              onPress={onCloseLot}
              disabled={lotActionPending}
              style={[styles.lotActionBtn, { backgroundColor: colors.brand }]}
              hapticFeedback="medium"
              accessibilityRole="button"
              accessibilityLabel={t('lot.closeLot')}
              accessibilityState={{ busy: lotActionPending }}
            >
              {lotActionPending ? (
                <ActivityIndicator size="small" color={colors.textInverse} />
              ) : (
                <Text style={[styles.lotActionText, { color: colors.textInverse }]}>{t('lot.closeLot')}</Text>
              )}
            </AnimatedPressable>
            <AnimatedPressable
              onPress={onCancelLot}
              disabled={lotActionPending}
              style={[styles.lotActionGhost, { borderColor: colors.border }]}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('lot.cancel')}
            >
              <Text style={[styles.lotActionGhostText, { color: colors.textSecondary }]}>{t('lot.cancel')}</Text>
            </AnimatedPressable>
          </>
        )}
        {lotClosed && needsSettle && (
          <AnimatedPressable
            onPress={onSettleLot}
            disabled={settlePending}
            style={[styles.lotActionBtn, { backgroundColor: colors.brand }]}
            hapticFeedback="medium"
            accessibilityRole="button"
            accessibilityLabel={t('lot.settle')}
            accessibilityState={{ busy: settlePending }}
          >
            {settlePending ? (
              <ActivityIndicator size="small" color={colors.textInverse} />
            ) : (
              <Text style={[styles.lotActionText, { color: colors.textInverse }]}>{t('lot.settle')}</Text>
            )}
          </AnimatedPressable>
        )}
        {lotClosed && nextLot && (
          <AnimatedPressable
            onPress={onNextLot}
            disabled={lotActionPending}
            style={[styles.lotActionBtn, { backgroundColor: colors.brand }]}
            hapticFeedback="medium"
            accessibilityRole="button"
            accessibilityLabel={t('lot.nextLotA11y', {
              title: nextLot.snapshot?.title ?? t('lot.fallbackTitle', { number: nextLot.lotNumber }) })}
            accessibilityState={{ busy: lotActionPending }}
          >
            {lotActionPending ? (
              <ActivityIndicator size="small" color={colors.textInverse} />
            ) : (
              <Text style={[styles.lotActionText, { color: colors.textInverse }]}>
                {t('lot.nextLot')}
              </Text>
            )}
          </AnimatedPressable>
        )}
        {allDone && (
          <AnimatedPressable
            onPress={onRequestEnd}
            disabled={endingStream}
            style={[styles.lotActionBtn, { backgroundColor: colors.danger }]}
            hapticFeedback="medium"
            accessibilityRole="button"
            accessibilityLabel={t('lot.endStream')}
            accessibilityState={{ busy: endingStream }}
          >
            <Text style={[styles.lotActionText, { color: colors.onDanger }]}>{t('lot.endStream')}</Text>
          </AnimatedPressable>
        )}
      </View>

      {/* Queue footer — the count opens the queue sheet (what is up next,
          what can be featured); the add target opens its picker. Both are
          quiet text controls on the panel's own canvas: the count only
          renders while lots remain, the add target always — a running show
          can always take one more lot. */}
      <View style={styles.queueFooterRow}>
        {remainingLots > 0 ? (
          <AnimatedPressable
            testID="live-lot-panel-queue"
            onPress={onRequestQueue}
            hapticFeedback="light"
            accessibilityRole="button"
            // The composed label is the live family's grammar (the bid
            // count's row label composes the same way): the plural state
            // plus what activating it does.
            accessibilityLabel={`${t('lot.queue', { count: remainingLots })}, ${t('queue.viewA11y')}`}
            style={styles.queueFooterTarget}
          >
            <Text style={[styles.queueText, { color: colors.textMuted }]}>
              {t('lot.queue', { count: remainingLots })}
            </Text>
            <AppIcon name="forward" size={IconSize.xs} color="textMuted" accessible={false} />
          </AnimatedPressable>
        ) : null}
        <AnimatedPressable
          testID="live-lot-panel-add"
          onPress={onRequestAddLot}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('queue.addEntryA11y')}
          style={[styles.queueFooterTarget, styles.queueFooterAdd]}
        >
          <AppIcon name="plus" size={IconSize.xs} color="brand" accessible={false} />
          <Text style={[styles.queueAddText, { color: colors.brand }]}>{t('queue.addLot')}</Text>
        </AnimatedPressable>
      </View>
    </View>
  );
}
