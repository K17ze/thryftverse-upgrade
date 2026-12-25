import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';

import type { Listing } from '../../domain';
import { useStore } from '../../store/useStore';
import { fetchFilteredListings } from '../../services/listingsApi';
import { friendlyBackendError } from '../../services/listingMapper';
import { getSubcategoryToken } from '../../utils/subcategoryToken';
import { browseSortParameterFor } from '../../components/filters/filterTypes';

interface UseBrowseBackendListingsOptions {
  categoryId: string;
  subcategoryId?: string;
  title?: string;
  searchQuery?: string;
  /**
   * The owning surface's browse-filter context key. Requests are gated on
   * this being the store's active context so a screen never reads or writes
   * another surface's filter bucket.
   */
  contextKey: string;
  enabled?: boolean;
  /**
   * Shared with the pull-to-refresh timer — the fetch effect's cleanup
   * clears any pending refresh-end timeout, exactly as the original
   * inline effect did.
   */
  refreshTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
}

// Filter-sheet sort values → GET /listings sort enum (backend lib/listingSort.ts).
// 'Recommended' maps to the real `recommended` sort (like_count DESC — the same semantic the
// client-side fallback applies), not a silent 'newest' fallback. The table lives in
// components/filters/filterTypes.ts beside the values themselves, because the values and the
// orders they request are one vocabulary, and this is the second place that had guessed at it.

/**
 * Applies a route's search seed once, then fetches backend-filtered listings
 * whenever any backend-capable filter is active. The store owns edits to the
 * query after the seed has been applied.
 *
 * Pagination: the response `nextCursor` is retained so the grid can load
 * subsequent pages with the same filter set. Any filter/category change
 * re-issues a first-page request and resets the cursor.
 */
export function useBrowseBackendListings({
  categoryId,
  subcategoryId,
  title,
  searchQuery,
  contextKey,
  enabled = true,
  refreshTimerRef }: UseBrowseBackendListingsOptions) {
  const browseFilters = useStore((state) => state.browseFilters);
  const updateBrowseFilters = useStore((state) => state.updateBrowseFilters);
  const isActiveContext = useStore((state) => state.browseContextKey === contextKey) && enabled;

  const [backendListings, setBackendListings] = useState<Listing[] | null>(null);
  const [backendLoading, setBackendLoading] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [backendNextCursor, setBackendNextCursor] = useState<string | null>(null);
  const [backendLoadingMore, setBackendLoadingMore] = useState(false);
  // Next-page failure is a distinct state from the first-page failure: a
  // failed append on a populated grid surfaces an inline retry strip while
  // the loaded items stay on screen (FRESH-03 grammar, same as search).
  const [backendPageError, setBackendPageError] = useState<string | null>(null);
  // Retry tick — bumping re-issues the identical first-page request (the
  // fetch effect's deps are unchanged), so a failed filtered fetch is
  // retryable without clearing the user's filters (FRESH-03 grammar).
  const [backendRetryTick, setBackendRetryTick] = useState(0);

  // The active request params for pagination — mirrors the fetch effect's
  // serialization so a next-page request reuses the identical filter set.
  const requestParamsRef = useRef<Parameters<typeof fetchFilteredListings>[0] | null>(null);
  const requestGenerationRef = useRef(0);
  const pageRequestPendingRef = useRef(false);
  const appliedRouteSeedRef = useRef<{ contextKey: string; query: string } | null>(null);
  const routeQuery = categoryId === 'search' ? searchQuery?.trim() ?? '' : '';

  useEffect(() => {
    const generation = ++requestGenerationRef.current;
    pageRequestPendingRef.current = false;
    setBackendLoadingMore(false);
    if (!isActiveContext) return;

    const previousSeed = appliedRouteSeedRef.current;
    if (previousSeed?.contextKey !== contextKey || previousSeed.query !== routeQuery) {
      appliedRouteSeedRef.current = { contextKey, query: routeQuery };
      if (routeQuery && routeQuery !== browseFilters.query) {
        updateBrowseFilters({ query: routeQuery });
        return;
      }
    }

    // Every backend-capable dimension must participate — a price-only or
    // query-only filter still routes through the catalogue so the narrowed
    // result set comes from the server, not just the in-memory page.
    const hasBackendFilters =
      browseFilters.query.trim().length > 0 ||
      browseFilters.brands.length > 0 ||
      browseFilters.sizes.length > 0 ||
      browseFilters.colours.length > 0 ||
      browseFilters.materials.length > 0 ||
      browseFilters.condition !== 'Any' ||
      browseFilters.priceMin != null ||
      browseFilters.priceMax != null ||
      browseFilters.openToOffers ||
      browseFilters.freeDelivery ||
      browseFilters.minSellerRating != null ||
      browseFilters.sort !== 'Recommended' ||
      (categoryId && categoryId !== 'search' && categoryId !== 'all');

    if (!hasBackendFilters) {
      setBackendListings(null);
      setBackendNextCursor(null);
      requestParamsRef.current = null;
      setBackendLoading(false);
      setBackendError(null);
      setBackendPageError(null);
      return;
    }

    // GET /listings accepts CSV `brands` and `sizes` params (ILIKE ANY
    // match), so every selected facet value is applied server-side before
    // pagination — no sent dimension is re-narrowed on the client.
    const subcategoryToken =
      categoryId !== 'search' && categoryId !== 'all'
        ? getSubcategoryToken(categoryId, subcategoryId, title)
        : '';
    const requestParams: Parameters<typeof fetchFilteredListings>[0] = {
      query: browseFilters.query.trim() || undefined,
      category: categoryId !== 'search' && categoryId !== 'all' ? categoryId : undefined,
      subcategory: subcategoryToken || undefined,
      brands: browseFilters.brands.length > 0 ? browseFilters.brands : undefined,
      sizes: browseFilters.sizes.length > 0 ? browseFilters.sizes : undefined,
      // Declared colour/material (migration 418) — CSV against the generated
      // columns; the server applies them before pagination like every other
      // sent dimension, so nothing here is re-narrowed on the client.
      colours: browseFilters.colours.length > 0 ? browseFilters.colours : undefined,
      materials: browseFilters.materials.length > 0 ? browseFilters.materials : undefined,
      condition: browseFilters.condition !== 'Any' ? browseFilters.condition : undefined,
      minPrice: browseFilters.priceMin ?? undefined,
      maxPrice: browseFilters.priceMax ?? undefined,
      acceptsOffers: browseFilters.openToOffers || undefined,
      // "Free delivery" — seller-covered postage, server-side over the whole
      // catalogue (same predicate as /search/listings and the tile claim).
      freeDelivery: browseFilters.freeDelivery || undefined,
      // Same wire key as /search/listings. The floor is strict server-side:
      // unrated sellers never pass it, even at 0.
      minSellerRating: browseFilters.minSellerRating ?? undefined,
      sort: browseSortParameterFor(browseFilters.sort) };
    requestParamsRef.current = requestParams;

    let cancelled = false;
    setBackendLoading(true);
    setBackendError(null);
    setBackendPageError(null);

    fetchFilteredListings(requestParams)
      .then((result) => {
        if (cancelled) return;
        setBackendListings(result.listings);
        setBackendNextCursor(result.nextCursor ?? null);
        setBackendError(result.error ?? null);
      })
      .catch((error) => {
        if (!cancelled) setBackendError(friendlyBackendError(error));
      })
      .finally(() => {
        if (!cancelled) setBackendLoading(false);
      });

    return () => {
      cancelled = true;
      if (requestGenerationRef.current === generation) ++requestGenerationRef.current;
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
    };
    // `backendRetryTick` re-issues the identical request — the serialized
    // params are rebuilt from the same browseFilters so retry is truthful.
  }, [browseFilters, categoryId, subcategoryId, title, isActiveContext, backendRetryTick, contextKey, routeQuery, updateBrowseFilters]);

  // Re-issue the failed first-page request with the unchanged filter set.
  const retryBackendListings = useCallback(() => {
    setBackendError(null);
    setBackendRetryTick((c) => c + 1);
  }, []);

  // Next-page fetch — reuses the serialized params of the in-flight filter
  // set and appends deduped rows. A page-level failure keeps the loaded
  // items and leaves the cursor unchanged so the next end-reached retries
  // the same page.
  const loadMoreBackendListings = useCallback(() => {
    const params = requestParamsRef.current;
    if (!isActiveContext || !params || !backendNextCursor || backendLoading || pageRequestPendingRef.current) return;
    const generation = requestGenerationRef.current;
    pageRequestPendingRef.current = true;
    setBackendLoadingMore(true);
    setBackendPageError(null);
    fetchFilteredListings({ ...params, cursor: backendNextCursor })
      .then((result) => {
        if (requestGenerationRef.current !== generation) return;
        if (result.error) {
          setBackendPageError(friendlyBackendError(result.error));
          return;
        }
        setBackendListings((prev) => {
          const existing = new Set((prev ?? []).map((l) => l.id));
          const appended = result.listings.filter((l) => !existing.has(l.id));
          return [...(prev ?? []), ...appended];
        });
        setBackendNextCursor(result.nextCursor ?? null);
      })
      .catch((error) => {
        if (requestGenerationRef.current === generation) setBackendPageError(friendlyBackendError(error));
      })
      .finally(() => {
        if (requestGenerationRef.current !== generation) return;
        pageRequestPendingRef.current = false;
        setBackendLoadingMore(false);
      });
  }, [backendNextCursor, backendLoading, isActiveContext]);

  return {
    backendListings,
    backendLoading,
    backendError,
    backendNextCursor,
    backendHasMore: backendListings !== null && Boolean(backendNextCursor),
    backendLoadingMore,
    backendPageError,
    loadMoreBackendListings,
    retryBackendListings };
}
