import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useHaptic } from '../useHaptic';
import { useDebouncedValue } from '../useDebouncedValue';
import { useStore, type BrowseFilterState } from '../../store/useStore';
import { searchListingsFromApi, type ListingSearchSort } from '../../services/feedApi';
import { searchUsers, type UserSearchResult } from '../../services/profileApi';
import { recordRecentSearch } from '../../services/searchHistory';
import { buildListingFeedUnit, type DiscoveryFeedUnit } from '../../contracts/discoveryFeedUnit';
import { AspectRatio } from '../../theme/designTokens';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when this hook is mounted outside the app shell (tests, story mounts).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Search debounce ──
const SEARCH_DEBOUNCE_MS = 180;
const PEOPLE_SEARCH_DEBOUNCE_MS = 300;
/** Page size for item search — matches the limit sent to /search/listings. */
const SEARCH_PAGE_SIZE = 50;

/** Filter-sheet sort labels → GET /search/listings sort enum
 *  (backend/api/src/routes/searchExtended.ts). 'Ending soon' is only
 *  offered in auction contexts, but the backend honours it for any search —
 *  an auction-context preset applied here must reach the API verbatim
 *  instead of silently degrading to relevance. */
const SEARCH_SORT_MAP: Record<string, ListingSearchSort> = {
  Recommended: 'relevance',
  Newest: 'recent',
  'Price: Low to High': 'price_asc',
  'Price: High to Low': 'price_desc',
  'Most liked': 'most_liked',
  'Ending soon': 'ending_soon',
};

export type DiscoverySearchScope = 'items' | 'people';

/**
 * Owns the UnifiedDiscovery search surface: the query, the Items/People
 * scope, the shared browseFilters → backend search-params serialization,
 * the debounced item/people requests, pagination, the retry counters that
 * re-issue a failed search, and the fallback-transparency flag that tells
 * the user when results came from the typo-tolerant path.
 */
export function useDiscoverySearch(initialQuery?: string) {
  const haptic = useHaptic();
  const { t } = useAppTranslation('search');
  const currentUserId = useStore((state) => state.currentUser?.id);

  // ── Search state ──
  const [query, setQuery] = useState(initialQuery ?? '');
  // Field focus drives the typeahead landing: focused + below the
  // live-search minimum → recents/trending/suggestions layer instead of
  // the feed (Pinterest `search_guide_*`/`search_autocomplete_*` grammar).
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [searchRetryCount, setSearchRetryCount] = useState(0);
  const [peopleRetryCount, setPeopleRetryCount] = useState(0);
  const normalizedQuery = query.trim().toLowerCase();

  // ── Search filters — the shared browseFilters contract is the single
  //  source of truth the Filter sheet edits. Search requests serialize the
  //  backend-supported subset (brands, sizes, condition, price bounds,
  //  sustainability, sort); the query text itself stays local to this
  //  screen so the sheet's `query` field never overwrites it.
  const browseFilters = useStore((state) => state.browseFilters);
  const updateBrowseFilters = useStore((state) => state.updateBrowseFilters);

  // Context-scoped filters: discovery owns the `discovery` bucket, so the
  // old blunt reset-on-mount is unnecessary — facet filters applied in
  // Browse/Category surfaces live in their own buckets and can no longer
  // bleed in, while this surface's own applied filters persist across the
  // Filter-sheet push (the sheet writes the still-active discovery bucket).
  const activateBrowseContext = useStore((state) => state.activateBrowseContext);
  useEffect(() => {
    activateBrowseContext('discovery');
  }, [activateBrowseContext]);

  const searchFilters = useMemo(() => ({
    limit: SEARCH_PAGE_SIZE,
    brands: browseFilters.brands.length > 0 ? browseFilters.brands : undefined,
    sizes: browseFilters.sizes.length > 0 ? browseFilters.sizes : undefined,
    condition: browseFilters.condition !== 'Any' ? browseFilters.condition : undefined,
    priceMin: browseFilters.priceMin ?? undefined,
    priceMax: browseFilters.priceMax ?? undefined,
    acceptsOffers: browseFilters.openToOffers || undefined,
    // Strict seller-rating floor — unrated sellers never pass it (even at
    // 0), matching the server's `IS NOT NULL AND avg_rating >= floor`.
    minSellerRating: browseFilters.minSellerRating ?? undefined,
    sort: SEARCH_SORT_MAP[browseFilters.sort] ?? 'relevance',
  }), [browseFilters]);

  // Badge parity with SearchScreen: sort is a presentation preference, not
  // a narrowing filter — it is deliberately NOT counted here.
  const activeSearchFilterCount =
    browseFilters.brands.length +
    browseFilters.sizes.length +
    (browseFilters.condition !== 'Any' ? 1 : 0) +
    (browseFilters.priceMin != null || browseFilters.priceMax != null ? 1 : 0) +
    (browseFilters.openToOffers ? 1 : 0) +
    (browseFilters.minSellerRating != null ? 1 : 0);

  const clearSearchFilters = useCallback(() => {
    updateBrowseFilters({
      sort: 'Recommended',
      brands: [],
      sizes: [],
      condition: 'Any',
      priceMin: null,
      priceMax: null,
      openToOffers: false,
      minSellerRating: null,
    });
  }, [updateBrowseFilters]);

  // The facet dimensions the result surface renders as removable chips.
  // Sort is deliberately excluded — it is a presentation preference, not a
  // narrowing filter (same rule as activeSearchFilterCount).
  const appliedFilters = useMemo(
    () => ({
      brands: browseFilters.brands,
      sizes: browseFilters.sizes,
      condition: browseFilters.condition,
      priceMin: browseFilters.priceMin,
      priceMax: browseFilters.priceMax,
      openToOffers: browseFilters.openToOffers,
      minSellerRating: browseFilters.minSellerRating,
    }),
    [browseFilters],
  );

  /** Removes exactly one applied dimension — the chip contract. */
  const removeSearchFilter = useCallback(
    (kind: 'brand' | 'size' | 'condition' | 'price' | 'offers' | 'rating', value?: string) => {
      const update: Partial<BrowseFilterState> = {};
      if (kind === 'brand' && value != null) {
        update.brands = browseFilters.brands.filter((b) => b !== value);
      } else if (kind === 'size' && value != null) {
        update.sizes = browseFilters.sizes.filter((s) => s !== value);
      } else if (kind === 'condition') {
        update.condition = 'Any';
      } else if (kind === 'price') {
        update.priceMin = null;
        update.priceMax = null;
      } else if (kind === 'offers') {
        update.openToOffers = false;
      } else if (kind === 'rating') {
        update.minSellerRating = null;
      } else {
        return;
      }
      updateBrowseFilters(update);
    },
    [browseFilters, updateBrowseFilters],
  );

  // ── Search results state ──
  const [searchResults, setSearchResults] = useState<DiscoveryFeedUnit[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  // Append-page failure is a distinct state from initial-load failure: a
  // failed page-2 on a populated list must surface a failed-page retry in
  // the footer, not replace the results with an error screen (FRESH-03).
  const [searchPageError, setSearchPageError] = useState<string | null>(null);
  // Typo-tolerance transparency: true only when the backend reported a
  // retrieval fallback (no exact matches → similar items). Never inferred.
  const [searchUsedFallback, setSearchUsedFallback] = useState(false);
  const [searchPage, setSearchPage] = useState(1);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [isSearchingMore, setIsSearchingMore] = useState(false);
  const [peopleResults, setPeopleResults] = useState<UserSearchResult[]>([]);
  const [isSearchingPeople, setIsSearchingPeople] = useState(false);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [searchScope, setSearchScope] = useState<DiscoverySearchScope>('items');

  // ── Request identity (FRESH-02) ──
  // Monotonic epoch incremented on every new query/filter/scope/retry run.
  // Both the debounced initial fetch AND the paginated loadMore capture the
  // epoch that issued them; any async write is discarded once the epoch has
  // moved on, so a slow page-2 response from query A can never append into
  // query B's results or clobber its paging state.
  const searchEpochRef = useRef(0);
  // Epoch whose next page is currently in flight (-1 = none). Synchronous,
  // so back-to-back onEndReached calls from one render cannot double-fetch
  // the same page; keyed by epoch so a new query is never blocked by a
  // stale page request that is still pending.
  const pageInFlightEpochRef = useRef(-1);

  // People-search request identity — the people fetch has no epoch of its
  // own; this monotonic id plays the role the old effect's `cancelled`
  // flag did, invalidating an in-flight people request the moment any of
  // its inputs moves (the debounced commit only restarts the window).
  const peopleReqIdRef = useRef(0);

  // ── Search debounce ──
  // Each fetch is gated on a memoized composite of every input that used
  // to retrigger its hand-rolled effect timer: any one of them moving
  // restarts the same trailing-edge window, and unrelated renders cannot
  // keep resetting it. `initialValue: null` keeps the mount commit inside
  // the delay window, matching the original setTimeout-on-mount timing.
  const itemSearchInputs = useMemo(
    () => ({
      normalizedQuery,
      searchScope,
      searchRetryCount,
      searchFilters,
      t }),
    [normalizedQuery, searchScope, searchRetryCount, searchFilters, t],
  );
  const debouncedItemSearchInputs = useDebouncedValue(
    itemSearchInputs,
    SEARCH_DEBOUNCE_MS,
    null,
  );
  const peopleSearchInputs = useMemo(
    () => ({ normalizedQuery, searchScope, peopleRetryCount, t }),
    [normalizedQuery, searchScope, peopleRetryCount, t],
  );
  const debouncedPeopleSearchInputs = useDebouncedValue(
    peopleSearchInputs,
    PEOPLE_SEARCH_DEBOUNCE_MS,
    null,
  );

  // ── Search request bookkeeping (runs immediately on every input change,
  //  exactly like the head of the original single effect) ──
  useEffect(() => {
    // Every run is a new request identity — pending initial fetches
    // and in-flight page fetches from the previous identity are dead.
    searchEpochRef.current += 1;

    if (!normalizedQuery || normalizedQuery.length < 2) {
      setSearchResults([]);
      setSearchError(null);
      setSearchPageError(null);
      setSearchUsedFallback(false);
      setSearchPage(1);
      setSearchHasMore(false);
      setIsSearchingMore(false);
      setPeopleResults([]);
      setPeopleError(null);
      setIsSearching(false);
      setIsSearchingPeople(false);
      return;
    }

    // Scope is user-controlled — this effect must never override an explicit
    // Items/People selection. When the People scope is active, the
    // people-search effect below owns the query; item results stay cached so
    // toggling back to Items is instant.
    if (searchScope !== 'items') {
      setIsSearching(false);
      setIsSearchingMore(false);
      setSearchPageError(null);
      return;
    }

    setIsSearching(true);
    setIsSearchingMore(false);
    setSearchPageError(null);
    // `searchFilters` is memoized — a filter edit re-issues the request.
    // The epoch additionally invalidates any page fetch still in flight
    // from the previous identity.
  }, [normalizedQuery, searchScope, searchRetryCount, searchFilters, t]);

  // ── Item search fetch — fires only when the debounced inputs commit ──
  useEffect(() => {
    const d = debouncedItemSearchInputs;
    if (!d) return;
    if (!d.normalizedQuery || d.normalizedQuery.length < 2) return;
    if (d.searchScope !== 'items') return;

    let cancelled = false;
    const epoch = searchEpochRef.current;
    searchListingsFromApi(d.normalizedQuery, d.searchFilters)
      .then((result) => {
        if (cancelled || epoch !== searchEpochRef.current) return;
        if (result.error) {
          setSearchResults([]);
          setSearchHasMore(false);
          setSearchError(d.t('errors.searchUnavailableBody'));
        } else {
          setSearchError(null);
            // Map search results to feed units directly — each result becomes
            // a ListingFeedUnit with its real media URI.
            setSearchResults(result.items.map((item) => buildListingFeedUnit(
              {
                id: item.id,
                title: item.title || 'Untitled',
                brand: item.brand ?? null,
                size: item.size ?? null,
                condition: null,
                // Truthful commerce facts: a missing/invalid price stays null
                // (the tile omits the price line) rather than a fabricated £0.
                price: typeof item.priceGbp === 'number' && Number.isFinite(item.priceGbp)
                  ? item.priceGbp
                  : null,
                images: item.images && item.images.length > 0
                  ? item.images
                  : item.imageUrl ? [item.imageUrl] : [],
                // The search API returns no engagement counts — null means
                // "unknown", not a factual "0 likes".
                likes: null,
                sellerId: item.sellerId,
                category: item.category ?? '',
                // Paid-placement fields pass through verbatim — the summary
                // mapper gates them on promoted===true, so an organic row can
                // never leak a disclosure or tracking id.
                promoted: item.promoted === true ? true : undefined,
                disclosure: item.disclosure ?? null,
                promotionId: item.promotionId ?? null,
                createdAt: item.createdAt },
              item.imageUrl ?? item.images?.[0] ?? '',
              // The Search API does not currently return media dimensions or
              // an aspect ratio. Most fashion marketplace imagery is portrait,
              // so 4:5 (marketplace standard) is the correct fallback rather
              // than 1:1 square, which would crop portrait items awkwardly.
              // When the API later exposes aspectRatio or mediaWidth/
              // mediaHeight, those real values are preferred here.
              item.aspectRatio ??
                (item.mediaWidth && item.mediaHeight
                  ? item.mediaWidth / item.mediaHeight
                  : AspectRatio.marketplace),
            )));
            setSearchPage(1);
            // Page-based API has no total count — a full page is the only
            // honest signal that another page may exist.
            setSearchHasMore(result.items.length >= SEARCH_PAGE_SIZE);
            setSearchUsedFallback(
              result.fallback === true || Boolean(result.retrievalMeta?.fallbackReason),
            );
          }
        })
        .finally(() => {
          if (!cancelled && epoch === searchEpochRef.current) setIsSearching(false);
        });

    return () => { cancelled = true; };
    // `cancelled` guards this effect's own writes; the epoch additionally
    // invalidates any page fetch still in flight from the previous identity.
  }, [debouncedItemSearchInputs]);

  // ── Search pagination — page-based (the contract supports `page`, not a
  //  cursor). Appends deduped units; an error mid-pagination keeps the
  //  loaded pages and surfaces a failed-page retry, not a full-screen error
  //  (FRESH-03). The epoch captured here ties every write to the query
  //  identity that issued the page request (FRESH-02). ──
  const loadMoreSearch = useCallback(() => {
    if (
      normalizedQuery.length < 2 ||
      searchScope !== 'items' ||
      isSearching ||
      isSearchingMore ||
      !searchHasMore
    ) {
      return;
    }
    const nextPage = searchPage + 1;
    const epoch = searchEpochRef.current;
    if (pageInFlightEpochRef.current === epoch) return;
    pageInFlightEpochRef.current = epoch;
    setIsSearchingMore(true);
    setSearchPageError(null);
    searchListingsFromApi(normalizedQuery, { ...searchFilters, page: nextPage })
      .then((result) => {
        // A page response that resolves after the query/filter/scope moved
        // on belongs to a dead identity — drop it entirely.
        if (epoch !== searchEpochRef.current) return;
        if (result.error) {
          setSearchPageError(t('errors.loadMoreFailed'));
          return;
        }
        setSearchPage(nextPage);
        setSearchHasMore(result.items.length >= SEARCH_PAGE_SIZE);
        if (result.items.length === 0) return;
        setSearchResults((prev) => {
          const seen = new Set(prev.map((u) => u.id));
          const appended = result.items
            .filter((item) => !seen.has(`listing:${item.id}`))
            .map((item) => buildListingFeedUnit(
              {
                id: item.id,
                title: item.title || 'Untitled',
                brand: item.brand ?? null,
                size: item.size ?? null,
                condition: null,
                price: typeof item.priceGbp === 'number' && Number.isFinite(item.priceGbp)
                  ? item.priceGbp
                  : null,
                images: item.images && item.images.length > 0
                  ? item.images
                  : item.imageUrl ? [item.imageUrl] : [],
                likes: null,
                sellerId: item.sellerId,
                category: item.category ?? '',
                promoted: item.promoted === true ? true : undefined,
                disclosure: item.disclosure ?? null,
                promotionId: item.promotionId ?? null,
                createdAt: item.createdAt },
              item.imageUrl ?? item.images?.[0] ?? '',
              item.aspectRatio ??
                (item.mediaWidth && item.mediaHeight
                  ? item.mediaWidth / item.mediaHeight
                  : AspectRatio.marketplace),
            ));
          return [...prev, ...appended];
        });
      })
      .catch(() => {
        if (epoch !== searchEpochRef.current) return;
        setSearchPageError(t('errors.loadMoreFailed'));
      })
      .finally(() => {
        if (pageInFlightEpochRef.current === epoch) pageInFlightEpochRef.current = -1;
        if (epoch === searchEpochRef.current) setIsSearchingMore(false);
      });
  }, [
    normalizedQuery,
    searchScope,
    isSearching,
    isSearchingMore,
    searchHasMore,
    searchPage,
    searchFilters,
    t,
  ]);

  // ── People search bookkeeping — runs immediately on every input change;
  //  the cleanup invalidates any in-flight people fetch, the role the old
  //  effect's `cancelled` flag played. ──
  useEffect(() => {
    if (!normalizedQuery || normalizedQuery.length < 2 || searchScope !== 'people') {
      setPeopleResults([]);
      setPeopleError(null);
      setIsSearchingPeople(false);
    }
    return () => { peopleReqIdRef.current += 1; };
  }, [normalizedQuery, searchScope, peopleRetryCount, t]);

  // ── People search fetch — fires only when the debounced inputs commit ──
  useEffect(() => {
    const d = debouncedPeopleSearchInputs;
    if (!d) return;
    if (!d.normalizedQuery || d.normalizedQuery.length < 2 || d.searchScope !== 'people') {
      return;
    }
    const reqId = peopleReqIdRef.current;
    setIsSearchingPeople(true);
    setPeopleError(null);
    searchUsers(d.normalizedQuery, 20)
      .then((results) => {
        if (reqId === peopleReqIdRef.current) setPeopleResults(results);
      })
      .catch(() => {
        // A failed people search is an error state, not "No people found" —
        // keep the distinction honest so the user can retry.
        if (reqId === peopleReqIdRef.current) {
          setPeopleResults([]);
          setPeopleError(d.t('errors.peopleUnavailableBody'));
        }
      })
      .finally(() => {
        if (reqId === peopleReqIdRef.current) setIsSearchingPeople(false);
      });
  }, [debouncedPeopleSearchInputs]);

  const handleSubmitSearch = useCallback(() => {
    if (normalizedQuery.length >= 2) {
      haptic.light();
      // Persist the submitted query so it appears in recent searches and
      // future autocomplete. Fire-and-forget — never blocks the search.
      // Record the user's casing (`query.trim()`), not the lowercased
      // request key — history should echo what they typed.
      recordRecentSearch(query.trim(), currentUserId).catch(() => undefined);
    }
  }, [normalizedQuery, query, haptic, currentUserId]);

  // Typeahead pick — a tapped suggestion is a submitted query: it fills the
  // field (which re-arms the debounced effect → results) and lands in
  // recents exactly like a keyboard submit. Terms under the live-search
  // minimum are rejected so a pick can never dead-end on an empty surface.
  const pickSearchTerm = useCallback((term: string) => {
    const trimmed = term.trim();
    if (trimmed.length < 2) return;
    haptic.light();
    setQuery(trimmed);
    recordRecentSearch(trimmed, currentUserId).catch(() => undefined);
  }, [haptic, currentUserId]);

  const retrySearch = useCallback(() => {
    setSearchError(null);
    setSearchPageError(null);
    setSearchRetryCount((c) => c + 1);
  }, []);

  // Re-issues the exact failed page: `searchPage` only advances on a
  // successful append, so retrying requests the same `page` that failed.
  const retrySearchPage = useCallback(() => {
    setSearchPageError(null);
    loadMoreSearch();
  }, [loadMoreSearch]);

  const retryPeopleSearch = useCallback(() => {
    setPeopleError(null);
    setPeopleRetryCount((c) => c + 1);
  }, []);

  const isSearchingMode = normalizedQuery.length >= 2;

  return {
    query,
    setQuery,
    setIsSearchFocused,
    isSearchFocused,
    pickSearchTerm,
    isSearchingMode,
    searchScope,
    setSearchScope,
    // Search results are already feed units (built in the effect)
    searchResults,
    isSearching,
    searchError,
    retrySearch,
    searchPageError,
    retrySearchPage,
    searchUsedFallback,
    searchHasMore,
    isSearchingMore,
    loadMoreSearch,
    peopleResults,
    isSearchingPeople,
    peopleError,
    retryPeopleSearch,
    activeSearchFilterCount,
    appliedFilters,
    removeSearchFilter,
    clearSearchFilters,
    handleSubmitSearch,
  };
}
