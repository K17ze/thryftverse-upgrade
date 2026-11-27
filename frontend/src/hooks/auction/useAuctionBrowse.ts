import React, { useCallback, useEffect, useRef, useState } from 'react';
import { listAuctions } from '../../services/marketApi';
import { useStore } from '../../store/useStore';
import {
  toViewModel,
  hasActiveFilters,
  scopeToApiStatus,
  scopeUsesWatchedOnly,
  sortToApiSort,
  type AuctionHomeItem,
  type AuctionBrowseState,
} from '../../utils/auctionHomeLogic';

export interface BrowseResult {
  status: 'idle' | 'loading' | 'ready' | 'empty' | 'error' | 'auth';
  items: AuctionHomeItem[];
  cursor: string | null;
}

export interface UseAuctionBrowseResult {
  browseResult: BrowseResult;
  setBrowseResult: React.Dispatch<React.SetStateAction<BrowseResult>>;
  isLoadingMoreBrowse: boolean;
  /** A page failed and the window stopped where it stopped. A fact, not a
   *  sentence — the footer's copy belongs to the locale. */
  browsePageFailed: boolean;
  /** Passive scroll. Refuses while a page is already known to have failed. */
  loadMoreBrowse: () => Promise<void>;
  /** The footer's deliberate retry: re-issues the cursor the window held. */
  retryBrowsePage: () => Promise<void>;
}

export function useAuctionBrowse({
  browseState,
  browseRefreshTick,
}: {
  browseState: AuctionBrowseState;
  browseRefreshTick: number;
}): UseAuctionBrowseResult {
  const [browseResult, setBrowseResult] = useState<BrowseResult>({
    status: 'idle',
    items: [],
    cursor: null,
  });
  const [isLoadingMoreBrowse, setIsLoadingMoreBrowse] = useState(false);
  const [browsePageFailed, setBrowsePageFailed] = useState(false);
  const browseReqIdRef = useRef(0);

  const isBrowsing = hasActiveFilters(browseState);
  // 'Watching' scope requires authentication — a logged-out user has no
  // watchlist, so the watchedOnly request would hard-401. Surface a
  // dedicated auth state instead of a misleading "filter failed" error.
  const viewerId = useStore((s) => s.currentUser?.id ?? null);
  const watchingNeedsAuth = scopeUsesWatchedOnly(browseState.scope) && !viewerId;

  // ── Browse results fetching (when filters are active) ──
  useEffect(() => {
    if (!isBrowsing) {
      setBrowseResult({ status: 'idle', items: [], cursor: null });
      return;
    }
    if (watchingNeedsAuth) {
      setBrowseResult({ status: 'auth', items: [], cursor: null });
      return;
    }
    const reqId = ++browseReqIdRef.current;
    // A new filter set is a new window: its rows and its cursor come from its
    // own first page, and a failure carried over from the previous window would
    // be a claim about a request that no longer exists.
    setBrowsePageFailed(false);
    setBrowseResult({ status: 'loading', items: [], cursor: null });
    const apiStatus = scopeToApiStatus(browseState.scope);
    const apiSort = sortToApiSort(browseState.sort);
    // Multi-select: send every selected category — the backend accepts a
    // CSV list. Only sending categories[0] silently dropped selections 2..n.
    const categories = browseState.categories.length > 0 ? browseState.categories.join(',') : undefined;
    listAuctions({
      status: apiStatus,
      sort: apiSort,
      categories,
      query: browseState.query,
      priceMin: browseState.priceMin,
      priceMax: browseState.priceMax,
      watchedOnly: scopeUsesWatchedOnly(browseState.scope) ? true : undefined,
      limit: 30,
    })
      .then((result) => {
        if (reqId !== browseReqIdRef.current) return;
        const items = result.items.map(toViewModel);
        setBrowseResult({
          status: items.length > 0 ? 'ready' : 'empty',
          items,
          cursor: result.nextCursor,
        });
      })
      .catch(() => {
        if (reqId !== browseReqIdRef.current) return;
        setBrowseResult({ status: 'error', items: [], cursor: null });
      });
  }, [browseState, isBrowsing, browseRefreshTick, watchingNeedsAuth]);

  const requestMoreBrowse = useCallback(async (explicitRetry: boolean) => {
    if (browseResult.cursor === null || isLoadingMoreBrowse) return;
    // Scrolling must not keep re-firing a page that already failed: on a
    // network blip that is a request loop behind a grid the user is reading.
    // The footer's retry is the deliberate path back, and taking it means the
    // failure is being retried, so the row stops claiming it while live.
    if (browsePageFailed && !explicitRetry) return;
    if (explicitRetry) setBrowsePageFailed(false);
    setIsLoadingMoreBrowse(true);
    const reqId = ++browseReqIdRef.current;
    try {
      const apiStatus = scopeToApiStatus(browseState.scope);
      const apiSort = sortToApiSort(browseState.sort);
      const categories = browseState.categories.length > 0 ? browseState.categories.join(',') : undefined;
      const result = await listAuctions({
        status: apiStatus,
        sort: apiSort,
        categories,
        query: browseState.query,
        priceMin: browseState.priceMin,
        priceMax: browseState.priceMax,
        watchedOnly: scopeUsesWatchedOnly(browseState.scope) ? true : undefined,
        cursor: browseResult.cursor,
        limit: 30,
      });
      if (reqId !== browseReqIdRef.current) return;
      setBrowsePageFailed(false);
      setBrowseResult((prev) => {
        const existingIds = new Set(prev.items.map((a) => a.id));
        const newItems = result.items.map(toViewModel).filter((a: AuctionHomeItem) => !existingIds.has(a.id));
        return { ...prev, items: [...prev.items, ...newItems], cursor: result.nextCursor };
      });
    } catch {
      if (reqId === browseReqIdRef.current) {
        // The rows already on screen stay. Only the window's next step is
        // unknown, and the footer is the one place that says so.
        setBrowsePageFailed(true);
      }
    } finally {
      if (reqId === browseReqIdRef.current) {
        setIsLoadingMoreBrowse(false);
      }
    }
  }, [browseResult.cursor, isLoadingMoreBrowse, browsePageFailed, browseState]);

  const loadMoreBrowse = useCallback(() => requestMoreBrowse(false), [requestMoreBrowse]);
  const retryBrowsePage = useCallback(() => requestMoreBrowse(true), [requestMoreBrowse]);

  return {
    browseResult,
    setBrowseResult,
    isLoadingMoreBrowse,
    browsePageFailed,
    loadMoreBrowse,
    retryBrowsePage,
  };
}
