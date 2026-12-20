import React from 'react';
import { View, useWindowDimensions } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { useAppTheme } from '../theme/ThemeContext';
import { useStore } from '../store/useStore';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { Space } from '../theme/designTokens';
import { FlagshipScreen } from '../components/flagship';
import { CoOwnPositionActionSheet, CoOwnOfflineBanner } from '../components/coown';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import type { CoOwnPositionVM } from '../services/coOwnPortfolio';
import { useConnectivity } from '../hooks/useConnectivity';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import {
  usePortfolioData,
  usePortfolioDerived,
  usePortfolioActions,
  usePortfolioHistory,
  type PortfolioTab,
} from '../hooks/portfolio';
import { derivePortfolioSparklineValues, derivePortfolioTodayChange } from '../services/coOwnPortfolioHistory';
import { readerLocale } from '../utils/readerLocale';
import { portfolioScreenStyles as styles } from '../components/portfolio/portfolioScreenStyles';
import { PortfolioHeader } from '../components/portfolio/PortfolioHeader';
import {
  PortfolioLoadingScreen,
  PortfolioErrorScreen,
  PortfolioPartialErrorScreen,
  PortfolioEmptyScreen,
} from '../components/portfolio/PortfolioStates';
import { PortfolioPartialBanner } from '../components/portfolio/PortfolioPartialBanner';
import { PortfolioSummaryCard } from '../components/portfolio/PortfolioSummaryCard';
import { PortfolioTabBar } from '../components/portfolio/PortfolioTabBar';
import { PortfolioInsightsTab } from '../components/portfolio/PortfolioInsightsTab';
import { PortfolioPositionsHeader } from '../components/portfolio/PortfolioPositionsHeader';
import { PortfolioPositionRow } from '../components/portfolio/PortfolioPositionRow';
import { formatPositionStatus, PORTFOLIO_RECORD_CURRENCY } from '../components/portfolio/portfolioViewModels';
import { storedCurrencyNote } from '../utils/currency';

export default function PortfolioScreen() {
  useScreenCaptureProtection();
  const { colors } = useAppTheme();
  const coOwnWatchlist = useStore((state) => state.coOwnWatchlist);
  const { formatFromFiat, displayMode, currencyCode } = useFormattedPrice();
  const { width: screenWidth } = useWindowDimensions();
  const { isOffline } = useConnectivity();

  const {
    positions,
    summary,
    isLoading,
    isError,
    refreshError,
    refreshing,
    isPartial,
    loadPortfolio,
    handleRefresh,
  } = usePortfolioData();

  // The daily valuation series — an augmentation of this screen, never a
  // dependency: a failed read degrades the insights chart's section only.
  const {
    history: portfolioHistory,
    isLoading: historyLoading,
    isError: historyError,
  } = usePortfolioHistory();

  /* Today's change is derived from the last two REAL daily snapshots — the
   * only honest source. The summary's todayChange* fields stay absent
   * until the valuation history holds a prior day (derivePortfolioTodayChange
   * gates on: latest point dated today, both points marked, consecutive
   * days) — never the current mark, never an intra-day delta the backend
   * does not persist. */
  const todayChange = React.useMemo(
    () => derivePortfolioTodayChange(portfolioHistory?.points ?? []),
    [portfolioHistory],
  );
  /* The trailing trend for the summary's sparkline — the same real snapshot
   * series, windowed and null-gapped by the derivation (never interpolated,
   * never a per-position fake: the snapshot table is portfolio-level). Null
   * when the data cannot honestly draw a trend; the card renders nothing. */
  const sparklineValues = React.useMemo(
    () => derivePortfolioSparklineValues(portfolioHistory?.points ?? []),
    [portfolioHistory],
  );
  const summaryForCard = React.useMemo(() => {
    if (!todayChange) return summary;
    return {
      ...summary,
      todayChangeGbp: todayChange.todayChangeGbp,
      todayChangePct: todayChange.todayChangePct,
      todayChangeTimestamp: new Date(`${todayChange.asOfDate}T00:00:00Z`).toLocaleDateString(
        readerLocale(),
        { day: 'numeric', month: 'short', year: 'numeric' },
      ),
    };
  }, [summary, todayChange]);

  const {
    totalCostBasisGbp,
    allocationBars,
    issuerBands,
    classBars,
    performers,
  } = usePortfolioDerived(positions, summary);

  const {
    handleBack,
    handleOpenActivity,
    handleBrowseItems,
    handleViewDistributions,
    handleOpenMarketOverview,
    handleOpenWatchlist,
    handlePositionPress,
    handleBuyMore,
    handleSell,
    actionSheetAsset,
    closeActionSheet,
    actionSheetActions,
  } = usePortfolioActions(positions);

  const [activePortfolioTab, setActivePortfolioTab] = React.useState<PortfolioTab>('positions');
  const [allocationExpanded, setAllocationExpanded] = React.useState(false);

  /* One money renderer for the whole screen. The portfolio's figures are held in
   * PORTFOLIO_RECORD_CURRENCY, and the summary card, the P&L rows and the
   * position rows all describe the same money: if any one of them formatted it a
   * different way, the screen would show a total a reader could not reconcile
   * with the rows under it. The note is the same fact stated once, above the
   * numbers, and only for a reader who is looking at converted amounts. */
  const formatAmount = React.useCallback(
    (amountGbpMajor: number) => formatFromFiat(amountGbpMajor, PORTFOLIO_RECORD_CURRENCY),
    [formatFromFiat],
  );
  const currencyNote = storedCurrencyNote(PORTFOLIO_RECORD_CURRENCY, displayMode, currencyCode);

  const renderPosition = ({ item, index }: { item: CoOwnPositionVM; index: number }) => (
    <PortfolioPositionRow
      item={item}
      index={index}
      formatFromFiat={formatFromFiat}
      onPress={handlePositionPress}
      onBuyMore={handleBuyMore}
      onSell={handleSell}
    />
  );

  // ── Loading state ──
  if (isLoading && positions.length === 0) {
    return (
      <PortfolioLoadingScreen
        onBack={handleBack}
        onOpenActivity={handleOpenActivity}
      />
    );
  }

  // ── Error state ──
  if (isError && positions.length === 0) {
    return (
      <PortfolioErrorScreen
        onBack={handleBack}
        onOpenActivity={handleOpenActivity}
        onRetry={() => loadPortfolio()}
      />
    );
  }

  // ── Partial-failure state ──
  // Holdings were fetched but every asset-detail fetch failed. The user
  // owns something, but we can't value or display it. This is materially
  // different from owning nothing — show a retry, not an empty state.
  if (isPartial && positions.length === 0) {
    return (
      <PortfolioPartialErrorScreen
        onBack={handleBack}
        onOpenActivity={handleOpenActivity}
        onRetry={() => loadPortfolio()}
      />
    );
  }

  // ── Empty state ──
  if (positions.length === 0) {
    return (
      <PortfolioEmptyScreen
        onBack={handleBack}
        onOpenActivity={handleOpenActivity}
        onBrowse={handleBrowseItems}
      />
    );
  }

  return (
    <FlagshipScreen
      testID="portfolio-screen"
      header={<PortfolioHeader onBack={handleBack} onOpenActivity={handleOpenActivity} />}
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      {/* ── Status band — one notice at a time ──
          A failed background refetch never replaces the populated portfolio:
          the retained positions stay and the inline notice names the failure
          (usePortfolioData's refreshError channel — the useWalletData split).
          While the notice stands it owns this band, so the passive offline
          banner is not stacked beneath it. */}
      {refreshError !== null ? (
        <SyncRetryBanner
          message={refreshError}
          onRetry={handleRefresh}
          telemetryContext="portfolio_positions"
          containerStyle={styles.refreshNotice}
        />
      ) : (
        <CoOwnOfflineBanner isOffline={isOffline} />
      )}

      {/* Partial results: the banner qualifies the totals below and offers
          a visible retry wired to the same handler as pull-to-refresh.
          Positions stay visible; per-position stale marks are counted from
          mark provenance so the warning can name what is degraded. */}
      {isPartial && (
        <PortfolioPartialBanner
          onRetry={handleRefresh}
          refreshing={refreshing}
          staleCount={positions.reduce((count, position) => (position.mark?.isStale ? count + 1 : count), 0)}
        />
      )}

      <FlashList
        data={activePortfolioTab === 'positions' ? positions : []}
        keyExtractor={(item) => item.assetId}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textSecondary}
          />
        }
        ListHeaderComponent={
          <View>
            {/* Portfolio summary — ownership surface, not a finance dashboard.
                Its totals come from the same stored money as the rows under it,
                so it draws through this screen's renderer and carries the
                currency qualifier the whole screen shares. */}
            <PortfolioSummaryCard
              summary={summaryForCard}
              formatAmount={formatAmount}
              currencyNote={currencyNote}
              trendValues={sparklineValues}
            />

            <PortfolioTabBar activeTab={activePortfolioTab} onSelect={setActivePortfolioTab} />

            {/* ── Insights tab ──
                Allocations, P&L decomposition, performers, realised returns,
                storytelling and watchlist — moved here from the default view
                to keep the Positions tab calm and focused. */}
            {activePortfolioTab === 'insights' && (
              <PortfolioInsightsTab
                summary={summary}
                positions={positions}
                totalCostBasisGbp={totalCostBasisGbp}
                performers={performers}
                allocationBars={allocationBars}
                classBars={classBars}
                issuerBands={issuerBands}
                watchlistCount={coOwnWatchlist.length}
                formatFromFiat={formatFromFiat}
                formatAmount={formatAmount}
                allocationExpanded={allocationExpanded}
                onToggleAllocation={() => setAllocationExpanded((prev) => !prev)}
                onPositionPress={handlePositionPress}
                onOpenWatchlist={handleOpenWatchlist}
                history={portfolioHistory}
                historyLoading={historyLoading}
                historyError={historyError}
              />
            )}

            {/* ── Positions tab ──
                Positions list shows immediately after the summary when the
                Positions tab is active. No insights chrome above it. */}
            {activePortfolioTab === 'positions' && (
              <PortfolioPositionsHeader
                onViewDistributions={handleViewDistributions}
                onOpenMarketOverview={handleOpenMarketOverview}
              />
            )}
          </View>
        }
        renderItem={renderPosition}
        ListFooterComponent={<View style={{ height: Space.xxl }} />}
      />

      {/* Position action sheet */}
      <CoOwnPositionActionSheet
        visible={actionSheetAsset != null}
        onClose={closeActionSheet}
        imageUri={actionSheetAsset?.imageUrl ?? null}
        title={actionSheetAsset?.title ?? ''}
        unitsOwned={actionSheetAsset?.unitsOwned ?? 0}
        ownershipPct={actionSheetAsset && actionSheetAsset.totalUnits > 0 ? actionSheetAsset.ownershipPct : null}
        currentValueLabel={actionSheetAsset
          ? (actionSheetAsset.currentValueGbp != null ? formatFromFiat(actionSheetAsset.currentValueGbp, 'GBP') : '—')
          : ''}
        // FRESH-05: the sheet shares the authoritative status mapping —
        // a paused position must say Paused here, not collapse to Closed. The
        // words are resolved inside the sheet from the shared vocabulary.
        status={actionSheetAsset ? formatPositionStatus(actionSheetAsset) : null}
        actions={actionSheetActions}
      />
    </FlagshipScreen>
  );
}
