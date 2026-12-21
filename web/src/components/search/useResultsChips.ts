'use client';

/**
 * useResultsChips — derives active filter chips for applied facets:
 * conditions, price bounds, categories, sizes, brands, colours, and sold items.
 * Each chip provides an immediate onRemove action that updates the filter set.
 */

import { useMemo } from 'react';
import type { ListingFilters } from '@/components/filters/filterTypes';
import { COLOR_VOCAB } from '@/components/visualsearch/visualSearchTypes';
import type { ResultsChip } from './ActiveFilterChips';

/** Swatch lookup for colour chips — keyed lowercase so a declared value
 *  ("black") and a vocabulary name ("Black") resolve to the same swatch.
 *  Kept off the render path. */
const COLOUR_SWATCHES = new Map(
  COLOR_VOCAB.map((c) => [c.name.toLowerCase(), `rgb(${c.rgb[0]}, ${c.rgb[1]}, ${c.rgb[2]})`]),
);

interface UseResultsChipsOptions {
  filters: ListingFilters;
  onFiltersChange: (next: ListingFilters) => void;
  categoryName: (slug: string) => string;
  preserveValueCase?: boolean;
}

export function useResultsChips({
  filters,
  onFiltersChange,
  categoryName,
  preserveValueCase = false,
}: UseResultsChipsOptions): ResultsChip[] {
  return useMemo<ResultsChip[]>(() => {
    const set = (next: Partial<ListingFilters>) =>
      onFiltersChange({ ...filters, ...next });
    const dropValue = (list: string[], v: string) =>
      list.filter((x) => x.toLowerCase() !== v.toLowerCase());

    // Facet-group context rides inside the chip-text node the remove
    // button's aria-describedby reads — a bare value like "Good" still
    // announces which filter it belongs to.
    const out: ResultsChip[] = filters.conditions.map((c) => ({
      key: `condition:${c}`,
      label: c,
      context: 'condition filter',
      onRemove: () =>
        set({ conditions: filters.conditions.filter((x) => x !== c) }),
    }));

    if (filters.priceMin != null || filters.priceMax != null) {
      const label =
        filters.priceMin != null && filters.priceMax != null
          ? `£${filters.priceMin}–£${filters.priceMax}`
          : filters.priceMax != null
            ? `Under £${filters.priceMax}`
            : `£${filters.priceMin}+`;
      out.push({
        key: 'price',
        label,
        context: 'price filter',
        onRemove: () => set({ priceMin: null, priceMax: null }),
      });
    }

    for (const slug of filters.categories) {
      const name = categoryName(slug);
      out.push({
        key: `category:${slug}`,
        label: name,
        context: 'category filter',
        onRemove: () => set({ categories: dropValue(filters.categories, slug) }),
      });
    }

    for (const s of filters.sizes) {
      if (!s.trim()) continue;
      out.push({
        key: `size:${preserveValueCase ? s : s.toLowerCase()}`,
        label: `Size ${s.trim()}`,
        context: 'size filter',
        onRemove: () => set({ sizes: preserveValueCase ? filters.sizes.filter((value) => value !== s) : dropValue(filters.sizes, s) }),
      });
    }

    for (const b of filters.brands) {
      if (!b.trim()) continue;
      out.push({
        key: `brand:${preserveValueCase ? b : b.toLowerCase()}`,
        label: b.trim(),
        context: 'brand filter',
        onRemove: () => set({ brands: preserveValueCase ? filters.brands.filter((value) => value !== b) : dropValue(filters.brands, b) }),
      });
    }

    for (const c of filters.colours) {
      out.push({
        key: `colour:${c.toLowerCase()}`,
        label: c,
        swatch: COLOUR_SWATCHES.get(c.trim().toLowerCase()) ?? undefined,
        context: 'colour filter',
        onRemove: () => set({ colours: dropValue(filters.colours, c) }),
      });
    }

    for (const m of filters.materials) {
      if (!m.trim()) continue;
      out.push({
        key: `material:${m.toLowerCase()}`,
        label: m.trim(),
        context: 'material filter',
        onRemove: () => set({ materials: dropValue(filters.materials, m) }),
      });
    }

    if (filters.includeSold) {
      out.push({
        key: 'sold',
        label: 'Sold items',
        context: 'sold items filter',
        onRemove: () => set({ includeSold: false }),
      });
    }

    if (filters.onSale) {
      out.push({
        key: 'sale',
        label: 'On sale',
        context: 'on-sale filter',
        onRemove: () => set({ onSale: false }),
      });
    }

    if (filters.openToOffers) {
      out.push({
        key: 'offers',
        label: 'Open to offers',
        context: 'offers filter',
        onRemove: () => set({ openToOffers: false }),
      });
    }

    if (filters.freeDelivery) {
      out.push({
        key: 'freeship',
        label: 'Free delivery',
        context: 'delivery filter',
        onRemove: () => set({ freeDelivery: false }),
      });
    }

    if (filters.minSellerRating != null) {
      out.push({
        key: 'rating',
        label: `${filters.minSellerRating} & up`,
        context: 'seller rating filter',
        onRemove: () => set({ minSellerRating: null }),
      });
    }

    return out;
  }, [filters, onFiltersChange, categoryName, preserveValueCase]);
}
