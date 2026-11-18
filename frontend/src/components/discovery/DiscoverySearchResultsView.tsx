import React, { useMemo, useRef } from 'react';
import { View, Text, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { FlagshipState } from '../flagship';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { PinterestMasonryGrid } from '../discover/PinterestMasonryGrid';
import { MasonrySkeleton } from '../skeletons/MasonrySkeleton';
import { DiscoveryPeopleResultRow } from './DiscoveryPeopleResultRow';
import { DiscoveryPeopleSkeleton } from './DiscoveryPeopleSkeleton';
import { createUnifiedDiscoveryStyles, DISCOVERY_GRID_PADDING } from '../../presentation/unifiedDiscoveryStyles';
import { Control, FeedLayout, FontFamily, Radius, Space, HitSlop } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useHaptic } from '../../hooks/useHaptic';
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

// Applied-filter chip rail — hairline outline chips, one per active filter
// dimension, each fully removable (eBay grammar: every applied filter is a
// visible, individually dismissable chip — never a read-only "N applied"
// line). The rail scrolls horizontally; a trailing text action clears all.
const createFilterChipStyles = (colors: ThemeColors) => StyleSheet.create({
  chipRailContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: DISCOVERY_GRID_PADDING,
    paddingVertical: Space.sm },
  chipRailWrap: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.smPlus,
    minHeight: Control.chromeCompact,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  chipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    color: colors.textSecondary },
  clearAll: {
    paddingHorizontal: Space.xs,
    minHeight: Control.chromeCompact,
    justifyContent: 'center' },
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
  searchScope,
  searchError,
  pageError,
  onRetryPage,
  onRetry,
  onScopeChange,
  activeFilterCount,
  onOpenFilters,
  onClearFilters,
  appliedFilters,
  onRemoveFilter,
  usedFallback,
  resultCount,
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
  isItemSaved }: {
  units: DiscoveryFeedUnit[];
  isSearching: boolean;
  isSearchingPeople: boolean;
  peopleResults: UserSearchResult[];
  /** People-scope request failure — rendered as an error+retry state, never
   *  disguised as "No people found". */
  peopleError?: string | null;
  onRetryPeople?: () => void;
  searchScope: 'items' | 'people';
  /** Initial-load failure — renders the full error state when no results
   *  are on screen. */
  searchError: string | null;
  /** Append-page failure on a populated list — renders the failed-page
   *  retry strip at the bottom of the results (FRESH-03). */
  pageError?: string | null;
  /** Re-issues the exact page that failed (page state only advances on a
   *  successful append, so the retried request is identical). */
  onRetryPage?: () => void;
  onRetry: () => void;
  onScopeChange: (s: 'items' | 'people') => void;
  activeFilterCount: number;
  onOpenFilters: () => void;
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
  /** Loaded result count — displayed with a trailing "+" while more pages
   *  may exist (the search API is page-based and reports no total). */
  resultCount?: number;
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
  isItemSaved?: (listingId: string) => boolean;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('search');
  const { formatFromFiat } = useFormattedPrice();
  const haptic = useHaptic();
  const styles = useMemo(() => createUnifiedDiscoveryStyles(colors), [colors]);
  const pageFailureStyles = useMemo(() => createPageFailureStyles(colors), [colors]);
  const chipStyles = useMemo(() => createFilterChipStyles(colors), [colors]);
  const scrollRef = useRef<any>(null);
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

  // Quiet results meta — count (partial-labelled while more pages may exist)
  // plus the retrieval-fallback note when the backend widened the match.
  const resultsHeader =
    (resultCount ?? 0) > 0 || usedFallback ? (
      <View style={styles.resultsMetaWrap}>
        {usedFallback ? (
          <Text style={styles.resultsMetaText} numberOfLines={2}>
            {t('results.fallbackNote')}
          </Text>
        ) : null}
        {(resultCount ?? 0) > 0 ? (
          <Text style={styles.resultsMetaText} numberOfLines={1}>
            {hasMore
              ? t('results.countMore', { count: resultCount })
              : resultCount === 1
                ? t('resultCount.singular', { count: resultCount })
                : t('resultCount.plural', { count: resultCount })}
          </Text>
        ) : null}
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
      {/* Scope tabs — Items | People. Each tab declares the 48pt row box
          (`scopeTab`); hitSlop stays off so the wide targets never reach
          under the save/filter actions beside them. */}
      <View style={styles.scopeBar}>
        <AnimatedPressable
          onPress={() => onScopeChange('items')}
          style={[styles.scopeTab, searchScope === 'items' && styles.scopeTabActive]}
          accessibilityRole="button"
          accessibilityState={{ selected: searchScope === 'items' }}
          activeOpacity={0.7}
          // The scope tab draws the 48pt row box its style declares
          // (unifiedDiscoveryStyles.ts:183-188); its clearance is computed from that box.
          hitSlop={HitSlop.around(Control.row)}
        >
          <Text style={[styles.scopeTabText, searchScope === 'items' && styles.scopeTabTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('scope.items')}
          </Text>
          {searchScope === 'items' && <View style={styles.scopeIndicator} />}
        </AnimatedPressable>
        <AnimatedPressable
          onPress={() => onScopeChange('people')}
          style={[styles.scopeTab, searchScope === 'people' && styles.scopeTabActive]}
          accessibilityRole="button"
          accessibilityState={{ selected: searchScope === 'people' }}
          activeOpacity={0.7}
          hitSlop={HitSlop.around(Control.row)}
        >
          <Text style={[styles.scopeTabText, searchScope === 'people' && styles.scopeTabTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('scope.people')}
          </Text>
          {searchScope === 'people' && <View style={styles.scopeIndicator} />}
        </AnimatedPressable>

        {/* Save-search — persist the current query + filters with match
            alerts. Quiet glyph button; filled when already saved. */}
        {searchScope === 'items' && onSaveSearch ? (
          <AnimatedPressable
            onPress={onSaveSearch}
            style={styles.scopeAction}
            accessibilityRole="button"
            accessibilityLabel={isSearchSaved ? t('saveSearch.saved') : t('saveSearch.save')}
            accessibilityHint={t('saveSearch.hint')}
            accessibilityState={{ selected: isSearchSaved === true }}
            hitSlop={HitSlop.around(IconSize.sm)}
            activeOpacity={0.6}
          >
            <AppIcon
              name="bookmark"
              focused={isSearchSaved}
              size={IconSize.sm}
              color={isSearchSaved ? 'brand' : 'textSecondary'}
              accessible={false}
            />
          </AnimatedPressable>
        ) : null}

        {/* Filter entry point — only meaningful for item results. */}
        {searchScope === 'items' && (
          <AnimatedPressable
            onPress={onOpenFilters}
            style={styles.filterTrigger}
            accessibilityRole="button"
            accessibilityLabel={activeFilterCount > 0 ? t('filters.a11yTriggerWithCount', { count: activeFilterCount }) : t('filters.a11yTrigger')}
            accessibilityHint={t('filters.openSheetHint')}
            hitSlop={HitSlop.around(IconSize.sm)}
            activeOpacity={0.7}
          >
            <AppIcon name="options-outline" size={IconSize.sm} color={activeFilterCount > 0 ? 'brand' : 'textSecondary'} accessible={false} />
            <Text style={[styles.filterTriggerText, activeFilterCount > 0 && styles.filterTriggerTextActive]}>
              {activeFilterCount > 0 ? t('filters.triggerWithCount', { count: activeFilterCount }) : t('filters.trigger')}
            </Text>
          </AnimatedPressable>
        )}
      </View>

      {/* Applied filters — when the caller supplies the values + remover,
          every dimension is an individually removable chip (a tap on a chip
          removes exactly that filter); otherwise a read-only summary row
          with a clear-all action. Either way the row only exists while
          filters are applied. */}
      {searchScope === 'items' && activeFilterCount > 0 ? (
        filterChips.length > 0 ? (
          <View style={chipStyles.chipRailWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={chipStyles.chipRailContent}
            >
              {filterChips.map((chip) => (
                <AnimatedPressable
                  key={chip.key}
                  style={chipStyles.chip}
                  onPress={() => {
                    haptic.light();
                    chip.onRemove();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={chip.a11y}
                  hitSlop={HitSlop.around(IconSize.micro)}
                  activeOpacity={0.7}
                >
                  <Text style={chipStyles.chipText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                    {chip.label}
                  </Text>
                  <AppIcon name="close" size={IconSize.micro} color="textSecondary" accessible={false} />
                </AnimatedPressable>
              ))}
              <AnimatedPressable
                style={chipStyles.clearAll}
                onPress={onClearFilters}
                accessibilityRole="button"
                accessibilityLabel={t('common:filters.clearAllA11y')}
                hitSlop={HitSlop.around(IconSize.micro)}
                activeOpacity={0.7}
              >
                <Text style={chipStyles.clearAllText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('common:buttons.clearAll')}
                </Text>
              </AnimatedPressable>
            </ScrollView>
          </View>
        ) : (
          <View style={styles.activeFiltersRow}>
            <Text style={styles.activeFiltersText} numberOfLines={1}>
              {t('filters.a11yTriggerWithCount', { count: activeFilterCount })}
            </Text>
            <AnimatedPressable
              onPress={onClearFilters}
              accessibilityRole="button"
              accessibilityLabel={t('common:filters.clearAllA11y')}
              hitSlop={HitSlop.around(IconSize.micro)}
              activeOpacity={0.7}
            >
              <Text style={styles.clearFiltersText}>{t('common:buttons.clearAll')}</Text>
            </AnimatedPressable>
          </View>
        )
      ) : null}

      {searchScope === 'items' ? (
        isSearching && units.length === 0 ? (
          // Skeleton, not a spinner — the loading frame matches the final
          // masonry geometry so results land without a layout shift.
          <MasonrySkeleton numColumns={gridColumns} itemCount={9} />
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
              <FlagshipState
                variant="empty"
                icon="search-outline"
                title={t('empty.noItemsTitle')}
                subtitle={t('empty.noItemsHint')}
                actionLabel={onClearSearch ? t('empty.backToDiscovery') : undefined}
                onAction={onClearSearch}
              />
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
            scrollRef={scrollRef}
            onItemSaveToggle={onItemSaveToggle}
            onItemSaveLongPress={onItemSaveLongPress}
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
          // every row past the first viewport — up to 20 matches returned,
          // ~9 reachable. The list is bounded (searchUsers caps at 20), so a
          // ScrollView keeps the row grammar without a second virtualized
          // list beside the items grid.
          <ScrollView
            style={styles.peopleScroll}
            contentContainerStyle={styles.peopleList}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {peopleResults.map((user) => (
              <DiscoveryPeopleResultRow
                key={user.id}
                user={user}
                onPress={() => onUserPress(user.id)}
              />
            ))}
          </ScrollView>
        )
      )}
    </View>
  );
}
