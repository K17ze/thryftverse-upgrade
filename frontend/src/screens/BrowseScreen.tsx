import React, { useCallback, useEffect, useLayoutEffect, useMemo } from 'react';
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
import { DEFAULT_BROWSE_FILTERS } from '../store/browseFilterContexts';
import { isSortValueAllowedInContext } from '../components/filters/filterTypes';
import { getSubcategoryToken } from '../utils/subcategoryToken';
import { useBackendData } from '../context/BackendDataContext';
import { useSaveToCollectionPicker } from '../hooks/useSaveToCollectionPicker';
import { SaveToCollectionModal } from '../components/ui/SaveToCollectionModal';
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
    setActiveSignalKey: setBrowseSignalKey,
  } = useDynamicAlgorithmSignals({ surface: 'browse' });

  const styles = useMemo(() => createBrowseStyles(colors, windowGutter), [colors, windowGutter]);

  const route = useRoute<BrowseRoute>();
  const { title, categoryId, subcategoryId, searchQuery, initialFilters } = route.params || { title: 'Browse All', categoryId: 'search' };
  const isFocused = useIsFocused();
  const baseContextKey = `browse:${categoryId}${subcategoryId ? `:${subcategoryId}` : ''}`;
  const routeScoped = categoryId === 'search' || initialFilters !== undefined;
  const browseContextKey = routeScoped ? `${baseContextKey}:route:${route.key}` : baseContextKey;
  const updateForContext = useStore((state) => state.updateBrowseFiltersForContext);
  const browseFilters = useStore((state) => state.browseFiltersByContext[browseContextKey]) ?? DEFAULT_BROWSE_FILTERS;
  const updateBrowseFilters = useCallback(
    (updates: Partial<typeof browseFilters>) => updateForContext(browseContextKey, updates),
    [browseContextKey, updateForContext],
  );
  useLayoutEffect(() => {
    if (!routeScoped) return;
    updateForContext(browseContextKey, {
      ...DEFAULT_BROWSE_FILTERS,
      ...initialFilters,
      query: (searchQuery ?? initialFilters?.query ?? '').trim(),
    });
  }, [browseContextKey, initialFilters, routeScoped, searchQuery, updateForContext]);
  useEffect(() => {
    if (!routeScoped) return;
    return () => {
      useStore.setState((state) => {
        const buckets = { ...state.browseFiltersByContext };
        delete buckets[browseContextKey];
        return state.browseContextKey === browseContextKey
          ? { browseFiltersByContext: buckets, browseContextKey: 'default', browseFilters: buckets.default ?? DEFAULT_BROWSE_FILTERS }
          : { browseFiltersByContext: buckets };
      });
    };
  }, [browseContextKey, routeScoped]);
  const liveQuery = browseFilters.query.trim();
  // A saved search title may be its query or a friendly label. Keep it out of
  // the legacy title-to-subcategory inference used by taxonomy navigation.
  const catalogTitle = initialFilters ? undefined : title;
  const subcategory = categoryId !== 'search' && categoryId !== 'all'
    ? getSubcategoryToken(categoryId, subcategoryId, catalogTitle)
    : '';
  const browseTitle = !title || (categoryId === 'search' && searchQuery && !liveQuery)
    ? browseT('common:buttons.browseAll')
    : title;
  const isSavedProduct = useStore((state) => state.isSavedProduct);
  // Two-tier save: tap = quick-save, long-press = file to a collection.
  // The hook also owns the one-shot "Add to a list" teaching toast.
  const { savePickerItemId, savePickerPreview, handleQuickSave, handleSaveLongPress, closeSavePicker } = useSaveToCollectionPicker();
  const { listings, isSyncing, lastError, refreshListings, hasMore, isLoadingMore, loadMoreError, loadMoreListings, retryLoadMoreListings } = useBackendData();

  // Column count is the published ladder's decision — the retired density
  // switch meant "3 columns on phones", which no surface should offer: the
  // references hold phones at two.

  useEffect(() => {
    if (isFocused) useStore.getState().activateBrowseContext(browseContextKey);
  }, [isFocused, browseContextKey]);

  // Sort dropdown + persisted sort preference
  const { sortMenuOpen, setSortMenuOpen, handleSortSelect } = useBrowseSortMenu(
    categoryId, liveQuery, browseContextKey, initialFilters?.sort === undefined,
  );

  // Pull-to-refresh: shared scroll offset, scroll-to-top ref, refresh timer
  const { refreshing, scrollY, scrollRef, refreshTimerRef, handleRefresh } = useBrowseRefresh();

  useScrollToTop(scrollRef);

  // Apply a new route search seed before fetching, then honor the live query.
  const { backendListings, backendLoading, backendError, backendHasMore, backendLoadingMore, backendPageError, loadMoreBackendListings, retryBackendListings } = useBrowseBackendListings({
    categoryId,
    subcategoryId,
    title: catalogTitle,
    contextKey: browseContextKey,
    enabled: isFocused,
    refreshTimerRef });

  // Derived filter status + clear-all
  const { hasActiveFilters, hasAnyFiltering, handleClearFilters } = useBrowseFilterStatus(browseFilters, updateBrowseFilters);
  const hasSearchCriteria = liveQuery.length > 0 || hasActiveFilters;
  const signalActive = activeBrowseSignal.filterKey !== 'all';
  const clearAllFilters = useCallback(() => {
    handleClearFilters();
    setBrowseSignalKey('all');
  }, [handleClearFilters, setBrowseSignalKey]);

  // Save-search pill state + action
  const { canSaveSearch, isCurrentSaved, handleSaveSearch } = useBrowseSavedSearch({
    searchQuery: liveQuery,
    categoryId,
    subcategory,
    browseFilters,
  });

  // Client-side filter → sort → signal pipeline + display list selection
  const { displayListings, displayCount } = useBrowseListings({
    listings,
    backendListings,
    browseFilters,
    categoryId,
    subcategoryId,
    title: catalogTitle,
    activeSignal: activeBrowseSignal });

  const showBrowseLoadingSkeleton = backendListings === null && isSyncing && listings.length === 0 && !lastError;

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
        title={browseTitle}
        displayCount={displayCount}
        backendLoading={backendLoading}
      />

      <BrowseResults
        scrollRef={scrollRef}
        listHeaderComponent={<>
          <BrowseFilterBar
            styles={styles}
            categoryId={categoryId}
            subcategoryId={subcategoryId}
            title={catalogTitle}
            browseContextKey={browseContextKey}
            sort={browseFilters.sort}
            hasActiveFilters={hasActiveFilters}
            sortMenuOpen={sortMenuOpen}
            onToggleSortMenu={() => setSortMenuOpen((v) => !v)}
            canSaveSearch={canSaveSearch}
            isCurrentSaved={isCurrentSaved}
            onSaveSearch={handleSaveSearch}
          />

          <BrowseSortMenu
            open={sortMenuOpen}
            onDismiss={() => setSortMenuOpen(false)}
            categoryId={categoryId}
            searchQuery={liveQuery}
            activeSort={browseFilters.sort}
            onSelect={handleSortSelect}
          />

          {!backendLoading && (backendListings ?? listings).length > 0 && browseSignals.length > 1 ? (
            <BrowseSignalRail
              styles={styles}
              signals={browseSignals}
              activeSignal={activeBrowseSignal}
              onSelectSignal={selectBrowseSignal}
            />
          ) : null}

          {hasSearchCriteria ? (
            <BrowseActiveFilterBadges
              styles={styles}
              colors={colors}
              browseFilters={browseFilters}
              updateBrowseFilters={updateBrowseFilters}
              onClearAll={clearAllFilters}
              // The route-seeded query is a real filter dimension — its chip
              // removes exactly it, leaving the other applied facets in place.
              onRemoveQuery={() => updateBrowseFilters({
                query: '',
                sort: isSortValueAllowedInContext(browseFilters.sort, categoryId)
                  ? browseFilters.sort
                  : 'Recommended',
              })}
            />
          ) : null}

          {/* A failed listings sync is attributed inline only when there is a
              grid on screen for the notice to qualify. With nothing loaded,
              `BrowseResults` already renders the full failure state with its own
              single Retry — and two Retry affordances on one page for one failed
              request read as two different problems, not one. */}
          {!gridOnCursorPath && lastError && displayListings.length > 0 ? (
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
        lastError={gridOnCursorPath ? null : lastError}
        displayListings={displayListings}
        hasAnyFiltering={hasAnyFiltering || signalActive}
        hasLoadedSignalSource={signalActive && (backendListings ?? listings).length > 0}
        categoryId={categoryId}
        columns={gridColumns}
        pageEdge={windowGutter}
        onClearFilters={clearAllFilters}
        onRetryListings={() => void refreshListings()}
        onRetryBackend={retryBackendListings}
        onItemSaveToggle={handleQuickSave}
        onItemSaveLongPress={handleSaveLongPress}
        isItemSaved={isSavedProduct}
        onEndReached={handleEndReached}
        isLoadingMore={gridIsLoadingMore}
        hasMore={gridHasMore}
        pageError={gridOnCursorPath ? backendPageError : (loadMoreError ? browseT('pagination.loadMoreFailed') : null)}
        onRetryPage={gridOnCursorPath ? loadMoreBackendListings : () => void retryLoadMoreListings()}
      />

      {/* ── Save-to-collection picker — long-press a tile bookmark ── */}
      <SaveToCollectionModal
        visible={savePickerItemId !== null}
        itemId={savePickerItemId ?? ''}
        itemPreview={savePickerPreview}
        onClose={closeSavePicker}
      />
    </SafeAreaView>
  );
}
