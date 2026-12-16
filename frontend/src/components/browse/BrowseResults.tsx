import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { AppRefreshControl } from '../AppRefreshControl';
import { useNavigation } from '@react-navigation/native';
import type { SharedValue } from 'react-native-reanimated';
import { EmptyState } from '../EmptyState';
import { MasonrySkeleton } from '../skeletons/MasonrySkeleton';
import { PinterestMasonryGrid } from '../discover/PinterestMasonryGrid';
import { RefreshIndicator } from '../RefreshIndicator';
import { friendlyBackendError } from '../../services/listingMapper';
import { openProductDetail } from '../../platform/product/openProductDetail';
import { Control, FontFamily, Space, FeedLayout } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when this view mounts outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { Listing } from '../../domain';
import type { BrowseStyles } from './browseStyles';
import type { DiscoveryListingSummary } from '../../contracts/DiscoveryListingSummary';

// Grid grammar (FeedLayout — the published source, wave-34 item 4): one 8pt
// gutter and a page edge that defaults to the 16pt keyline. The grid's
// container inset derives from the same pair (edge − gap/2), and the
// skeleton mirrors them so the loading → populated transition has no
// geometry shift. The edge is window-size aware (eBay EBAY-003): the caller
// passes the resolved window gutter so medium/expanded windows widen the
// rail instead of staying pinned at the phone value.
const GRID_CELL_GAP = FeedLayout.gridGap;
const GRID_PAGE_EDGE = FeedLayout.gridEdgeMargin;

interface BrowseResultsProps {
  styles: BrowseStyles;
  listHeaderComponent?: React.ReactElement;
  scrollRef?: React.MutableRefObject<{ scrollToOffset?: (options: { offset: number; animated?: boolean }) => void; scrollTo?: (options: { y: number; animated?: boolean }) => void } | null>;
  colors: ThemeColors;
  scrollY: SharedValue<number>;
  refreshing: boolean;
  onRefresh: () => void;
  backendLoading: boolean;
  showSkeleton: boolean;
  backendError: string | null;
  lastError: string | null;
  displayListings: Listing[];
  hasAnyFiltering: boolean;
  /** A style signal filters loaded pages locally; further pages may still match. */
  hasLoadedSignalSource?: boolean;
  /** Route category — 'all'/'search' are unscoped modes, so the regular
   *  empty state's "Explore all" CTA must not re-navigate to this same
   *  (already-unscoped) screen; it degrades to a refresh instead. */
  categoryId: string;
  /** Columns resolved by the caller from the published ladder
   *  (`FeedLayout.columnsFor`) — the same count the baked card widths were
   *  computed against. The retired density switch is gone; column count is
   *  the token ladder's decision (VNT-024/059). */
  columns: number;
  /** Page edge → tile visual edge. Defaults to the 16pt keyline; callers on
   *  medium/expanded windows pass the window gutter (eBay EBAY-003) so the
   *  rail widens with the window. The bleed inset derives from it. */
  pageEdge?: number;
  onClearFilters: () => void;
  onRetryListings: () => void;
  /** Re-issues the failed backend-filtered request unchanged — the primary
   *  action on the filtered-fetch error state (Clear filters stays as the
   *  secondary escape hatch). */
  onRetryBackend?: () => void;
  onItemSaveToggle?: (listing: DiscoveryListingSummary) => void;
  onItemSaveLongPress?: (listing: DiscoveryListingSummary) => void;
  isItemSaved?: (listingId: string) => boolean;
  /** Pagination — the grid calls onEndReached near the bottom; hasMore
   *  reflects the active data path (backend cursor or shared listings). */
  onEndReached?: () => void;
  isLoadingMore?: boolean;
  hasMore?: boolean;
  /** Append-page failure on a populated grid — surfaces an inline retry
   *  strip at the bottom; the loaded items stay on screen (FRESH-03). */
  pageError?: string | null;
  /** Re-issues the failed page (the cursor only advances on success, so the
   *  retried request is identical). */
  onRetryPage?: () => void;
}

export function BrowseResults({
  styles,
  listHeaderComponent,
  scrollRef,
  colors,
  scrollY,
  refreshing,
  onRefresh,
  backendLoading,
  showSkeleton,
  backendError,
  lastError,
  displayListings,
  hasAnyFiltering,
  hasLoadedSignalSource,
  categoryId,
  columns,
  pageEdge = GRID_PAGE_EDGE,
  onClearFilters,
  onRetryListings,
  onRetryBackend,
  onItemSaveToggle,
  onItemSaveLongPress,
  isItemSaved,
  onEndReached,
  isLoadingMore,
  hasMore,
  pageError,
  onRetryPage }: BrowseResultsProps) {
  const navigation = useNavigation<any>();
  const { t } = useAppTranslation('browse');
  // Container inset derives from the live page edge — header bleed and the
  // skeleton must track whatever gutter the window class resolved.
  const gridInset = Math.max(pageEdge - GRID_CELL_GAP / 2, 0);

  const renderBrowseLoadingState = () => (
    // Plain flex wrapper — MasonrySkeleton owns its own edge padding, so a
    // padded/wrap container here would double-inset the loading frame.
    <View style={{ flex: 1 }}>
      {/* Skeleton mirrors the live grid's column count AND gutter so the
          loading → populated transition has no geometry shift. Density
          follows the reference ladder (Pinterest 14.43: 6 placeholder pins at
          phone width, ~8-9 once the window widens) — rows per column fall as
          columns rise. `columns * 3` always reserved three full rows, which
          filled a five-column window with fifteen shimmer blocks. */}
      <MasonrySkeleton
        numColumns={columns}
        itemCount={columns <= 2 ? 6 : columns === 3 ? 9 : 8}
        horizontalPadding={pageEdge}
        gap={GRID_CELL_GAP}
      />
    </View>
  );

  const hasGrid = !backendLoading && !showSkeleton && !backendError && displayListings.length > 0;
  const content = (backendLoading || showSkeleton ? (
        renderBrowseLoadingState()
      ) : backendError ? (
        // Filtered-fetch failure — the first action re-issues the identical
        // request; "Clear filters" is the escape hatch, not the retry.
        <EmptyState
          icon="cloud-offline-outline"
          title={t('results.filterUnavailable')}
          subtitle={friendlyBackendError(backendError)}
          ctaLabel={onRetryBackend ? t('results.tryAgain') : t('common:buttons.clearFilters')}
          onCtaPress={onRetryBackend ?? onClearFilters}
          secondaryCtaLabel={onRetryBackend ? t('common:buttons.clearFilters') : undefined}
          onSecondaryCtaPress={onRetryBackend ? onClearFilters : undefined}
        />
      ) : lastError && displayListings.length === 0 ? (
        <EmptyState
          icon="cloud-offline-outline"
          iconColor={colors.dangerText}
          title={t('results.browseUnavailable')}
          subtitle={t('results.browseUnavailableBody')}
          ctaLabel={t('common:buttons.retry')}
          onCtaPress={onRetryListings}
        />
      ) : hasLoadedSignalSource && (hasMore || isLoadingMore || pageError) ? (
        <View accessibilityLiveRegion="polite">
          <EmptyState
            density="compact"
            icon="filter-outline"
            title={t('results.noMatchLoadedTitle')}
            subtitle={isLoadingMore ? t('results.loadingMore') : pageError ? t('results.moreUnavailable') : t('results.noMatchLoadedHint')}
            ctaLabel={isLoadingMore ? undefined : pageError ? t('common:buttons.retry') : t('results.loadMore')}
            onCtaPress={isLoadingMore ? undefined : pageError ? onRetryPage : onEndReached}
            secondaryCtaLabel={t('common:buttons.clearFilters')}
            onSecondaryCtaPress={onClearFilters}
          />
        </View>
      ) : hasAnyFiltering ? (
        // Filtered-empty — filters returned no results. Friendly, not an
        // error: the user can adjust or clear filters to recover.
        <View style={{ flex: 1 }}>
          <EmptyState
            icon="filter-outline"
            title={t('results.noMatchTitle')}
            subtitle={t('results.noMatchHint')}
            ctaLabel={t('common:buttons.clearFilters')}
            onCtaPress={onClearFilters}
          />
        </View>
      ) : (
        // Regular empty — no data at all for this category/search. Distinct
        // from filtered-empty: there is nothing to show regardless of filters.
        // 'all'/'search' are already unscoped, so "Explore all" would only
        // push an identical empty screen — degrade to an honest refresh.
        <View style={{ flex: 1 }}>
          {categoryId === 'all' || categoryId === 'search' ? (
            <EmptyState
              icon="bag-handle-outline"
              title={t('results.emptyTitle')}
              subtitle={t('results.emptyHint')}
              ctaLabel={t('common:buttons.refresh')}
              onCtaPress={onRetryListings}
            />
          ) : (
            <EmptyState
              icon="bag-handle-outline"
              title={t('results.emptyTitle')}
              subtitle={t('results.emptyHintExplore')}
              ctaLabel={t('results.exploreAll')}
              onCtaPress={() => navigation.navigate('Browse', { categoryId: 'all', title: t('results.exploreAll') })}
            />
          )}
        </View>
      ));

  return (
    <View style={{ flex: 1 }}>
      <RefreshIndicator scrollY={scrollY} isRefreshing={refreshing} topInset={40} />
        <PinterestMasonryGrid
          listHeaderComponent={listHeaderComponent ? <View style={{ marginHorizontal: -gridInset }}>{listHeaderComponent}</View> : undefined}
          listEmptyComponent={hasGrid ? undefined : content}
          scrollRef={scrollRef}
          onScroll={(event) => { scrollY.value = event.nativeEvent.contentOffset.y; }}
          items={hasGrid ? displayListings : []}
          onPressItem={(item, initialMediaUri) => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, initialMediaUri, sourceSurface: 'BrowseScreen', trafficSource: 'browse' })}
          numColumns={columns}
          onItemSaveToggle={onItemSaveToggle}
          onItemSaveLongPress={onItemSaveLongPress}
          isItemSaved={isItemSaved}
          gap={GRID_CELL_GAP}
          horizontalPadding={pageEdge}
          testIDPrefix="golden-browse-product-card"
          firstItemTestID="golden-browse-first-product"
          enableImagePrefetch
          onEndReached={hasGrid && hasMore && !isLoadingMore && !pageError ? onEndReached : undefined}
          isLoadingMore={isLoadingMore}
          hasMore={hasMore}
          refreshControl={
            <AppRefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.brand}
              colors={[colors.brand]}
            />
          }
        />

      {/* Failed-page retry — a next-page fetch that failed on a populated
          grid surfaces as a bottom strip with an inline retry, never
          silently dropped and never disguised as the end of results. */}
      {displayListings.length > 0 && pageError ? (
        <View
          style={[pageFailureStyles.pageErrorBar, { borderTopColor: colors.border, backgroundColor: colors.background }]}
          accessibilityLiveRegion="polite"
        >
          <Text
            style={[pageFailureStyles.pageErrorText, { color: colors.textSecondary }]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {pageError}
          </Text>
          <Pressable
            onPress={onRetryPage}
            accessibilityRole="button"
            accessibilityLabel={t('results.retryMore')}
            hitSlop={Control.glyphHitSlop}
            style={({ pressed }) => ({ minHeight: Control.hit, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
          >
            <Text
              style={[pageFailureStyles.pageErrorRetry, { color: colors.brand }]}
              maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            >
              {t('common:buttons.retry')}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

// A page failure reserves space below the grid; products and their save
// controls must remain reachable while the retry is visible.
const pageFailureStyles = StyleSheet.create({
  pageErrorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth },
  pageErrorText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular },
  pageErrorRetry: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold } });
