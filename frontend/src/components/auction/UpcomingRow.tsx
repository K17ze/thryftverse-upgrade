import React, { memo, useMemo } from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  Text } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { CachedImage } from '../CachedImage';
import { haptics } from '../../utils/haptics';
import { Space, Radius, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { AuctionHomeItem } from '../../utils/auctionHomeLogic';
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
  formatValueLockup: (amountGbp: number) => { izeText: string; localText: string | null };
}) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const valueLockup = formatValueLockup(item.startingBidGbp);
  const startDate = new Date(item.startsAt);
  const timeStr = startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateStr = startDate.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  const a11yLabel = `Starts ${dateStr} at ${timeStr}. ${item.title}. Starting at ${valueLockup.izeText}`;

  return (
    <Pressable
      style={styles.upcomingRow}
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
        {item.brand ? <Text style={styles.upcomingEyebrow} numberOfLines={1}>{item.brand}</Text> : null}
        <Text style={styles.upcomingTitle} numberOfLines={1}>{item.title}</Text>
        <AuctionValueLockup
          izeText={valueLockup.izeText}
          localText={valueLockup.localText}
          state="starting"
          scale="compact"
        />
      </View>
      <Pressable
        style={styles.upcomingNotify}
        onPress={() => { haptics.tap(); onPress(); }}
        hitSlop={{ top: HitSlop.around(IconSize.sm), bottom: HitSlop.around(IconSize.sm), left: 8, right: 8 }}
        accessibilityRole="button"
        accessibilityLabel="View auction"
      >
        <AppIcon name="chevron-forward" size={IconSize.sm} color="brand" />
      </Pressable>
    </Pressable>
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
    upcomingImageWrap: {
      width: Space.xxl + Space.xxl + Space.xs,
      height: Space.xxl + Space.xxl + Space.xs,
      borderRadius: Radius.md,
      overflow: 'hidden' },
    upcomingImage: {
      width: Space.xxl + Space.xxl + Space.xs,
      height: Space.xxl + Space.xxl + Space.xs },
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
      marginBottom: Space.xs / 2,
      fontVariant: ['tabular-nums'] },
    upcomingEyebrow: {
      fontSize: TypographyV2.meta.size,
      color: colors.textMuted,
      fontFamily: TypographyV2.meta.fontFamily,
      marginBottom: Space.xs / 4,
      letterSpacing: TypographyV2.meta.letterSpacing },
    upcomingTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontWeight: '600',
      color: colors.textPrimary,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing },
    upcomingNotify: {
      width: Control.hit,
      height: Control.hit,
      alignItems: 'center',
      justifyContent: 'center' } });
}
