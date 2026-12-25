'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import { fetchCatalogueFacets, type CatalogueFacetRequest } from '@/lib/api/services/catalogueFacets';
import type { ListingFilters } from '@/components/filters/filterTypes';

type Scope = { query?: string; category?: string; subcategory?: string };
export function catalogueFacetRequest(scope: Scope, filters: ListingFilters): CatalogueFacetRequest {
  return { query: scope.query?.trim() || undefined, category: scope.category && scope.category !== 'All' ? scope.category : undefined,
    subcategory: scope.subcategory, categories: [...filters.categories].sort(), conditions: [...filters.conditions].sort(),
    brands: [...filters.brands].sort(), sizes: [...filters.sizes].sort(),
    // Declared colour/material (migration 418) + the seller-rating floor —
    // the counts must respect the same scope the result page runs.
    colours: [...filters.colours].sort(), materials: [...filters.materials].sort(),
    priceMin: filters.priceMin ?? undefined,
    priceMax: filters.priceMax ?? undefined, includeSold: filters.includeSold,
    acceptsOffers: filters.openToOffers || undefined,
    // Free delivery rides the scope now — the other groups' counts describe
    // the delivery-narrowed catalogue, and the shipping group's own count
    // self-relaxes its clause (a selected toggle never counts itself out).
    freeDelivery: filters.freeDelivery || undefined,
    minSellerRating: filters.minSellerRating ?? undefined };
}

/** Consume the results owner's deferred snapshot; never capture a newer filter
 * object under an older query key. Pagination and sort do not change availability. */
export function useCatalogueFacets(scope: Scope, requestFilters: ListingFilters, currentFilters: ListingFilters, enabled: boolean) {
  const request = catalogueFacetRequest(scope, requestFilters);
  const current = catalogueFacetRequest(scope, currentFilters);
  const query = useQuery({ queryKey: ['catalogue-facets-v1', request],
    queryFn: ({ signal }) => fetchCatalogueFacets(request, signal), enabled: enabled && DATA_MODE === 'live',
    placeholderData: keepPreviousData, staleTime: 30_000, retry: 1 });
  return { ...query, pending: query.isPending || query.isFetching || query.isPlaceholderData || query.fetchStatus === 'paused' || JSON.stringify(request) !== JSON.stringify(current) };
}
