import React, { memo, useMemo } from 'react';
import { resolveAuctionBidCountText } from '../../utils/auctionCopyResolution';
import { resolveAuctionCardMediaProps } from './auctionCardMedia';
import {
  View,
  StyleSheet,
  Text } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { Space, Radius, ThumbSize, PressScale } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { resolveAuctionTiming } from '../../hooks/useServerClock';
import {
  resolvePriceAmount,
  resolvePriceStanding,
  resolveResultOutcome,
  resolveResultOutcomeLabel,
  type AuctionHomeItem,
  type ResultOutcomeTone } from '../../utils/auctionHomeLogic';
import { AuctionValueLockup, valueStateForStanding } from './AuctionValueLockup';

// ════════════════════════════════════════════════════════════════
// RESULT ROW — compact results ledger
// ════════════════════════════════════════════════════════════════

/** What a result reads as, in this row's own palette. The words and their meaning come from the
 *  shared auction vocabulary; the colour is this surface's business. Named colours, not an index:
 *  a theme type has more than colours in it and an indexed lookup would accept a non-colour. */
function toneInk(tone: ResultOutcomeTone, colors: ThemeColors): string {
  switch (tone) {
    case 'acquired':
      return colors.successText;
    case 'missed':
      return colors.dangerText;
    case 'completed':
      return colors.textSecondary;
    default:
      return colors.textMuted;
  }
}

export const ResultRow = memo(function ResultRow({
  item,
  secondClock,
  onPress,
  formatValueLockup }: {
  item: AuctionHomeItem;
  secondClock: number;
  onPress: () => void;
  formatValueLockup: (amountGbp: number) => { primaryText: string; equivalentText: string | null };
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const timing = resolveAuctionTiming(item, secondClock);
  const standing = resolvePriceStanding(item, timing);
  const outcome = resolveResultOutcome(item, timing);
  const outcomeLabel = outcome === null ? null : resolveResultOutcomeLabel(outcome);
  const valueLockup = formatValueLockup(resolvePriceAmount(item));
  /* The same tally the buyer's own bid ledger reads out. It used to be spelled here by hand, which
   * is English grammar imposed on thirteen languages. */
  const bidCountText = resolveAuctionBidCountText(item.bidCount);
  /* One sentence, each fact once. The old label printed "No bids" twice for a lot nobody bid
   * on — once from the chain and once from its own fallback. The amount stays in the sentence:
   * a results row is read for what a lot closed at, and the row label is what the parent
   * Pressable exposes in front of the lockup's own. */
  const a11yLabel = [item.title, outcomeLabel, item.bidCount > 0 ? bidCountText : null, valueLockup.primaryText]
    .filter(Boolean)
    .join('. ');

  return (
    // Same press grammar as its sibling programme row: the row is the primary
    // action, so it takes the gentle card-scale feedback the old
    // feedback-less Pressable lacked.
    <AnimatedPressable
      style={styles.resultRow}
      scaleValue={PressScale.gentle}
      activeOpacity={0.95}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint="Opens auction details"
    >
      <View style={styles.resultImageWrap}>
        {item.imageUrl ? (
          <CachedImage
            uri={item.imageUrl}
            style={styles.resultImage}
            containerStyle={StyleSheet.absoluteFill}
            contentFit="cover"
            {...resolveAuctionCardMediaProps(item.coverMedia, item.category)}
            downscaleWidth={ThumbSize.md}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]} />
        )}
      </View>
      <View style={styles.resultBody}>
        <Text style={styles.resultTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{item.title}</Text>
        {outcome === null || outcomeLabel === null ? null : (
          <Text style={[styles.resultOutcome, { color: toneInk(outcome.tone, colors) }]}>
            {outcomeLabel}{item.bidCount > 0 ? ` · ${bidCountText}` : ''}
          </Text>
        )}
        {item.bidCount > 0 ? (
          <AuctionValueLockup
            primaryText={valueLockup.primaryText}
            equivalentText={valueLockup.equivalentText}
            state={valueStateForStanding(standing)}
            scale="compact"
          />
        ) : null}
      </View>
      {/* Only where there is a result the reader is here to see. The label says what this row
          actually does — it opens the lot — rather than promising a payment it cannot make. */}
      {outcome !== null && (outcome.tone === 'acquired' || outcome.tone === 'missed') ? (
        <View style={styles.resultActionWrap}>
          <Text style={styles.resultActionLabel}>{t('auction.presentation.action.viewResult')}</Text>
          <AppIcon concept="forward" size={IconSize.xs} color="textMuted" decorative />
        </View>
      ) : null}
    </AnimatedPressable>
  );
});

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    resultRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      paddingVertical: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    // One ledger grammar with UpcomingRow: the published row-thumbnail rung
    // (ThumbSize.md), not a private Space sum 8pt larger than its sibling.
    resultImageWrap: {
      width: ThumbSize.md,
      height: ThumbSize.md,
      borderRadius: Radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surface },
    resultImage: {
      width: ThumbSize.md,
      height: ThumbSize.md },
    resultBody: {
      flex: 1,
      gap: Space.xxs },
    resultTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontWeight: '600',
      color: colors.textPrimary,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing },
    resultOutcome: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontWeight: '600',
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      fontVariant: ['tabular-nums'] },
    resultActionWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs },
    resultActionLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing } });
}
