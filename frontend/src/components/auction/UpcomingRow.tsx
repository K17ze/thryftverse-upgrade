import React, { memo, useMemo } from 'react';
import {
  View,
  StyleSheet,
  Text } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { Space, Radius, ThumbSize, PressScale } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import type { AuctionHomeItem } from '../../utils/auctionHomeLogic';
import { resolveAuctionCardMediaProps } from './auctionCardMedia';
import { AuctionValueLockup } from './AuctionValueLockup';

// ════════════════════════════════════════════════════════════════
// UPCOMING ROW — scheduled programme row
// ════════════════════════════════════════════════════════════════
export const UpcomingRow = memo(function UpcomingRow({
  item,
  onPress,
  formatValueLockup }: {
  item: AuctionHomeItem;
  onPress: () => void;
  formatValueLockup: (amountGbp: number) => { primaryText: string; equivalentText: string | null };
}) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const valueLockup = formatValueLockup(item.startingBidGbp);
  const startDate = new Date(item.startsAt);
  const timeStr = startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateStr = startDate.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  const a11yLabel = `Starts ${dateStr} at ${timeStr}. ${item.brand ? item.brand + ', ' : ''}${item.title}. Starting at ${valueLockup.primaryText}`;

  return (
    // Row-level press feedback: the row IS the primary action (opening the
    // lot), so it takes the gentle card-scale grammar instead of the old
    // feedback-less Pressable. The trailing chevron used to be a nested
    // Pressable performing the row's own action — a duplicate control the
    // reader could hit twice; it is now the decorative affordance it is.
    <AnimatedPressable
      style={styles.upcomingRow}
      scaleValue={PressScale.gentle}
      activeOpacity={0.95}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint="Opens auction details"
    >
      <View style={styles.upcomingImageWrap}>
        {item.imageUrl ? (
          <CachedImage
            uri={item.imageUrl}
            style={styles.upcomingImage}
            containerStyle={StyleSheet.absoluteFill}
            contentFit="cover"
            {...resolveAuctionCardMediaProps(item.coverMedia, item.category)}
            downscaleWidth={ThumbSize.md}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface }]} />
        )}
      </View>
      <View style={styles.upcomingBody}>
        <Text style={styles.upcomingDate}>
          {dateStr} · {timeStr}
          {(item.preBidCount ?? 0) > 0
            ? ` · ${item.preBidCount} ${item.preBidCount === 1 ? 'pre-bid' : 'pre-bids'}`
            : ''}
        </Text>
        {/* Brand rides inline with the title instead of a second eyebrow line:
            a programme row is schedule + object + opening ask, and a per-row
            brand eyebrow above every title is label noise. */}
        {/* The inline brand prefix is a nested <Text> — it does not inherit
            the parent's ceiling, so both carry the heading tier. */}
        <Text style={styles.upcomingTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
          {item.brand ? (
            <Text style={styles.upcomingBrandInline} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{item.brand} · </Text>
          ) : null}
          {item.title}
        </Text>
        <AuctionValueLockup
          primaryText={valueLockup.primaryText}
          equivalentText={valueLockup.equivalentText}
          state="starting"
          scale="compact"
        />
      </View>
      <AppIcon concept="forward" size={IconSize.sm} color="textMuted" decorative />
    </AnimatedPressable>
  );
});

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    upcomingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      paddingVertical: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    // One ledger grammar for both scope rows: the published row-thumbnail rung
    // (ThumbSize.md — "standard list row thumbnail"). The upcoming and result
    // rows used to reserve two different media sizes derived from unrelated
    // Space sums (100 and 108), neither of them a published rung.
    upcomingImageWrap: {
      width: ThumbSize.md,
      height: ThumbSize.md,
      borderRadius: Radius.md,
      overflow: 'hidden' },
    upcomingImage: {
      width: ThumbSize.md,
      height: ThumbSize.md },
    upcomingBody: {
      flex: 1,
      gap: Space.xs / 4 },
    upcomingDate: {
      fontSize: TypographyV2.label.size,
      lineHeight: TypographyV2.label.lineHeight,
      fontWeight: '600',
      letterSpacing: TypographyV2.label.letterSpacing,
      color: colors.textSecondary,
      fontFamily: TypographyV2.label.fontFamily,
      marginBottom: Space.xxs,
      fontVariant: ['tabular-nums'] },
    upcomingTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontWeight: '600',
      color: colors.textPrimary,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing },
    upcomingBrandInline: {
      color: colors.textMuted,
      fontWeight: '500' } });
}