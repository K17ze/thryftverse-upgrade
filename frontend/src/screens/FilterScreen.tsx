import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  useWindowDimensions } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Radius, Elevation, Space } from '../theme/designTokens';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { getBrowseContextFilters } from '../store/browseFilterContexts';
import { useBackendData } from '../context/BackendDataContext';
import { useTaxonomy } from '../context/TaxonomyContext';
import { BottomSheetPicker } from '../components/BottomSheetPicker';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { SyncStatusPill } from '../components/SyncStatusPill';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { getBackendSyncStatus } from '../utils/syncStatus';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useFeatureFlag } from '../analytics';
import { track } from '../analytics/track';
import {
  useContextualSortOptions,
  useSortLabel } from '../components/filters/useContextualSortOptions';
import { createFilterStyles } from '../components/filters/filterStyles';
import { FilterSheetHeader } from '../components/filters/FilterSheetHeader';
import { FilterAppliedRail, type AppliedFilterChip } from '../components/filters/FilterAppliedRail';
import { FilterPresets } from '../components/filters/FilterPresets';
import { FilterLoadingState } from '../components/filters/FilterLoadingState';
import { FilterSortSection } from '../components/filters/FilterSortSection';
import { FilterBrandSection, type BrandOption } from '../components/filters/FilterBrandSection';
import { FilterSizeSection } from '../components/filters/FilterSizeSection';
import { FilterConditionSection } from '../components/filters/FilterConditionSection';
import { FilterDeclaredSection, type DeclaredOption } from '../components/filters/FilterDeclaredSection';
import { FilterPriceRange } from '../components/filters/FilterPriceRange';
import { FilterOptionRow } from '../components/filters/FilterOptionRow';
import { FilterSection } from '../components/filters/FilterSection';
import { FilterAdvancedSection } from '../components/filters/FilterAdvancedSection';
import { FacetStack } from '../components/filters/FacetStack';
import { FilterFooter } from '../components/filters/FilterFooter';
import { useFilterSheet } from '../hooks/filters/useFilterSheet';
import { useFilterScreenState } from '../hooks/filters/useFilterScreenState';
import { useFilterResultCount } from '../hooks/filters/useFilterResultCount';
import { useFacetCounts } from '../hooks/filters/useFacetCounts';
import { useCatalogueFilterFacets } from '../hooks/filters/useCatalogueFilterFacets';
import { usePriceHistogram } from '../hooks/filters/usePriceHistogram';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
// Side-effect import: initializes i18next for this screen's namespaced copy.
import '../i18n/i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';

type FilterRoute = RouteProp<RootStackParamList, 'Filter'>;

/** Seller-rating floor values. Every non-null option is a real value the
 *  backend accepts as `minSellerRating` (0–5). `null` = no floor. */
export const SELLER_RATING_ANY: number | null = null;
export const SELLER_RATING_FOUR_STARS = 4;
export const SELLER_RATING_FOUR_POINT_EIGHT_STARS = 4.8;

interface SellerRatingOption {
  value: number | null;
  labelKey: string;
  accessibilityKey: string;
}

/** The facet's complete option vocabulary. The visible labels are localized;
 *  the values are the wire contract and never translated. */
export const SELLER_RATING_OPTIONS: ReadonlyArray<SellerRatingOption> = [
  {
    value: SELLER_RATING_ANY,
    labelKey: 'sellerRating.any',
    accessibilityKey: 'sellerRating.anyA11y' },
  {
    value: SELLER_RATING_FOUR_STARS,
    labelKey: 'sellerRating.fourAndUp',
    accessibilityKey: 'sellerRating.fourAndUpA11y' },
  {
    value: SELLER_RATING_FOUR_POINT_EIGHT_STARS,
    labelKey: 'sellerRating.fourPointEightAndUp',
    accessibilityKey: 'sellerRating.fourPointEightAndUpA11y' },
];

interface SellerRatingSectionProps {
  expanded: boolean;
  onToggle: () => void;
  value: number | null;
  onChange: (next: number | null) => void;
}

/** Seller-rating facet — a single-select radio list using the sheet's shared
 *  section/row grammar. "Any" writes null (no floor); the rated options write
 *  their real numeric floor, which the request serializes as
 *  `minSellerRating`. Unrated sellers are excluded by the strict server and
 *  client predicates, so the quiet note says so rather than implying that no
 *  rating counts as a low one. */
export function SellerRatingSection({ expanded, onToggle, value, onChange }: SellerRatingSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);
  const selectedOption = SELLER_RATING_OPTIONS.find((option) => option.value === value);

  return (
    <FilterSection
      sectionKey="seller rating"
      title={t('sections.sellerRating')}
      expanded={expanded}
      onToggle={onToggle}
      count={value != null ? 1 : 0}
      summary={value != null && selectedOption ? t(selectedOption.labelKey) : undefined}
    >
      <View style={styles.optionList}>
        {SELLER_RATING_OPTIONS.map((option, index) => (
          <FilterOptionRow
            key={option.labelKey}
            role="radio"
            label={t(option.labelKey)}
            selected={option.value === value}
            onPress={() => onChange(option.value)}
            showDivider={index < SELLER_RATING_OPTIONS.length - 1}
            accessibilityLabel={t(option.accessibilityKey)}
          />
        ))}
      </View>
      <View style={sellerRatingStyles.note}>
        <Text style={styles.statusMeta}>{t('sellerRating.unratedNote')}</Text>
      </View>
    </FilterSection>
  );
}

const sellerRatingStyles = StyleSheet.create({
  note: {
    paddingHorizontal: Space.md,
    marginTop: Space.sm } });

export default function FilterScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<FilterRoute>();
  const browseContextKey = route.params?.browseContextKey;
  const browseFilters = useStore((state) => browseContextKey
    ? getBrowseContextFilters(state, browseContextKey)
    : state.browseFilters);
  const updateBrowseFilters = useStore((state) => state.updateBrowseFilters);
  const updateForContext = useStore((state) => state.updateBrowseFiltersForContext);
  const { listings, source, isSyncing, lastError, refreshListings } = useBackendData();
  const { categories: taxonomyCategories, brands: taxonomyBrands } = useTaxonomy();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const { currencySymbol } = useFormattedPrice();
  const reducedMotion = useReducedMotion();
  const { height } = useWindowDimensions();
  const SNAP_HALF = height * 0.5;
  const SNAP_FULL = height * 0.1;
  const styles = useMemo(() => createStyles(colors, height), [colors, height]);
  const filterStyles = useMemo(() => createFilterStyles(colors), [colors]);

  // Feature flag — gates the advanced filter section (quick price presets).
  // Additive enhancement; absent when the flag is off (current behaviour).
  // When enabled, an "Advanced" collapsible section surfaces quick price
  // range presets that set the existing priceMin/priceMax fields.
  const advancedFiltersEnabled = useFeatureFlag('advanced_filters');
  const categoryId = route.params?.categoryId ?? 'search';
  const title = route.params?.title;
  const subcategoryId = route.params?.subcategoryId;
  const [categoryPickerVisible, setCategoryPickerVisible] = useState(false);

  // "Ending soon" is only meaningful for auction listings — the canonical
  // predicate also honors a query mentioning auctions so a search for
  // "auction watch" doesn't silently hide the option.
  const isSearchContext = categoryId === 'search';
  const searchQuery = route.params?.searchQuery?.trim() ?? '';
  const useLiveCatalogue = isSearchContext && searchQuery.length >= 2;
  // The sort list for this context, with its words. The sheet keeps a sort the
  // user just picked selectable, so removing its chip cannot make the row vanish.
  const sortOptions = useContextualSortOptions(
    categoryId,
    searchQuery || browseFilters.query,
    browseFilters.sort);
  const sortLabel = useSortLabel();

  const {
    activeSort,
    setActiveSort,
    selectedBrands,
    toggleBrand,
    selectedSizes,
    toggleSize,
    selectedColours,
    toggleColour,
    selectedMaterials,
    toggleMaterial,
    selectedCondition,
    setSelectedCondition,
    priceMin,
    setPriceMin,
    priceMax,
    setPriceMax,
    openToOffers,
    setOpenToOffers,
    freeDelivery,
    setFreeDelivery,
    sellerRating,
    setSellerRating,
    expandedSections,
    toggleSection,
    handleClear,
    applyPresetSelection,
    presetSelection,
    hasActiveSelection,
    activeFilterCount,
  } = useFilterScreenState(browseFilters);

  const { gesture, scrollGesture, sheetStyle, overlayStyle, dockStyle, closeBottomSheet } = useFilterSheet({
    height,
    snapHalf: SNAP_HALF,
    snapFull: SNAP_FULL,
    reducedMotion,
    onClose: navigation.goBack });

  const parsedMin = priceMin.trim() ? Number(priceMin.trim()) : null;
  const parsedMax = priceMax.trim() ? Number(priceMax.trim()) : null;
  const priceValueInvalid = [parsedMin, parsedMax].some(value => value != null && (!Number.isFinite(value) || value < 0));
  const priceRangeInvalid = parsedMin != null && parsedMax != null && parsedMin > parsedMax;
  const priceInvalid = priceValueInvalid || priceRangeInvalid;
  const catalogueRequest = useMemo(() => ({
    query: searchQuery,
    brands: [...selectedBrands].sort(),
    sizes: [...selectedSizes].sort(),
    // Declared colour/material (migration 418) — the facet counts must
    // respect the same scope the result surface filters.
    colours: [...selectedColours].sort(),
    materials: [...selectedMaterials].sort(),
    condition: selectedCondition === 'Any' ? undefined : selectedCondition,
    priceMin: parsedMin ?? undefined,
    priceMax: parsedMax ?? undefined,
    acceptsOffers: openToOffers || undefined,
    freeDelivery: freeDelivery || undefined,
    minSellerRating: sellerRating ?? undefined,
  }), [searchQuery, selectedBrands, selectedSizes, selectedColours, selectedMaterials, selectedCondition, parsedMin, parsedMax, openToOffers, freeDelivery, sellerRating]);
  // The price histogram rides the same live scope as the catalogue facets —
  // MINUS the price bounds (the web's facet-scope rule: the histogram IS
  // the domain, so it describes the set under the non-price facets and a
  // bound being typed never collapses it). Live search context only, like
  // the facet counts; browse mode keeps the plain fields.
  const priceHistogramRequest = useMemo(() => ({
    query: searchQuery,
    brands: [...selectedBrands].sort(),
    sizes: [...selectedSizes].sort(),
    colours: [...selectedColours].sort(),
    materials: [...selectedMaterials].sort(),
    condition: selectedCondition === 'Any' ? undefined : selectedCondition,
    acceptsOffers: openToOffers || undefined,
    freeDelivery: freeDelivery || undefined,
    minSellerRating: sellerRating ?? undefined,
  }), [searchQuery, selectedBrands, selectedSizes, selectedColours, selectedMaterials, selectedCondition, openToOffers, freeDelivery, sellerRating]);
  const priceHistogram = usePriceHistogram(priceHistogramRequest, useLiveCatalogue);
  const catalogue = useCatalogueFilterFacets(catalogueRequest, useLiveCatalogue && !priceInvalid);
  const brandMatches = catalogue.groups?.brands;
  const sizeMatches = catalogue.groups?.sizes;
  const liveBrandMatches = catalogue.data?.groups.brands;
  const liveSizeMatches = catalogue.data?.groups.sizes;
  const liveConditionMatches = catalogue.data?.groups.conditions;
  const catalogueFallback = liveBrandMatches?.matchLeg === 'fallback' || liveSizeMatches?.matchLeg === 'fallback';
  const catalogueTruncated = liveBrandMatches?.truncated || liveSizeMatches?.truncated;
  const catalogueSizeCounts = React.useMemo(
    () => liveSizeMatches ? new Map(liveSizeMatches.options.map(option => [option.value, option.count])) : undefined,
    [liveSizeMatches],
  );
  // Server-side condition counts keyed by lowercased value — the live
  // search mode's source of truth, mirroring how size counts flow. The
  // snapshot counts stay the browse-mode fallback.
  const catalogueConditionCounts = React.useMemo(
    () => liveConditionMatches ? new Map(liveConditionMatches.options.map(option => [option.value.toLowerCase(), option.count])) : undefined,
    [liveConditionMatches],
  );

  // Brand facet — the curated taxonomy is the canonical list; brands seen
  // in the listing snapshot but missing from the taxonomy are appended so
  // nothing selectable disappears. Synonyms/display keys become the search
  // keywords for the in-facet search input.
  const brandOptions = React.useMemo<BrandOption[]>(() => {
    const curated: BrandOption[] = taxonomyBrands.map((node) => ({
      name: node.name,
      keywords: [node.displayKey, ...(node.synonyms ?? [])] }));
    const byName = new Map(curated.map(option => [option.name.toLowerCase(), option]));
    const options: BrandOption[] = (brandMatches?.options ?? []).map(option => ({
      name: option.label,
      value: option.value,
      count: liveBrandMatches ? option.count : undefined,
      keywords: byName.get(option.label.toLowerCase())?.keywords ?? [],
    }));
    if (!brandMatches || brandMatches.truncated) {
      const known = new Set(options.map(option => option.name.toLowerCase()));
      options.push(...curated.filter(option => !known.has(option.name.toLowerCase())));
      const extras = new Set<string>();
      for (const option of curated) known.add(option.name.toLowerCase());
      for (const listing of listings) {
        const brand = listing.brand?.trim();
        if (brand && !known.has(brand.toLowerCase())) {
          known.add(brand.toLowerCase());
          extras.add(brand);
        }
      }
      for (const name of Array.from(extras).sort((a, b) => a.localeCompare(b))) {
        options.push({ name, keywords: [] });
      }
    }
    const values = new Set(options.map(option => option.value ?? option.name));
    for (const brand of selectedBrands) {
      if (!values.has(brand)) options.push({ name: brand.trim(), value: brand, keywords: [] });
    }
    return options;
  }, [taxonomyBrands, listings, selectedBrands, brandMatches, liveBrandMatches]);

  const sizeOptions = React.useMemo(() => {
    const fromSnapshot = !sizeMatches || sizeMatches.truncated
      ? listings.map(listing => listing.size?.trim()).filter((size): size is string => Boolean(size))
      : [];
    return Array.from(new Set([
      ...(sizeMatches?.options.map(option => option.value) ?? []),
      ...fromSnapshot,
      ...selectedSizes,
    ]));
  }, [listings, selectedSizes, sizeMatches]);

  // Category picker — the context row used to push the full CategoryTree
  // screen on top of this sheet. Picking a category is a picker task, not a
  // destination, so it now opens the shared BottomSheetPicker in place. Every
  // CategoryTree leaf resolved to the same top-level CategoryDetail anyway
  // (the detail page owns the subcategory rail), so the flat list loses
  // nothing; the CategoryTree route stays registered for its real callers —
  // the Browse header row, the command palette, and deep links.
  const topLevelCategories = React.useMemo(() => {
    const seen = new Set<string>();
    return taxonomyCategories
      .filter((node) => node.parentId === null)
      .filter((node) => {
        const key = node.name.trim().toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [taxonomyCategories]);

  const categoryPickerOptions = React.useMemo(
    () => topLevelCategories.map((node) => node.name),
    [topLevelCategories],
  );

  // Each top-level row carries its section names as definition copy — the
  // same "the picker teaches the scale" grammar BottomSheetPicker's
  // optionDescriptions exists for.
  const categoryPickerDescriptions = React.useMemo(() => {
    const descriptions: Record<string, string> = {};
    for (const node of topLevelCategories) {
      const sections = taxonomyCategories
        .filter((child) => child.parentId === node.id)
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((child) => child.name);
      if (sections.length > 0) {
        descriptions[node.name] = sections.join(', ');
      }
    }
    return descriptions;
  }, [topLevelCategories, taxonomyCategories]);

  // CategoryDetail resolves a top-level node by id OR name (same normalize
  // the tree relied on), so the picked name is a valid categoryId.
  const selectedCategoryName = React.useMemo(() => {
    const target = categoryId.trim().toLowerCase();
    if (!target || target === 'search' || target === 'all') return undefined;
    return topLevelCategories.find(
      (node) =>
        node.id.trim().toLowerCase() === target ||
        node.name.trim().toLowerCase() === target,
    )?.name;
  }, [categoryId, topLevelCategories]);

  const handleCategoryPick = (categoryName: string) => {
    // `push` — same stack semantics the tree's leaf taps used, so Back from
    // the category page returns to this filter sheet.
    navigation.push('CategoryDetail', { categoryId: categoryName });
  };

  const filterStatus = React.useMemo(
    () =>
      getBackendSyncStatus({
        isSyncing,
        source,
        hasError: Boolean(lastError),
        labels: {
          live: t('liveData') } }),
    [isSyncing, lastError, source, t],
  );

  const showFilterLoadingState = !useLiveCatalogue && isSyncing && listings.length === 0 && !lastError;

  const resultCount = useFilterResultCount({
    listings,
    categoryId,
    subcategoryId,
    title,
    query: browseFilters.query,
    selectedBrands,
    selectedSizes,
    selectedCondition,
    priceMin,
    priceMax,
    openToOffers,
    freeDelivery,
    minSellerRating: sellerRating });

  // Dynamic facet counts — the refinement panel's per-option result count.
  // Same snapshot semantics as resultCount: in search context these are
  // approximations against the local snapshot.
  const facetCounts = useFacetCounts({
    listings,
    categoryId,
    subcategoryId,
    title,
    query: browseFilters.query,
    selectedBrands,
    selectedSizes,
    selectedColours,
    selectedMaterials,
    selectedCondition,
    priceMin,
    priceMax,
    openToOffers,
    freeDelivery,
    minSellerRating: sellerRating });

  // Declared colour/material options (migration 418). Live search mode reads
  // the server facet (catalogue-wide counts under the current scope); browse
  // mode derives from the loaded snapshot with local self-relaxed counts —
  // the same two-source rule the brand/size sections follow. Selected values
  // missing from the option list stay visible so they can be deselected.
  // These memos read facetCounts, so they sit AFTER its declaration — a
  // dependency array evaluated before the declaration would be a TDZ error.
  const liveColourMatches = catalogue.data?.groups.colours;
  const liveMaterialMatches = catalogue.data?.groups.materials;
  const colourOptions = React.useMemo<DeclaredOption[]>(() => {
    const fromServer = useLiveCatalogue ? liveColourMatches?.options : undefined;
    const seen = new Map<string, DeclaredOption>();
    if (fromServer) {
      for (const option of fromServer) {
        seen.set(option.value.toLowerCase(), { value: option.value, label: option.label, count: option.count });
      }
    } else {
      for (const listing of listings) {
        const declared = listing.colour?.trim();
        if (!declared) continue;
        const key = declared.toLowerCase();
        if (!seen.has(key)) {
          seen.set(key, { value: declared, label: declared, count: facetCounts.colourCounts[key] ?? 0 });
        }
      }
    }
    for (const selected of selectedColours) {
      const key = selected.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.set(key, { value: selected.trim(), label: selected.trim(), count: null });
      }
    }
    return [...seen.values()].sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || a.label.localeCompare(b.label));
  }, [useLiveCatalogue, liveColourMatches, listings, facetCounts.colourCounts, selectedColours]);
  const materialOptions = React.useMemo<DeclaredOption[]>(() => {
    const fromServer = useLiveCatalogue ? liveMaterialMatches?.options : undefined;
    const seen = new Map<string, DeclaredOption>();
    if (fromServer) {
      for (const option of fromServer) {
        seen.set(option.value.toLowerCase(), { value: option.value, label: option.label, count: option.count });
      }
    } else {
      for (const listing of listings) {
        const declared = listing.material?.trim();
        if (!declared) continue;
        const key = declared.toLowerCase();
        if (!seen.has(key)) {
          seen.set(key, { value: declared, label: declared, count: facetCounts.materialCounts[key] ?? 0 });
        }
      }
    }
    for (const selected of selectedMaterials) {
      const key = selected.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.set(key, { value: selected.trim(), label: selected.trim(), count: null });
      }
    }
    return [...seen.values()].sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || a.label.localeCompare(b.label));
  }, [useLiveCatalogue, liveMaterialMatches, listings, facetCounts.materialCounts, selectedMaterials]);

  const handleApply = () => {
    if (priceInvalid) return;
    const updates: Parameters<typeof updateBrowseFilters>[0] = {
      sort: activeSort,
      brands: selectedBrands,
      sizes: selectedSizes,
      colours: selectedColours,
      materials: selectedMaterials,
      condition: selectedCondition as typeof browseFilters.condition,
      priceMin: parsedMin,
      priceMax: parsedMax,
      openToOffers,
      freeDelivery,
      minSellerRating: sellerRating };
    if (browseContextKey) updateForContext(browseContextKey, updates);
    else updateBrowseFilters(updates);
    track('filter_applied', { filter_name: 'sort', filter_value: activeSort });
    for (const brand of selectedBrands) {
      track('filter_applied', { filter_name: 'brand', filter_value: brand });
    }
    for (const size of selectedSizes) {
      track('filter_applied', { filter_name: 'size', filter_value: size });
    }
    for (const colour of selectedColours) {
      track('filter_applied', { filter_name: 'colour', filter_value: colour });
    }
    for (const material of selectedMaterials) {
      track('filter_applied', { filter_name: 'material', filter_value: material });
    }
    if (selectedCondition !== 'Any') {
      track('filter_applied', { filter_name: 'condition', filter_value: selectedCondition });
    }
    if (parsedMin != null && !Number.isNaN(parsedMin)) {
      track('filter_applied', { filter_name: 'priceMin', filter_value: parsedMin });
    }
    if (parsedMax != null && !Number.isNaN(parsedMax)) {
      track('filter_applied', { filter_name: 'priceMax', filter_value: parsedMax });
    }
    if (sellerRating != null) {
      track('filter_applied', { filter_name: 'minSellerRating', filter_value: sellerRating });
    }
    closeBottomSheet();
  };

  const applyLabel = showFilterLoadingState
    ? t('loadingOptions')
    : t('apply');

  // Applied-selection rail — one removable chip per draft facet value plus
  // a trailing "Clear all", mirroring the refinement panel's selected-strip
  // (each removal edits the draft; nothing commits until Apply).
  const appliedChips = React.useMemo<AppliedFilterChip[]>(() => {
    const chips: AppliedFilterChip[] = [];
    if (activeSort !== 'Recommended') {
      // The chip names the sort the user actually chose — "Price: lowest
      // first" — not the persisted enum the sort menu never shows them.
      const label = sortLabel(activeSort);
      chips.push({
        key: 'sort',
        label: t('applied.sort', { value: label }),
        a11yRemoveLabel: t('applied.removeSortA11y', { value: label }),
        onRemove: () => setActiveSort('Recommended') });
    }
    for (const brand of selectedBrands) {
      chips.push({
        key: `brand:${brand}`,
        label: brand,
        a11yRemoveLabel: t('applied.removeA11y', { value: brand }),
        onRemove: () => toggleBrand(brand) });
    }
    for (const size of selectedSizes) {
      chips.push({
        key: `size:${size}`,
        label: size,
        a11yRemoveLabel: t('applied.removeA11y', { value: size }),
        onRemove: () => toggleSize(size) });
    }
    for (const colour of selectedColours) {
      chips.push({
        key: `colour:${colour.toLowerCase()}`,
        label: colour,
        a11yRemoveLabel: t('applied.removeA11y', { value: colour }),
        onRemove: () => toggleColour(colour) });
    }
    for (const material of selectedMaterials) {
      chips.push({
        key: `material:${material.toLowerCase()}`,
        label: material,
        a11yRemoveLabel: t('applied.removeA11y', { value: material }),
        onRemove: () => toggleMaterial(material) });
    }
    if (selectedCondition !== 'Any') {
      chips.push({
        key: 'condition',
        label: selectedCondition,
        a11yRemoveLabel: t('applied.removeA11y', { value: selectedCondition }),
        onRemove: () => setSelectedCondition('Any') });
    }
    if (sellerRating != null) {
      const ratingLabel = t('applied.sellerRating', { rating: String(sellerRating) });
      chips.push({
        key: 'sellerRating',
        label: ratingLabel,
        a11yRemoveLabel: t('applied.removeA11y', { value: ratingLabel }),
        onRemove: () => setSellerRating(null) });
    }
    const trimmedMin = priceMin.trim();
    const trimmedMax = priceMax.trim();
    if (trimmedMin !== '' || trimmedMax !== '') {
      const label =
        trimmedMin !== '' && trimmedMax !== ''
          ? t('applied.priceRange', { min: `${currencySymbol}${trimmedMin}`, max: `${currencySymbol}${trimmedMax}` })
          : trimmedMax !== ''
            ? t('applied.priceUnder', { max: `${currencySymbol}${trimmedMax}` })
            : t('applied.priceOver', { min: `${currencySymbol}${trimmedMin}` });
      chips.push({
        key: 'price',
        label,
        a11yRemoveLabel: t('applied.removeA11y', { value: label }),
        onRemove: () => {
          setPriceMin('');
          setPriceMax('');
        } });
    }
    if (openToOffers) {
      chips.push({
        key: 'openToOffers',
        label: t('openToOffers'),
        a11yRemoveLabel: t('applied.removeA11y', { value: t('openToOffers') }),
        onRemove: () => setOpenToOffers(false) });
    }
    if (freeDelivery) {
      chips.push({
        key: 'freeDelivery',
        label: t('freeDelivery'),
        a11yRemoveLabel: t('applied.removeA11y', { value: t('freeDelivery') }),
        onRemove: () => setFreeDelivery(false) });
    }
    return chips;
  }, [
    activeSort,
    sortLabel,
    selectedBrands,
    selectedSizes,
    selectedColours,
    selectedMaterials,
    selectedCondition,
    sellerRating,
    priceMin,
    priceMax,
    openToOffers,
    freeDelivery,
    currencySymbol,
    t,
    setActiveSort,
    toggleBrand,
    toggleSize,
    toggleColour,
    toggleMaterial,
    setSelectedCondition,
    setSellerRating,
    setPriceMin,
    setPriceMax,
    setOpenToOffers ]);

  return (
    <View style={styles.container} accessibilityViewIsModal={true}>
      {/* Backdrop — semantic overlay at full strength while open; fades with
          the sheet's travel toward closed. Tap dismisses. */}
      <Reanimated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }, overlayStyle]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={closeBottomSheet}
          accessibilityRole="button"
          accessibilityLabel={t('dismissA11y')}
          accessibilityHint={t('dismissHint')}
        />
      </Reanimated.View>

      <GestureDetector gesture={gesture}>
        <Reanimated.View style={[styles.sheet, sheetStyle]}>
          {/* Sticky chrome: grabber + title/close only — everything else
              scrolls under it. */}
          <FilterSheetHeader
            activeFilterCount={activeFilterCount}
            onClose={closeBottomSheet}
            onClearAll={handleClear}
            clearAllDisabled={!hasActiveSelection}
          />

          <GestureDetector gesture={scrollGesture}>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={filterStyles.scrollContent}>
            {/* Selected refinements strip — removable chips for every draft
                selection plus Clear all (eBay's applied-facet rail). */}
            <FilterAppliedRail chips={appliedChips} onClearAll={handleClear} />

            {useLiveCatalogue ? (
              <View style={filterStyles.statusRow}>
                <View style={filterStyles.catalogueContext}>
                  <Text style={filterStyles.contextText} numberOfLines={2}>
                    {t('catalogue.query', { query: searchQuery, defaultValue: 'Results for “{{query}}”' })}
                  </Text>
                  {catalogue.loading ? (
                    <Text style={filterStyles.statusMeta} accessibilityLiveRegion="polite">
                      {t('catalogue.loading', { defaultValue: 'Checking matching options…' })}
                    </Text>
                  ) : null}
                  {catalogueFallback ? (
                    <Text style={filterStyles.statusMeta}>
                      {t('catalogue.fallback', { defaultValue: 'Some options include similar matches.' })}
                    </Text>
                  ) : null}
                  {catalogueTruncated ? (
                    <Text style={filterStyles.statusMeta}>
                      {t('catalogue.truncated', { defaultValue: 'Counts cover the most common options.' })}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : (
              <View style={filterStyles.statusRow}>
                <Text style={filterStyles.statusMeta}>
                  {isSearchContext
                    ? t('appliesToSearch')
                    : t('catalogue.loadedMatches', { count: resultCount, defaultValue: '{{count}} matches in loaded items' })}
                </Text>
                <SyncStatusPill tone={filterStatus.tone} label={filterStatus.label} compact />
              </View>
            )}

            <View style={filterStyles.contextActionRow}>
              <AnimatedPressable
                style={filterStyles.contextIdentity}
                onPress={() => setCategoryPickerVisible(true)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={t('openCategoryTree')}
                accessibilityHint={t('categoryTreeHint')}
              >
                <AppIcon name="funnel-outline" size={IconSize.sm} color="textPrimary" accessible={false} />
                <Text style={filterStyles.contextText} numberOfLines={1}>
                  {useLiveCatalogue ? t('catalogue.browseCategories', { defaultValue: 'Browse categories' }) : title ?? categoryId}
                </Text>
              </AnimatedPressable>
            </View>

            <FilterPresets
              hasActiveSelection={hasActiveSelection}
              selection={presetSelection}
              onApplyPreset={applyPresetSelection}
            />

            {useLiveCatalogue && catalogue.failed ? (
              <SyncRetryBanner
                message={t('catalogue.unavailable', { defaultValue: 'Matching counts are unavailable. You can still apply filters.' })}
                onRetry={() => void catalogue.retry()}
                isRetrying={catalogue.loading}
                telemetryContext="search_facets"
                containerStyle={filterStyles.syncRetryBanner}
                actionStyle={filterStyles.syncRetryBtn}
              />
            ) : !useLiveCatalogue && lastError ? (
              <SyncRetryBanner
                message={t('syncDelayed')}
                onRetry={() => void refreshListings()}
                isRetrying={isSyncing}
                telemetryContext="filter_sync"
                containerStyle={filterStyles.syncRetryBanner}
                actionStyle={filterStyles.syncRetryBtn}
              />
            ) : null}

            {showFilterLoadingState ? (
              <FilterLoadingState />
            ) : (
              <FacetStack>
                <FilterSortSection
                  expanded={expandedSections.has('sort')}
                  onToggle={() => toggleSection('sort')}
                  options={sortOptions}
                  value={activeSort}
                  onChange={setActiveSort}
                />

                <FilterBrandSection
                  expanded={expandedSections.has('brand')}
                  onToggle={() => toggleSection('brand')}
                  brandOptions={brandOptions}
                  selectedBrands={selectedBrands}
                  onToggleBrand={toggleBrand}
                  counts={useLiveCatalogue ? undefined : facetCounts.brandCounts}
                />

                <FilterSizeSection
                  expanded={expandedSections.has('size')}
                  onToggle={() => toggleSection('size')}
                  sizeOptions={sizeOptions}
                  selectedSizes={selectedSizes}
                  onToggleSize={toggleSize}
                  counts={useLiveCatalogue ? undefined : facetCounts.sizeCounts}
                  catalogueCounts={catalogueSizeCounts}
                />

                {/* Declared colour/material (migration 418) — Vinted's
                    standing facets. Live mode counts come from the server
                    facet under the current scope; browse mode from the
                    loaded snapshot. A row that declares nothing never
                    appears as an option. */}
                <FilterDeclaredSection
                  sectionKey="colour"
                  expanded={expandedSections.has('colour')}
                  onToggle={() => toggleSection('colour')}
                  options={colourOptions}
                  selected={selectedColours}
                  onToggleValue={toggleColour}
                  counts={useLiveCatalogue ? undefined : facetCounts.colourCounts}
                  countsKnown={!useLiveCatalogue || (!catalogue.loading && !catalogue.failed)}
                />
                <FilterDeclaredSection
                  sectionKey="material"
                  expanded={expandedSections.has('material')}
                  onToggle={() => toggleSection('material')}
                  options={materialOptions}
                  selected={selectedMaterials}
                  onToggleValue={toggleMaterial}
                  counts={useLiveCatalogue ? undefined : facetCounts.materialCounts}
                  countsKnown={!useLiveCatalogue || (!catalogue.loading && !catalogue.failed)}
                />

                <FilterConditionSection
                  expanded={expandedSections.has('condition')}
                  onToggle={() => toggleSection('condition')}
                  value={selectedCondition}
                  onChange={setSelectedCondition}
                  counts={useLiveCatalogue ? undefined : facetCounts.conditionCounts}
                  catalogueCounts={catalogueConditionCounts}
                />

                {/* Seller rating — the eBay refinement panel's rating floor.
                    Every rated option is a real `minSellerRating` value; the
                    strict predicate excludes unrated sellers, so the section
                    says that outright. */}
                <SellerRatingSection
                  expanded={expandedSections.has('sellerRating')}
                  onToggle={() => toggleSection('sellerRating')}
                  value={sellerRating}
                  onChange={setSellerRating}
                />

                <FilterPriceRange
                  expanded={expandedSections.has('price')}
                  onToggle={() => toggleSection('price')}
                  priceMin={priceMin}
                  priceMax={priceMax}
                  onChangeMin={setPriceMin}
                  onChangeMax={setPriceMax}
                  onClear={() => {
                    setPriceMin('');
                    setPriceMax('');
                  }}
                  error={priceValueInvalid
                    ? t('price.invalidValue', { defaultValue: 'Enter a price of 0 or more.' })
                    : priceRangeInvalid ? t('price.invalidRange') : undefined}
                  histogram={priceHistogram}
                />

                {/* Open to offers — eBay's "Accepts offers" facet: a single
                    boolean row, not a collapsible section (one value, no
                    list to disclose). Serializes to `acceptsOffers` on
                    /listings and /search/listings. */}
                <View style={filterStyles.facetRowWrap}>
                  <FilterOptionRow
                    label={t('openToOffers')}
                    selected={openToOffers}
                    onPress={() => setOpenToOffers(!openToOffers)}
                    role="checkbox"
                    showDivider={false}
                  />
                </View>
                {/* Free delivery — the eBay/Vinted "Free shipping" facet:
                    seller-covered postage only, the same
                    `shipping_payer = 'seller'` fact the tile's postage claim
                    reads. Serializes to `freeDelivery` on /listings and
                    /search/listings — server truth over the whole catalogue. */}
                <View style={filterStyles.facetRowWrap}>
                  <FilterOptionRow
                    label={t('freeDelivery')}
                    selected={freeDelivery}
                    onPress={() => setFreeDelivery(!freeDelivery)}
                    role="checkbox"
                    showDivider={false}
                  />
                </View>
                {/* Quick price presets — behind the
                    advanced_filters feature flag. Additive; absent when the
                    flag is off (current behaviour). Surfaces quick price
                    range presets that set the existing priceMin/priceMax
                    fields — a progressive-disclosure shortcut for power
                    users. */}
                {advancedFiltersEnabled ? (
                  <FilterAdvancedSection
                    expanded={expandedSections.has('advanced')}
                    onToggle={() => toggleSection('advanced')}
                    priceMin={priceMin}
                    priceMax={priceMax}
                    onSelectPreset={(min, max) => {
                      setPriceMin(min);
                      setPriceMax(max);
                    }}
                  />
                ) : null}
              </FacetStack>
            )}

            </ScrollView>
          </GestureDetector>
        </Reanimated.View>
      </GestureDetector>

      {/* Docked action bar — outside the sheet's transformed view. The sheet
          is a full-height slab whose bottom edge rests below the screen, so
          anchoring to the sheet would park the dock ~50% under the fold.
          `dockStyle` pins it to the screen's bottom edge at both detents and
          lets it ride with dismiss drags / the entry slide. */}
      <Reanimated.View style={[styles.footerDock, dockStyle]}>
        <FilterFooter
          applyLabel={priceRangeInvalid ? t('fixPriceRange') : applyLabel}
          applyDisabled={showFilterLoadingState || priceInvalid}
          onApply={handleApply}
        />
      </Reanimated.View>

      {/* Category picker — in-sheet replacement for the CategoryTree push.
          Rendered last so its overlay sits above the filter sheet and dock. */}
      <BottomSheetPicker
        visible={categoryPickerVisible}
        onClose={() => setCategoryPickerVisible(false)}
        title={t('categoryPickerTitle')}
        options={categoryPickerOptions}
        selectedValue={selectedCategoryName}
        onSelect={handleCategoryPick}
        searchable
        optionDescriptions={categoryPickerDescriptions}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors, height: number) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  // House sheet grammar (components/BottomSheet): elevated surface, 16pt top
  // corners, an upward-cast floating shadow, and a hairline top edge — flat
  // surface, no internal borders beyond hairlines.
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: height,
    backgroundColor: colors.surfaceElevated,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    shadowColor: Elevation.floating.shadowColor,
    shadowOffset: {
      width: Elevation.floating.shadowOffset.width,
      height: -Elevation.floating.shadowOffset.height },
    shadowOpacity: Elevation.floating.shadowOpacity,
    shadowRadius: Elevation.floating.shadowRadius,
    elevation: Elevation.floating.elevation,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle },
  footerDock: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0 } });
}
