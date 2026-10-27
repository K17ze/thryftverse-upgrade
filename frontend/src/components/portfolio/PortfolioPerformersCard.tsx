import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { formatRatePercent, ratePercentSpoken } from '../../utils/currency';
import type { CoOwnPositionVM } from '../../services/coOwnPortfolio';
import type { PortfolioPerformers } from './portfolioViewModels';
import { portfolioScreenStyles as styles } from './portfolioScreenStyles';

export interface PortfolioPerformersCardProps {
  performers: PortfolioPerformers;
  onPositionPress: (position: CoOwnPositionVM) => void;
}

/**
 * Position insight — calm, factual summary replacing gamification. Shows
 * the best and worst positions by unrealized P&L without "TOP PERFORMER"
 * / "LAGGING" labels that gamify holding.
 */
/** Direction (glyph + colour) derives from the SIGNED return, never from
 *  rank: the "highest return" row can still be a loss and must render red
 *  down — never a green up arrow on a negative position (F09). */
function directionFor(ratio: number, colors: { coownUp: string; coownDown: string; textMuted: string }) {
  if (ratio > 0) return { icon: 'arrow-up-outline' as const, color: colors.coownUp };
  if (ratio < 0) return { icon: 'arrow-down-outline' as const, color: colors.coownDown };
  return { icon: 'remove-outline' as const, color: colors.textMuted };
}

/**
 * The return as a ratio — 0.124, the unit `formatRatePercent` takes — so the
 * percentage marker, the decimal separator and any space a language puts before
 * the sign come from the reader's locale instead of `toFixed` and a hardcoded
 * '%'. A position with no entry price and no units has no measurable return:
 * that is unknown, not "Infinity" printed on a row.
 */
function returnRatio(position: CoOwnPositionVM): number | null {
  const basis = position.avgEntryPriceGbp * position.unitsOwned;
  if (!(basis > 0)) return null;
  // Null unrealised P&L means the position is unpriced — the return is
  // unknown, not zero; the row renders '—' via describeRate.
  if (position.unrealizedPnlGbp == null) return null;
  const ratio = position.unrealizedPnlGbp / basis;
  return Number.isFinite(ratio) ? ratio : null;
}

/**
 * One rate, formatted once. The same string is drawn on the row and spoken in
 * its accessibility label, so the number a reader hears is the number on the
 * screen — this row used to draw two decimals with a " pct" suffix while its
 * label said one decimal and the word "percent".
 *
 * The digits carry the magnitude only: the arrow at the start of the row and
 * its colour already state the direction, and the spoken label states it in
 * words. That is the shape Coinbase's rate formatter takes — the platform
 * percent instance formats `Math.abs(value)` and the direction is a ▲ / ▼
 * prefix outside the number.
 */
function describeRate(position: CoOwnPositionVM, colors: { coownUp: string; coownDown: string; textMuted: string }) {
  const ratio = returnRatio(position);
  if (ratio === null) {
    return { icon: 'remove-outline' as const, color: colors.textMuted, rateText: '—', spokenRate: 'return unknown' };
  }
  const rateText = formatRatePercent(ratio, 1);
  const direction = ratio > 0 ? 'up' : ratio < 0 ? 'down' : 'unchanged at ';
  return {
    ...directionFor(ratio, colors),
    rateText,
    spokenRate: `${direction}${ratePercentSpoken(rateText)}`,
  };
}

export function PortfolioPerformersCard({ performers, onPositionPress }: PortfolioPerformersCardProps) {
  const { colors } = useAppTheme();

  if (!performers.best && !performers.worst) return null;

  return (
    <View style={[styles.insightCard, { borderBottomColor: colors.border }]}>
      {performers.best && performers.best.avgEntryPriceGbp > 0 && (() => {
        const rate = describeRate(performers.best!, colors);
        return (
          <AnimatedPressable
            style={styles.insightRow}
            onPress={() => onPositionPress(performers.best!)}
            accessibilityRole="button"
            accessibilityLabel={`Highest return: ${performers.best!.title}, ${rate.spokenRate}`}
          >
            <AppIcon name={rate.icon} size="xs" color={rate.color} decorative />
            <Text style={[styles.insightLabel, { color: colors.textMuted }]} numberOfLines={1}>
              Highest return
            </Text>
            <Text style={[styles.insightTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {performers.best!.title}
            </Text>
            <Text style={[styles.rateValue, { color: rate.color }]}>{rate.rateText}</Text>
          </AnimatedPressable>
        );
      })()}
      {performers.worst && performers.worst.avgEntryPriceGbp > 0 && performers.worst.assetId !== performers.best?.assetId && (() => {
        const rate = describeRate(performers.worst!, colors);
        return (
          <AnimatedPressable
            style={[styles.insightRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
            onPress={() => onPositionPress(performers.worst!)}
            accessibilityRole="button"
            accessibilityLabel={`Lowest return: ${performers.worst!.title}, ${rate.spokenRate}`}
          >
            <AppIcon name={rate.icon} size="xs" color={rate.color} decorative />
            <Text style={[styles.insightLabel, { color: colors.textMuted }]} numberOfLines={1}>
              Lowest return
            </Text>
            <Text style={[styles.insightTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {performers.worst!.title}
            </Text>
            <Text style={[styles.rateValue, { color: rate.color }]}>{rate.rateText}</Text>
          </AnimatedPressable>
        );
      })()}
    </View>
  );
}
