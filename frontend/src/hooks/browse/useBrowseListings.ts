import { useMemo } from 'react';

import type { Listing } from '../../domain';
import type { BrowseFilterState } from '../../store/useStore';
import { matchesSignal } from '../../services/algorithmicSignalsService';
import type { DynamicSignalChip } from '../../services/algorithmicSignalsService';
import { getSubcategoryToken } from '../../utils/subcategoryToken';
import { passesBrowseFilters, sortBrowseListings } from './browseListingFilter';

const toKey = (value: string) => value.trim().toLowerCase();

interface UseBrowseListingsOptions {
  listings: Listing[];
  backendListings: Listing[] | null;
  browseFilters: BrowseFilterState;
  categoryId: string;
  subcategoryId?: string;
  title?: string;
  activeSignal: DynamicSignalChip;
}

/**
 * Client-side filter/sort/signal pipeline for BrowseScreen. `dataToRender`
 * applies category, subcategory, query, brand, size, condition, price and
 * sustainability filters plus the selected sort and the active algorithmic
 * signal; `displayListings` prefers backend-filtered results when present.
 * Extracted verbatim — ordering and fail-closed sustainability semantics
 * preserved.
 */
export function useBrowseListings({
  listings,
  backendListings,
  browseFilters,
  categoryId,
  subcategoryId,
  title,
  activeSignal }: UseBrowseListingsOptions) {
  const dataToRender = useMemo(() => {
    const normalizedCategory = toKey(categoryId);
    const normalizedSubcategory = getSubcategoryToken(categoryId, subcategoryId, title);

    // 'search' and 'all' are unscoped browse modes — no real category is
    // literally "all", so applying the category/subcategory predicates there
    // rejected every listing and rendered the grid permanently empty.
    const isUnscopedCategory =
      normalizedCategory === 'search' || normalizedCategory === 'all';

    const baseList = listings.filter((listing) => {
      if (!isUnscopedCategory && listing.category?.toLowerCase() !== normalizedCategory) {
        return false;
      }

      if (!isUnscopedCategory && normalizedSubcategory) {
        return listing.subcategory?.toLowerCase()?.includes(normalizedSubcategory) ?? false;
      }

      return true;
    });

    const filteredList = baseList.filter((listing) => passesBrowseFilters(listing, browseFilters));

    const sorted = sortBrowseListings([...filteredList], browseFilters.sort);

    if (activeSignal.filterKey !== 'all') {
      return sorted.filter((listing) => matchesSignal(listing, activeSignal));
    }

    return sorted;
  }, [browseFilters, categoryId, listings, subcategoryId, title, activeSignal]);

  const displayListings = useMemo(() => {
    if (backendListings !== null) {
      // Every filter-sheet dimension the request serializes — category,
      // subcategory, brands CSV, sizes CSV, condition, price bounds, seller
      // rating floor, query and sort — is applied server-side before
      // pagination. Re-narrowing a sent dimension here would silently shrink
      // an already-filtered page (sparse pages, counts that disagree with the
      // grid). Only client-only predicates still run over the returned page.
      let result = backendListings;
      // Signal rail predicates are client-only (engagement heuristics) —
      // they are never part of the request.
      if (activeSignal.filterKey !== 'all') {
        result = result.filter((l) => matchesSignal(l, activeSignal));
      }
      return result;
    }
    return dataToRender;
  }, [backendListings, dataToRender, activeSignal]);

  return { dataToRender, displayListings, displayCount: displayListings.length };
}
