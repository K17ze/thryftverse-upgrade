/**
 * ActivityBadge — Real-time social proof & scarcity indicators.
 * Contextual urgency signals for activity badges.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { Space, Radius, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export type ActivityBadgeVariant =
  | 'viewers'
  | 'closeted'
  | 'recentSale'
  | 'trending'
  | 'offersPending'
  | 'priceDropped'
  | 'rareItem'
  | 'fastSelling';

interface ActivityBadgeProps {
  variant: ActivityBadgeVariant;
  count?: number;
  label?: string;
  subtitle?: string;
  style?: object;
}

function buildVariantConfig(colors: ThemeColors): Record<ActivityBadgeVariant, {
  icon: string;
  iconColor: string;
  glowColor: string;
  defaultLabel: string;
  accent: boolean;
}> {
  return {
    viewers: {
      icon: 'eye-outline',
      iconColor: colors.textSecondary,
      glowColor: colors.brand,
      defaultLabel: 'people viewing',
      accent: false },
    closeted: {
      icon: 'bookmark-outline',
      iconColor: colors.brand,
      glowColor: colors.brand,
      defaultLabel: 'in closets',
      accent: true },
    recentSale: {
      icon: 'checkmark-circle-outline',
      iconColor: colors.successText,
      glowColor: colors.successText,
      defaultLabel: 'sold recently',
      accent: false },
    trending: {
      icon: 'flame-outline',
      iconColor: colors.warningText,
      glowColor: colors.warningText,
      defaultLabel: 'trending',
      accent: true },
    offersPending: {
      icon: 'chatbubble-outline',
      iconColor: colors.brand,
      glowColor: colors.brand,
      defaultLabel: 'offers pending',
      accent: true },
    priceDropped: {
      icon: 'trending-down-outline',
      iconColor: colors.successText,
      glowColor: colors.successText,
      defaultLabel: 'price dropped',
      accent: false },
    rareItem: {
      icon: 'diamond-outline',
      iconColor: colors.brand,
      glowColor: colors.brand,
      defaultLabel: 'rare find',
      accent: true },
    fastSelling: {
      icon: 'timer-outline',
      iconColor: colors.warningText,
      glowColor: colors.warningText,
      defaultLabel: 'selling fast',
      accent: true } };
}

function PulsingDot({ color }: { color: string }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <View
      style={[
        styles.pulseDot,
        { backgroundColor: color },
      ]}
    />
  );
}

export function ActivityBadge({
  variant,
  count,
  label,
  subtitle,
  style }: ActivityBadgeProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const variantConfig = React.useMemo(() => buildVariantConfig(colors), [colors]);
  const config = variantConfig[variant];
  const displayLabel = label ?? config.defaultLabel;
  const showCount = count !== undefined && count > 0;

  return (
    <View style={style}>
      <View
        style={[
          styles.badge,
          config.accent && styles.badgeAccent,
          styles.badgeContent,
        ]}
      >
        <View style={styles.row}>
          {config.accent && (
            <PulsingDot color={config.glowColor} />
          )}
          <AppIcon
            name={config.icon}
            size="xs"
            color={config.iconColor}
            style={styles.icon}
            decorative
          />
          <Text style={styles.text}>
            {showCount && (
              <Text style={[styles.count, { color: config.iconColor }]}>
                {count}{' '}
              </Text>
            )}
            {displayLabel}
          </Text>
        </View>
        {subtitle && (
          <Text style={styles.subtitle}>{subtitle}</Text>
        )}
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: Radius.lg },
  badgeAccent: {
    borderColor: colors.brand },
  badgeContent: {
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xsSm,
    flexDirection: 'row',
    alignItems: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center' },
  pulseDot: {
    // A presence dot: the references' 6dp indicator (`comp_indicator_default_
    // container_size` → `Space.xsSm`), fully round — `Radius.full`, not a
    // squircle corner on a 6pt box.
    width: Space.xsSm,
    height: Space.xsSm,
    borderRadius: Radius.full,
    marginRight: Space.xsSm },
  icon: {
    marginRight: Space.xs },
  text: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.weight === '500' ? Typography.family.medium : Typography.family.regular,
    color: colors.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing },
  count: {
    fontFamily: Typography.family.semibold },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginTop: Space.xxs,
    marginLeft: Space.lg,
    lineHeight: TypographyV2.meta.lineHeight },
  rowContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.xsSm } });

/**
 * ActivityBadgeRow — Horizontal stack of multiple badges for ItemDetail
 */
interface ActivityBadgeRowProps {
  badges: Array<{
    variant: ActivityBadgeVariant;
    count?: number;
    label?: string;
    subtitle?: string;
  }>;
  style?: object;
}

export function ActivityBadgeRow({ badges, style }: ActivityBadgeRowProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.rowContainer, style]}>
      {badges.map((badge, index) => (
        <ActivityBadge
          key={`${badge.variant}-${index}`}
          variant={badge.variant}
          count={badge.count}
          label={badge.label}
          subtitle={badge.subtitle}
        />
      ))}
    </View>
  );
}
