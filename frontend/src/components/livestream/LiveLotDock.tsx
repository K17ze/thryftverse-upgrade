/**
 * LiveLotDock — the commerce dock on the live stage: lot status line (with
 * winner checkout when the viewer won) and the single contained panel with
 * current lot, price, and bid / buy-now actions.
 */
import React, { useMemo } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useStore } from '../../store/useStore';
import { Space, Radius, Control, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatTime } from '../../utils/dateFormat';
import type { LiveLot } from '../../services/liveShoppingApi';
import {
  deriveLotStatus,
  describeExtensionBudget,
  formatExtensionBudget,
  isWinningViewer,
  lotStatusColor,
  lotStatusLabel,
  formatClock,
  useServerCountdown,
  resolveLotCheckoutHold } from './livestreamUtils';

interface LiveLotDockProps {
  lot: LiveLot;
  bidPending: boolean;
  buyNowPending: boolean;
  settlePending: boolean;
  onOpenDetails: () => void;
  onOpenBidSheet: () => void;
  /** Opens the lot's masked bid-history ledger — the "N bids" count is the
   *  entry point (the dead count this replaces was the endpoint's only
   *  missing consumer). */
  onOpenBidHistory: () => void;
  onBuyNow: () => void;
  onCompleteCheckout: () => void;
  /** GBP major units of THIS bidder's armed ceiling (migration 358) — the
   *  dock's max-bid line. Supplied by the bid hook only while the response's
   *  maxBidActive flag said armed-and-leading; null/absent renders nothing
   *  (fail-closed — a dead ceiling is never rendered as active). */
  armedCeilingGbp?: number | null;
}

export function LiveLotDock({
  lot,
  bidPending,
  buyNowPending,
  settlePending,
  onOpenDetails,
  onOpenBidSheet,
  onOpenBidHistory,
  onBuyNow,
  onCompleteCheckout,
  armedCeilingGbp,
}: LiveLotDockProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('liveStreamViewer');
  // The hold is stated with the same words the order, checkout and offers
  // surfaces use for the same fact — one deadline, one wording.
  const { t: tCommerce } = useAppTranslation('commerce');
  const { formatFromFiat, currencySymbol } = useFormattedPrice();
  const viewerUserId = useStore((s) => s.currentUser?.id ?? null);

  // Server-driven countdown: closes_at wins over the local timeRemaining
  // hint; absent closes_at leaves timeRemaining undefined so the lot is
  // host-closed and shows no timer.
  const serverRemaining = useServerCountdown(lot.closesAt, lot.status === 'active');
  const timeRemainingSec = serverRemaining ?? lot.timeRemaining;
  const derivedLotStatus = deriveLotStatus({ ...lot, timeRemaining: timeRemainingSec });
  const isWinner = isWinningViewer(lot, viewerUserId);
  // The window the winner has to finish checkout in, stated by the server that
  // granted it. Nothing here judges liveness: `resolveLotCheckoutHold` defers to
  // the database's own answer (the same rule the order and offers surfaces run)
  // and returns no state at all when the lot owns no reservation, in which case
  // this surface renders no line rather than a device-clock guess.
  const hold = resolveLotCheckoutHold(lot, Date.now());
  const holdMessage = hold.state === null
    ? null
    : hold.state === 'lapsed'
      ? tCommerce('order.holdBuyerLapsed')
      : hold.expiresAt
        ? tCommerce('order.holdBuyerUntil', { time: formatTime(hold.expiresAt) })
        : null;
  const timeRemaining = timeRemainingSec ?? 0;
  const buyNowPrice = lot.buyNowPrice ?? 0;
  // Bidding is only honest while the lot is open server-side — a sold,
  // passed or scheduled current lot keeps its status line but gets no
  // bid/buy-now affordances that would just fail on submit.
  const lotOpen = lot.status === 'active';
  // Anti-snipe budget — 'ext n/5' beside the clock while extensions remain,
  // 'final' once exhausted. Null until the first extension.
  const extensionBudget = formatExtensionBudget(lot.extensionCount, t);
  const extensionA11y = describeExtensionBudget(lot.extensionCount, t);
  const lotTitleForA11y = lot.title || null;

  return (
    <>
      {/* Lot status + winner checkout */}
      {derivedLotStatus ? (
        <View style={styles.lotStatusRow}>
          <Text style={[styles.lotStatusText, { color: lotStatusColor(derivedLotStatus, colors) }]}>
            {lotStatusLabel(derivedLotStatus, lot.currentPrice, t)}
          </Text>
          {isWinner ? (
            <AnimatedPressable
              onPress={onCompleteCheckout}
              disabled={settlePending}
              style={[styles.checkoutBtn, { backgroundColor: colors.success }]}
              hapticFeedback="medium"
              accessibilityRole="button"
              accessibilityLabel={
                holdMessage
                  ? `${t('a11y.completeCheckout')}. ${holdMessage}`
                  : t('a11y.completeCheckout')
              }
              accessibilityState={{ busy: settlePending }}
            >
              {settlePending ? (
                <ActivityIndicator size="small" color={colors.onSuccess} />
              ) : (
                <Text style={[styles.checkoutBtnText, { color: colors.onSuccess }]}>
                  {t('bid.completeCheckout')}
                </Text>
              )}
            </AnimatedPressable>
          ) : null}
        </View>
      ) : null}

      {/* The winner's checkout window, stated by the server that granted it.
          A lot with no reservation renders nothing here — the absence is the
          server's answer, not something this surface may fill in. */}
      {isWinner && holdMessage ? (
        <View style={styles.lotHoldRow}>
          <Text
            style={[
              styles.lotHoldLine,
              { color: hold.state === 'lapsed' ? colors.scrimDeltaNegative : colors.scrimTextSecondary },
            ]}
          >
            {holdMessage}
          </Text>
        </View>
      ) : null}
      {/* Lot dock — the single contained panel on this surface */}
      <View style={[styles.lotDock, { backgroundColor: colors.overlay, borderColor: colors.scrimTextTertiary }]}>
        <AnimatedPressable
          onPress={onOpenDetails}
          style={styles.lotDockPress}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={
            extensionA11y && lotTitleForA11y
              ? t('a11y.viewLotDetailsExtended', { title: lotTitleForA11y, extension: extensionA11y })
              : lotTitleForA11y
                ? t('a11y.viewLotDetails', { title: lotTitleForA11y })
                : t('a11y.viewLotDetailsFallback')
          }
        >
          {lot.imageUri ? (
            <CachedImage
              uri={lot.imageUri}
              style={styles.lotThumb}
              contentFit="cover"
              accessible={false}
            />
          ) : null}
          <View style={styles.lotInfo}>
            {lot.title ? (
              <Text style={[styles.lotTitle, { color: colors.scrimTextPrimary }]} numberOfLines={1}>
                {lot.title}
              </Text>
            ) : null}
            <View style={styles.lotPriceRow}>
              <Text style={[styles.lotPrice, { color: colors.scrimTextPrimary }]}>
                {formatFromFiat(lot.currentPrice, 'GBP')}
              </Text>
              {lot.bidCount > 0 ? (
                // The count opens the lot's masked bid ledger — the same
                // entry the auction detail's bid-activity rows use
                // (haptic + "View bid history"). Nested inside the lot's
                // own pressable; the inner control claims the tap. The
                // hitSlop stays tight (8) — the pressable family's default
                // 44pt slop would steal the price/timer area of the row
                // this control sits inside.
                <AnimatedPressable
                  onPress={onOpenBidHistory}
                  hapticFeedback="light"
                  accessibilityRole="button"
                  accessibilityLabel={`${lot.bidCount} ${t('product.bids')}, ${tCommerce('auction.activity.viewBidHistory')}`}
                  hitSlop={8}
                >
                  <Text style={[styles.lotMeta, { color: colors.scrimTextSecondary }]}>
                    {lot.bidCount} {t('product.bids')}
                  </Text>
                </AnimatedPressable>
              ) : null}
              {timeRemaining > 0 ? (
                <Text
                  accessibilityRole="timer"
                  accessibilityLabel={extensionA11y
                    ? t('a11y.closesInExtended', { time: formatClock(timeRemaining), extension: extensionA11y })
                    : t('a11y.closesIn', { time: formatClock(timeRemaining) })}
                  style={[
                    styles.lotTimer,
                    { color: timeRemaining <= 10 ? colors.scrimDeltaNegative : colors.scrimTextSecondary },
                  ]}
                >
                  {formatClock(timeRemaining)}{extensionBudget ? ` · ${extensionBudget}` : ''}
                </Text>
              ) : null}
            </View>
            {/* This bidder's armed ceiling — stated only while the engine's
                maxBidActive contract flag says it is armed and defending.
                Same words the auction bidder-value block uses. */}
            {armedCeilingGbp != null ? (
              <Text style={[styles.lotMeta, { color: colors.scrimTextSecondary }]} numberOfLines={1}>
                {tCommerce('bidSheet.context.yourMaxBid')} {formatFromFiat(armedCeilingGbp, 'GBP')}
              </Text>
            ) : null}
          </View>
        </AnimatedPressable>
        {lotOpen ? (
          <View style={styles.lotActions}>
            <AnimatedPressable
              onPress={onOpenBidSheet}
              disabled={bidPending}
              style={[styles.bidBtn, { backgroundColor: colors.danger }]}
              hapticFeedback="medium"
              accessibilityRole="button"
              accessibilityLabel={t('bid.placeBid')}
              accessibilityState={{ busy: bidPending }}
            >
              {bidPending ? (
                <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
              ) : (
                <Text style={[styles.bidBtnText, { color: colors.scrimTextPrimary }]}>
                  {t('bid.placeBid')}
                </Text>
              )}
            </AnimatedPressable>
            {buyNowPrice > 0 ? (
              <AnimatedPressable
                onPress={onBuyNow}
                disabled={buyNowPending}
                style={[styles.buyNowBtn, { borderColor: colors.scrimTextTertiary }]}
                hapticFeedback="medium"
                accessibilityRole="button"
                accessibilityLabel={t('a11y.buyNowFor', { price: `${currencySymbol}${buyNowPrice}` })}
                accessibilityState={{ busy: buyNowPending }}
              >
                {buyNowPending ? (
                  <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
                ) : (
                  <Text style={[styles.buyNowBtnText, { color: colors.scrimTextPrimary }]}>
                    {t('bid.buyNow')} {currencySymbol}{buyNowPrice}
                  </Text>
                )}
              </AnimatedPressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  // ── Lot status line ──
  lotStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs },
  lotStatusText: {
    fontSize: TypographyV2.label.size,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing },
  checkoutBtn: {
    paddingHorizontal: Space.md,
    minHeight: Control.chrome,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center' },
  lotHoldRow: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xs },
  lotHoldLine: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  checkoutBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // ── Lot dock — the one contained panel on this surface ──
  lotDock: {
    marginHorizontal: Space.md,
    marginBottom: Space.xs,
    padding: Space.sm,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    gap: Space.sm },
  lotDockPress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row },
  lotThumb: {
    width: Space.xxl,
    height: Space.xxl,
    borderRadius: Radius.md },
  lotInfo: {
    flex: 1,
    gap: Space.xxs },
  lotTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  lotPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.sm },
  lotPrice: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    fontVariant: ['tabular-nums'] },
  lotMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  lotTimer: {
    fontSize: TypographyV2.numericMeta.size,
    fontFamily: TypographyV2.numericMeta.fontFamily,
    fontVariant: ['tabular-nums'],
    marginLeft: 'auto' },
  lotActions: {
    flexDirection: 'row',
    gap: Space.sm },
  bidBtn: {
    flex: 1,
    minHeight: Control.row,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center' },
  bidBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  buyNowBtn: {
    flex: 1,
    minHeight: Control.row,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center' },
  buyNowBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] } });
