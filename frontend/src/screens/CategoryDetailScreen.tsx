import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  useWindowDimensions } from 'react-native';
// Note: both horizontal rails on this screen are `HorizontalRail`s, which use
// the gesture-handler ScrollView so a drag across a pressable chip starts a
// scroll instead of a tap. The vertical scroll surface is owned by the FlashList
// inside PinterestMasonryGrid.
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
import { HorizontalRail } from '../components/HorizontalRail';
import { PinterestMasonryGrid } from '../components/discover/PinterestMasonryGrid';
import { DISCOVERY_GRID_PADDING } from '../presentation/unifiedDiscoveryStyles';
import { MasonrySkeleton } from '../components/skeletons/MasonrySkeleton';
import type { AppliedFilterChip } from '../components/filters/FilterAppliedRail';
import type { SortOption } from '../components/filters/filterTypes';
import { SortOptionsMenu } from '../components/filters/SortOptionsMenu';
import { passesBrowseFilters, sortBrowseListings } from '../hooks/browse/browseListingFilter';
import { useContextualSortOptions } from '../components/filters/useContextualSortOptions';
import { RootStackParamList } from '../navigation/types';
import { openProductDetail } from '../platform/product/openProductDetail';
import { ChromeGeometry, Space, Typography, Control, Stroke, Radius, HitSlop, FeedLayout } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { useStore } from '../store/useStore';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useSaveToCollectionPicker } from '../hooks/useSaveToCollectionPicker';
import { SaveToCollectionModal } from '../components/ui/SaveToCollectionModal';
import { IconSize } from '../theme/iconTokens';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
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
    browseFilters.freeDelivery === true ||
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
      freeDelivery: false,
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

  // The row one step up: names the whole category the current section came from.
  const parentRow = useMemo(() => {
    if (!activeNode || !category || activeNode.id === category.id) return undefined;
    return parentOf(categoryIndex, activeNode);
  }, [activeNode, category, categoryIndex]);

  // The rows the rail offers, which are the sibling set at the level this page
  // is showing: the category's own subcategories at the root, and a section's
  // siblings once a section is narrowed. That is what lets the rail state the
  // current selection as a chip (the section itself) instead of only naming the
  // branch above it, while still offering the way back out to "All {category}".
  // A leaf category at the root has no siblings to offer and renders no rail.
  const railScope = parentRow ?? category;
  const railRows = useMemo(
    () => (railScope ? childrenOf(categoryIndex, railScope) : []),
    [railScope, categoryIndex],
  );
  const railScopeLabel = railScope
    ? browseT('category.railAll', { category: railScope.name })
    : '';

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

    /* Facets and ordering come from the shared browse filter owner. This page's
       sort control was already scoped to `browseFilters.query`, but the grid here
       applied every facet except that query — so carrying a search into a category
       made the sort options describe a search while the results silently ignored
       it. The dependency list likewise named each facet individually and omitted
       the query, so the grid could not have reacted to one. */
    const filtered = listings.filter((listing) => {
      const categoryToken = normalize(listing.category);
      const subcategoryToken = normalize(listing.subcategory ?? undefined);
      if (!(categoryTokens.has(categoryToken) || categoryTokens.has(subcategoryToken))) {
        return false;
      }
      return passesBrowseFilters(listing, browseFilters);
    });

    return sortBrowseListings([...filtered], browseFilters.sort);
  }, [category, activeTokens, listings, browseFilters]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        content: {
          flex: 1 },
        // ── Subcategory rail ──────────────────────────────────────────────
        // The rail is a scroll strip whose box is its content: pinning
        // flexGrow/flexShrink to 0 stops the ScrollView's own `flexGrow: 1`
        // base style from claiming a share of the page height (it used to,
        // which stretched the rail and took that height from the grid).
        categoryRailScroll: {
          flexGrow: 0,
          flexShrink: 0 },
        // 48pt band: 8pt above the chips and 4pt below them. The chips draw
        // 36pt (Control.chrome); their 6pt derived hit slop reaches the 48pt
        // target (HitSlop.around(Control.chrome)) without the visible chip
        // growing — the 44pt floor is cleared by the box plus its derivation,
        // never by a taller chip.
        categoryRail: {
          paddingHorizontal: DISCOVERY_GRID_PADDING,
          paddingTop: Space.sm,
          paddingBottom: Space.xs,
          gap: Space.sm,
          alignItems: 'center' },
        categoryChip: {
          height: Control.chrome,
          paddingHorizontal: Space.smMd,
          borderRadius: Radius.lg,
          borderWidth: Stroke.hairline,
          borderColor: colors.border,
          backgroundColor: 'transparent',
          alignItems: 'center',
          justifyContent: 'center' },
        // Selected = ink fill + inverse label + semibold. The fill alone is not
        // the state: the weight change carries it in greyscale and to screen
        // readers via `accessibilityState.selected`.
        categoryChipActive: {
          backgroundColor: colors.textPrimary,
          borderColor: colors.textPrimary },
        categoryChipText: {
          color: colors.textPrimary,
          fontFamily: Typography.family.medium,
          fontSize: TypographyV2.body.size,
          lineHeight: TypographyV2.body.lineHeight,
          letterSpacing: TypographyV2.body.letterSpacing },
        categoryChipTextActive: {
          color: colors.textInverse,
          fontFamily: Typography.family.semibold },
        // ── Refinement band ───────────────────────────────────────────────
        // One chip grammar shared with Browse's refinement rail: 36pt tall,
        // 12pt radius, hairline stroke, transparent fill, 16pt leading icon,
        // 14sp label. State is stroke + weight, never a second shape.
        refineBar: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.md,
          paddingHorizontal: DISCOVERY_GRID_PADDING,
          paddingTop: Space.xs,
          paddingBottom: Space.sm },
        refineRow: {
          gap: Space.xsSm,
          alignItems: 'center' },
        filterPill: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.xsSm,
          paddingHorizontal: Space.sm,
          height: Control.chrome,
          borderRadius: Radius.lg,
          borderWidth: Stroke.hairline,
          borderColor: colors.border,
          backgroundColor: 'transparent' },
        filterPillActive: {
          borderColor: colors.textPrimary },
        filterPillText: {
          color: colors.textSecondary,
          fontSize: TypographyV2.body.size,
          lineHeight: TypographyV2.body.lineHeight,
          fontFamily: TypographyV2.meta.fontFamily },
        filterPillTextActive: {
          color: colors.textPrimary,
          fontFamily: Typography.family.semibold },
        // Trailing "Clear all" inside the refinement band — a quiet text
        // action, not another pill (the filter sheet's draft rail and the
        // discovery results intent band draw the same trailing grammar).
        // Padding-sized, no declared box: the band row owns the target floor.
        refineClearBtn: {
          paddingHorizontal: Space.sm,
          paddingVertical: Space.xs,
          justifyContent: 'center' },
        refineClearText: {
          color: colors.brand,
          fontSize: TypographyV2.body.size,
          lineHeight: TypographyV2.body.lineHeight,
          fontFamily: Typography.family.semibold },
        // Result count — the honest "N shown" that used to be the header's
        // second subtitle, pinned to the band's trailing edge as meta text.
        countText: {
          flexShrink: 0,
          color: colors.textMuted,
          fontSize: TypographyV2.meta.size,
          lineHeight: TypographyV2.meta.lineHeight,
          fontFamily: TypographyV2.meta.fontFamily,
          fontVariant: ['tabular-nums'] },
        grid: {
          flex: 1 },
        // The FlashList owns the vertical scroll, so its bottom clearance is a
        // footer inside that list (below), not padding on any chrome above it.
        gridBottomClearance: {
          height: ChromeGeometry.scrollBottomInset },
        syncRetryBanner: {
          paddingHorizontal: DISCOVERY_GRID_PADDING,
          marginBottom: Space.smPlus },
        loadingWrap: {
          paddingHorizontal: DISCOVERY_GRID_PADDING,
          flex: 1 },
        emptyWrap: {
          flex: 1 } }),
    [colors]
  );

  // Applied-filter chips — one removable chip per committed facet value,
  // rendered INSIDE the refinement band below (not on a rail of their own):
  // Design.md "Search, filter and category placement" allows one horizontal
  // intent band above the first result, and a stacked filter row ahead of the
  // media is a registered defect trigger. Same removable-chip grammar as the
  // filter sheet's draft rail and the discovery results intent band (eBay
  // `refinement_selected` + `refine_list_item_clear_all`), trailing Clear all.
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
    if (browseFilters.freeDelivery) {
      const deliveryLabel = t('freeDelivery');
      chips.push({
        key: 'freeDelivery',
        label: deliveryLabel,
        a11yRemoveLabel: t('applied.removeA11y', { value: deliveryLabel }),
        onRemove: () => updateBrowseFilters({ freeDelivery: false }) });
    }
    return chips;
  }, [browseFilters, updateBrowseFilters, t, formatFromFiat]);

  if (!category) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
        header={<FlagshipHeader variant="large" title={browseT('category.title')} onBack={() => navigation.goBack()} />}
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

  // What this page is showing, used as the page title and to name the empty
  // state's own category ("No designer listings yet").
  const categoryDisplayName = activeNode?.name ?? category.name;
  // The count is only said when there is something to count, and it is stated
  // in the refinement band next to the controls rather than under the title —
  // a "0 shown" line under a heading is a second subtitle restating what the
  // empty state already explains. It travels with the controls because both
  // describe the same result set.
  const listingCountText = gridData.length > 0
    ? browseT('header.shown', { count: gridData.length })
    : undefined;
  // Canonical sort label — the same words the sort menu and the filter
  // sheet show for the persisted value.
  const displaySort: string =
    sortOptions.find((opt) => opt.value === browseFilters.sort)?.label ?? browseFilters.sort;
  // Filter/sort only render while they can act on something: a populated wall,
  // an in-flight first load, or an applied refinement that is itself the
  // recovery path out of a filtered-empty wall. A plain empty or failed
  // category leaves the state block alone in the viewport.
  const showRefinementChrome = gridData.length > 0 || hasAnyFiltering || isSyncing;

  return (
    <FlagshipScreen
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      header={
        <FlagshipHeader
          // `large` is the screenTitle role (24/32): this page's own identity
          // sits at the size a results page carries, one step above the chips
          // and the meta line beneath it. The count no longer rides here as a
          // second, lower subtitle.
          variant="large"
          title={categoryDisplayName}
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
        {/* Subcategory rail — the only selector band on this page. The chips
            are the sibling set at the level on screen: the category's own
            subcategories at the root, and a section's siblings once a section
            is narrowed, so the selected chip is always the page the buyer is
            looking at. A section chip re-addresses this page in place (pushed,
            so Back walks back out one section at a time and the sort, filters
            and filter bucket survive the trip); "All {category}" walks back out
            to the whole branch. A leaf category at the root offers nothing and
            renders no rail at all. */}
        {railRows.length > 0 || parentRow ? (
          <HorizontalRail
            style={styles.categoryRailScroll}
            contentContainerStyle={styles.categoryRail}
            showsHorizontalScrollIndicator={false}
          >
            <AnimatedPressable
              style={[styles.categoryChip, !parentRow && styles.categoryChipActive]}
              // 36pt chip box + derived slop = 48pt target; visible chrome does
              // not grow to satisfy the floor.
              hitSlop={HitSlop.around(Control.chrome)}
              // At the root this chip is the state (the whole category is
              // already on screen), so pressing it is a no-op like the selected
              // segment of any rail. Narrowed, it walks one section back out;
              // `navigate` reuses the page that is already in the stack.
              onPress={() => {
                if (!parentRow) return;
                navigation.navigate('CategoryDetail', { categoryId: parentRow.id });
              }}
              activeOpacity={0.85}
              scaleValue={0.97}
              accessibilityRole="button"
              accessibilityLabel={railScopeLabel}
              accessibilityHint={parentRow ? browseT('category.railAllHint', { category: railScope?.name ?? categoryDisplayName }) : undefined}
              accessibilityState={{ selected: !parentRow }}
            >
              <Text
                style={[styles.categoryChipText, !parentRow && styles.categoryChipTextActive]}
                maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
                numberOfLines={1}
              >
                {railScopeLabel}
              </Text>
            </AnimatedPressable>
            {railRows.map((row) => {
              const isCurrent = row.id === activeNode?.id;
              return (
                <AnimatedPressable
                  key={row.id}
                  style={[styles.categoryChip, isCurrent && styles.categoryChipActive]}
                  hitSlop={HitSlop.around(Control.chrome)}
                  onPress={() => {
                    // The selected chip is the page itself.
                    if (isCurrent) return;
                    navigation.push('CategoryDetail', {
                      categoryId: category.id,
                      subcategoryId: row.id });
                  }}
                  activeOpacity={0.85}
                  scaleValue={0.97}
                  accessibilityRole="button"
                  accessibilityLabel={row.name}
                  accessibilityHint={isCurrent ? undefined : browseT('category.railNarrowHint', { subcategory: row.name })}
                  accessibilityState={{ selected: isCurrent }}
                >
                  <Text
                    style={[styles.categoryChipText, isCurrent && styles.categoryChipTextActive]}
                    maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
                    numberOfLines={1}
                  >
                    {row.name}
                  </Text>
                </AnimatedPressable>
              );
            })}
          </HorizontalRail>
        ) : null}

        {/* Refinement band — THE one intent band on this page: the filter and
            sort triggers, every applied facet as a removable chip, trailing
            Clear all, and the honest "N shown" count at the band's trailing
            edge. All of it describes the same result set, so it shares one
            line — the subcategory rail above is navigation, this band is the
            only refinement row between the header and the first media (a
            second applied-chips rail used to stack here, which Design.md
            "Search, filter and category placement" registers as a defect:
            "never wrap chips into two or three irregular rows above the
            first result"). The band is absent when it has nothing to act on
            (a plain empty or failed category), so the state block is the only
            thing in that viewport rather than competing with controls. */}
        {showRefinementChrome ? (
          <View style={styles.refineBar}>
            <HorizontalRail contentContainerStyle={styles.refineRow} showsHorizontalScrollIndicator={false}>
              <AnimatedPressable
                style={[styles.filterPill, hasActiveFilters && styles.filterPillActive]}
                // The filter pills sit in the same 36pt chip family as the
                // rail, so they take the same derived slop: a 48pt target with
                // no visible growth and no second hit-area grammar.
                hitSlop={HitSlop.around(Control.chrome)}
                onPress={() =>
                  navigation.navigate('Filter', {
                    categoryId: category.id,
                    subcategoryId: narrowedSectionId,
                    title: categoryDisplayName })}
                activeOpacity={0.85}
                scaleValue={0.97}
                accessibilityRole="button"
                accessibilityLabel={browseT('filterBar.openFiltersA11y')}
                accessibilityState={{ selected: hasActiveFilters }}
                accessibilityHint={hasActiveFilters ? browseT('filterBar.filtersAppliedHint') : browseT('filterBar.openFilterHint')}
              >
                <AppIcon name="options" size="sm" color={hasActiveFilters ? 'textPrimary' : 'textSecondary'} decorative />
                <Text style={[styles.filterPillText, hasActiveFilters && styles.filterPillTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} numberOfLines={1}>
                  {hasActiveFilters ? browseT('filterBar.filterOn') : browseT('filterBar.filter')}
                </Text>
              </AnimatedPressable>
              <AnimatedPressable
                style={[styles.filterPill, browseFilters.sort !== 'Recommended' && styles.filterPillActive]}
                hitSlop={HitSlop.around(Control.chrome)}
                onPress={() => setSortMenuOpen((v) => !v)}
                activeOpacity={0.85}
                scaleValue={0.97}
                accessibilityRole="button"
                accessibilityLabel={t('sortOptions.currentA11y', { label: displaySort })}
                accessibilityHint={t('sortOptions.openA11y')}
                accessibilityState={{ expanded: sortMenuOpen }}
              >
                <AppIcon concept="sort" variant="filled" size="sm" color={browseFilters.sort !== 'Recommended' ? 'textPrimary' : 'textSecondary'} decorative />
                <Text style={[styles.filterPillText, browseFilters.sort !== 'Recommended' && styles.filterPillTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} numberOfLines={1}>
                  {displaySort}
                </Text>
                <AppIcon concept={sortMenuOpen ? 'chevron-up' : 'chevron-down'} size="xs" color={browseFilters.sort !== 'Recommended' ? 'textPrimary' : 'textMuted'} decorative />
              </AnimatedPressable>
              {/* Applied facet values — the chip IS the remove button, so every
                  visible affordance performs a real state change (same rule as
                  the discovery results intent band). The applied set includes
                  the condition, so it renders here once as a removable chip —
                  the band used to also draw a separate condition pill that
                  restated the same selection (one selection, one chip; Design.md
                  "never place the same category in the header, a chip, a
                  section title and a card badge"). Sheet access to the
                  condition lives on the Filter pill above. */}
              {appliedChips.map((chip) => (
                <AnimatedPressable
                  key={chip.key}
                  style={[styles.filterPill, styles.filterPillActive]}
                  hitSlop={HitSlop.around(Control.chrome)}
                  onPress={chip.onRemove}
                  activeOpacity={0.85}
                  scaleValue={0.97}
                  hapticFeedback="light"
                  accessibilityRole="button"
                  accessibilityLabel={chip.a11yRemoveLabel}
                >
                  <Text style={[styles.filterPillText, styles.filterPillTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} numberOfLines={1}>{chip.label}</Text>
                  <AppIcon name="close" size="xs" color="textSecondary" accessible={false} />
                </AnimatedPressable>
              ))}
              {appliedChips.length > 0 ? (
                <AnimatedPressable
                  style={styles.refineClearBtn}
                  hitSlop={HitSlop.around(Control.chrome)}
                  onPress={handleClearFilters}
                  activeOpacity={0.6}
                  hapticFeedback="light"
                  accessibilityRole="button"
                  accessibilityLabel={t('applied.clearAllA11y')}
                >
                  <Text style={styles.refineClearText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} numberOfLines={1}>
                    {t('applied.clearAll')}
                  </Text>
                </AnimatedPressable>
              ) : null}
            </HorizontalRail>
            {listingCountText ? (
              <Text
                style={styles.countText}
                maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
                numberOfLines={1}
                accessibilityLiveRegion="polite"
              >
                {listingCountText}
              </Text>
            ) : null}
          </View>
        ) : null}

        {sortMenuOpen ? (
          <SortOptionsMenu
            options={sortOptions}
            activeValue={browseFilters.sort}
            onSelect={handleSortSelect}
            open={sortMenuOpen}
            onDismiss={() => setSortMenuOpen(false)}
          />
        ) : null}

        {/* The same attribution Browse applies to the same state: a listings sync
            that failed while a grid is on screen is stated inline, so a person
            reading possibly-stale results knows it is possibly-stale and has one
            way to fix it. With nothing loaded, the empty state above already
            carries the failure and its single Retry. */}
        {lastError && gridData.length > 0 ? (
          <SyncRetryBanner
            message={browseT('sync.delayed')}
            onRetry={() => void refreshListings()}
            isRetrying={isSyncing}
            telemetryContext="category_detail_sync"
            containerStyle={styles.syncRetryBanner}
          />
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
                openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, initialMediaUri, sourceSurface: 'CategoryDetail', trafficSource: 'browse' })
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
              // The masonry list is the vertical scroll owner, so the tab bar
              // clearance belongs inside its content (after the end-of-list
              // marker), where the last row can scroll clear of the dock. It
              // used to be padding on the horizontal rail above, where it did
              // nothing but enlarge that rail.
              listFooterAccessory={<View style={styles.gridBottomClearance} />}
              enableImagePrefetch
            />
          </Reanimated.View>
        ) : lastError ? (
          // A failed read is its own state, not "nothing matched": the copy and
          // the single Retry come from the listings-failure pair, never from
          // the empty state, and the refinement band is above only when an
          // applied filter is itself a recovery path.
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="cloud-offline-outline"
              iconColor={colors.dangerText}
              title={browseT('category.listingsLoadFailedTitle')}
              subtitle={browseT('category.listingsLoadFailedBody')}
              ctaLabel={browseT('results.tryAgain')}
              onCtaPress={() => void refreshListings()}
            />
          </View>
        ) : hasAnyFiltering ? (
          // Filtered-empty — friendly, not an error: the state block names the
          // absence, and the recovery lives ONCE in the refinement band above,
          // which is mounted in exactly this state (applied facets imply
          // `hasAnyFiltering`): each applied chip is removable and the band
          // trails a Clear all. A second "Clear all" button here would restate
          // the band's action — one absence, one recovery control.
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="filter-outline"
              title={t('noMatchTitle')}
              subtitle={t('noMatchHint')}
            />
          </View>
        ) : (
          // Plain empty — one composed block that names the category it is
          // about, says why it is empty in a line, and offers the one useful
          // action. No count, no controls, no second status card.
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="bag-handle-outline"
              title={browseT('category.emptyTitle', { category: categoryDisplayName })}
              subtitle={browseT('results.emptyHint')}
              // "Browse all" is shared button copy, already translated in the
              // common namespace — the empty state's one action, not new copy.
              ctaLabel={browseT('common:buttons.browseAll')}
              onCtaPress={() =>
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

