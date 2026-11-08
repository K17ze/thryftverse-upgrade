import React, { useEffect, useMemo } from 'react';
import { StatusBar, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { RouteProp, useIsFocused, useRoute, useScrollToTop } from '@react-navigation/native';
import { useAppTheme } from '../theme/ThemeContext';
import { FeedLayout } from '../theme/designTokens';
// Side-effect import: initializes i18next for this screen's namespaced copy.
import '../i18n/i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { OfflineBanner } from '../components/OfflineBanner';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useBackendData } from '../context/BackendDataContext';
import { useSaveToCollectionPicker } from '../hooks/useSaveToCollectionPicker';
import { SaveToCollectionModal } from '../components/closet/SaveToCollectionModal';
import { useWindowGutter } from '../hooks/useBreakpoint';
import { useDynamicAlgorithmSignals } from '../hooks/useDynamicAlgorithmSignals';
import {
  useBrowseSortMenu,
  useBrowseBackendListings,
  useBrowseListings,
  useBrowseFilterStatus,
  useBrowseSavedSearch,
  useBrowseRefresh } from '../hooks/browse';
import {
  BrowseHeader,
  BrowseFilterBar,
  BrowseSignalRail,
  BrowseSortMenu,
  BrowseActiveFilterBadges,
  BrowseResults,
  createBrowseStyles } from '../components/browse';

type BrowseRoute = RouteProp<RootStackParamList, 'Browse'>;

export default function BrowseScreen() {
  const { colors, isDark } = useAppTheme();
  const { t: browseT } = useAppTranslation('browse');
  const { width: windowWidth } = useWindowDimensions();
  // Grid columns come from the published ladder (FeedLayout.columnsFor —
  // VNT-024/059): 2 columns on phones — the density every reference ships —
  // widening only at the ladder's width-qualified rungs. The tile width is
  // the same formula the masonry renderer applies, so baked style widths and
  // rendered cells can no longer disagree (the retired compact/3-column
  // switch baked 2-column widths into a 3-column list).
  const gridColumns = FeedLayout.columnsFor(windowWidth);
  // Tile width stays derived from the same ladder the grid renders — the
  // grid-columns contract pins this call so any baked-width style can never
  // drift from the cells PinterestMasonryGrid actually draws.
  const itemWidth = FeedLayout.tileWidth(windowWidth, gridColumns);
  // Window-size page gutter (eBay EBAY-003): the grid edge and the chrome
  // rail widen together on medium/expanded windows — 16pt keyline on
  // compact, 32/48 beyond — so tiles and header land on one rail.
  const windowGutter = useWindowGutter();
  const {
    signals: browseSignals,
    activeSignal: activeBrowseSignal,
    selectSignal: selectBrowseSignal,
  } = useDynamicAlgorithmSignals({ surface: 'browse' });

  const styles = useMemo(() => createBrowseStyles(colors, windowGutter), [colors, windowGutter]);

  const route = useRoute<BrowseRoute>();
  const { title, categoryId, subcategoryId, searchQuery } = route.params || { title: 'Browse All', categoryId: 'search' };
  const browseFilters = useStore((state) => state.browseFilters);
  const updateBrowseFilters = useStore((state) => state.updateBrowseFilters);
  const isSavedProduct = useStore((state) => state.isSavedProduct);
  // Two-tier save: tap = quick-save, long-press = file to a collection.
  // The hook also owns the one-shot "Add to a list" teaching toast.
  const { savePickerItemId, handleQuickSave, handleSaveLongPress, closeSavePicker } = useSaveToCollectionPicker();
  const { listings, isSyncing, lastError, refreshListings, hasMore, isLoadingMore, loadMoreListings } = useBackendData();

  // Column count is the published ladder's decision — the retired density
  // switch meant "3 columns on phones", which no surface should offer: the
  // references hold phones at two.

  // Context-scoped filters: this surface owns the `browse:<category>` bucket.
  // Activation runs on focus — back-navigation from a pushed screen (or a
  // stacked sibling BrowseScreen) re-asserts the correct bucket before the
  // backend fetch below observes it.
  const isFocused = useIsFocused();
  const browseContextKey = `browse:${categoryId}${subcategoryId ? `:${subcategoryId}` : ''}`;
  useEffect(() => {
    if (isFocused) useStore.getState().activateBrowseContext(browseContextKey);
  }, [isFocused, browseContextKey]);

  // Sort dropdown + persisted sort preference
  const { sortMenuOpen, setSortMenuOpen, handleSortSelect } = useBrowseSortMenu(categoryId, searchQuery, browseContextKey);

  // Pull-to-refresh: shared scroll offset, scroll-to-top ref, refresh timer
  const { refreshing, scrollY, scrollRef, refreshTimerRef, handleRefresh } = useBrowseRefresh();

  useScrollToTop(scrollRef);

  // Route query ↔ browseFilters sync + backend-filtered fetch (effect order
  // preserved: query-sync runs before the fetch effect, as before).
  const { backendListings, backendLoading, backendError, backendHasMore, backendLoadingMore, backendPageError, loadMoreBackendListings, retryBackendListings } = useBrowseBackendListings({
    categoryId,
    subcategoryId,
    title,
    searchQuery,
    contextKey: browseContextKey,
    refreshTimerRef });

  // Derived filter status + clear-all
  const { hasActiveFilters, hasAnyFiltering, handleClearFilters } = useBrowseFilterStatus();

  // Save-search pill state + action
  const { saveSearchLabel, isCurrentSaved, handleSaveSearch } = useBrowseSavedSearch({
    searchQuery,
    title,
    categoryId });

  // Client-side filter → sort → signal pipeline + display list selection
  const { dataToRender, displayListings, displayCount } = useBrowseListings({
    listings,
    backendListings,
    browseFilters,
    categoryId,
    subcategoryId,
    title,
    activeSignal: activeBrowseSignal });

  const showBrowseLoadingSkeleton = isSyncing && dataToRender.length === 0 && !lastError;

  // Pagination follows the active data path: when backend-filtered results
  // are displayed, pages advance the filtered cursor; otherwise the shared
  // listings cursor paginates the client-filtered base list.
  const gridOnCursorPath = backendListings !== null;
  const gridHasMore = gridOnCursorPath ? backendHasMore : hasMore;
  const gridIsLoadingMore = gridOnCursorPath ? backendLoadingMore : isLoadingMore;
  const handleEndReached = gridOnCursorPath
    ? loadMoreBackendListings
    : () => void loadMoreListings();

  return (
    <SafeAreaView testID="browse-screen" style={styles.container} edges={['top']}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />

      <BrowseHeader
        styles={styles}
        title={title}
        displayCount={displayCount}
        backendLoading={backendLoading}
      />

      <BrowseResults
        scrollRef={scrollRef}
        listHeaderComponent={<>
          {/* Filter/sort/signal chrome is search-scoped: it renders once a
              query is active (route-seeded, typed, or filters applied),
              not on the idle Explore landing. */}
          {Boolean(searchQuery?.trim() || browseFilters.query.trim() || hasActiveFilters) ? (
            <>
              <BrowseFilterBar
                styles={styles}
                colors={colors}
                categoryId={categoryId}
                subcategoryId={subcategoryId}
                title={title}
                browseFilters={browseFilters}
                hasActiveFilters={hasActiveFilters}
                sortMenuOpen={sortMenuOpen}
                onToggleSortMenu={() => setSortMenuOpen((v) => !v)}
                saveSearchLabel={saveSearchLabel}
                isCurrentSaved={isCurrentSaved}
                onSaveSearch={handleSaveSearch}
                updateBrowseFilters={updateBrowseFilters}
              />

              <BrowseSignalRail
                styles={styles}
                signals={browseSignals}
                activeSignal={activeBrowseSignal}
                onSelectSignal={selectBrowseSignal}
              />
            </>
          ) : null}

          {sortMenuOpen ? (
            <BrowseSortMenu styles={styles} colors={colors} categoryId={categoryId}
              searchQuery={searchQuery} activeSort={browseFilters.sort} onSelect={handleSortSelect} />
          ) : null}

          {hasActiveFilters || browseFilters.query.trim().length > 0 ? (
            <BrowseActiveFilterBadges
              styles={styles}
              colors={colors}
              browseFilters={browseFilters}
              updateBrowseFilters={updateBrowseFilters}
              onClearAll={handleClearFilters}
              // The route-seeded query is a real filter dimension — its chip
              // removes exactly it, leaving the other applied facets in place.
              onRemoveQuery={() => updateBrowseFilters({ query: '' })}
            />
          ) : null}

          {lastError ? (
            <SyncRetryBanner
              message={browseT('sync.delayed')}
              onRetry={() => void refreshListings()}
              isRetrying={isSyncing}
              telemetryContext="browse_sync"
              containerStyle={styles.syncRetryBanner}
            />
          ) : null}

          <OfflineBanner onRetry={() => void refreshListings()} />

        </>}
        styles={styles}
        colors={colors}
        scrollY={scrollY}
        refreshing={refreshing}
        onRefresh={() => {
          if (gridOnCursorPath) retryBackendListings();
          void handleRefresh();
        }}
        backendLoading={backendLoading}
        showSkeleton={showBrowseLoadingSkeleton}
        backendError={backendError}
        lastError={lastError}
        displayListings={displayListings}
        hasAnyFiltering={hasAnyFiltering}
        categoryId={categoryId}
        columns={gridColumns}
        pageEdge={windowGutter}
        onClearFilters={handleClearFilters}
        onRetryListings={() => void refreshListings()}
        onRetryBackend={retryBackendListings}
        onItemSaveToggle={handleQuickSave}
        onItemSaveLongPress={handleSaveLongPress}
        isItemSaved={isSavedProduct}
        onEndReached={handleEndReached}
        isLoadingMore={gridIsLoadingMore}
        hasMore={gridHasMore}
        pageError={backendPageError}
        onRetryPage={loadMoreBackendListings}
      />

      {/* ── Save-to-collection picker — long-press a tile bookmark ── */}
      <SaveToCollectionModal
        visible={savePickerItemId !== null}
        itemId={savePickerItemId ?? ''}
        onClose={closeSavePicker}
      />
    </SafeAreaView>
  );
}
