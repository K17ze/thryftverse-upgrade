import { useCallback, useMemo, useState } from 'react';
import type { FilterPreset } from '../../preferences/settingsPreferences';
import type { ConditionOption, SortOption } from '../../components/filters/filterTypes';

/** Structural mirror of the store's BrowseFilterState — the hook only reads
 *  it once to seed the draft selection. */
interface BrowseFiltersSnapshot {
  sort: SortOption;
  brands: string[];
  sizes: string[];
  condition: ConditionOption;
  priceMin: number | null;
  priceMax: number | null;
  openToOffers?: boolean;
  /** Seller-rating floor (0–5); null/absent = no floor. */
  minSellerRating?: number | null;
}

// Draft filter selection for the sheet: seeded from the persisted
// browseFilters, edited locally, and committed only via Apply. Also owns the
// collapsible-section expansion state and the derived active-selection
// counts consumed by the header badge and footer.
export function useFilterScreenState(browseFilters: BrowseFiltersSnapshot) {
  const [activeSort, setActiveSort] = useState<SortOption>(browseFilters.sort);
  const [selectedBrands, setSelectedBrands] = useState<string[]>(browseFilters.brands);
  const [selectedSizes, setSelectedSizes] = useState<string[]>(browseFilters.sizes);
  const [selectedCondition, setSelectedCondition] = useState<ConditionOption>(browseFilters.condition);
  const [priceMin, setPriceMin] = useState<string>(browseFilters.priceMin != null ? String(browseFilters.priceMin) : '');
  const [priceMax, setPriceMax] = useState<string>(browseFilters.priceMax != null ? String(browseFilters.priceMax) : '');
  const [openToOffers, setOpenToOffers] = useState<boolean>(browseFilters.openToOffers === true);
  const [sellerRating, setSellerRating] = useState<number | null>(browseFilters.minSellerRating ?? null);

  // Collapsible section state — progressive disclosure per 2026 mobile filter UX
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set(['sort', 'price']));
  const toggleSection = useCallback((section: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(section)) {
        next.delete(section);
      } else {
        next.add(section);
      }
      return next;
    });
  }, []);

  const toggleBrand = useCallback((b: string) => {
    setSelectedBrands(prev => prev.includes(b) ? prev.filter(x => x !== b) : [...prev, b]);
  }, []);

  const toggleSize = useCallback((s: string) => {
    setSelectedSizes(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]);
  }, []);

  const handleClear = useCallback(() => {
    setActiveSort('Recommended');
    setSelectedBrands([]);
    setSelectedSizes([]);
    setSelectedCondition('Any');
    setPriceMin('');
    setPriceMax('');
    setOpenToOffers(false);
    setSellerRating(null);
  }, []);

  // Applies a saved preset's full selection — sort, brands, sizes,
  // condition, price bounds AND the offer/rating facets (older presets
  // simply carry none, which reads as "facet off" — a preset is a complete
  // selection, so stale facets must not survive the apply).
  const applyPresetSelection = useCallback((preset: FilterPreset) => {
    setActiveSort(preset.sort as SortOption);
    setSelectedBrands(preset.brands);
    setSelectedSizes(preset.sizes);
    setSelectedCondition(preset.condition as ConditionOption);
    setPriceMin(preset.priceMin != null ? String(preset.priceMin) : '');
    setPriceMax(preset.priceMax != null ? String(preset.priceMax) : '');
    setOpenToOffers(preset.openToOffers === true);
    setSellerRating(preset.minSellerRating ?? null);
  }, []);

  // Snapshot of the fields a preset persists — passed to FilterPresets.
  // Price inputs are parsed the same way Apply parses them: blank is
  // "no bound" (null), non-numeric degrades to null rather than NaN.
  const presetSelection = useMemo(() => {
    const parsedMin = priceMin.trim() ? Number(priceMin.trim()) : null;
    const parsedMax = priceMax.trim() ? Number(priceMax.trim()) : null;
    return {
      sort: activeSort,
      brands: selectedBrands,
      sizes: selectedSizes,
      condition: selectedCondition,
      priceMin: parsedMin != null && !Number.isNaN(parsedMin) ? parsedMin : null,
      priceMax: parsedMax != null && !Number.isNaN(parsedMax) ? parsedMax : null,
      openToOffers,
      minSellerRating: sellerRating };
  },
  [activeSort, selectedBrands, selectedSizes, selectedCondition, priceMin, priceMax, openToOffers, sellerRating]);

  const hasActiveSelection =
    selectedBrands.length > 0 || selectedSizes.length > 0 || selectedCondition !== 'Any' || activeSort !== 'Recommended' || priceMin.trim() !== '' || priceMax.trim() !== '' || openToOffers || sellerRating != null;

  const activeFilterCount =
    selectedBrands.length
    + selectedSizes.length
    + (selectedCondition !== 'Any' ? 1 : 0)
    + (activeSort !== 'Recommended' ? 1 : 0)
    + (priceMin.trim() !== '' ? 1 : 0)
    + (priceMax.trim() !== '' ? 1 : 0)
    + (openToOffers ? 1 : 0)
    + (sellerRating != null ? 1 : 0);

  return {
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
  };
}
