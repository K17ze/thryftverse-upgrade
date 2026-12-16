import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listAuctions } from '../../services/marketApi';
import { useStore } from '../../store/useStore';
import {
  clearRecentAuctionSearches,
  loadRecentAuctionSearchStrings,
  recordRecentAuctionSearch,
  removeLegacyAuctionSearchesKey,
  subscribeRecentSearches,
} from '../../services/searchHistory';
import { useDebouncedValue } from '../useDebouncedValue';
import {
  createSearchState,
  IDLE_SEARCH_STATE,
  toViewModel,
  scopeToApiStatus,
  sortToApiSort,
  type AuctionHomeItem,
  type AuctionSearchState,
  type AuctionBrowseState,
} from '../../utils/auctionHomeLogic';

/** Trailing-edge delay before a settled query/scope/sort fires listAuctions. */
const AUCTION_SEARCH_DEBOUNCE_MS = 400;

export interface UseAuctionSearchResult {
  searchOverlayVisible: boolean;
  setSearchOverlayVisible: React.Dispatch<React.SetStateAction<boolean>>;
  searchState: AuctionSearchState;
  setSearchState: React.Dispatch<React.SetStateAction<AuctionSearchState>>;
  searchQuery: string;
  debouncedQuery: string;
  isLoadingMoreSearch: boolean;
  /** A page failed and the overlay stopped where it stopped. A fact, not a
   *  sentence — the footer's copy belongs to the locale. */
  searchPageFailed: boolean;
  searchReqIdRef: React.MutableRefObject<number>;
  recentSearches: string[];
  saveRecentSearch: (term: string) => Promise<void>;
  clearRecentSearches: () => void;
  handleSearchChange: (text: string) => void;
  handleClearSearch: () => void;
  /** Passive scroll. Refuses while a page is already known to have failed. */
  loadMoreSearch: () => Promise<void>;
  /** The footer's deliberate retry: re-issues the cursor the window held. */
  retrySearchPage: () => Promise<void>;
  /** Pull-to-refresh opens a new window over the same query, so the previous
   *  window's page failure must stop being claimed. */
  clearSearchPageFailure: () => void;
}

export function useAuctionSearch({
  browseState,
}: {
  browseState: AuctionBrowseState;
}): UseAuctionSearchResult {
  const [searchOverlayVisible, setSearchOverlayVisible] = useState(false);
  const [searchState, setSearchState] = useState<AuctionSearchState>(IDLE_SEARCH_STATE);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingMoreSearch, setIsLoadingMoreSearch] = useState(false);
  const [searchPageFailed, setSearchPageFailed] = useState(false);

  // ── Recent auction searches (persisted, account-scoped) ──
  // The scoped searchHistory store is the single writer of the per-account
  // key: account B on a shared device never reads account A's auction
  // searches (the pre-scoping build wrote ONE global key every account
  // could read). The hook reads through the service, writes through it,
  // and subscribes to its invalidation channel so a clear from Settings
  // updates this list live instead of waiting for a remount.
  const currentUserId = useStore((state) => state.currentUser?.id ?? null);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  // The account the recent-search writers bind to, kept in a ref so
  // saveRecentSearch's identity stays stable: the search effect below
  // depends on it, and an account switch must not re-fire the search
  // (flashing the loading state over results that are still valid).
  const recentSearchScopeRef = useRef(currentUserId);
  useEffect(() => {
    recentSearchScopeRef.current = currentUserId;
  }, [currentUserId]);

  useEffect(() => {
    let cancelled = false;
    const reload = () => {
      void loadRecentAuctionSearchStrings(currentUserId ?? undefined).then((terms) => {
        if (!cancelled) setRecentSearches(terms);
      });
    };
    reload();
    // Pre-scoping deployments wrote one unscoped key every account on the
    // device could read — remove the orphaned residue on first scoped read.
    void removeLegacyAuctionSearchesKey();
    const unsubscribe = subscribeRecentSearches((changedScope) => {
      if (changedScope === (currentUserId ?? 'guest')) reload();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [currentUserId]);

  const saveRecentSearch = useCallback(async (term: string) => {
    const updated = await recordRecentAuctionSearch(
      term,
      recentSearchScopeRef.current ?? undefined,
    );
    setRecentSearches(updated);
  }, []);

  const clearRecentSearches = useCallback(() => {
    // Observable result: the list only empties when the scoped delete
    // actually landed — a rejected delete keeps the history on screen.
    void clearRecentAuctionSearches(recentSearchScopeRef.current ?? undefined).then(
      (cleared) => {
        if (cleared) setRecentSearches([]);
      },
    );
  }, []);

  const searchReqIdRef = useRef(0);

  // The fetch debounce covers the query AND the scope/sort it is issued
  // with: any of the three moving restarts the same trailing-edge window,
  // exactly like the hand-rolled effect timer this replaces. The composite
  // is memoized so unrelated renders cannot keep resetting the window.
  const searchInputs = useMemo(
    () => ({ query: searchQuery, scope: browseState.scope, sort: browseState.sort }),
    [searchQuery, browseState.scope, browseState.sort],
  );
  const debouncedSearchInputs = useDebouncedValue(searchInputs, AUCTION_SEARCH_DEBOUNCE_MS);

  // `debouncedQuery` was always written in lockstep with `searchQuery`
  // (handleSearchChange/handleClearSearch set both to the same text), so
  // the value consumers saw is unchanged — only the fetch is debounced now.
  const debouncedQuery = searchQuery;

  const handleSearchChange = useCallback((text: string) => {
    searchReqIdRef.current++;
    setSearchQuery(text);
    if (text.trim().length === 0) {
      setSearchState(IDLE_SEARCH_STATE);
    } else {
      setSearchState(createSearchState(text, 'loading'));
    }
    setSearchPageFailed(false);
  }, []);

  const handleClearSearch = useCallback(() => {
    searchReqIdRef.current++;
    setSearchQuery('');
    setSearchState(IDLE_SEARCH_STATE);
    setSearchPageFailed(false);
  }, []);

  useEffect(() => {
    const d = debouncedSearchInputs;
    if (d.query.trim().length === 0) {
      setSearchState(IDLE_SEARCH_STATE);
      return;
    }
    const reqId = ++searchReqIdRef.current;
    // A new query is a new window; a page failure from the previous query
    // describes a request that no longer exists.
    setSearchPageFailed(false);
    setSearchState(createSearchState(d.query, 'loading'));
    listAuctions({ query: d.query, status: scopeToApiStatus(d.scope), sort: sortToApiSort(d.sort) ?? 'endingSoon', limit: 30 })
      .then((result) => {
        if (reqId !== searchReqIdRef.current) return;
        const items = result.items.map(toViewModel);
        setSearchState(createSearchState(d.query, items.length > 0 ? 'ready' : 'empty', items, result.nextCursor));
        // Persist the settled query. The canonical history records a
        // committed query regardless of outcome — a zero-result search is
        // still a search the user made (the discovery store records at
        // submit time, before any result exists); only a FAILED request
        // records nothing, because it never answered.
        void saveRecentSearch(d.query.trim());
      })
      .catch(() => {
        if (reqId !== searchReqIdRef.current) return;
        setSearchState(createSearchState(d.query, 'error'));
      });
  }, [debouncedSearchInputs, saveRecentSearch]);

  useEffect(() => {
    return () => { searchReqIdRef.current++; };
  }, []);

  const requestMoreSearch = useCallback(async (explicitRetry: boolean) => {
    if (!searchState.cursor || isLoadingMoreSearch) return;
    // Scrolling must not keep re-firing a page that already failed. The
    // footer's retry is the deliberate path back, and taking it means the
    // failure is being retried, so the row stops claiming it while live.
    if (searchPageFailed && !explicitRetry) return;
    if (explicitRetry) setSearchPageFailed(false);
    setIsLoadingMoreSearch(true);
    const reqId = ++searchReqIdRef.current;
    try {
      const result = await listAuctions({ query: debouncedQuery, status: scopeToApiStatus(browseState.scope), sort: sortToApiSort(browseState.sort) ?? 'endingSoon', cursor: searchState.cursor, limit: 30 });
      if (reqId !== searchReqIdRef.current) return;
      setSearchPageFailed(false);
      setSearchState((prev) => {
        const existingIds = new Set(prev.items.map((a) => a.id));
        const newItems = result.items.map(toViewModel).filter((a: AuctionHomeItem) => !existingIds.has(a.id));
        return { ...prev, items: [...prev.items, ...newItems], cursor: result.nextCursor };
      });
    } catch {
      if (reqId === searchReqIdRef.current) {
        // The results already on screen stay; only the next page is unknown.
        setSearchPageFailed(true);
      }
    } finally {
      if (reqId === searchReqIdRef.current) {
        setIsLoadingMoreSearch(false);
      }
    }
  }, [searchState.cursor, isLoadingMoreSearch, searchPageFailed, debouncedQuery, browseState.scope, browseState.sort]);

  const loadMoreSearch = useCallback(() => requestMoreSearch(false), [requestMoreSearch]);
  const retrySearchPage = useCallback(() => requestMoreSearch(true), [requestMoreSearch]);
  const clearSearchPageFailure = useCallback(() => setSearchPageFailed(false), []);

  return {
    searchOverlayVisible,
    setSearchOverlayVisible,
    searchState,
    setSearchState,
    searchQuery,
    debouncedQuery,
    isLoadingMoreSearch,
    searchPageFailed,
    searchReqIdRef,
    recentSearches,
    saveRecentSearch,
    clearRecentSearches,
    handleSearchChange,
    handleClearSearch,
    loadMoreSearch,
    retrySearchPage,
    clearSearchPageFailure,
  };
}
