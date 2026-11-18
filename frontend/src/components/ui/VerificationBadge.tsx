import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Stroke } from '../../theme/designTokens';
import { AppIcon } from '../common/AppIcon';
import { TypographyV2 } from '../../theme/typography.v2';
import { VERIFICATION_TIERS, VerificationTier } from '../../platform/product/listingDetailContract';
import { IconSize } from '../../theme/iconTokens';

/**
 * Tiered verification badge — shows the seller's verification level.
 *
 * Tiers (ascending):
 *   email  → "Verified" (green checkmark)
 *   id     → "ID Verified" (brand card icon)
 *   seller → "Trusted Seller" (green checkmark)
 *
 * When `compact` is true, renders a single icon + label chip.
 * When `compact` is false, renders a pill with icon + label.
 */
export interface VerificationBadgeProps {
  tier: VerificationTier;
  compact?: boolean;
}

function resolveColor(colorKey: string, colors: ThemeColors): string {
  if (colorKey === 'success') return colors.successText;
  if (colorKey === 'brand') return colors.brand;
  if (colorKey === 'danger') return colors.dangerText;
  return colors.textSecondary;
}

/** Pill surface pair for the same color key — the semantic subtle/border
 *  tokens that replaced the `${color}15` / `${color}30` hex-alpha. */
function resolveSurface(colorKey: string, colors: ThemeColors): { backgroundColor: string; borderColor: string } {
  if (colorKey === 'success') return { backgroundColor: colors.successSubtle, borderColor: colors.successBorder };
  if (colorKey === 'brand') return { backgroundColor: colors.brandSubtle, borderColor: colors.brandBorder };
  if (colorKey === 'danger') return { backgroundColor: colors.dangerSubtle, borderColor: colors.dangerBorder };
  return { backgroundColor: colors.surfaceAlt, borderColor: colors.border };
}

export function VerificationBadge({ tier, compact = false }: VerificationBadgeProps) {
  const { colors } = useAppTheme();
  const info = VERIFICATION_TIERS[tier];
  if (!info) return null;
  const color = resolveColor(info.color, colors);

  if (compact) {
    return (
      <View style={styles.compact}>
        <AppIcon name={info.icon} size="micro" color={color} decorative />
        <Text style={[styles.compactText, { color }]} numberOfLines={1}>
          {info.label}
        </Text>
      </View>
    );
  }

  const surface = resolveSurface(info.color, colors);

  return (
    <View style={[styles.pill, surface]}>
      <AppIcon name={info.icon} size={IconSize.xs} color={color} decorative />
      <Text style={[styles.pillText, { color }]} numberOfLines={1}>
        {info.label}
      </Text>
    </View>
  );
}

/**
 * Resolve the highest verification tier from a seller trust summary.
 * Falls back to `verified` boolean for backward compatibility — the legacy
 * `verified` flag on SellerTrustSummary represents seller verification (from
 * the /sellers/:id endpoint), NOT email verification, so it maps to the
 * 'seller' tier. Email verification must never be used as a trust badge.
 */
export function resolveVerificationTier(
  verified?: boolean,
  verificationTier?: VerificationTier,
): VerificationTier | null {
  if (verificationTier) return verificationTier;
  if (verified) return 'seller';
  return null;
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    // mediaThumbnail (8) — the chip/badge radius role.
    borderRadius: Radius.md,
    borderWidth: Stroke.standard },
  pillText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  compact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  compactText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing } });
