import React, { useMemo } from 'react';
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
import { useBackendData } from '../context/BackendDataContext';
import { useTaxonomy } from '../context/TaxonomyContext';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { SyncStatusPill } from '../components/SyncStatusPill';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { getBackendSyncStatus } from '../utils/syncStatus';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useFeatureFlag } from '../analytics';
import { track } from '../analytics/track';
import {
  getContextualSortOptions } from '../components/filters/filterTypes';
import { createFilterStyles } from '../components/filters/filterStyles';
import { FilterSheetHeader } from '../components/filters/FilterSheetHeader';
import { FilterAppliedRail, type AppliedFilterChip } from '../components/filters/FilterAppliedRail';
import { FilterPresets } from '../components/filters/FilterPresets';
import { FilterLoadingState } from '../components/filters/FilterLoadingState';
import { FilterSortSection } from '../components/filters/FilterSortSection';
import { FilterBrandSection, type BrandOption } from '../components/filters/FilterBrandSection';
import { FilterSizeSection } from '../components/filters/FilterSizeSection';
import { FilterConditionSection } from '../components/filters/FilterConditionSection';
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
  const browseFilters = useStore((state) => state.browseFilters);
  const updateBrowseFilters = useStore((state) => state.updateBrowseFilters);
  const { listings, source, isSyncing, lastError, refreshListings } = useBackendData();
  const { brands: taxonomyBrands } = useTaxonomy();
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

  // "Ending soon" is only meaningful for auction listings — the canonical
  // predicate also honors a query mentioning auctions so a search for
  // "auction watch" doesn't silently hide the option.
  const isSearchContext = categoryId === 'search';
  const sortOptions = React.useMemo(
    () => getContextualSortOptions(categoryId, browseFilters.query || undefined),
    [categoryId, browseFilters.query],
  );

  const {
    activeSort,
    setActiveSort,
    selectedBrands,
    toggleBrand,
    selectedSizes,
    toggleSize,
    selectedCondition,
    setSelectedCondition,
    priceMin,
    setPriceMin,
    priceMax,
    setPriceMax,
    openToOffers,
    setOpenToOffers,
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

  // Brand facet — the curated taxonomy is the canonical list; brands seen
  // in the listing snapshot but missing from the taxonomy are appended so
  // nothing selectable disappears. Synonyms/display keys become the search
  // keywords for the in-facet search input.
  const brandOptions = React.useMemo<BrandOption[]>(() => {
    const options: BrandOption[] = taxonomyBrands.map((node) => ({
      name: node.name,
      keywords: [node.displayKey, ...(node.synonyms ?? [])] }));
    const known = new Set(options.map((o) => o.name.toLowerCase()));
    const extras = new Set<string>();
    for (const listing of listings) {
      const brand = listing.brand?.trim();
      if (brand && !known.has(brand.toLowerCase())) extras.add(brand);
    }
    for (const brand of selectedBrands) {
      if (brand && !known.has(brand.toLowerCase())) extras.add(brand);
    }
    for (const name of Array.from(extras).sort((a, b) => a.localeCompare(b))) {
      options.push({ name, keywords: [] });
    }
    return options;
  }, [taxonomyBrands, listings, selectedBrands]);

  const sizeOptions = React.useMemo(() => {
    return Array.from(
      new Set(
        listings
          .map((listing) => listing.size?.trim())
          .filter((size): size is string => Boolean(size)),
      ),
    );
  }, [listings]);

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

  const showFilterLoadingState = isSyncing && listings.length === 0 && !lastError;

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
    selectedCondition,
    priceMin,
    priceMax,
    openToOffers,
    minSellerRating: sellerRating });

  // Min must not exceed max — surfaced inline on the price row so Apply is
  // blocked honestly rather than silently applying an inverted range.
  const parsedMinForCheck = priceMin.trim() ? Number(priceMin.trim()) : null;
  const parsedMaxForCheck = priceMax.trim() ? Number(priceMax.trim()) : null;
  const priceRangeInvalid =
    parsedMinForCheck != null && !Number.isNaN(parsedMinForCheck) &&
    parsedMaxForCheck != null && !Number.isNaN(parsedMaxForCheck) &&
    parsedMinForCheck > parsedMaxForCheck;

  const handleApply = () => {
    if (priceRangeInvalid) return;
    const parsedMin = priceMin.trim() ? Number(priceMin.trim()) : null;
    const parsedMax = priceMax.trim() ? Number(priceMax.trim()) : null;
    updateBrowseFilters({
      sort: activeSort,
      brands: selectedBrands,
      sizes: selectedSizes,
      condition: selectedCondition as typeof browseFilters.condition,
      priceMin: parsedMin != null && !Number.isNaN(parsedMin) ? parsedMin : null,
      priceMax: parsedMax != null && !Number.isNaN(parsedMax) ? parsedMax : null,
      openToOffers,
      minSellerRating: sellerRating });
    track('filter_applied', { filter_name: 'sort', filter_value: activeSort });
    for (const brand of selectedBrands) {
      track('filter_applied', { filter_name: 'brand', filter_value: brand });
    }
    for (const size of selectedSizes) {
      track('filter_applied', { filter_name: 'size', filter_value: size });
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
    : isSearchContext
      ? t('apply')
      : t('showItems', { count: resultCount });

  // Applied-selection rail — one removable chip per draft facet value plus
  // a trailing "Clear all", mirroring the refinement panel's selected-strip
  // (each removal edits the draft; nothing commits until Apply).
  const appliedChips = React.useMemo<AppliedFilterChip[]>(() => {
    const chips: AppliedFilterChip[] = [];
    if (activeSort !== 'Recommended') {
      chips.push({
        key: 'sort',
        label: t('applied.sort', { value: activeSort }),
        a11yRemoveLabel: t('applied.removeSortA11y', { value: activeSort }),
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
    return chips;
  }, [
    activeSort,
    selectedBrands,
    selectedSizes,
    selectedCondition,
    sellerRating,
    priceMin,
    priceMax,
    openToOffers,
    currencySymbol,
    t,
    setActiveSort,
    toggleBrand,
    toggleSize,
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

            {/* Quiet meta block — capability line + sync state scroll with
                the controls rather than occupying the sticky chrome. */}
            <View style={filterStyles.statusRow}>
              {/* In search context the count is computed against the local
                  catalog snapshot, not the live query result — showing a
                  number would overstate precision. Show the honest
                  capability instead. */}
              <Text style={filterStyles.statusMeta}>
                {isSearchContext
                  ? t('appliesToSearch')
                  : t('matchesCurrent', { count: resultCount })}
              </Text>
              <SyncStatusPill tone={filterStatus.tone} label={filterStatus.label} compact />
            </View>

            <View style={filterStyles.contextActionRow}>
              <AnimatedPressable
                style={filterStyles.contextIdentity}
                onPress={() => navigation.navigate('CategoryTree', { categoryPrefix: categoryId === 'search' ? '' : categoryId })}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={t('openCategoryTree')}
                accessibilityHint={t('categoryTreeHint')}
              >
                <AppIcon name="funnel-outline" size={IconSize.sm} color="textPrimary" accessible={false} />
                <Text style={filterStyles.contextText} numberOfLines={1}>
                  {title ?? categoryId}
                </Text>
              </AnimatedPressable>
            </View>

            <FilterPresets
              hasActiveSelection={hasActiveSelection}
              selection={presetSelection}
              onApplyPreset={applyPresetSelection}
            />

            {lastError ? (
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
                  counts={facetCounts.brandCounts}
                />

                <FilterSizeSection
                  expanded={expandedSections.has('size')}
                  onToggle={() => toggleSection('size')}
                  sizeOptions={sizeOptions}
                  selectedSizes={selectedSizes}
                  onToggleSize={toggleSize}
                  counts={facetCounts.sizeCounts}
                />

                <FilterConditionSection
                  expanded={expandedSections.has('condition')}
                  onToggle={() => toggleSection('condition')}
                  value={selectedCondition}
                  onChange={setSelectedCondition}
                  counts={facetCounts.conditionCounts}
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
                  error={priceRangeInvalid ? t('price.invalidRange') : undefined}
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
          applyDisabled={showFilterLoadingState || priceRangeInvalid}
          onApply={handleApply}
        />
      </Reanimated.View>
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
