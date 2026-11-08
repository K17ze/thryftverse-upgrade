import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  Pressable,
  useWindowDimensions } from 'react-native';
// Note: ScrollView is retained for the horizontal subcategory rail only.
// The vertical scroll surface is owned by the FlashList inside PinterestMasonryGrid.
import { RouteProp, useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { useTaxonomy } from '../context/TaxonomyContext';
import { AppIcon } from '../components/common/AppIcon';
import { useBackendData } from '../context/BackendDataContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useAppTheme } from '../theme/ThemeContext';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { EmptyState } from '../components/EmptyState';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { PinterestMasonryGrid } from '../components/discover/PinterestMasonryGrid';
import { DISCOVERY_GRID_PADDING } from '../components/discovery/unifiedDiscoveryStyles';
import { MasonrySkeleton } from '../components/skeletons/MasonrySkeleton';
import { FilterAppliedRail, type AppliedFilterChip } from '../components/filters/FilterAppliedRail';
import { getContextualSortOptions, type SortOption } from '../components/filters/filterTypes';
import { RootStackParamList } from '../navigation/types';
import { openProductDetail } from '../platform/product/openProductDetail';
import { ChromeGeometry, Space, Typography, Control, Stroke, Radius, HitSlop, FeedLayout } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { useStore } from '../store/useStore';
import { useHaptic } from '../hooks/useHaptic';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useSaveToCollectionPicker } from '../hooks/useSaveToCollectionPicker';
import { SaveToCollectionModal } from '../components/closet/SaveToCollectionModal';
import { IconSize } from '../theme/iconTokens';
import '../i18n/i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';

const normalize = (value?: string) =>
  (value ?? '').trim().toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-');

type CategoryDetailRoute = RouteProp<RootStackParamList, 'CategoryDetail'>;

export default function CategoryDetailScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<CategoryDetailRoute>();
  const { listings, isSyncing, lastError, refreshListings, hasMore, isLoadingMore, loadMoreListings } = useBackendData();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const { formatFromFiat } = useFormattedPrice();
  const reducedMotionEnabled = useReducedMotion();
  const { width: windowWidth } = useWindowDimensions();
  // Columns come from the published ladder (FeedLayout.columnsFor —
  // VNT-024/059), same as BrowseScreen: phones hold two columns.
  const gridColumns = FeedLayout.columnsFor(windowWidth);
  const categoryId = route.params?.categoryId as string | undefined;
  // Context-scoped filters: this surface owns the `category:<id>` bucket so
  // its filter state never leaks into Browse/Search surfaces (or vice versa).
  const isFocused = useIsFocused();
  useEffect(() => {
    if (isFocused && categoryId) {
      useStore.getState().activateBrowseContext(`category:${categoryId}`);
    }
  }, [isFocused, categoryId]);
  const browseFilters = useStore((state) => state.browseFilters);
  const updateBrowseFilters = useStore((state) => state.updateBrowseFilters);
  const haptic = useHaptic();
  const isSavedProduct = useStore((state) => state.isSavedProduct);
  // Two-tier save: tap = quick-save, long-press = file to a collection.
  // The hook also owns the one-shot "Add to a list" teaching toast.
  const { savePickerItemId, handleQuickSave, handleSaveLongPress, closeSavePicker } = useSaveToCollectionPicker();
  const { categories } = useTaxonomy();
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  const handleSortSelect = useCallback((sortValue: SortOption) => {
    updateBrowseFilters({ sort: sortValue });
    setSortMenuOpen(false);
  }, [updateBrowseFilters]);

  // Same applied-filter definition the browse surface uses — the offers and
  // rating facets count here too, or a rating-only filter would look
  // unapplied on this screen while narrowing the grid.
  const hasActiveFilters =
    browseFilters.brands.length > 0 ||
    browseFilters.sizes.length > 0 ||
    browseFilters.condition !== 'Any' ||
    browseFilters.priceMin != null ||
    browseFilters.priceMax != null ||
    browseFilters.openToOffers === true ||
    browseFilters.minSellerRating != null;

  // Filtered-empty vs regular-empty: facets, the route-unrelated query and
  // a non-default sort all mean "the grid was narrowed", matching
  // useBrowseFilterStatus's hasAnyFiltering.
  const hasAnyFiltering =
    hasActiveFilters ||
    browseFilters.query.trim().length > 0 ||
    browseFilters.sort !== 'Recommended';

  const handleClearFilters = useCallback(() => {
    updateBrowseFilters({
      query: '',
      sort: 'Recommended',
      brands: [],
      sizes: [],
      condition: 'Any',
      priceMin: null,
      priceMax: null,
      openToOffers: false,
      minSellerRating: null });
  }, [updateBrowseFilters]);

  // Stable paging callback — an inline arrow would hand FlashList a new
  // onEndReached every render.
  const handleLoadMore = useCallback(() => {
    void loadMoreListings();
  }, [loadMoreListings]);

  const category = useMemo(() => {
    const target = normalize(categoryId);
    return categories
      .filter((candidate) => candidate.parentId === null)
      .find(
        (candidate) =>
          normalize(candidate.id) === target || normalize(candidate.name) === target
      );
  }, [categoryId, categories]);

  // Canonical sort vocabulary — the same contextual option list the filter
  // sheet and the browse sort menu read (labels + the auction-only
  // 'Ending soon'), so one persisted sort value never shows two names.
  const sortOptions = React.useMemo(
    () => (category ? getContextualSortOptions(category.id, browseFilters.query) : []),
    [category, browseFilters.query],
  );

  const subcategories = useMemo(
    () => (category ? categories.filter((candidate) => candidate.parentId === category.id) : []),
    [category, categories],
  );

  const gridData = useMemo(() => {
    if (!category) return [];
    const categoryTokens = new Set([
      normalize(category.id),
      normalize(category.name),
      ...subcategories.flatMap((subcategory) => [
        normalize(subcategory.id),
        normalize(subcategory.name),
      ]),
    ]);

    const selectedBrands = new Set(browseFilters.brands.map((brand) => brand.toLowerCase()));
    const selectedSizes = new Set(browseFilters.sizes.map((size) => size.toLowerCase()));

    const filtered = listings.filter((listing) => {
      const categoryToken = normalize(listing.category);
      const subcategoryToken = normalize(listing.subcategory ?? undefined);
      if (!(categoryTokens.has(categoryToken) || categoryTokens.has(subcategoryToken))) {
        return false;
      }

      // Apply browse filters
      if (selectedBrands.size > 0 && !selectedBrands.has(listing.brand?.toLowerCase() ?? '')) {
        return false;
      }
      if (selectedSizes.size > 0 && !selectedSizes.has(listing.size?.toLowerCase() ?? '')) {
        return false;
      }
      if (browseFilters.condition !== 'Any' && listing.condition !== browseFilters.condition) {
        return false;
      }
      if (browseFilters.priceMin != null && listing.price < browseFilters.priceMin) return false;
      if (browseFilters.priceMax != null && listing.price > browseFilters.priceMax) return false;

      // "Open to offers" — same predicate as the server and the filter
      // sheet's count: only an explicit false excludes (absent = accepting).
      if (browseFilters.openToOffers && listing.acceptsOffers === false) return false;

      // Seller-rating floor — strict, same as the server: unrated sellers
      // never pass a floor, even 0.
      if (browseFilters.minSellerRating != null) {
        const sellerRating = listing.seller?.rating;
        if (sellerRating == null || !Number.isFinite(sellerRating) || sellerRating < browseFilters.minSellerRating) return false;
      }

      return true;
    });

    // Apply sort
    const sorted = [...filtered];
    switch (browseFilters.sort) {
      case 'Price: Low to High':
        sorted.sort((a, b) => a.price - b.price);
        break;
      case 'Price: High to Low':
        sorted.sort((a, b) => b.price - a.price);
        break;
      case 'Newest':
        sorted.sort((a, b) => {
          const aDate = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const bDate = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return bDate - aDate;
        });
        break;
      case 'Ending soon':
        // Auction end-time ascending; listings without an end time sink to
        // the tail rather than pretending to be ending.
        sorted.sort((a, b) => {
          const aEnd = a.auctionEndsAt ? new Date(a.auctionEndsAt).getTime() : Number.POSITIVE_INFINITY;
          const bEnd = b.auctionEndsAt ? new Date(b.auctionEndsAt).getTime() : Number.POSITIVE_INFINITY;
          return aEnd - bEnd;
        });
        break;
      case 'Most liked':
      case 'Recommended':
      default:
        sorted.sort((a, b) => b.likes - a.likes);
        break;
    }

    return sorted;
  }, [category, subcategories, listings, browseFilters.brands, browseFilters.sizes, browseFilters.condition, browseFilters.sort, browseFilters.priceMin, browseFilters.priceMax, browseFilters.openToOffers, browseFilters.minSellerRating]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        content: {
          flex: 1 },
        summary: {
          paddingHorizontal: DISCOVERY_GRID_PADDING,
          paddingTop: Space.xs,
          paddingBottom: Space.sm,
          gap: Space.xs },
        count: {
          color: colors.textPrimary,
          fontFamily: Typography.family.semibold,
          fontSize: TypographyV2.body.size,
          lineHeight: TypographyV2.body.lineHeight },
        categoryRail: {
          paddingHorizontal: DISCOVERY_GRID_PADDING,
          // Grids need the full scroll-bottom clearance (bar + safe-area) or
          // the last product row sits under the floating tab bar.
          paddingBottom: ChromeGeometry.scrollBottomInset,
          gap: Space.sm },
        categoryChip: {
          paddingHorizontal: Space.smPlus,
          paddingVertical: Space.sm,
          borderRadius: Radius.full,
          backgroundColor: colors.surface,
          borderWidth: Stroke.hairline,
          borderColor: colors.border,
          minHeight: Control.chrome,
          alignItems: 'center',
          justifyContent: 'center' },
        categoryChipText: {
          color: colors.textPrimary,
          fontFamily: Typography.family.medium,
          fontSize: TypographyV2.meta.size },
        filterBar: {
          paddingBottom: Space.sm },
        filterRow: {
          paddingHorizontal: DISCOVERY_GRID_PADDING,
          gap: Space.sm,
          alignItems: 'center' },
        filterPill: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.xsSm,
          paddingHorizontal: Space.smPlus,
          paddingVertical: Space.sm,
          borderRadius: Radius.full,
          backgroundColor: 'transparent',
          minHeight: Control.chrome },
        filterPillActive: {
          backgroundColor: colors.surfaceAlt },
        filterPillText: {
          color: colors.textMuted,
          fontSize: TypographyV2.meta.size,
          fontFamily: TypographyV2.meta.fontFamily },
        filterPillTextActive: {
          color: colors.textPrimary,
          fontFamily: Typography.family.semibold },
        sortMenu: {
          marginHorizontal: DISCOVERY_GRID_PADDING,
          marginBottom: Space.sm,
          borderRadius: Radius.md,
          overflow: 'hidden',
          backgroundColor: colors.surface,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border },
        sortMenuItem: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingVertical: Space.smPlus,
          paddingHorizontal: Space.md,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border },
        sortMenuItemText: {
          fontSize: TypographyV2.body.size,
          fontFamily: TypographyV2.body.fontFamily,
          color: colors.textPrimary },
        sortMenuItemTextActive: {
          color: colors.brand,
          fontFamily: Typography.family.semibold },
        grid: {
          flex: 1,
          paddingTop: Space.xs },
        loadingWrap: {
          flex: 1 },
        emptyWrap: {
          flex: 1,
          minHeight: Space.xxl * 7 + Space.lg,
          justifyContent: 'center' } }),
    [colors]
  );

  // Applied-filter chips for the rail under the filter bar — the same
  // grammar the filter sheet's draft rail and the discovery results chips
  // use: one removable chip per committed facet value, trailing Clear all.
  const appliedChips = React.useMemo<AppliedFilterChip[]>(() => {
    const chips: AppliedFilterChip[] = [];
    const fiat = { displayMode: 'fiat' as const };

    for (const brand of browseFilters.brands) {
      chips.push({
        key: `brand:${brand}`,
        label: brand,
        a11yRemoveLabel: t('applied.removeA11y', { value: brand }),
        onRemove: () => updateBrowseFilters({ brands: browseFilters.brands.filter((b) => b !== brand) }) });
    }
    for (const size of browseFilters.sizes) {
      chips.push({
        key: `size:${size}`,
        label: size,
        a11yRemoveLabel: t('applied.removeA11y', { value: size }),
        onRemove: () => updateBrowseFilters({ sizes: browseFilters.sizes.filter((s) => s !== size) }) });
    }
    if (browseFilters.condition !== 'Any') {
      chips.push({
        key: 'condition',
        label: browseFilters.condition,
        a11yRemoveLabel: t('applied.removeA11y', { value: browseFilters.condition }),
        onRemove: () => updateBrowseFilters({ condition: 'Any' }) });
    }
    if (browseFilters.minSellerRating != null) {
      const ratingLabel = t('applied.sellerRating', { rating: String(browseFilters.minSellerRating) });
      chips.push({
        key: 'sellerRating',
        label: ratingLabel,
        a11yRemoveLabel: t('applied.removeA11y', { value: ratingLabel }),
        onRemove: () => updateBrowseFilters({ minSellerRating: null }) });
    }
    if (browseFilters.priceMin != null || browseFilters.priceMax != null) {
      const minText = browseFilters.priceMin != null ? formatFromFiat(browseFilters.priceMin, 'GBP', fiat) : null;
      const maxText = browseFilters.priceMax != null ? formatFromFiat(browseFilters.priceMax, 'GBP', fiat) : null;
      const priceLabel =
        minText != null && maxText != null
          ? t('applied.priceRange', { min: minText, max: maxText })
          : minText != null
            ? t('applied.priceOver', { min: minText })
            : t('applied.priceUnder', { max: maxText ?? '' });
      chips.push({
        key: 'price',
        label: priceLabel,
        a11yRemoveLabel: t('applied.removeA11y', { value: priceLabel }),
        onRemove: () => updateBrowseFilters({ priceMin: null, priceMax: null }) });
    }
    if (browseFilters.openToOffers) {
      const offersLabel = t('openToOffers');
      chips.push({
        key: 'openToOffers',
        label: offersLabel,
        a11yRemoveLabel: t('applied.removeA11y', { value: offersLabel }),
        onRemove: () => updateBrowseFilters({ openToOffers: false }) });
    }
    return chips;
  }, [browseFilters, updateBrowseFilters, t, formatFromFiat]);

  if (!category) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
        header={<FlagshipHeader title="Category" onBack={() => navigation.goBack()} />}
      >
        <EmptyState
          icon="grid-outline"
          title="Category unavailable"
          subtitle="This category may have moved. Browse the current marketplace categories instead."
          ctaLabel="Browse marketplace"
          onCtaPress={() =>
            navigation.replace('Browse', { categoryId: 'all', title: 'Browse' })
          }
        />
      </FlagshipScreen>
    );
  }

  const listingCountText = `${gridData.length} ${gridData.length === 1 ? 'listing' : 'listings'}`;
  // Canonical sort label — the same string the sort menu and the filter
  // sheet show for the persisted value.
  const displaySort: string =
    sortOptions.find((opt) => opt.value === browseFilters.sort)?.label ?? browseFilters.sort;

  return (
    <FlagshipScreen
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      header={
        <FlagshipHeader
          title={category.name}
          subtitle={listingCountText}
          onBack={() => navigation.goBack()}
          rightAction={
            <AnimatedPressable
              style={{ width: Control.hit, height: Control.hit, alignItems: 'center', justifyContent: 'center' }}
              onPress={() => navigation.navigate('UnifiedDiscovery')}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Search listings"
              hitSlop={HitSlop.around(IconSize.md)}
            >
              <AppIcon concept="search" variant="filled" size="md" color="textPrimary" decorative />
            </AnimatedPressable>
          }
        />
      }
    >
      <View style={styles.content}>
        {/* Subcategory chips — pill-style */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryRail}
        >
          {subcategories.map((subcategory) => (
            <AnimatedPressable
              key={subcategory.id}
              style={styles.categoryChip}
              onPress={() =>
                navigation.navigate('Browse', {
                  categoryId: category.id,
                  subcategoryId: subcategory.id,
                  title: subcategory.name })
              }
              activeOpacity={0.7}
              scaleValue={0.97}
              accessibilityRole="button"
              accessibilityLabel={`Browse ${subcategory.name}`}
            >
              <Text style={styles.categoryChipText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{subcategory.name}</Text>
            </AnimatedPressable>
          ))}
        </ScrollView>

        {/* Sort/filter bar — pill-style matching discovery category bar */}
        <View style={styles.filterBar}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            <AnimatedPressable
              style={[styles.filterPill, hasActiveFilters && styles.filterPillActive]}
              onPress={() => navigation.navigate('Filter', { categoryId: category.id, title: category.name })}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Open filters"
              accessibilityState={{ selected: hasActiveFilters }}
              accessibilityHint={hasActiveFilters ? 'Filters are applied' : 'Opens filter options'}
            >
              <AppIcon name="options" size="xs" color={hasActiveFilters ? 'textPrimary' : 'textMuted'} decorative />
              <Text style={[styles.filterPillText, hasActiveFilters && styles.filterPillTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {hasActiveFilters ? 'Filter on' : 'Filter'}
              </Text>
            </AnimatedPressable>
            <AnimatedPressable
              style={[styles.filterPill, browseFilters.sort !== 'Recommended' && styles.filterPillActive]}
              onPress={() => setSortMenuOpen((v) => !v)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`Sort by ${displaySort}`}
              accessibilityState={{ expanded: sortMenuOpen }}
            >
              <AppIcon concept="sort" variant="filled" size="xs" color={browseFilters.sort !== 'Recommended' ? 'textPrimary' : 'textMuted'} decorative />
              <Text style={[styles.filterPillText, browseFilters.sort !== 'Recommended' && styles.filterPillTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {displaySort}
              </Text>
              <AppIcon concept={sortMenuOpen ? 'chevron-up' : 'chevron-down'} size="micro" color={browseFilters.sort !== 'Recommended' ? 'textPrimary' : 'textMuted'} decorative />
            </AnimatedPressable>
            {browseFilters.condition !== 'Any' && (
              <AnimatedPressable
                style={[styles.filterPill, styles.filterPillActive]}
                onPress={() => navigation.navigate('Filter', { categoryId: category.id, title: category.name })}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Condition: ${browseFilters.condition}`}
              >
                <Text style={[styles.filterPillText, styles.filterPillTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{browseFilters.condition}</Text>
              </AnimatedPressable>
            )}
          </ScrollView>
        </View>

        {/* Committed-filter chips — same rail grammar as the filter sheet's
            draft rail; self-hides when no facet is applied. */}
        <FilterAppliedRail chips={appliedChips} onClearAll={handleClearFilters} />

        {sortMenuOpen ? (
          <View style={styles.sortMenu}>
            {sortOptions.map((opt, idx) => {
              const isActive = browseFilters.sort === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => handleSortSelect(opt.value)}
                  style={[styles.sortMenuItem, idx === sortOptions.length - 1 && { borderBottomWidth: 0 }]}
                  // Sort options are a single-select list: radio + checked,
                  // matching BrowseSortMenu. A button's `selected` state is
                  // not voiced for this pattern, so the active sort was silent.
                  accessibilityRole="radio"
                  accessibilityLabel={opt.accessibilityLabel}
                  accessibilityState={{ checked: isActive }}
                >
                  <Text style={[styles.sortMenuItemText, isActive && styles.sortMenuItemTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {opt.label}
                  </Text>
                  {isActive ? <AppIcon concept="check" size="sm" color="brand" decorative /> : null}
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {isSyncing && gridData.length === 0 ? (
          // Same loading frame as Browse/discovery — the shared skeleton
          // derives column width from the same padding/gap constants the
          // real grid reads, so the frame does not settle on swap.
          <View style={styles.loadingWrap}>
            <MasonrySkeleton numColumns={gridColumns} />
          </View>
        ) : gridData.length > 0 ? (
          <Reanimated.View entering={reducedMotionEnabled ? undefined : FadeIn.duration(Motion.transitions.listItem.duration)} style={styles.grid}>
            <PinterestMasonryGrid
              items={gridData}
              onPressItem={(item, initialMediaUri) =>
                openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, initialMediaUri, sourceSurface: 'CategoryDetail' })
              }
              numColumns={gridColumns}
              onItemSaveToggle={handleQuickSave}
              onItemSaveLongPress={handleSaveLongPress}
              isItemSaved={isSavedProduct}
              hasMore={hasMore}
              isLoadingMore={isLoadingMore}
              onEndReached={handleLoadMore}
              enableImagePrefetch
            />
          </Reanimated.View>
        ) : hasAnyFiltering ? (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="filter-outline"
              title="No items match your filters"
              subtitle="Try adjusting your filters or clearing them."
              ctaLabel="Clear filters"
              onCtaPress={handleClearFilters}
            />
          </View>
        ) : (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon={lastError ? 'cloud-offline-outline' : 'shirt-outline'}
              title={lastError ? 'Couldn’t load listings' : 'No listings yet'}
              subtitle={
                lastError
                  ? 'Check your connection and try loading this category again.'
                  : `New ${category.name.toLocaleLowerCase()} listings will appear here as sellers publish them.`
              }
              ctaLabel={lastError ? 'Try again' : 'Browse all'}
              onCtaPress={
                lastError
                  ? refreshListings
                  : () =>
                      navigation.navigate('Browse', {
                        categoryId: 'all',
                        title: 'Browse' })
              }
            />
          </View>
        )}
      </View>

      {/* ── Save-to-collection picker — long-press a tile bookmark ── */}
      <SaveToCollectionModal
        visible={savePickerItemId !== null}
        itemId={savePickerItemId ?? ''}
        onClose={closeSavePicker}
      />
    </FlagshipScreen>
  );
}

