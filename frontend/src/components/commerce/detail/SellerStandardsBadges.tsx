import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { Control, Space, HitSlop } from '../../../theme/designTokens';
import { AppIcon } from '../../common/AppIcon';
import { TypographyV2 } from '../../../theme/typography.v2';
import { BottomSheet } from '../../BottomSheet';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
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
  /** Catalog label — the badge type's owned copy, not a hardcoded string. */
  label: string;
  onPress: () => void;
}

function BadgeChip({ badge, size = 'md', colors, styles, label, onPress }: BadgeChipProps) {
  const isSm = size === 'sm';
  return (
    <Pressable
      style={styles.chip}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      // A glyph+text chip names no box of its own — the compact derivation is
      // the recorded floor guarantee (the chip's meta text is taller than the
      // assumed glyph, so the target only grew). Round 64: the hand-typed 8
      // was the slop the hit-area contract ratchets down.
      hitSlop={HitSlop.around(Control.iconCompact)}
    >
      <AppIcon
        name={badge.icon}
        variant="filled"
        size={isSm ? 11 : 13}
        color="brand"
        decorative
      />
      <Text style={[styles.chipText, isSm && styles.chipTextSm]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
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
  const { t } = useAppTranslation('listing');
  const { t: tCommon } = useAppTranslation('common');
  const earnedBadges = React.useMemo(
    () => deriveSellerBadges(sellerTrust),
    [sellerTrust],
  );

  // Tap-to-explain: a badge is a backend programme claim, and the claim's
  // meaning (the criterion it stands for, plus the seller's live dispatch
  // fact when the row exists) belongs one tap away — the same disclosure
  // Depop's shipping-badge modal carries. Fail-closed stays fail-closed:
  // no badge row, no chip, no sheet.
  const [explainType, setExplainType] = React.useState<SellerBadgeType | null>(null);
  const explainBadge = explainType ? SELLER_BADGES[explainType] : null;
  const explainLabel = explainType ? t(`detail.sellerBadges.${explainType}`) : '';
  const explainDescription = explainType
    ? t(`detail.sellerBadges.${explainType}Description`)
    : '';

  if (earnedBadges.length === 0) return null;

  const badgesToShow = limit ? earnedBadges.slice(0, limit) : earnedBadges;

  return (
    <View style={[styles.container, align === 'center' && styles.containerCenter]}>
      {badgesToShow.map((type) => {
        const badge = SELLER_BADGES[type];
        if (!badge) return null;
        return (
          <BadgeChip
            key={type}
            badge={badge}
            size={size}
            colors={colors}
            styles={styles}
            label={t(`detail.sellerBadges.${type}`)}
            onPress={() => setExplainType(type)}
          />
        );
      })}
      <BottomSheet
        visible={explainBadge != null}
        onDismiss={() => setExplainType(null)}
        snapPoint={0.3}
      >
        <View style={styles.explainBody}>
          <Text style={[styles.explainTitle, { color: colors.textPrimary }]}>
            {explainLabel}
          </Text>
          <Text style={[styles.explainText, { color: colors.textSecondary }]}>
            {explainDescription}
          </Text>
          {sellerTrust?.dispatchTimeLabel ? (
            <Text style={[styles.explainFact, { color: colors.textPrimary }]}>
              {sellerTrust.dispatchTimeLabel}
            </Text>
          ) : null}
          <Pressable
            style={styles.explainClose}
            onPress={() => setExplainType(null)}
            accessibilityRole="button"
            accessibilityLabel={tCommon('buttons.close')}
          >
            <Text style={[styles.explainCloseText, { color: colors.textPrimary }]}>
              {tCommon('buttons.close')}
            </Text>
          </Pressable>
        </View>
      </BottomSheet>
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
    fontSize: TypographyV2.meta.size },
  explainBody: {
    paddingHorizontal: Space.lg,
    paddingBottom: Space.lg,
    gap: Space.sm },
  explainTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  explainText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  /* The seller's live dispatch fact — the row that evidences the badge,
     rendered in primary ink because it is data, not decoration. */
  explainFact: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  explainClose: {
    marginTop: Space.xs,
    minHeight: Control.hit,
    justifyContent: 'center' },
  explainCloseText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily } });
}
