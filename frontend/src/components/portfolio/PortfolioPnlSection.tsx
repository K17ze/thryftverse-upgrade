import React from 'react';
import { Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { CoOwnPortfolioPerformanceChart } from '../coown';
import type { CoOwnPositionVM, CoOwnPortfolioSummary } from '../../services/coOwnPortfolio';
import { portfolioScreenStyles as styles } from './portfolioScreenStyles';
import type { BoundCurrencyRenderer } from '../../utils/currency';

export interface PortfolioPnlSectionProps {
  summary: CoOwnPortfolioSummary;
  positions: CoOwnPositionVM[];
  totalCostBasisGbp: number;
  /** Money renderer bound to the currency these figures are stored in. A return
   *  is a money amount, not a rate: it has to be drawn in a named currency, in
   *  the same unit the summary above it and the position rows beside it use. */
  formatAmount: BoundCurrencyRenderer;
}

/**
 * P&L breakdown — flat hairline rows, not a 4-tile grid. Per anti-AI
 * design: remove the generic dashboard silhouette. Each metric is a flat
 * row with a hairline divider, followed by the cost-vs-value comparison.
 *
 * Cost basis, total return, unrealised and realised figures all come from the
 * positions endpoint in one currency, and the percentages here are computed from
 * those same figures. Only the presentation of the money changes per reader —
 * the arithmetic never does — so the renderer is injected rather than chosen
 * here.
 */
export function PortfolioPnlSection({
  summary,
  positions,
  totalCostBasisGbp,
  formatAmount,
}: PortfolioPnlSectionProps) {
  const { colors } = useAppTheme();
  const totalDistributionsGbp = summary.totalDistributionsGbp ?? 0;
  const totalReturnGbp = summary.totalUnrealizedGbp + summary.totalRealizedGbp;

  return (
    <>
      <View style={styles.pnlRows}>
        <View style={[styles.pnlRow, { borderBottomColor: colors.border }]}>
          <Text style={[styles.pnlLabel, { color: colors.textSecondary }]} numberOfLines={1}>Cost basis</Text>
          <Text style={[styles.pnlValue, { color: colors.textPrimary }]}>
            {formatAmount(totalCostBasisGbp)}
          </Text>
        </View>
        <View style={[styles.pnlRow, { borderBottomColor: colors.border }]}>
          <Text style={[styles.pnlLabel, { color: colors.textSecondary }]} numberOfLines={1}>Total return</Text>
          <Text style={[styles.pnlValue, { color: totalReturnGbp >= 0 ? colors.successText : colors.dangerText }]}>
            {formatAmount(totalReturnGbp)}
          </Text>
        </View>
        <View style={[styles.pnlRow, { borderBottomColor: colors.border }]}>
          <Text style={[styles.pnlLabel, { color: colors.textSecondary }]} numberOfLines={1}>Unrealised</Text>
          <Text style={[styles.pnlValue, { color: summary.totalUnrealizedGbp >= 0 ? colors.successText : colors.dangerText }]}>
            {formatAmount(summary.totalUnrealizedGbp)}
          </Text>
        </View>
        <View style={[styles.pnlRow, { borderBottomColor: colors.border }]}>
          <Text style={[styles.pnlLabel, { color: colors.textSecondary }]} numberOfLines={1}>Realised</Text>
          <Text style={[styles.pnlValue, { color: summary.totalRealizedGbp >= 0 ? colors.successText : colors.dangerText }]}>
            {formatAmount(summary.totalRealizedGbp)}
          </Text>
        </View>
        {totalDistributionsGbp > 0 && (
          <View style={[styles.pnlRow, { borderBottomColor: colors.border }]}>
            <Text style={[styles.pnlLabel, { color: colors.textSecondary }]} numberOfLines={1}>Distributions</Text>
            <Text style={[styles.pnlValue, { color: totalDistributionsGbp >= 0 ? colors.successText : colors.dangerText }]}>
              {formatAmount(totalDistributionsGbp)}
            </Text>
          </View>
        )}
      </View>

      {/* Cost vs value comparison — flat canvas, no card chrome.
          Shows total cost basis against current marked value with
          unrealised and realised P&L. No fabricated historical line. */}
      {positions.length > 0 && (
        <CoOwnPortfolioPerformanceChart
          positions={positions}
          totalValueGbp={summary.totalValueGbp}
          totalCostBasisGbp={totalCostBasisGbp}
          totalRealizedGbp={summary.totalRealizedGbp}
          formatAmount={formatAmount}
        />
      )}
    </>
  );
}
