import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { CoOwnPortfolioStorytelling } from '../coown';
import type { CoOwnPositionVM, CoOwnPortfolioSummary } from '../../services/coOwnPortfolio';
import { PortfolioPnlSection } from './PortfolioPnlSection';
import { PortfolioPerformersCard } from './PortfolioPerformersCard';
import { PortfolioAllocationCard } from './PortfolioAllocationCard';
import type {
  AllocationBar,
  ClassBar,
  FormatFromFiat,
  IssuerBand,
  PortfolioPerformers,
} from './portfolioViewModels';
import type { BoundCurrencyRenderer } from '../../utils/currency';
import { formatQuoteAge } from '../../utils/quoteAge';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { portfolioScreenStyles as styles } from './portfolioScreenStyles';

export interface PortfolioInsightsTabProps {
  summary: CoOwnPortfolioSummary;
  positions: CoOwnPositionVM[];
  totalCostBasisGbp: number;
  performers: PortfolioPerformers;
  allocationBars: AllocationBar[];
  classBars: ClassBar[];
  issuerBands: IssuerBand[];
  watchlistCount: number;
  formatFromFiat: FormatFromFiat;
  /** Money renderer bound to the currency the portfolio's figures are stored in,
   *  the same one the summary card uses, so money on both tabs is in one unit. */
  formatAmount: BoundCurrencyRenderer;
  allocationExpanded: boolean;
  onToggleAllocation: () => void;
  onPositionPress: (position: CoOwnPositionVM) => void;
  onOpenWatchlist: () => void;
}

/**
 * Insights tab — allocations, P&L decomposition, performers, realised
 * returns, storytelling and watchlist, moved here from the default view
 * to keep the Positions tab calm and focused.
 */
export function PortfolioInsightsTab({
  summary,
  positions,
  totalCostBasisGbp,
  performers,
  allocationBars,
  classBars,
  issuerBands,
  watchlistCount,
  formatFromFiat,
  formatAmount,
  allocationExpanded,
  onToggleAllocation,
  onPositionPress,
  onOpenWatchlist,
}: PortfolioInsightsTabProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');

  return (
    <>
      <PortfolioPnlSection
        summary={summary}
        positions={positions}
        totalCostBasisGbp={totalCostBasisGbp}
        formatAmount={formatAmount}
      />

      <PortfolioPerformersCard
        performers={performers}
        onPositionPress={onPositionPress}
      />

      <PortfolioAllocationCard
        positions={positions}
        totalValueGbp={summary.totalValueGbp}
        allocationBars={allocationBars}
        classBars={classBars}
        issuerBands={issuerBands}
        allocationExpanded={allocationExpanded}
        onToggleAllocation={onToggleAllocation}
      />

      {/* Realised returns — income surface from closed positions.
          Null means the backend reports no realised figure at all: hide
          the row exactly as a true zero is hidden, never draw £0.00. */}
      {summary.totalRealizedGbp != null && summary.totalRealizedGbp !== 0 && (
        <View style={[styles.realisedCard, { borderBottomColor: colors.border }]}>
          <View style={styles.realisedHeader}>
            <Text style={[styles.realisedLabel, { color: colors.textMuted }]}>Realised returns</Text>
            <Text style={[styles.realisedAmount, { color: summary.totalRealizedGbp >= 0 ? colors.successText : colors.dangerText }]}>
              {formatAmount(summary.totalRealizedGbp)}
            </Text>
          </View>
        </View>
      )}

      {/* Phase 6: Portfolio storytelling — premium of last/NAV explanation.
          The mark label must come from the VM's mark provenance: a
          reference-priced position labelled "Last trade" lies about where
          the price came from. */}
      {performers.best && performers.best.avgEntryPriceGbp > 0 && (() => {
        const bestMark = performers.best!.mark;
        const bestPosition = performers.best!;
        const markSourceLabel = bestMark?.source === 'last' ? t('detail.price.lastTrade') : t('detail.price.reference');
        const markAgeLabel = bestMark?.ageSeconds != null
          ? formatQuoteAge(bestMark.ageSeconds, t)
          : bestMark ? t('money.position.markAgeUnknown') : undefined;
        // The storytelling price is a mark: when no mark exists the label
        // degrades to '—' rather than dividing a null marked value.
        const lastPrice = bestMark?.price
          ?? (bestPosition.markedValueGbp != null && bestPosition.unitsOwned > 0
            ? bestPosition.markedValueGbp / bestPosition.unitsOwned
            : null);
        return (
          <CoOwnPortfolioStorytelling
            premiumPct={null}
            lastPriceLabel={lastPrice != null ? formatFromFiat(lastPrice, 'GBP') : '—'}
            markSourceLabel={markSourceLabel}
            markAgeLabel={markAgeLabel}
            isStaleMark={bestMark?.isStale}
          />
        );
      })()}

      {/* Watchlist summary */}
      {watchlistCount > 0 && (
        <AnimatedPressable
          style={[styles.watchlistRow, { borderBottomColor: colors.border }]}
          onPress={onOpenWatchlist}
          accessibilityRole="button"
          accessibilityLabel={t('portfolio.watchlistA11y', { count: watchlistCount })}
          scaleValue={0.98}
          hapticFeedback="light"
        >
          <View style={styles.watchlistBody}>
            <Text style={[styles.watchlistTitle, { color: colors.textPrimary }]}>{t('portfolio.watchlistTitle')}</Text>
            <Text style={[styles.watchlistSub, { color: colors.textSecondary }]} numberOfLines={1}>
              {t('portfolio.watchlistCount', { count: watchlistCount })}
            </Text>
          </View>
          <AppIcon concept="forward" size="sm" color="textMuted" accessible={false} />
        </AnimatedPressable>
      )}

      {/* Ownership rights — what Co-Own entitles */}
      <View style={[styles.rightsCard, { borderBottomColor: colors.border }]}>
        <View style={styles.rightsHeader}>
          <AppIcon concept="document" size="xs" color="textSecondary" accessible={false} />
          <Text style={[styles.rightsTitle, { color: colors.textPrimary }]}>{t('portfolio.rightsTitle')}</Text>
        </View>
        <Text style={[styles.rightsText, { color: colors.textSecondary }]}>{t('portfolio.rightsBody')}</Text>
      </View>
    </>
  );
}
