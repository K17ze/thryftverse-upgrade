import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { Space } from '../../../theme/designTokens';
import { AppIcon } from '../../common/AppIcon';
import { TypographyV2 } from '../../../theme/typography.v2';
import {
  SellerBadgeType,
  SellerBadgeInfo,
  SELLER_BADGES,
  deriveSellerBadges,
  SellerTrustSummary } from '../../../platform/product';

interface BadgeChipProps {
  badge: SellerBadgeInfo;
  size?: 'sm' | 'md';
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}

function BadgeChip({ badge, size = 'md', colors, styles }: BadgeChipProps) {
  const isSm = size === 'sm';
  return (
    <View style={styles.chip}>
      <AppIcon
        name={badge.icon}
        variant="filled"
        size={isSm ? 11 : 13}
        color="brand"
        decorative
      />
      <Text style={[styles.chipText, isSm && styles.chipTextSm]} numberOfLines={1}>
        {badge.label}
      </Text>
    </View>
  );
}

export interface SellerStandardsBadgesProps {
  sellerTrust: SellerTrustSummary | null;
  size?: 'sm' | 'md';
  align?: 'left' | 'center';
  /** Optionally limit the number of badges shown */
  limit?: number;
}

/**
 * Displays seller standards badges derived from trust metrics.
 * Badges are truthfully earned — only shown when criteria are met.
 */
export function SellerStandardsBadges({
  sellerTrust,
  size = 'md',
  align = 'left',
  limit }: SellerStandardsBadgesProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const earnedBadges = React.useMemo(
    () => deriveSellerBadges(sellerTrust),
    [sellerTrust],
  );

  if (earnedBadges.length === 0) return null;

  const badgesToShow = limit ? earnedBadges.slice(0, limit) : earnedBadges;

  return (
    <View style={[styles.container, align === 'center' && styles.containerCenter]}>
      {badgesToShow.map((type) => {
        const badge = SELLER_BADGES[type];
        if (!badge) return null;
        return <BadgeChip key={type} badge={badge} size={size} colors={colors} styles={styles} />;
      })}
    </View>
  );
}

export { deriveSellerBadges, SELLER_BADGES };
export type { SellerBadgeType, SellerBadgeInfo };

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Space.sm },
  containerCenter: {
    justifyContent: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  chipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.brand,
    letterSpacing: TypographyV2.meta.letterSpacing },
  chipTextSm: {
    fontSize: TypographyV2.meta.size } });
}
