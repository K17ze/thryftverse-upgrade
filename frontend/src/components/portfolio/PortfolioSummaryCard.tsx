import React from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import type { CoOwnPortfolioSummary } from '../../services/coOwnPortfolio';
import { portfolioScreenStyles as styles } from './portfolioScreenStyles';
import { formatRatePercent, type BoundCurrencyRenderer } from '../../utils/currency';

export interface PortfolioSummaryCardProps {
  summary: CoOwnPortfolioSummary;
  /**
   * Money renderer bound to the currency these totals are stored in. The card
   * is not allowed to format a total itself: the position rows below it already
   * render through the reader's currency path, and a screen that draws one
   * number in the stored currency and another in the reader's cannot be read.
   */
  formatAmount: BoundCurrencyRenderer;
  /** Names the currency the amounts are held in when that is not the unit being
   *  drawn; null when the reader is already looking at the stored currency. */
  currencyNote: string | null;
}

/**
 * Portfolio summary — ownership surface, not a finance dashboard. The one
 * dominant panel above the fold: total value, today's change with
 * timestamp, and a qualifier when the currency or the marks need one.
 *
 * These totals are GBP: the positions endpoint sums `total_value_gbp_minor` and
 * every `*Gbp` field in the view model comes from it. This card used to print
 * that number under a 1ZE label — 1ZE is USD-anchored at par, so the label
 * claimed a unit the data does not hold — while the rows beneath it converted
 * the same figures into the reader's currency. Both cannot be true. The card
 * now draws through the same money path the rows use, and whenever the reader
 * is looking at a converted amount it says what the values are held in, above
 * the numbers it qualifies.
 */
export function PortfolioSummaryCard({
  summary,
  formatAmount,
  currencyNote,
}: PortfolioSummaryCardProps) {
  const { colors } = useAppTheme();

  // Phase 3: derived summary values with defaults (fields are optional from the service)
  const todayChangeGbp = summary.todayChangeGbp;
  const todayChangePct = summary.todayChangePct;
  const hasTodayChange = todayChangeGbp != null && Number.isFinite(todayChangeGbp);
  const changeColor = todayChangeGbp == null || todayChangeGbp === 0
    ? colors.textSecondary : todayChangeGbp > 0 ? colors.coownUp : colors.coownDown;
  const staleMarkCount = summary.staleMarkCount ?? 0;

  // Positions with no mark are excluded from the total — the card must say
  // so, and when nothing is priced the hero reads '—' rather than a £0.00
  // that claims the portfolio is worthless.
  const unpricedCount = summary.unpricedCount ?? 0;
  const allUnpriced = summary.positionCount > 0 && unpricedCount >= summary.positionCount;
  const totalValueText = allUnpriced ? '—' : formatAmount(summary.totalValueGbp);
  const todayChangeText = hasTodayChange ? formatAmount(todayChangeGbp) : '';

  return (
    <View style={[styles.summaryCard, { backgroundColor: colors.background, borderColor: colors.border }]}>
      <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Portfolio value</Text>
      <Text style={[styles.summaryValue, { color: colors.textPrimary }]}>
        {totalValueText}
      </Text>

      {/* The qualifier travels with the totals it describes, on every tab. */}
      {currencyNote ? (
        <Text style={[styles.currencyNote, { color: colors.textSecondary }]}>
          {currencyNote}
        </Text>
      ) : null}

      {hasTodayChange ? (
        <View style={[styles.todayChangeRow, { flexWrap: 'wrap' }]}>
          <Text style={[styles.todayChangeValue, { color: changeColor }]}>
            {todayChangeText}
          </Text>
          {todayChangePct != null && Number.isFinite(todayChangePct) && (
            <Text style={[styles.todayChangePct, { color: changeColor }]}>
              {/* The service reports this as a percentage number, so the conversion
                  to a ratio is written out rather than implied. Signed: this figure
                  has no arrow or glyph beside it, only a signed amount. */}
              ({formatRatePercent(todayChangePct / 100, 2, { signed: true })})
            </Text>
          )}
          <Text style={[styles.todayChangeTime, { color: colors.textSecondary }]}>Today</Text>
          {summary.todayChangeTimestamp && <Text style={[styles.todayChangeTime, { color: colors.textMuted }]}>
            As of {summary.todayChangeTimestamp}
          </Text>}
        </View>
      ) : null}

      {/* Data-quality notes — unpriced exclusions and stale marks. Same
          muted-text convention as the stale-mark line below. */}
      {unpricedCount > 0 && (
        <Text style={[styles.dataQualityText, { color: colors.textSecondary }]}>
          {unpricedCount} {unpricedCount === 1 ? 'position is' : 'positions are'} unpriced — excluded from totals
        </Text>
      )}
      {staleMarkCount > 0 && (
        <Text style={[styles.dataQualityText, { color: colors.textSecondary }]}>
          {staleMarkCount} {staleMarkCount === 1 ? 'position has' : 'positions have'} stale marks ({'>'}24h)
        </Text>
      )}
    </View>
  );
}
