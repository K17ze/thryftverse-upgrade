import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { listAuctions } from '../../services/marketApi';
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

const RECENT_AUCTION_SEARCHES_KEY = '@thryftverse_recent_auction_searches';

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
  searchReqIdRef: React.MutableRefObject<number>;
  recentSearches: string[];
  saveRecentSearch: (term: string) => Promise<void>;
  clearRecentSearches: () => void;
  handleSearchChange: (text: string) => void;
  handleClearSearch: () => void;
  loadMoreSearch: () => Promise<void>;
}

export function useAuctionSearch({
  browseState,
  setPaginationError,
}: {
  browseState: AuctionBrowseState;
  setPaginationError: React.Dispatch<React.SetStateAction<string | null>>;
}): UseAuctionSearchResult {
  const [searchOverlayVisible, setSearchOverlayVisible] = useState(false);
  const [searchState, setSearchState] = useState<AuctionSearchState>(IDLE_SEARCH_STATE);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingMoreSearch, setIsLoadingMoreSearch] = useState(false);

  // ── Recent auction searches (persisted, per audit doc 07) ──
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  useEffect(() => {
    AsyncStorage.getItem(RECENT_AUCTION_SEARCHES_KEY).then((raw) => {
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as string[];
          if (Array.isArray(parsed)) setRecentSearches(parsed);
        } catch { /* ignore corrupt */ }
      }
    }).catch(() => { /* non-fatal */ });
  }, []);

  const saveRecentSearch = useCallback(async (term: string) => {
    setRecentSearches((prev) => {
      const updated = [term, ...prev.filter((s) => s !== term)].slice(0, 6);
      void AsyncStorage.setItem(RECENT_AUCTION_SEARCHES_KEY, JSON.stringify(updated)).catch(() => {});
      return updated;
    });
  }, []);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
    void AsyncStorage.removeItem(RECENT_AUCTION_SEARCHES_KEY).catch(() => {});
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
    setPaginationError(null);
  }, [setPaginationError]);

  const handleClearSearch = useCallback(() => {
    searchReqIdRef.current++;
    setSearchQuery('');
    setSearchState(IDLE_SEARCH_STATE);
    setPaginationError(null);
  }, [setPaginationError]);

  useEffect(() => {
    const d = debouncedSearchInputs;
    if (d.query.trim().length === 0) {
      setSearchState(IDLE_SEARCH_STATE);
      return;
    }
    const reqId = ++searchReqIdRef.current;
    setSearchState(createSearchState(d.query, 'loading'));
    listAuctions({ query: d.query, status: scopeToApiStatus(d.scope), sort: sortToApiSort(d.sort) ?? 'endingSoon', limit: 30 })
      .then((result) => {
        if (reqId !== searchReqIdRef.current) return;
        const items = result.items.map(toViewModel);
        setSearchState(createSearchState(d.query, items.length > 0 ? 'ready' : 'empty', items, result.nextCursor));
        // Persist recent search only when results are found
        if (items.length > 0) {
          void saveRecentSearch(d.query.trim());
        }
      })
      .catch(() => {
        if (reqId !== searchReqIdRef.current) return;
        setSearchState(createSearchState(d.query, 'error'));
      });
  }, [debouncedSearchInputs, saveRecentSearch]);

  useEffect(() => {
    return () => { searchReqIdRef.current++; };
  }, []);

  const loadMoreSearch = useCallback(async () => {
    if (!searchState.cursor || isLoadingMoreSearch) return;
    setIsLoadingMoreSearch(true);
    setPaginationError(null);
    const reqId = ++searchReqIdRef.current;
    try {
      const result = await listAuctions({ query: debouncedQuery, status: scopeToApiStatus(browseState.scope), sort: sortToApiSort(browseState.sort) ?? 'endingSoon', cursor: searchState.cursor, limit: 30 });
      if (reqId !== searchReqIdRef.current) return;
      setSearchState((prev) => {
        const existingIds = new Set(prev.items.map((a) => a.id));
        const newItems = result.items.map(toViewModel).filter((a: AuctionHomeItem) => !existingIds.has(a.id));
        return { ...prev, items: [...prev.items, ...newItems], cursor: result.nextCursor };
      });
    } catch {
      if (reqId === searchReqIdRef.current) {
        setPaginationError('Failed to load more results');
      }
    } finally {
      if (reqId === searchReqIdRef.current) {
        setIsLoadingMoreSearch(false);
      }
    }
  }, [searchState.cursor, isLoadingMoreSearch, debouncedQuery, browseState.scope, browseState.sort, setPaginationError]);

  return {
    searchOverlayVisible,
    setSearchOverlayVisible,
    searchState,
    setSearchState,
    searchQuery,
    debouncedQuery,
    isLoadingMoreSearch,
    searchReqIdRef,
    recentSearches,
    saveRecentSearch,
    clearRecentSearches,
    handleSearchChange,
    handleClearSearch,
    loadMoreSearch,
  };
}
