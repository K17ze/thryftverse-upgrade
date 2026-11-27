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
import { normalizeTaxonomyToken as normalize } from '../contracts/taxonomy';
import { branchTokens,
  buildCategoryIndex,
  childrenOf,
  findRowByToken,
  parentOf,
  resolveSectionInBranch,
  rootOf } from '../utils/categoryTree';
import { AppIcon } from '../components/common/AppIcon';
import { useBackendData } from '../context/BackendDataContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useAppTheme } from '../theme/ThemeContext';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { EmptyState } from '../components/EmptyState';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { PinterestMasonryGrid } from '../components/discover/PinterestMasonryGrid';
import { DISCOVERY_GRID_PADDING } from '../presentation/unifiedDiscoveryStyles';
import { MasonrySkeleton } from '../components/skeletons/MasonrySkeleton';
import { FilterAppliedRail, type AppliedFilterChip } from '../components/filters/FilterAppliedRail';
import type { SortOption } from '../components/filters/filterTypes';
import { useContextualSortOptions } from '../components/filters/useContextualSortOptions';
import { RootStackParamList } from '../navigation/types';
import { openProductDetail } from '../platform/product/openProductDetail';
import { ChromeGeometry, Space, Typography, Control, Stroke, Radius, HitSlop, FeedLayout } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { useStore } from '../store/useStore';
import { useHaptic } from '../hooks/useHaptic';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useSaveToCollectionPicker } from '../hooks/useSaveToCollectionPicker';
import { SaveToCollectionModal } from '../components/ui/SaveToCollectionModal';
import { IconSize } from '../theme/iconTokens';
import '../i18n/i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';

type CategoryDetailRoute = RouteProp<RootStackParamList, 'CategoryDetail'>;

export default function CategoryDetailScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<CategoryDetailRoute>();
  const { listings, isSyncing, lastError, refreshListings, hasMore, isLoadingMore, loadMoreError, loadMoreListings, retryLoadMoreListings } = useBackendData();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  // The category surface shares Browse's states verbatim — the same words for
  // an empty category, the same search control, the same filter pill grammar.
  const { t: browseT } = useAppTranslation('browse');
  const { formatFromFiat } = useFormattedPrice();
  const reducedMotionEnabled = useReducedMotion();
  const { width: windowWidth } = useWindowDimensions();
  // Columns come from the published ladder (FeedLayout.columnsFor —
  // VNT-024/059), same as BrowseScreen: phones hold two columns.
  const gridColumns = FeedLayout.columnsFor(windowWidth);
  const categoryId = route.params?.categoryId as string | undefined;
  // Context-scoped filters: this surface owns the `category:<id>` bucket so
  // its filter state never leaks into Browse/Search surfaces (or vice versa).
  // The bucket is activated below, once the route is resolved to the category
  // row that owns it — see the `category` memo.
  const isFocused = useIsFocused();
  const browseFilters = useStore((state) => state.browseFilters);
  const updateBrowseFilters = useStore((state) => state.updateBrowseFilters);
  const haptic = useHaptic();
  const isSavedProduct = useStore((state) => state.isSavedProduct);
  // Two-tier save: tap = quick-save, long-press = file to a collection.
  // The hook also owns the one-shot "Add to a list" teaching toast.
  const { savePickerItemId, savePickerPreview, handleQuickSave, handleSaveLongPress, closeSavePicker } = useSaveToCollectionPicker();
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

  /**
   * Resolve the category this page is addressed by.
   *
   * A route names a category by id or by display name, and — as the discovery
   * search's own suggestion test shows — it can name a *section* ("women-shoes")
   * rather than a top-level category. A category page is still owned by its
   * top-level row: that row carries the filter bucket, the listings scope and
   * the "All …" row the section came from. So a section request resolves up to
   * its owner and keeps the section as the narrowing, instead of rendering
   * "Category unavailable" for a category that exists.
   */
  const categoryIndex = useMemo(() => buildCategoryIndex(categories), [categories]);

  const requestedRoot = useMemo(
    () => findRowByToken(categoryIndex, categoryId),
    [categoryIndex, categoryId],
  );

  const category = useMemo(
    () => (requestedRoot ? rootOf(categoryIndex, requestedRoot) : undefined),
    [categoryIndex, requestedRoot],
  );

  // One filter bucket per category, whatever the route looked like: the whole
  // category page and a section narrowed from it are the same browsing
  // context, so narrowing never resets the buyer's filters and an unresolvable
  // route keeps whatever bucket it addressed before.
  useEffect(() => {
    const bucketId = category?.id ?? categoryId;
    if (isFocused && bucketId) {
      useStore.getState().activateBrowseContext(`category:${bucketId}`);
    }
  }, [isFocused, category?.id, categoryId]);

  /**
   * The section this page is narrowed to. It travels as a route param so Back
   * unwinds one section at a time — a drill-down inside a category behaves
   * like every other hierarchy in the app, and the category's sort, filters
   * and filter bucket stay intact across the narrowing. A value that is not
   * inside this category (a stale deep link, a renamed section) falls back to
   * the whole category: the page shows listings, never an empty grid.
   */
  const requestedSection = route.params?.subcategoryId ??
    // The route itself named a section: same narrowing, one param fewer.
    (requestedRoot && requestedRoot.parentId !== null ? requestedRoot.id : undefined);

  const activeNode = useMemo(
    () => (category ? resolveSectionInBranch(categoryIndex, category, requestedSection) : undefined),
    [category, categoryIndex, requestedSection],
  );

  // The rows the rail offers next. A narrowed row drills deeper when it has
  // children of its own; a leaf offers nothing and the rail is not rendered.
  const railRows = useMemo(
    () => (activeNode ? childrenOf(categoryIndex, activeNode) : []),
    [activeNode, categoryIndex],
  );

  // The row one step up: named on the rail so the buyer can see which whole
  // category the current section came from.
  const parentRow = useMemo(() => {
    if (!activeNode || !category || activeNode.id === category.id) return undefined;
    return parentOf(categoryIndex, activeNode);
  }, [activeNode, category, categoryIndex]);

  // Only a real narrowing travels to the filter sheet. The un-narrowed page's
  // active node IS the category, and sending that id as a subcategory would
  // make the sheet count a section named after the category — zero rows.
  const narrowedSectionId = parentRow ? activeNode?.id : undefined;

  // The whole branch of the row on screen: a listing filed deeper than the
  // section still belongs to it.
  const activeTokens = useMemo(
    () => (activeNode ? branchTokens(categoryIndex, activeNode) : new Set<string>()),
    [activeNode, categoryIndex],
  );

  // Canonical sort vocabulary — the same contextual list the filter sheet, the
  // browse bar and the search results sheet read, words included, so one
  // persisted sort value never shows two names. It is scoped to the section
  // actually on screen, because that is the listings the sort applies to.
  const sortOptions = useContextualSortOptions(
    activeNode?.id ?? 'search',
    browseFilters.query,
    browseFilters.sort);

  const gridData = useMemo(() => {
    if (!category) return [];
    const categoryTokens = activeTokens;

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
  }, [category, activeTokens, listings, browseFilters.brands, browseFilters.sizes, browseFilters.condition, browseFilters.sort, browseFilters.priceMin, browseFilters.priceMax, browseFilters.openToOffers, browseFilters.minSellerRating]);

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
        // The row the page is currently inside is filled — the same active
        // language the sort and filter pills use two rows below it. One
        // selection grammar per surface, not a second one.
        categoryChipActive: {
          backgroundColor: colors.surfaceAlt },
        categoryChipTextActive: {
          fontFamily: Typography.family.semibold },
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
        header={<FlagshipHeader title={browseT('category.title')} onBack={() => navigation.goBack()} />}
      >
        <EmptyState
          icon="grid-outline"
          title={browseT('category.unavailableTitle')}
          subtitle={browseT('category.unavailableBody')}
          ctaLabel={browseT('category.unavailableCta')}
          onCtaPress={() =>
            navigation.replace('Browse', { categoryId: 'all', title: 'Browse' })
          }
        />
      </FlagshipScreen>
    );
  }

  const listingCountText = browseT('header.shown', { count: gridData.length });
  // Canonical sort label — the same words the sort menu and the filter
  // sheet show for the persisted value.
  const displaySort: string =
    sortOptions.find((opt) => opt.value === browseFilters.sort)?.label ?? browseFilters.sort;

  return (
    <FlagshipScreen
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      header={
        <FlagshipHeader
          title={activeNode?.name ?? category.name}
          subtitle={listingCountText}
          onBack={() => navigation.goBack()}
          rightAction={
            <AnimatedPressable
              style={{ width: Control.hit, height: Control.hit, alignItems: 'center', justifyContent: 'center' }}
              onPress={() => navigation.navigate('UnifiedDiscovery')}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={browseT('header.searchA11y')}
              hitSlop={HitSlop.around(IconSize.md)}
            >
              <AppIcon concept="search" variant="filled" size="md" color="textPrimary" decorative />
            </AnimatedPressable>
          }
        />
      }
    >
      <View style={styles.content}>
        {/* Section rail — this page's own drill-down. A section narrows the
            category in place (pushed, so Back walks back out one section at a
            time and the sort, filters and filter bucket survive the trip)
            instead of handing the buyer to another surface. When narrowed, the
            row that came before it is named first so the page never loses the
            category it belongs to. A leaf category shows no rail at all. */}
        {railRows.length > 0 || parentRow ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryRail}
          >
            {parentRow ? (
              <AnimatedPressable
                key={`all:${parentRow.id}`}
                style={[styles.categoryChip, styles.categoryChipActive]}
                // Up one row of the tree, whatever brought the buyer here. If
                // that page is already in the stack this walks back to it; if
                // it is not, this page re-addresses itself. Either way the row
                // shows the category it names.
                onPress={() => navigation.navigate('CategoryDetail', { categoryId: parentRow.id })}
                activeOpacity={0.7}
                scaleValue={0.97}
                accessibilityRole="button"
                accessibilityLabel={browseT('category.railAll', { category: parentRow.name })}
                accessibilityHint={browseT('category.railAllHint', { category: parentRow.name })}
              >
                <Text style={[styles.categoryChipText, styles.categoryChipTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {browseT('category.railAll', { category: parentRow.name })}
                </Text>
              </AnimatedPressable>
            ) : null}
            {railRows.map((row) => (
              <AnimatedPressable
                key={row.id}
                style={styles.categoryChip}
                onPress={() =>
                  navigation.push('CategoryDetail', {
                    categoryId: category.id,
                    subcategoryId: row.id })
                }
                activeOpacity={0.7}
                scaleValue={0.97}
                accessibilityRole="button"
                accessibilityLabel={row.name}
                accessibilityHint={browseT('category.railNarrowHint', { subcategory: row.name })}
              >
                <Text style={styles.categoryChipText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{row.name}</Text>
              </AnimatedPressable>
            ))}
          </ScrollView>
        ) : null}

        {/* Sort/filter bar — pill-style matching discovery category bar */}
        <View style={styles.filterBar}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            <AnimatedPressable
              style={[styles.filterPill, hasActiveFilters && styles.filterPillActive]}
              onPress={() =>
                navigation.navigate('Filter', {
                  categoryId: category.id,
                  subcategoryId: narrowedSectionId,
                  title: activeNode?.name ?? category.name })}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={browseT('filterBar.openFiltersA11y')}
              accessibilityState={{ selected: hasActiveFilters }}
              accessibilityHint={hasActiveFilters ? browseT('filterBar.filtersAppliedHint') : browseT('filterBar.openFilterHint')}
            >
              <AppIcon name="options" size="xs" color={hasActiveFilters ? 'textPrimary' : 'textMuted'} decorative />
              <Text style={[styles.filterPillText, hasActiveFilters && styles.filterPillTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {hasActiveFilters ? browseT('filterBar.filterOn') : browseT('filterBar.filter')}
              </Text>
            </AnimatedPressable>
            <AnimatedPressable
              style={[styles.filterPill, browseFilters.sort !== 'Recommended' && styles.filterPillActive]}
              onPress={() => setSortMenuOpen((v) => !v)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={t('sortOptions.currentA11y', { label: displaySort })}
              accessibilityHint={t('sortOptions.openA11y')}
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
                onPress={() =>
                  navigation.navigate('Filter', {
                    categoryId: category.id,
                    subcategoryId: narrowedSectionId,
                    title: activeNode?.name ?? category.name })}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={browseT('filterBar.conditionA11y')}
                accessibilityHint={browseT('filterBar.conditionSelectedHint', { condition: browseFilters.condition })}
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
              pageError={loadMoreError}
              onRetryPage={() => void retryLoadMoreListings()}
              enableImagePrefetch
            />
          </Reanimated.View>
        ) : hasAnyFiltering ? (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="filter-outline"
              title={t('noMatchTitle')}
              subtitle={t('noMatchHint')}
              ctaLabel={t('clearAll')}
              onCtaPress={handleClearFilters}
            />
          </View>
        ) : (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon={lastError ? 'cloud-offline-outline' : 'shirt-outline'}
              title={lastError ? browseT('category.loadFailedTitle') : browseT('results.emptyTitle')}
              subtitle={
                lastError
                  ? browseT('category.loadFailedBody')
                  : browseT('results.emptyHint')
              }
              ctaLabel={lastError ? browseT('results.tryAgain') : browseT('results.exploreAll')}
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
        itemPreview={savePickerPreview}
        onClose={closeSavePicker}
      />
    </FlagshipScreen>
  );
}

