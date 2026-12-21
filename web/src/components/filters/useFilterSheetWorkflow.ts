'use client';

import { useMemo } from 'react';
import { useCategoryDirectory } from '@/components/search/useCategoryDirectory';
import type { Listing, ListingCondition } from '@/lib/contracts/domain';
import {
  categoryFacets,
  colourFacets,
  conditionFacets,
  freeDeliveryFacetCount,
  materialFacets,
  offersFacetCount,
  optionsWithSelected,
  saleFacetCount,
  soldFacetCount,
  type FacetOption,
  type FacetMatchMode,
} from '@/components/search/facetCounts';
import type { ListingFilters } from './filterTypes';

export function useFilterSheetWorkflow(
  listings: Listing[],
  filters: ListingFilters,
  onChange: (next: ListingFilters) => void,
  matchMode: FacetMatchMode = 'substring',
) {
  const { categories: directoryCategories } = useCategoryDirectory();

  const categoryNames = useMemo(
    () =>
      new Map(
        directoryCategories.flatMap((c) => [
          [c.slug, c.name] as const,
          [c.name.toLowerCase(), c.name] as const,
        ]),
      ),
    [directoryCategories],
  );

  const categoryCanonical = useMemo(
    () =>
      new Map(
        directoryCategories.flatMap((c) => [
          [c.slug, c.slug] as const,
          [c.name.toLowerCase(), c.slug] as const,
        ]),
      ),
    [directoryCategories],
  );

  const conditionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of conditionFacets(listings, filters, matchMode)) {
      counts.set(o.value, o.count ?? 0);
    }
    return counts;
  }, [listings, filters, matchMode]);

  const categoryOptions = useMemo<FacetOption[]>(() => {
    const options = categoryFacets(listings, filters, categoryNames, categoryCanonical, matchMode);
    for (const slug of filters.categories) {
      const canonical = categoryCanonical.get(slug.toLowerCase()) ?? slug.toLowerCase();
      if (!options.some((o) => o.value === canonical)) {
        options.push({
          value: canonical,
          label: categoryNames.get(canonical) ?? categoryNames.get(slug.toLowerCase()) ?? slug,
          count: 0,
        });
      }
    }
    return options;
  }, [listings, filters, categoryNames, categoryCanonical, matchMode]);

  const canonicalCategory = (c: string) =>
    categoryCanonical.get(c.toLowerCase()) ?? c.toLowerCase();

  const toggleCategory = (value: string) => {
    const selected = filters.categories.some((c) => canonicalCategory(c) === value);
    onChange({
      ...filters,
      categories: selected
        ? filters.categories.filter((c) => canonicalCategory(c) !== value)
        : [...filters.categories, value],
    });
  };

  const brandOptions = useMemo(
    () => optionsWithSelected(listings, filters, 'brand', matchMode),
    [listings, filters, matchMode],
  );
  const sizeOptions = useMemo(
    () => optionsWithSelected(listings, filters, 'size', matchMode),
    [listings, filters, matchMode],
  );
  const colourOptions = useMemo(
    () => colourFacets(listings, filters, matchMode),
    [listings, filters, matchMode],
  );
  // Declared material (migration 418) — the held-set counterpart; the
  // server facet is the catalogue-wide authority in live mode.
  const materialOptions = useMemo(
    () => materialFacets(listings, filters, matchMode),
    [listings, filters, matchMode],
  );
  const soldCount = useMemo(
    () => soldFacetCount(listings, filters, matchMode),
    [listings, filters, matchMode],
  );
  const saleCount = useMemo(
    () => saleFacetCount(listings, filters, matchMode),
    [listings, filters, matchMode],
  );
  const offersCount = useMemo(
    () => offersFacetCount(listings, filters, matchMode),
    [listings, filters, matchMode],
  );
  const freeDeliveryCount = useMemo(
    () => freeDeliveryFacetCount(listings, filters, matchMode),
    [listings, filters, matchMode],
  );

  const toggleCondition = (c: ListingCondition) => {
    const on = filters.conditions.includes(c);
    onChange({
      ...filters,
      conditions: on
        ? filters.conditions.filter((x) => x !== c)
        : [...filters.conditions, c],
    });
  };

  return {
    categoryOptions,
    canonicalCategory,
    toggleCategory,
    brandOptions,
    sizeOptions,
    colourOptions,
    materialOptions,
    conditionCounts,
    soldCount,
    saleCount,
    offersCount,
    freeDeliveryCount,
    toggleCondition,
  };
}
