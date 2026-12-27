/**
 * LiveItemSheet — item detail sheet for the current lot: media, title,
 * current bid, time remaining, and the place-bid / buy-now actions.
 */
import React, { useMemo } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Pressable } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control, Stroke, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { LiveLot } from '../../services/liveShoppingApi';
import { LiveSheetScaffold } from './LiveSheetScaffold';
import {
  deriveLotStatus,
  formatClock,
  lotStatusLabel,
  useServerCountdown } from './livestreamUtils';

interface LiveItemSheetProps {
  lot: LiveLot;
  buyNowPending: boolean;
  onClose: () => void;
  /** Close this sheet and open the bid sheet. */
  onPlaceBid: () => void;
  /** Close this sheet and run buy-now. */
  onBuyNow: () => void;
  /** Close this sheet and open the lot's masked bid-history ledger — the
   *  count is the entry point, same as the dock's. */
  onOpenBidHistory?: () => void;
  /** Long-press on the lot still — the media context-menu tier. Supplied
   *  only when the lot carries a photo the backend can score (the live
   *  video plane has no frame to seed). */
  onSearchImage?: () => void;
}

export function LiveItemSheet({ lot, buyNowPending, onClose, onPlaceBid, onBuyNow, onOpenBidHistory, onSearchImage }: LiveItemSheetProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('liveStreamViewer');
  // The ledger entry's words are the auction department's — one grammar.
  const { t: tCommerce } = useAppTranslation('commerce');
  const { formatFromFiat, currencySymbol } = useFormattedPrice();

  // Same countdown rule as the dock: closes_at ticks server-side; a
  // host-closed lot shows no timer.
  const serverRemaining = useServerCountdown(lot.closesAt, lot.status === 'active');
  const timeRemaining = serverRemaining ?? lot.timeRemaining ?? 0;
  const buyNowPrice = lot.buyNowPrice ?? 0;
  // The lot can close while the sheet is open — terminal status replaces
  // the bid/buy actions rather than letting a dead "Place bid" submit.
  const lotOpen = lot.status === 'active';
  const closedStatus = lotOpen ? null : deriveLotStatus(lot);

  return (
    <LiveSheetScaffold onClose={onClose} overlayAccessibilityLabel={t('a11y.closeItemDetails')}>
      {lot.imageUri ? (
        <Pressable
          // Plain Pressable, not AnimatedPressable — a lone tap on the
          // still has no action and must not fire a press haptic; the
          // long-press is the only bound gesture.
          onLongPress={onSearchImage}
          disabled={!onSearchImage}
          accessible={Boolean(onSearchImage)}
          accessibilityRole="imagebutton"
          accessibilityLabel={lot.title
            ? t('a11y.searchImage', { title: lot.title })
            : t('a11y.searchImageFallback')}
          accessibilityHint={t('a11y.searchImageHint')}
        >
          <CachedImage
            uri={lot.imageUri}
            style={styles.sheetImage}
            contentFit="cover"
            accessible={false}
          />
        </Pressable>
      ) : null}
      {lot.title ? (
        <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{lot.title}</Text>
      ) : null}
      <View style={styles.sheetPriceRow}>
        <View>
          <Text style={[styles.sheetFieldLabel, { color: colors.textSecondary }]}>
            {t('bidSheet.currentBid')}
          </Text>
          <Text style={[styles.sheetPrice, { color: colors.textPrimary }]}>
            {formatFromFiat(lot.currentPrice, 'GBP')}
          </Text>
        </View>
        {lot.bidCount > 0 ? (
          onOpenBidHistory ? (
            // The count opens the lot's masked bid ledger — the dock's
            // count is the same entry point.
            <AnimatedPressable
              onPress={onOpenBidHistory}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={`${lot.bidCount} ${t('product.bids')}, ${tCommerce('auction.activity.viewBidHistory')}`}
              // A glyph+text bid-count control names no box of its own — the
              // compact derivation is the recorded floor guarantee. Unlike the
              // lot dock's count, this control sits in the sheet's own flow,
              // so the wider target steals nothing. Round 64: the hand-typed
              // 8 was the slop the hit-area contract ratchets down.
              hitSlop={HitSlop.around(Control.iconCompact)}
            >
              <View style={styles.sheetBidCount}>
                <AppIcon name="auction" size={IconSize.xs} color="textSecondary" accessible={false} />
                <Text style={[styles.sheetBidCountText, { color: colors.textSecondary }]}>
                  {lot.bidCount} {t('product.bids')}
                </Text>
              </View>
            </AnimatedPressable>
          ) : (
            <View style={styles.sheetBidCount}>
              <AppIcon name="auction" size={IconSize.xs} color="textSecondary" accessible={false} />
              <Text style={[styles.sheetBidCountText, { color: colors.textSecondary }]}>
                {lot.bidCount} {t('product.bids')}
              </Text>
            </View>
          )
        ) : null}
      </View>
      {timeRemaining > 0 ? (
        <View style={styles.sheetTimeRow}>
          <AppIcon
            name="clock"
            size={IconSize.xs}
            color={timeRemaining <= 10 ? 'dangerText' : 'textSecondary'}
            accessible={false}
          />
          <Text
            style={[
              styles.sheetTimeText,
              { color: timeRemaining <= 10 ? colors.dangerText : colors.textSecondary },
            ]}
          >
            {formatClock(timeRemaining)}
          </Text>
        </View>
      ) : null}
      {closedStatus ? (
        <Text
          style={[
            styles.sheetTimeText,
            // The sheet is a light surface — theme rungs, not the
            // dock's scrim palette.
            { color: closedStatus === 'sold'
              ? colors.successText
              : closedStatus === 'closing'
                ? colors.warningText
                : colors.textSecondary,
              textAlign: 'center' },
          ]}
        >
          {lotStatusLabel(closedStatus, lot.currentPrice, t)}
        </Text>
      ) : null}
      {lotOpen ? (
        <View style={styles.sheetActions}>
          <AnimatedPressable
            onPress={onPlaceBid}
            style={[styles.sheetPrimaryBtn, { backgroundColor: colors.danger }]}
            hapticFeedback="medium"
            accessibilityRole="button"
            accessibilityLabel={t('bid.placeBid')}
          >
            <Text style={[styles.sheetPrimaryBtnText, { color: colors.scrimTextPrimary }]}>
              {t('bid.placeBid')}
            </Text>
          </AnimatedPressable>
          {buyNowPrice > 0 ? (
            <AnimatedPressable
              onPress={onBuyNow}
              disabled={buyNowPending}
              style={[styles.sheetSecondaryBtn, { borderColor: colors.border }]}
              hapticFeedback="medium"
              accessibilityRole="button"
              accessibilityLabel={t('a11y.buyNowFor', { price: `${currencySymbol}${buyNowPrice}` })}
              accessibilityState={{ busy: buyNowPending }}
            >
              {buyNowPending ? (
                <ActivityIndicator size="small" color={colors.textPrimary} />
              ) : (
                <Text style={[styles.sheetSecondaryBtnText, { color: colors.textPrimary }]}>
                  {t('bid.buyNowFull')} {currencySymbol}{buyNowPrice}
                </Text>
              )}
            </AnimatedPressable>
          ) : null}
        </View>
      ) : null}
      <AnimatedPressable
        onPress={onClose}
        style={styles.sheetCloseBtn}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('a11y.closeItemDetails')}
      >
        <Text style={[styles.sheetCloseText, { color: colors.textSecondary }]}>{t('bidSheet.close')}</Text>
      </AnimatedPressable>
    </LiveSheetScaffold>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  sheetImage: {
    width: '100%',
    height: Space.xxl * 3,
    borderRadius: Radius.lg },
  sheetTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    textAlign: 'center' },
  sheetPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between' },
  sheetBidCount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  sheetBidCountText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  sheetTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  sheetTimeText: {
    fontSize: TypographyV2.numericMeta.size,
    fontFamily: TypographyV2.numericMeta.fontFamily,
    fontVariant: ['tabular-nums'] },
  sheetActions: {
    flexDirection: 'row',
    gap: Space.sm },
  sheetFieldLabel: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing },
  sheetPrice: {
    fontSize: TypographyV2.priceHero.size,
    lineHeight: TypographyV2.priceHero.lineHeight,
    fontFamily: TypographyV2.priceHero.fontFamily,
    letterSpacing: TypographyV2.priceHero.letterSpacing,
    fontVariant: ['tabular-nums'] },
  sheetPrimaryBtn: {
    flex: 1,
    minHeight: Control.row,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center' },
  sheetPrimaryBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  sheetSecondaryBtn: {
    flex: 1,
    minHeight: Control.row,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center' },
  sheetSecondaryBtnText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] },
  sheetCloseBtn: {
    minHeight: Control.row,
    alignItems: 'center',
    justifyContent: 'center' },
  sheetCloseText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily } });
