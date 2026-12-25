import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { FlagshipState } from '../flagship';
import { AppIcon } from '../common/AppIcon';
import { SortOptionsMenu } from '../filters/SortOptionsMenu';
import type { SortOption } from '../filters/filterTypes';
import { useContextualSortOptions } from '../filters/useContextualSortOptions';
import { IconSize } from '../../theme/iconTokens';
import { PinterestMasonryGrid } from '../discover/PinterestMasonryGrid';
import { MasonrySkeleton } from '../skeletons/MasonrySkeleton';
import { DiscoveryPeopleResultRow } from './DiscoveryPeopleResultRow';
import { DiscoveryPeopleSkeleton } from './DiscoveryPeopleSkeleton';
import { ListPaginationFooter } from '../ListPaginationFooter';
import { ListPrefetch } from '../../constants/listPrefetch';
import { createUnifiedDiscoveryStyles } from '../../presentation/unifiedDiscoveryStyles';
import { Control, FeedLayout, FontFamily, HitSlop, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useHaptic } from '../../hooks/useHaptic';
import { useDiscoveryResultsScroll } from '../../hooks/discovery/useDiscoveryResultsScroll';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when this view is mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { DiscoveryFeedUnit } from '../../contracts/discoveryFeedUnit';
import type { DiscoveryListingSummary } from '../../contracts/DiscoveryListingSummary';
import type { UserSearchResult } from '../../services/profileApi';

// ============================================================================
// SEARCH RESULTS VIEW
// ============================================================================

// ListPaginationFooter requires a retry handler in every state; a rail that is
// still loading has nothing to retry.
const NOOP = () => undefined;

// Failed-page retry strip — same grammar as the stale-note/active-filters
// rows (hairline edge, meta-size copy, brand text action). Anchored at the
// bottom of the results area so a failed page on a populated list is
// visible without replacing the loaded results (FRESH-03).
const createPageFailureStyles = (colors: ThemeColors) => StyleSheet.create({
  pageErrorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    marginTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.background },
  pageErrorText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    color: colors.textSecondary },
  pageErrorRetry: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    color: colors.brand } });

// Shared refinement-chip typography for the single intent band. The visible
// chip shape/height lives in `unifiedDiscoveryStyles.intentChipVisual`; only
// the type roles are kept here so there is one chip text grammar on the
// surface (scope, sort, applied filters and Clear all all read the same).
const createFilterChipStyles = (colors: ThemeColors) => StyleSheet.create({
  chipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    color: colors.textSecondary },
  clearAllText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    color: colors.brand } });

export function DiscoverySearchResultsView({
  units,
  isSearching,
  isSearchingPeople,
  peopleResults,
  peopleError,
  onRetryPeople,
  peopleHasMore,
  peopleIsLoadingMore,
  peoplePageError,
  onEndReachedPeople,
  onRetryPeoplePage,
  searchScope,
  searchError,
  isOffline = false,
  pageError,
  onRetryPage,
  onRetry,
  onScopeChange,
  activeFilterCount,
  onClearFilters,
  appliedFilters,
  onRemoveFilter,
  usedFallback,
  searchCorrection,
  recoveryTerms,
  onSelectRecoveryTerm,
  resultCount,
  resultCountExact = false,
  searchQuery,
  itemScrollIdentity,
  peopleScrollIdentity,
  sort,
  onSortChange,
  hasMore,
  isLoadingMore,
  onEndReached,
  onClearSearch,
  onSaveSearch,
  isSearchSaved,
  onListingPress,
  onLookPress,
  onPosterPress,
  onMoodboardPress,
  onUserPress,
  onItemSaveToggle,
  onItemSaveLongPress,
  onListingLongPress,
  isItemSaved }: {
  units: DiscoveryFeedUnit[];
  isSearching: boolean;
  isSearchingPeople: boolean;
  peopleResults: UserSearchResult[];
  /** People-scope request failure — rendered as an error+retry state, never
   *  disguised as "No people found". */
  peopleError?: string | null;
  onRetryPeople?: () => void;
  /** Whether the server still has more people for this query. Only a cursor
   *  from the window can set it — a short page is not an end. */
  peopleHasMore?: boolean;
  /** An append-page request is in flight for the people rail. */
  peopleIsLoadingMore?: boolean;
  /** A later page failed. The people already on screen are still true; only
   *  the missing page is retried. */
  peoplePageError?: string | null;
  onEndReachedPeople?: () => void;
  onRetryPeoplePage?: () => void;
  searchScope: 'items' | 'people';
  /** Initial-load failure — renders the full error state when no results
   *  are on screen. */
  searchError: string | null;
  /** Device connectivity. The search hook reports every failure through one
   *  generic error string, so with no results on screen this view names
   *  connectivity itself when the device is offline — the same honest
   *  offline state the discovery feed lane renders on this screen, instead
   *  of blaming the search for a network the device does not have. */
  isOffline?: boolean;
  /** Append-page failure on a populated list — renders the failed-page
   *  retry strip at the bottom of the results (FRESH-03). */
  pageError?: string | null;
  /** Re-issues the exact page that failed (page state only advances on a
   *  successful append, so the retried request is identical). */
  onRetryPage?: () => void;
  onRetry: () => void;
  onScopeChange: (s: 'items' | 'people') => void;
  activeFilterCount: number;
  onClearFilters: () => void;
  /** Applied facet values — with `onRemoveFilter`, renders each active
   *  dimension as an individually removable chip (eBay grammar) instead of
   *  a read-only "N filters applied" line. */
  appliedFilters?: {
    brands: string[];
    sizes: string[];
    condition: string;
    priceMin: number | null;
    priceMax: number | null;
    openToOffers?: boolean;
    /** Seller-rating floor (0-5). Rendered as its own removable chip — an applied
     *  filter the buyer cannot see or dismiss is a filter that looks like magic. */
    minSellerRating?: number | null;
  };
  onRemoveFilter?: (kind: 'brand' | 'size' | 'condition' | 'price' | 'offers' | 'rating', value?: string) => void;
  /** True when the backend reported a retrieval fallback (typo-tolerant /
   *  substring path) — surfaces the honest "similar items" note. */
  usedFallback?: boolean;
  /** Live-index "did you mean" — the server's trigram-corrected canonical
   *  term, present only when the fallback leg served results above the
   *  server's confidence floor. The surfaced results ARE this correction, so
   *  the meta line states what is shown instead of asking a question the
   *  server already answered. */
  searchCorrection?: { term: string; similarity: number } | null;
  /** Real trending terms for the zero-result recovery — the query-frequency
   *  tracker's truth. Empty renders no chips (never an invented list). */
  recoveryTerms?: string[];
  /** Commits a recovery term as a new search (the landing's pick grammar). */
  onSelectRecoveryTerm?: (term: string) => void;
  /** Loaded result count. A trailing "+" is shown only when the backend did
   *  not report an exact total; `resultCountExact` marks a server-provided
   *  total, which is displayed without the qualifier. */
  resultCount?: number;
  resultCountExact?: boolean;
  searchQuery?: string;
  /** Normalized query + item request filters/sort + account; retry is excluded. */
  itemScrollIdentity?: string;
  /** Account/query identity for retaining the People lane independently of item facets. */
  peopleScrollIdentity?: string;
  sort?: SortOption;
  onSortChange?: (next: SortOption) => void;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onEndReached?: () => void;
  /** Recovery action for a bare no-results state — returns to discovery. */
  onClearSearch?: () => void;
  /** Save the current query + filters as a saved search (match alerts). */
  onSaveSearch?: () => void;
  isSearchSaved?: boolean;
  onListingPress: (listing: DiscoveryListingSummary, initialMediaUri?: string) => void;
  onLookPress: (id: string) => void;
  onPosterPress: (id: string) => void;
  onMoodboardPress: (id: string) => void;
  onUserPress: (userId: string) => void;
  onItemSaveToggle?: (listing: DiscoveryListingSummary) => void;
  onItemSaveLongPress?: (listing: DiscoveryListingSummary) => void;
  /** Long-press on a result tile — opens the SAME feed-control sheet the
   *  discovery feed wires (one gesture system, not two): suppress the
   *  listing, down-rank similar items, or seed visual search from its
   *  photo. Search-mode negatives reach the exclusion machinery exactly
   *  like feed-mode ones. */
  onListingLongPress?: (listing: DiscoveryListingSummary) => void;
  isItemSaved?: (listingId: string) => boolean;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('search');
  const { formatFromFiat } = useFormattedPrice();
  const haptic = useHaptic();
  const styles = useMemo(() => createUnifiedDiscoveryStyles(colors), [colors]);
  const pageFailureStyles = useMemo(() => createPageFailureStyles(colors), [colors]);
  const chipStyles = useMemo(() => createFilterChipStyles(colors), [colors]);
  const renderPeopleRow = useCallback(
    ({ item }: { item: UserSearchResult }) => (
      <DiscoveryPeopleResultRow user={item} onPress={() => onUserPress(item.id)} />
    ),
    [onUserPress],
  );
  // The people rail's end-of-window copy. `end` is deliberately absent: a
  // search that has served every match simply stops, exactly like the items
  // scope, and an invented "no more results" line would be decoration.
  const peopleFooterLabels = useMemo(() => ({
    loading: t('results.loadingMore'),
    failed: t('errors.loadMoreFailed'),
    retry: t('results.retryMore'),
  }), [t]);
  // A lane is virtualized while it is active and unmounted while its peer is
  // shown. Keep offsets by query + filters + sort and restore on list load.
  const searchIdentity = itemScrollIdentity ?? JSON.stringify([searchQuery ?? '', appliedFilters ?? null, sort ?? null]);
  const {
    itemsRef,
    peopleRef,
    onItemsScroll,
    onPeopleScroll,
    onItemsScrollBeginDrag,
    onPeopleScrollBeginDrag,
    onItemsLoad,
    onPeopleLoad,
  } = useDiscoveryResultsScroll(searchIdentity, peopleScrollIdentity ?? searchQuery ?? '', searchScope, units, peopleResults);

  const sortTriggerRef = useRef<View>(null);
  const [sortOpen, setSortOpen] = useState(false);
  // Same vocabulary as the browse bar, the category menu and the filter
  // sheet, so a sort named in one surface is named the same way here.
  const sortOptions = useContextualSortOptions('search', searchQuery, sort);
  const sortLabel = sortOptions.find(option => option.value === sort)?.label ?? sort;
  // Columns come from the published ladder (FeedLayout.columnsFor — the
  // same rung the feed assembly authors spans against), so search results
  // hold the same column count as the discovery grid they replace.
  const { width: windowWidth } = useWindowDimensions();
  const gridColumns = FeedLayout.columnsFor(windowWidth);

  // Removable applied-filter chips — one per active dimension (price, each
  // brand, each size, condition). Built only when the caller supplies both
  // the applied values and a remover; the chip IS the remove button, so
  // every visible affordance performs a real state change.
  const filterChips = useMemo(() => {
    if (!appliedFilters || !onRemoveFilter || activeFilterCount === 0) return [];
    const fiat = { displayMode: 'fiat' as const };
    const chips: { key: string; label: string; a11y: string; onRemove: () => void }[] = [];
    const { brands, sizes, condition, priceMin, priceMax, openToOffers, minSellerRating } = appliedFilters;
    if (priceMin != null || priceMax != null) {
      // Filter bounds are GBP — format via the fiat formatter so a non-GBP
      // user sees converted amounts on the chip.
      const label =
        priceMin != null && priceMax != null
          ? t('common:filters.priceRange', {
              min: formatFromFiat(priceMin, 'GBP', fiat),
              max: formatFromFiat(priceMax, 'GBP', fiat) })
          : priceMin != null
            ? t('common:filters.priceOver', { price: formatFromFiat(priceMin, 'GBP', fiat) })
            : t('common:filters.priceUnder', { price: formatFromFiat(priceMax ?? 0, 'GBP', fiat) });
      chips.push({
        key: 'price',
        label,
        a11y: t('common:filters.removePrice'),
        onRemove: () => onRemoveFilter('price') });
    }
    for (const brand of brands) {
      chips.push({
        key: `brand-${brand}`,
        label: brand,
        a11y: t('common:filters.removeBrand', { value: brand }),
        onRemove: () => onRemoveFilter('brand', brand) });
    }
    for (const size of sizes) {
      chips.push({
        key: `size-${size}`,
        label: size,
        a11y: t('common:filters.removeSize', { value: size }),
        onRemove: () => onRemoveFilter('size', size) });
    }
    if (condition !== 'Any') {
      chips.push({
        key: 'condition',
        label: condition,
        a11y: t('common:filters.removeCondition'),
        onRemove: () => onRemoveFilter('condition') });
    }
    if (openToOffers) {
      chips.push({
        key: 'openToOffers',
        label: t('common:filters.openToOffers'),
        a11y: t('common:filters.removeOffers'),
        onRemove: () => onRemoveFilter('offers') });
    }
    if (minSellerRating != null) {
      // Rendered from the value the request actually sent, so the chip can never
      // claim a floor that is not being applied.
      chips.push({
        key: 'sellerRating',
        label: t('filters:applied.sellerRating', { rating: String(minSellerRating) }),
        a11y: t('common:filters.removeSellerRating'),
        onRemove: () => onRemoveFilter('rating') });
    }
    return chips;
  }, [appliedFilters, onRemoveFilter, activeFilterCount, t, formatFromFiat]);

  const countLabel = (resultCount ?? 0) > 0
    ? hasMore && !resultCountExact
      ? t('results.countMore', { count: resultCount })
      : resultCount === 1
        ? t('resultCount.singular', { count: resultCount })
        : t('resultCount.plural', { count: resultCount })
    : null;
  const resultsHeader = searchCorrection ? (
      // The server corrected the query and served the corrected set — state
      // what is shown. No "did you mean" link: a literal re-search of the raw
      // query rides the same fallback and would show this same set.
      <View style={styles.resultsMetaWrap}>
        <Text style={styles.resultsMetaText} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('results.correctedNote', { term: searchCorrection.term })}
        </Text>
      </View>
    ) : usedFallback ? (
      <View style={styles.resultsMetaWrap}>
        <Text style={styles.resultsMetaText} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('results.fallbackNote')}
        </Text>
      </View>
    ) : undefined;

  const pageFailureFooter = searchScope === 'items' && units.length > 0 && pageError ? (
    <View style={pageFailureStyles.pageErrorBar} accessibilityLiveRegion="polite">
      <Text style={pageFailureStyles.pageErrorText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
        {pageError}
      </Text>
      <AnimatedPressable
        onPress={onRetryPage}
        accessibilityRole="button"
        accessibilityLabel={t('results.retryMore')}
        hitSlop={HitSlop.around(IconSize.compact)}
        activeOpacity={0.6}
      >
        <Text style={pageFailureStyles.pageErrorRetry} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('common:buttons.retry')}
        </Text>
      </AnimatedPressable>
    </View>
  ) : undefined;

  return (
    <View style={styles.searchResultsWrap}>
      {/* ONE intent band — scope, sort and applied filters are refinement
          chips in a single 44pt horizontal row (Pinterest refinement grammar;
          HIG: "include a scope bar in the search results content area"). The
          count is quiet meta at the head, save-search is pinned at the tail so
          its truthful state stays reachable while chips scroll, and the
          masonry grid begins on the next line — no stacked chrome bands. */}
      <View style={styles.intentBand}>
        <ScrollView
          style={styles.intentScroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.intentBandContent}
        >
          {countLabel ? (
            <Text style={styles.intentCount} numberOfLines={1} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {countLabel}
            </Text>
          ) : null}
          <AnimatedPressable
            onPress={() => onScopeChange('items')}
            style={styles.categoryPill}
            accessibilityRole="tab"
            accessibilityState={{ selected: searchScope === 'items' }}
            accessibilityLabel={t('scope.items')}
            activeOpacity={0.7}
            hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          >
            <View style={[styles.intentChipVisual, searchScope === 'items' && styles.intentChipVisualActive]}>
              <Text style={[chipStyles.chipText, searchScope === 'items' && styles.intentChipTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('scope.items')}
              </Text>
            </View>
          </AnimatedPressable>
          <AnimatedPressable
            onPress={() => onScopeChange('people')}
            style={styles.categoryPill}
            accessibilityRole="tab"
            accessibilityState={{ selected: searchScope === 'people' }}
            accessibilityLabel={t('scope.people')}
            activeOpacity={0.7}
            hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          >
            <View style={[styles.intentChipVisual, searchScope === 'people' && styles.intentChipVisualActive]}>
              <Text style={[chipStyles.chipText, searchScope === 'people' && styles.intentChipTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('scope.people')}
              </Text>
            </View>
          </AnimatedPressable>
          {searchScope === 'items' && onSortChange && sortLabel ? (
            <Pressable
              ref={sortTriggerRef}
              onPress={() => setSortOpen(true)}
              style={({ pressed }) => [styles.categoryPill, pressed && styles.searchControlPressed]}
              accessibilityRole="button"
              accessibilityLabel={t('filters:sortOptions.currentA11y', { label: sortLabel })}
              accessibilityHint={t('filters:sortOptions.openA11y')}
              accessibilityState={{ expanded: sortOpen }}
            >
              <View style={styles.intentChipVisual}>
                <AppIcon name="sort" size="compact" color="textPrimary" decorative />
                <Text style={chipStyles.chipText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{sortLabel}</Text>
              </View>
            </Pressable>
          ) : null}
          {searchScope === 'items' ? filterChips.map((chip) => (
            <AnimatedPressable
              key={chip.key}
              onPress={() => {
                haptic.light();
                chip.onRemove();
              }}
              style={styles.categoryPill}
              accessibilityRole="button"
              accessibilityLabel={chip.a11y}
              hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
              activeOpacity={0.7}
            >
              <View style={styles.intentChipVisual}>
                <Text style={chipStyles.chipText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{chip.label}</Text>
                <AppIcon name="close" size={IconSize.micro} color="textSecondary" accessible={false} />
              </View>
            </AnimatedPressable>
          )) : null}
          {searchScope === 'items' && filterChips.length > 0 ? (
            <AnimatedPressable
              onPress={onClearFilters}
              style={styles.categoryPill}
              accessibilityRole="button"
              accessibilityLabel={t('common:filters.clearAllA11y')}
              hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
              activeOpacity={0.7}
            >
              <View style={styles.intentChipVisual}>
                <Text style={chipStyles.clearAllText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('common:buttons.clearAll')}
                </Text>
              </View>
            </AnimatedPressable>
          ) : null}
        </ScrollView>
        {searchScope === 'items' && onSaveSearch ? (
          <AnimatedPressable
            onPress={onSaveSearch}
            style={styles.scopeAction}
            accessibilityRole="button"
            accessibilityLabel={isSearchSaved ? t('saveSearch.saved') : t('saveSearch.save')}
            accessibilityHint={t('saveSearch.hint')}
            accessibilityState={{ selected: isSearchSaved === true }}
            hitSlop={HitSlop.around(Control.row)}
            activeOpacity={0.6}
          >
            <AppIcon
              name="bookmark"
              focused={isSearchSaved}
              size="standard"
              color={isSearchSaved ? 'brand' : 'textSecondary'}
              accessible={false}
            />
          </AnimatedPressable>
        ) : null}
      </View>

      {/* Same gate as the trigger above: with no sort chosen there is nothing to
         mark as active, so the sheet is not mounted. */}
      {searchScope === 'items' && onSortChange && sort ? (
        <SortOptionsMenu
          options={sortOptions}
          activeValue={sort}
          onSelect={onSortChange}
          open={sortOpen}
          onDismiss={() => setSortOpen(false)}
          triggerRef={sortTriggerRef}
        />
      ) : null}

      {/* Applied filters live in the single intent band above — no second
          chip rail here. Media begins immediately below that one band. */}

      {searchScope === 'items' ? (
        isSearching && units.length === 0 ? (
          // Skeleton, not a spinner — the loading frame matches the final
          // masonry geometry so results land without a layout shift.
          <MasonrySkeleton numColumns={gridColumns} itemCount={9} />
        ) : isOffline && units.length === 0 ? (
          // Connectivity, not absence, is the truthful cause of the empty
          // lane — the same offline state the discovery feed lane renders
          // on this screen.
          <View style={styles.stateWrap}>
            <FlagshipState variant="offline" onAction={onRetry} />
          </View>
        ) : searchError && units.length === 0 ? (
          <View style={styles.stateWrap}>
            <FlagshipState
              variant="error"
              icon="cloud-offline-outline"
              title={t('errors.searchUnavailable')}
              subtitle={searchError}
              actionLabel={t('common:buttons.retry')}
              onAction={onRetry}
            />
          </View>
        ) : units.length === 0 ? (
          <View style={styles.stateWrap}>
            {activeFilterCount > 0 ? (
              <FlagshipState
                variant="empty"
                icon="funnel-outline"
                title={t('empty.filteredTitle')}
                subtitle={t('empty.filteredHint')}
                actionLabel={t('common:buttons.clearFilters')}
                onAction={onClearFilters}
              />
            ) : (
              <>
                <FlagshipState
                  variant="empty"
                  icon="search-outline"
                  title={t('empty.noItemsTitle')}
                  subtitle={t('empty.noItemsHint')}
                  actionLabel={onClearSearch ? t('empty.backToDiscovery') : undefined}
                  onAction={onClearSearch}
                />
                {/* Recovery, not a dead end (GAP-DISC-05): the real trending
                    terms as tappable chips — the same hairline pill grammar
                    the refinement chips draw, one chip system on the surface.
                    An empty tracker renders nothing; popular searches are
                    never fabricated. */}
                {recoveryTerms && recoveryTerms.length > 0 && onSelectRecoveryTerm ? (
                  <View style={styles.recoveryWrap}>
                    <Text style={styles.recoveryLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                      {t('empty.popularSearches')}
                    </Text>
                    <View style={styles.recoveryChips}>
                      {recoveryTerms.map((term) => (
                        <AnimatedPressable
                          key={term}
                          onPress={() => onSelectRecoveryTerm(term)}
                          accessibilityRole="button"
                          accessibilityLabel={t('empty.searchTermA11y', { term })}
                          style={styles.intentChipVisual}
                          activeOpacity={0.7}
                          hitSlop={HitSlop.around(8)}
                        >
                          <Text style={chipStyles.chipText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                            {term}
                          </Text>
                        </AnimatedPressable>
                      ))}
                    </View>
                  </View>
                ) : null}
              </>
            )}
          </View>
        ) : (
          <PinterestMasonryGrid
            items={units}
            onItemPress={onListingPress}
            onLookPress={onLookPress}
            onPosterPress={onPosterPress}
            onMoodboardPress={onMoodboardPress}
            numColumns={gridColumns}
            scrollRef={itemsRef}
            onScroll={onItemsScroll}
            onScrollBeginDrag={onItemsScrollBeginDrag}
            onLoad={onItemsLoad}
            onItemSaveToggle={onItemSaveToggle}
            onItemSaveLongPress={onItemSaveLongPress}
            onListingLongPress={onListingLongPress}
            isItemSaved={isItemSaved}
            onEndReached={onEndReached}
            isLoadingMore={isLoadingMore}
            hasMore={hasMore ?? false}
            listHeaderComponent={resultsHeader}
            listFooterAccessory={pageFailureFooter}
          />
        )
      ) : null}

      {searchScope === 'items' ? null : (
        isSearchingPeople && peopleResults.length === 0 ? (
          <DiscoveryPeopleSkeleton />
        ) : isOffline && peopleResults.length === 0 ? (
          // Same honest offline state as the items lane — one system.
          <View style={styles.stateWrap}>
            <FlagshipState variant="offline" onAction={onRetryPeople} />
          </View>
        ) : peopleError && peopleResults.length === 0 ? (
          <View style={styles.stateWrap}>
            <FlagshipState
              variant="error"
              icon="cloud-offline-outline"
              title={t('errors.peopleSearchUnavailable')}
              subtitle={peopleError}
              actionLabel={t('common:buttons.retry')}
              onAction={onRetryPeople}
            />
          </View>
        ) : peopleResults.length === 0 ? (
          <View style={styles.stateWrap}>
            <FlagshipState
              variant="empty"
              icon="people-outline"
              title={t('empty.noPeopleTitle')}
              subtitle={t('empty.noPeopleHint')}
            />
          </View>
        ) : (
          // People results scroll independently of the scope bar. The screen
          // mounts with scrollEnabled={false}, so a plain View here clipped
          // every row past the first viewport. It is now a real windowed rail —
          // the server answers page by page and the list grows as it scrolls —
          // so it is virtualized like every other people rail in the app
          // (PublicProfileConnectionsSheet) rather than rendering every match.
          <FlashList
            ref={peopleRef}
            data={peopleResults}
            keyExtractor={(user) => user.id}
            renderItem={renderPeopleRow}
            onEndReached={onEndReachedPeople}
            onEndReachedThreshold={ListPrefetch.roster}
            onScroll={onPeopleScroll}
            onScrollBeginDrag={onPeopleScrollBeginDrag}
            onLoad={onPeopleLoad}
            scrollEventThrottle={16}
            ListFooterComponent={peoplePageError ? (
              <ListPaginationFooter
                state="error"
                // The reason the window actually gave, when it gave one — the
                // same rule the items rail follows. The locale copy is only the
                // fallback for a failure that carried no words.
                labels={{ ...peopleFooterLabels, failed: peoplePageError }}
                onRetry={onRetryPeoplePage ?? NOOP}
              />
            ) : peopleIsLoadingMore ? (
              <ListPaginationFooter
                state="loading"
                labels={peopleFooterLabels}
                onRetry={NOOP}
              />
            ) : null}
            style={styles.peopleScroll}
            contentContainerStyle={styles.peopleList}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          />
        )
      )}
    </View>
  );
}
