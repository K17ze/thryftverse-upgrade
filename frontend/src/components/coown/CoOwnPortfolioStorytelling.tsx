/**
 * CoOwnPortfolioStorytelling — premium-of-last/NAV explanation card.
 *
 * The truth-telling line that stops users reading a market premium
 * as an appraisal gain. Explains the difference between market price
 * (last trade) and fundamental value (NAV), and what the premium
 * means.
 *
 * Source §3.4, §7.5, §11.7.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { formatRatePercent, percentNumberToRatio, ratePercentSpoken } from '../../utils/currency';

export interface CoOwnPortfolioStorytellingProps {
  /** Premium of last/NAV percentage (positive = market above NAV). */
  premiumPct: number | null;
  /** Last price label. */
  lastPriceLabel?: string;
  /** NAV per unit label. */
  navPerUnitLabel?: string;
  /** NAV valuation date. */
  navValuedAt?: string;
  /** Mark source label (e.g. "Last trade"). */
  markSourceLabel?: string;
  /** Mark age label (e.g. "3h ago"). */
  markAgeLabel?: string;
  /** Whether the mark is stale (>24h). */
  isStaleMark?: boolean;
  /** Compact variant — for inline use in position cards. */
  compact?: boolean;
}

export function CoOwnPortfolioStorytelling({
  premiumPct,
  lastPriceLabel,
  navPerUnitLabel,
  navValuedAt,
  markSourceLabel,
  markAgeLabel,
  isStaleMark,
  compact,
}: CoOwnPortfolioStorytellingProps) {
  const { colors } = useAppTheme();

  const hasPremium = premiumPct != null;
  const isPositivePremium = (premiumPct ?? 0) > 0;
  const isNegativePremium = (premiumPct ?? 0) < 0;

  // The premium is quoted as a percentage number by the API and by every other surface that draws this
  // comparison, so it is converted here rather than at three call sites. Two renderings follow from the
  // money module's rule about where a sign belongs: prose carries the direction in words, so the number
  // beside it carries only its size; the cell carries no words, so there the sign is in the digits and
  // in the colour. Both go through one formatter, which is also what makes the rate read as
  // "1,7 %" to a reader on Nederlands instead of the English text this card used to produce for everyone.
  const premiumMagnitude = hasPremium
    ? formatRatePercent(percentNumberToRatio(Math.abs(premiumPct!)), 1)
    : '';
  const premiumFigure = hasPremium
    ? formatRatePercent(percentNumberToRatio(premiumPct!), 1, { signed: true })
    : '';
  const premiumSpoken = hasPremium
    ? `${isPositivePremium ? 'trading above' : isNegativePremium ? 'trading below' : 'trading in line with'} the latest independent valuation, ${ratePercentSpoken(premiumFigure)}`
    : '';

  // Explanation text based on premium direction
  const explanation = !hasPremium
    ? 'Market price and fundamental value (NAV) are not yet available for comparison.'
    : isPositivePremium
      ? `The market is trading ${premiumMagnitude} above the latest independent valuation (NAV). This premium reflects market demand — it is not an appraisal gain. The NAV is the fundamental value; the last trade price is what the market is currently paying.`
      : isNegativePremium
        ? `The market is trading ${premiumMagnitude} below the latest independent valuation (NAV). This discount may reflect thin liquidity or near-term uncertainty — it is not a loss in fundamental value.`
        : `The market is trading in line with the latest independent valuation (NAV).`;

  return (
    <View style={[
      styles.container,
      { backgroundColor: colors.surface, borderColor: colors.border },
      compact && styles.containerCompact,
    ]}>
      {/* Header */}
      <View style={styles.headerRow}>
        <AppIcon name="information-circle-outline" size="xs" color="textMuted" accessible={false} />
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
          Market price vs fundamental value
        </Text>
      </View>

      {/* Comparison row */}
      {(lastPriceLabel || navPerUnitLabel) && (
        <View style={styles.comparisonRow}>
          {lastPriceLabel && (
            <View style={styles.comparisonItem}>
              {/* The column header is the mark's provenance, not a fixed
                  "Last trade" — a reference-priced mark under a "Last
                  trade" header lies about where the number came from. */}
              <Text style={[styles.comparisonLabel, { color: colors.textMuted }]} numberOfLines={1}>
                {markSourceLabel ?? 'Last trade'}
              </Text>
              <Text style={[styles.comparisonValue, { color: colors.textPrimary }]} numberOfLines={1}>
                {lastPriceLabel}
              </Text>
              {markAgeLabel && (
                <Text style={[styles.comparisonAge, { color: isStaleMark ? colors.warningText : colors.textMuted }]} numberOfLines={1}>
                  {markAgeLabel}
                </Text>
              )}
            </View>
          )}
          {navPerUnitLabel && (
            <View style={styles.comparisonItem}>
              <Text style={[styles.comparisonLabel, { color: colors.textMuted }]} numberOfLines={1}>
                NAV/unit
              </Text>
              <Text style={[styles.comparisonValue, { color: colors.textPrimary }]} numberOfLines={1}>
                {navPerUnitLabel}
              </Text>
              {navValuedAt && (
                <Text style={[styles.comparisonAge, { color: colors.textMuted }]} numberOfLines={1}>
                  valued {navValuedAt}
                </Text>
              )}
            </View>
          )}
        </View>
      )}

      {/* Premium badge */}
      {hasPremium && (
        <View style={[
          styles.premiumBadge,
          {
            backgroundColor: isPositivePremium
              ? colors.coownUpSubtle
              : isNegativePremium
                ? colors.coownDownSubtle
                : colors.surfaceAlt,
            borderColor: isPositivePremium
              ? colors.coownUpBorder
              : isNegativePremium
                ? colors.coownDownBorder
                : colors.border,
          },
        ]}>
          <Text style={[
            styles.premiumLabel,
            { color: colors.textMuted },
          ]}>
            Premium last/NAV
          </Text>
          <Text style={[
            styles.premiumValue,
            {
              color: isPositivePremium
                ? colors.coownUp
                : isNegativePremium
                  ? colors.coownDown
                  : colors.textSecondary,
            },
          ]} accessibilityLabel={premiumSpoken}>
            {premiumFigure}
          </Text>
          <Text style={[styles.premiumGlyph, {
            color: isPositivePremium ? colors.coownUp : isNegativePremium ? colors.coownDown : colors.textSecondary,
          }]} accessible={false} accessibilityElementsHidden>
            {isPositivePremium ? '▲' : isNegativePremium ? '▼' : '−'}
          </Text>
        </View>
      )}

      {/* Explanation */}
      <Text style={[styles.explanation, { color: colors.textSecondary }]}>
        {explanation}
      </Text>

      {/* Stale mark warning */}
      {isStaleMark && (
        <View style={[styles.staleWarning, { backgroundColor: colors.warningSubtle }]}>
          <AppIcon name="time-outline" size="micro" color="warningText" accessible={false} />
          <Text style={[styles.staleWarningText, { color: colors.warningText }]}>
            Mark is stale ({markAgeLabel}). The mark is more than 24h old — treat the price with caution.
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.sm,
  },
  containerCompact: {
    padding: Space.sm,
    gap: Space.xs,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  headerTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  comparisonRow: {
    flexDirection: 'row',
    gap: Space.md,
  },
  comparisonItem: {
    flex: 1,
    gap: Space.xxs,
  },
  comparisonLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  comparisonValue: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  comparisonAge: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  premiumBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs + 2,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  premiumLabel: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  premiumValue: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  premiumGlyph: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  explanation: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
  },
  staleWarning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs + 2,
    borderRadius: Radius.sm,
  },
  staleWarningText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});

export default CoOwnPortfolioStorytelling;
