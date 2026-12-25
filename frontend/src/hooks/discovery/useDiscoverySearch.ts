import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useHaptic } from '../useHaptic';
import { useDebouncedValue } from '../useDebouncedValue';
import { useStore, type BrowseFilterState } from '../../store/useStore';
import { DISCOVERY_BROWSE_CONTEXT, getBrowseContextFilters } from '../../store/browseFilterContexts';
import { searchListingsFromApi, type ListingSearchSort, type SearchApiResult } from '../../services/feedApi';
import { searchUsersPage, USER_SEARCH_PAGE_LIMIT, type UserSearchResult } from '../../services/profileApi';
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

function hasNextSearchPage(result: SearchApiResult, page: number): boolean {
  return result.total === undefined
    ? result.items.length >= SEARCH_PAGE_SIZE
    : page * SEARCH_PAGE_SIZE < result.total;
}

// Stable empty results for the exposure guard — a fresh `[]` per render
// would churn every memo downstream of `searchResults`.
const EMPTY_SEARCH_RESULTS: DiscoveryFeedUnit[] = [];
const EMPTY_PEOPLE_RESULTS: UserSearchResult[] = [];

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
  // Committed intent vs live draft (GAP-DISC-03 / Design.md focused-search
  // contract): `query` is what the field shows; `committedQuery` is the
  // search the results surface is answering. Results mode requires a
  // committed query of live-search length AND the draft still matching it —
  // editing the field after a commit returns the surface to the suggestion
  // layer, and only submit/pick re-commits results (Pinterest grammar:
  // typing refines intent, it does not fire the search). Fetches stay keyed
  // on the draft so a commit lands on already-warm results; the exposure
  // guard below keeps units that answer a different draft from ever
  // rendering under the committed query.
  const [committedQuery, setCommittedQuery] = useState((initialQuery ?? '').trim());
  // Field focus drives the typeahead landing: focused + below the
  // live-search minimum → recents/trending/suggestions layer instead of
  // the feed (Pinterest `search_guide_*`/`search_autocomplete_*` grammar).
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [searchRetryCount, setSearchRetryCount] = useState(0);
  const [peopleRetryCount, setPeopleRetryCount] = useState(0);
  const normalizedQuery = query.trim().toLowerCase();

  // This screen and its filter sheet own the same bucket even when another
  // tab is active or a result covers the screen.
  const browseFilters = useStore(state => getBrowseContextFilters(state, DISCOVERY_BROWSE_CONTEXT));
  const updateForContext = useStore(state => state.updateBrowseFiltersForContext);
  const updateBrowseFilters = useCallback((updates: Partial<BrowseFilterState>) => {
    updateForContext(DISCOVERY_BROWSE_CONTEXT, updates);
  }, [updateForContext]);

  const searchFilters = useMemo(() => ({
    limit: SEARCH_PAGE_SIZE,
    brands: browseFilters.brands.length > 0 ? browseFilters.brands : undefined,
    sizes: browseFilters.sizes.length > 0 ? browseFilters.sizes : undefined,
    // Declared colour/material (migration 418) — server-backed on
    // /search/listings since the generated-column wave.
    colours: browseFilters.colours.length > 0 ? browseFilters.colours : undefined,
    materials: browseFilters.materials.length > 0 ? browseFilters.materials : undefined,
    condition: browseFilters.condition !== 'Any' ? browseFilters.condition : undefined,
    priceMin: browseFilters.priceMin ?? undefined,
    priceMax: browseFilters.priceMax ?? undefined,
    acceptsOffers: browseFilters.openToOffers || undefined,
    // "Free delivery" — seller-covered postage, server-side over the whole
    // catalogue (the same predicate the facet chip and the tile read).
    freeDelivery: browseFilters.freeDelivery || undefined,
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
    browseFilters.colours.length +
    browseFilters.materials.length +
    (browseFilters.condition !== 'Any' ? 1 : 0) +
    (browseFilters.priceMin != null || browseFilters.priceMax != null ? 1 : 0) +
    (browseFilters.openToOffers ? 1 : 0) +
    (browseFilters.minSellerRating != null ? 1 : 0);

  const clearSearchFilters = useCallback(() => {
    updateBrowseFilters({
      brands: [],
      sizes: [],
      colours: [],
      materials: [],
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
      colours: browseFilters.colours,
      materials: browseFilters.materials,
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
    (kind: 'brand' | 'size' | 'colour' | 'material' | 'condition' | 'price' | 'offers' | 'rating', value?: string) => {
      const update: Partial<BrowseFilterState> = {};
      if (kind === 'brand' && value != null) {
        update.brands = browseFilters.brands.filter((b) => b !== value);
      } else if (kind === 'size' && value != null) {
        update.sizes = browseFilters.sizes.filter((s) => s !== value);
      } else if (kind === 'colour' && value != null) {
        update.colours = browseFilters.colours.filter((c) => c.toLowerCase() !== value.toLowerCase());
      } else if (kind === 'material' && value != null) {
        update.materials = browseFilters.materials.filter((m) => m.toLowerCase() !== value.toLowerCase());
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
  // The composite request identity the stored units actually answer. Units fetched
  // for one draft must never render under another — the committed/draft
  // split above makes that window reachable (commit 'aa' → type 'aab' →
  // back to 'aa' before the 'aa' refetch lands), so exposure is gated on
  // this identity matching the live draft.
  const [searchResultsFor, setSearchResultsFor] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  // Append-page failure is a distinct state from initial-load failure: a
  // failed page-2 on a populated list must surface a failed-page retry in
  // the footer, not replace the results with an error screen (FRESH-03).
  const [searchPageError, setSearchPageError] = useState<string | null>(null);
  // Typo-tolerance transparency: true only when the backend reported a
  // retrieval fallback (no exact matches → similar items). Never inferred.
  const [searchUsedFallback, setSearchUsedFallback] = useState(false);
  // Live-index "did you mean" — the server's trigram-corrected canonical
  // term, present only when the fallback leg served results above the
  // server's confidence floor. Identity-gated like every other search fact:
  // a correction earned by one query never renders for another.
  const [searchCorrection, setSearchCorrection] = useState<{ term: string; similarity: number } | null>(null);
  const [searchResultTotal, setSearchResultTotal] = useState<number>();
  const [searchPage, setSearchPage] = useState(1);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [isSearchingMore, setIsSearchingMore] = useState(false);
  const [peopleResults, setPeopleResults] = useState<UserSearchResult[]>([]);
  const [peopleResultsFor, setPeopleResultsFor] = useState('');
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [peopleErrorFor, setPeopleErrorFor] = useState('');
  const [peopleRequestFor, setPeopleRequestFor] = useState('');
  const [peopleLoadingFor, setPeopleLoadingFor] = useState('');
  // The People scope is a windowed rail like every other list in the app: the
  // server hands back a cursor and the client carries it. Page state belongs to
  // the identity that produced it, so every field below is cleared with the
  // identity (see the bookkeeping effect) and re-earned from the response.
  const [peopleHasMore, setPeopleHasMore] = useState(false);
  const [peopleIsLoadingMore, setPeopleIsLoadingMore] = useState(false);
  // A failed page is not a failed search: the people already on screen stay,
  // and only the missing page is retried.
  const [peoplePageError, setPeoplePageError] = useState<string | null>(null);
  const peopleCursorRef = useRef<string | null>(null);
  // Same role as `pageInFlightEpochRef` on the items lane: keyed by the people
  // request id, so a new query is never blocked by a dead page request.
  const peoplePageInFlightRef = useRef<number | null>(null);
  const [searchScope, setSearchScope] = useState<DiscoverySearchScope>('items');
  const lastRouteQuery = useRef(initialQuery);
  useEffect(() => {
    if (lastRouteQuery.current === initialQuery) return;
    lastRouteQuery.current = initialQuery;
    if (initialQuery === undefined) return;
    setQuery(initialQuery);
    setCommittedQuery(initialQuery.trim());
    setSearchScope('items');
    setIsSearchFocused(false);
  }, [initialQuery]);
  // The visible item state belongs to the complete request, not just its
  // text. A filter/sort edit changes the answer immediately, while the next
  // network request intentionally waits for the debounce.
  const currentSearchIdentity = JSON.stringify([
    normalizedQuery,
    searchRetryCount,
    searchFilters,
    currentUserId ?? null,
  ]);
  // Viewport identity mirrors the actual item request inputs but deliberately
  // excludes the retry counter, so an explicit retry keeps the buyer's place.
  const itemWindowIdentity = JSON.stringify([
    normalizedQuery,
    searchFilters,
    currentUserId ?? null,
  ]);
  // People search may be personalized by the active account, so visible
  // state must not cross an account switch while this hook remains mounted.
  const currentPeopleIdentity = JSON.stringify([
    normalizedQuery,
    peopleRetryCount,
    currentUserId ?? null,
  ]);
  const canSearchPeople = normalizedQuery.length >= 2;
  // Treat a new identity as pending immediately, including the debounce
  // interval before its request effect starts. This prevents stale empty or
  // error UI from rendering for a newly typed query.
  const isSearchingPeople = searchScope === 'people' && canSearchPeople && (
    peopleRequestFor !== currentPeopleIdentity || peopleLoadingFor === currentPeopleIdentity
  );
  const isSearchingCurrentItems = normalizedQuery.length >= 2 && searchScope === 'items' && (
    searchResultsFor !== currentSearchIdentity || isSearching
  );

  // ── Request identity (FRESH-02) ──
  // Monotonic epoch incremented on every new query/filter/scope/retry run.
  // Both the debounced initial fetch AND the paginated loadMore capture the
  // epoch that issued them; any async write is discarded once the epoch has
  // moved on, so a slow page-2 response from query A can never append into
  // query B's results or clobber its paging state.
  const searchEpochRef = useRef(0);
  const requestedItemsIdentityRef = useRef('');
  const lastItemIdentityRef = useRef(currentSearchIdentity);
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
      searchRetryCount,
      searchFilters,
      currentUserId,
      t }),
    [normalizedQuery, searchRetryCount, searchFilters, currentUserId, t],
  );
  const debouncedItemSearchInputs = useDebouncedValue(
    itemSearchInputs,
    SEARCH_DEBOUNCE_MS,
    null,
  );
  const peopleSearchInputs = useMemo(
    () => ({ normalizedQuery, peopleRetryCount, currentUserId, t }),
    [normalizedQuery, peopleRetryCount, currentUserId, t],
  );
  const debouncedPeopleSearchInputs = useDebouncedValue(
    peopleSearchInputs,
    PEOPLE_SEARCH_DEBOUNCE_MS,
    null,
  );

  // ── Item window bookkeeping. Scope changes leave resolved pages and
  //  in-flight requests intact; query/filter/account changes invalidate it. ──
  useEffect(() => {
    searchEpochRef.current += 1;
    if (lastItemIdentityRef.current !== currentSearchIdentity) {
      lastItemIdentityRef.current = currentSearchIdentity;
      setSearchResults([]);
      setSearchResultsFor('');
      setSearchError(null);
      setSearchPageError(null);
      setSearchUsedFallback(false);
      setSearchCorrection(null);
      setSearchResultTotal(undefined);
      setSearchPage(1);
      setSearchHasMore(false);
      setIsSearchingMore(false);
    }
    if (requestedItemsIdentityRef.current !== currentSearchIdentity) {
      requestedItemsIdentityRef.current = '';
    }

    if (!normalizedQuery || normalizedQuery.length < 2) {
      setSearchResults([]);
      setSearchResultsFor(currentSearchIdentity);
      setSearchError(null);
      setSearchPageError(null);
      setSearchUsedFallback(false);
      setSearchCorrection(null);
      setSearchResultTotal(undefined);
      setSearchPage(1);
      setSearchHasMore(false);
      setIsSearchingMore(false);
      setPeopleResults([]);
      setPeopleResultsFor('');
      setPeopleError(null);
      setPeopleErrorFor('');
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    setIsSearchingMore(false);
    setSearchPageError(null);
    // `searchFilters` is memoized — a filter edit re-issues the request.
    // The epoch additionally invalidates any page fetch still in flight
    // from the previous identity.
  }, [normalizedQuery, searchRetryCount, searchFilters, currentSearchIdentity, t]);

  // ── Item search fetch — fires only when the debounced inputs commit ──
  useEffect(() => {
    const d = debouncedItemSearchInputs;
    if (!d) return;
    if (!d.normalizedQuery || d.normalizedQuery.length < 2) return;
    if (searchScope !== 'items') return;
    const requestIdentity = JSON.stringify([
      d.normalizedQuery,
      d.searchRetryCount,
      d.searchFilters,
      d.currentUserId ?? null,
    ]);
    if (requestIdentity !== currentSearchIdentity) return;
    if (searchResultsFor === currentSearchIdentity || requestedItemsIdentityRef.current === currentSearchIdentity) return;

    requestedItemsIdentityRef.current = currentSearchIdentity;
    const epoch = searchEpochRef.current;
    searchListingsFromApi(d.normalizedQuery, d.searchFilters)
      .then((result) => {
        if (epoch !== searchEpochRef.current) return;
        if (result.error) {
          setSearchResults([]);
          setSearchResultsFor(JSON.stringify([
            d.normalizedQuery, d.searchRetryCount, d.searchFilters, d.currentUserId ?? null,
          ]));
          setSearchHasMore(false);
          setSearchUsedFallback(false);
          setSearchCorrection(null);
          setSearchResultTotal(undefined);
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
                // The search wire now carries the like count (GAP-SOCIAL-01) —
                // a missing value stays null ("unknown"), never a fabricated 0.
                likes: typeof item.likes === 'number' ? item.likes : null,
                sellerId: item.sellerId,
                category: item.category ?? '',
                // Paid-placement fields pass through verbatim — the summary
                // mapper gates them on promoted===true, so an organic row can
                // never leak a disclosure or tracking id.
                promoted: item.promoted === true ? true : undefined,
                disclosure: item.disclosure ?? null,
                promotionId: item.promotionId ?? null,
                // Who pays postage, straight off the search row. The summary
                // contract narrows it and the card states only the
                // seller-covered case — platform/product/listingPurchaseTerms.ts
                // owns what a card is allowed to say about postage.
                shippingPayer: item.shippingPayer ?? null,
                createdAt: item.createdAt,
                // Declared colour/material + the server-computed protection
                // fee — the tile's inclusive figure reads the fee, never a
                // client-side rate (migration-418 wave).
                colour: item.colour ?? null,
                material: item.material ?? null,
                buyerProtectionFeeGbp:
                  typeof item.buyerProtectionFeeGbp === 'number'
                    ? item.buyerProtectionFeeGbp
                    : null },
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
            setSearchResultsFor(JSON.stringify([
              d.normalizedQuery, d.searchRetryCount, d.searchFilters, d.currentUserId ?? null,
            ]));
            setSearchPage(1);
            setSearchResultTotal(result.total);
            setSearchHasMore(hasNextSearchPage(result, 1));
            setSearchUsedFallback(
              result.fallback === true || Boolean(result.retrievalMeta?.fallbackReason),
            );
            setSearchCorrection(result.correction ?? null);
          }
        })
        .finally(() => {
          if (epoch === searchEpochRef.current) setIsSearching(false);
        });
  }, [debouncedItemSearchInputs, currentSearchIdentity, searchResultsFor, searchScope]);

  // ── Search pagination — page-based (the contract supports `page`, not a
  //  cursor). Appends deduped units; an error mid-pagination keeps the
  //  loaded pages and surfaces a failed-page retry, not a full-screen error
  //  (FRESH-03). The epoch captured here ties every write to the query
  //  identity that issued the page request (FRESH-02). ──
  const requestMoreSearch = useCallback((explicitRetry: boolean) => {
    if (
      normalizedQuery.length < 2 ||
      searchScope !== 'items' ||
      searchResultsFor !== currentSearchIdentity ||
      isSearching ||
      isSearchingMore ||
      !searchHasMore ||
      (searchPageError != null && !explicitRetry)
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
        setSearchHasMore(hasNextSearchPage(result, nextPage));
        if (result.total !== undefined) setSearchResultTotal(result.total);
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
                likes: typeof item.likes === 'number' ? item.likes : null,
                sellerId: item.sellerId,
                category: item.category ?? '',
                promoted: item.promoted === true ? true : undefined,
                disclosure: item.disclosure ?? null,
                promotionId: item.promotionId ?? null,
                // Who pays postage, straight off the search row. The summary
                // contract narrows it and the card states only the
                // seller-covered case — platform/product/listingPurchaseTerms.ts
                // owns what a card is allowed to say about postage.
                shippingPayer: item.shippingPayer ?? null,
                createdAt: item.createdAt,
                colour: item.colour ?? null,
                material: item.material ?? null,
                buyerProtectionFeeGbp:
                  typeof item.buyerProtectionFeeGbp === 'number'
                    ? item.buyerProtectionFeeGbp
                    : null },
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
    searchPageError,
    searchFilters,
    searchResultsFor,
    currentSearchIdentity,
    t,
  ]);

  // Public scroll callback deliberately accepts no arguments. A framework may
  // supply event data later; that must never be able to opt into retry mode.
  const loadMoreSearch = useCallback(() => {
    requestMoreSearch(false);
  }, [requestMoreSearch]);

  // ── People window bookkeeping follows its independent identity. Item-only
  //  filters and scope changes cannot erase people pages or their cursor. ──
  useEffect(() => {
    const reqId = ++peopleReqIdRef.current;
    peopleCursorRef.current = null;
    peoplePageInFlightRef.current = null;
    setPeopleHasMore(false);
    setPeopleIsLoadingMore(false);
    setPeoplePageError(null);
    if (!canSearchPeople) {
      setPeopleResults([]);
      setPeopleResultsFor('');
      setPeopleError(null);
      setPeopleErrorFor('');
      setPeopleRequestFor('');
      setPeopleLoadingFor('');
    } else {
      setPeopleResults([]);
      setPeopleResultsFor('');
      setPeopleRequestFor('');
      setPeopleLoadingFor('');
      setPeopleError(null);
      setPeopleErrorFor('');
    }
    return () => {
      if (peopleReqIdRef.current === reqId) peopleReqIdRef.current += 1;
    };
  }, [currentPeopleIdentity, canSearchPeople]);

  // ── People search fetch — fires only when the debounced inputs commit ──
  useEffect(() => {
    const d = debouncedPeopleSearchInputs;
    if (!d) return;
    if (!d.normalizedQuery || d.normalizedQuery.length < 2) {
      return;
    }
    if (searchScope !== 'people') return;
    const reqId = peopleReqIdRef.current;
    const requestIdentity = JSON.stringify([
      d.normalizedQuery,
      d.peopleRetryCount,
      d.currentUserId ?? null,
    ]);
    if (requestIdentity !== currentPeopleIdentity) return;
    if (peopleResultsFor === currentPeopleIdentity || peopleRequestFor === currentPeopleIdentity || peopleLoadingFor === currentPeopleIdentity) return;
    setPeopleRequestFor(requestIdentity);
    setPeopleLoadingFor(requestIdentity);
    setPeopleError(null);
    peopleCursorRef.current = null;
    searchUsersPage({ query: d.normalizedQuery, limit: USER_SEARCH_PAGE_LIMIT })
      .then((page) => {
        if (reqId !== peopleReqIdRef.current) return;
        setPeopleResults(page.items);
        setPeopleResultsFor(requestIdentity);
        setPeopleErrorFor('');
        peopleCursorRef.current = page.nextCursor;
        setPeopleHasMore(page.nextCursor !== null);
      })
      .catch(() => {
        // A failed people search is an error state, not "No people found" —
        // keep the distinction honest so the user can retry.
        if (reqId === peopleReqIdRef.current) {
          setPeopleResults([]);
          setPeopleResultsFor(requestIdentity);
          peopleCursorRef.current = null;
          setPeopleHasMore(false);
          setPeopleError(d.t('errors.peopleUnavailableBody'));
          setPeopleErrorFor(requestIdentity);
        }
      })
      .finally(() => {
        if (reqId === peopleReqIdRef.current) {
          setPeopleLoadingFor((identity) => identity === requestIdentity ? '' : identity);
        }
      });
  }, [debouncedPeopleSearchInputs, currentPeopleIdentity, peopleResultsFor, peopleRequestFor, peopleLoadingFor, searchScope]);

  // ── People pagination ──
  // Carries the cursor the server produced and appends the rows it hands back,
  // deduped by id. The retry path deliberately does NOT bump
  // `peopleRetryCount`: that would create a new request identity and hide the
  // people already on screen, which are still true.
  const requestMorePeople = useCallback((explicitRetry: boolean) => {
    if (
      normalizedQuery.length < 2 ||
      searchScope !== 'people' ||
      peopleResultsFor !== currentPeopleIdentity ||
      !peopleHasMore ||
      (peoplePageError != null && !explicitRetry)
    ) {
      return;
    }
    const cursor = peopleCursorRef.current;
    if (!cursor) return;
    const reqId = peopleReqIdRef.current;
    if (peoplePageInFlightRef.current === reqId) return;
    if (peopleIsLoadingMore) return;
    peoplePageInFlightRef.current = reqId;
    setPeopleIsLoadingMore(true);
    setPeoplePageError(null);
    searchUsersPage({ query: normalizedQuery, limit: USER_SEARCH_PAGE_LIMIT, cursor })
      .then((page) => {
        // A page that resolves after the query/scope/account moved on belongs to
        // a dead request; appending it would splice one search into another.
        if (reqId !== peopleReqIdRef.current) return;
        peopleCursorRef.current = page.nextCursor;
        setPeopleHasMore(page.nextCursor !== null);
        if (page.items.length === 0) return;
        setPeopleResults((prev) => {
          const seen = new Set(prev.map((user) => user.id));
          return [...prev, ...page.items.filter((user) => !seen.has(user.id))];
        });
      })
      .catch(() => {
        if (reqId !== peopleReqIdRef.current) return;
        setPeoplePageError(t('errors.loadMoreFailed'));
      })
      .finally(() => {
        if (peoplePageInFlightRef.current === reqId) peoplePageInFlightRef.current = null;
        if (reqId === peopleReqIdRef.current) setPeopleIsLoadingMore(false);
      });
  }, [
    normalizedQuery,
    searchScope,
    peopleResultsFor,
    currentPeopleIdentity,
    peopleHasMore,
    peoplePageError,
    peopleIsLoadingMore,
    t,
  ]);

  const loadMorePeople = useCallback(() => {
    requestMorePeople(false);
  }, [requestMorePeople]);

  // Re-issues the same cursor: the cursor only advances on a successful append.
  const retryPeoplePage = useCallback(() => {
    requestMorePeople(true);
  }, [requestMorePeople]);

  const handleSubmitSearch = useCallback(() => {
    const trimmed = query.trim();
    if (trimmed.length >= 2) {
      haptic.light();
      // Keyboard Search is a commit: the draft becomes the intent the
      // results surface answers (GAP-DISC-03). The debounced fetch keyed on
      // the draft is already warm or in flight, so results land without a
      // second request.
      setCommittedQuery(trimmed);
      // Persist the submitted query so it appears in recent searches and
      // future autocomplete. Fire-and-forget — never blocks the search.
      // Record the user's casing (`query.trim()`), not the lowercased
      // request key — history should echo what they typed.
      recordRecentSearch(trimmed, currentUserId).catch(() => undefined);
    }
  }, [query, haptic, currentUserId]);

  // Typeahead pick — a tapped suggestion is a submitted query: it fills the
  // field AND commits it (same end state as typing it and pressing the
  // keyboard's Search), and lands in recents exactly like that submit.
  // Terms under the live-search minimum are rejected so a pick can never
  // dead-end on an empty surface.
  const pickSearchTerm = useCallback((term: string) => {
    const trimmed = term.trim();
    if (trimmed.length < 2) return;
    haptic.light();
    setQuery(trimmed);
    setCommittedQuery(trimmed);
    recordRecentSearch(trimmed, currentUserId).catch(() => undefined);
  }, [haptic, currentUserId]);

  // "Back to discovery" — clears BOTH the draft and the committed intent so
  // the surface fully leaves search mode rather than retaining a query the
  // user explicitly dismissed.
  const clearSearch = useCallback(() => {
    setQuery('');
    setCommittedQuery('');
  }, []);

  const retrySearch = useCallback(() => {
    setSearchError(null);
    setSearchPageError(null);
    setSearchRetryCount((c) => c + 1);
  }, []);

  // Re-issues the exact failed page: `searchPage` only advances on a
  // successful append, so retrying requests the same `page` that failed.
  const retrySearchPage = useCallback(() => {
    requestMoreSearch(true);
  }, [requestMoreSearch]);

  const retryPeopleSearch = useCallback(() => {
    setPeopleError(null);
    setPeopleErrorFor('');
    setPeopleRetryCount((c) => c + 1);
  }, []);

  const setSort = useCallback((sort: BrowseFilterState['sort']) => updateBrowseFilters({ sort }), [updateBrowseFilters]);

  // Results mode = a committed query at live-search length whose draft the
  // user has not diverged from. Typing past the commit (or clearing the
  // field) returns the surface to the focused suggestion layer; only a
  // submit or pick re-enters results (Design.md "Results transition").
  const committedNormalizedQuery = committedQuery.toLowerCase();
  const isSearchingMode =
    committedNormalizedQuery.length >= 2 &&
    normalizedQuery === committedNormalizedQuery;

  return {
    query,
    committedQuery,
    setQuery,
    setIsSearchFocused,
    isSearchFocused,
    pickSearchTerm,
    clearSearch,
    isSearchingMode,
    searchScope,
    setSearchScope,
    itemWindowIdentity,
    peopleWindowIdentity: currentPeopleIdentity,
    // Search results are already feed units (built in the effect) — exposed
    // only while they answer the live draft, so a re-committed query can
    // never render units fetched for a different one.
    searchResults: searchResultsFor === currentSearchIdentity ? searchResults : EMPTY_SEARCH_RESULTS,
    isSearching: isSearchingCurrentItems,
    searchError: searchResultsFor === currentSearchIdentity ? searchError : null,
    retrySearch,
    searchPageError: searchResultsFor === currentSearchIdentity ? searchPageError : null,
    retrySearchPage,
    searchUsedFallback: searchResultsFor === currentSearchIdentity && searchUsedFallback,
    searchCorrection: searchResultsFor === currentSearchIdentity ? searchCorrection : null,
    searchHasMore: searchResultsFor === currentSearchIdentity && searchHasMore,
    searchResultTotal: searchResultsFor === currentSearchIdentity ? searchResultTotal : undefined,
    isSearchingMore: searchResultsFor === currentSearchIdentity && isSearchingMore,
    loadMoreSearch,
    peopleResults: peopleResultsFor === currentPeopleIdentity ? peopleResults : EMPTY_PEOPLE_RESULTS,
    isSearchingPeople,
    peopleError: peopleErrorFor === currentPeopleIdentity ? peopleError : null,
    retryPeopleSearch,
    // The People rail pages exactly like the Items rail. Every field is gated
    // on the request identity: a cursor earned by one search must never page
    // another one.
    peopleHasMore: peopleResultsFor === currentPeopleIdentity && peopleHasMore,
    peopleIsLoadingMore: peopleResultsFor === currentPeopleIdentity && peopleIsLoadingMore,
    peoplePageError: peopleResultsFor === currentPeopleIdentity ? peoplePageError : null,
    loadMorePeople,
    retryPeoplePage,
    activeSearchFilterCount,
    activeSort: browseFilters.sort,
    setSort,
    appliedFilters,
    removeSearchFilter,
    clearSearchFilters,
    handleSubmitSearch,
  };
}
