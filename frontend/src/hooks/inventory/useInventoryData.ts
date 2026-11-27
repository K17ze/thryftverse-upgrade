import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useStore } from '../../store/useStore';
import { useConnectivity } from '../useConnectivity';
import { fetchUserListingsFromApi, type ListingApiItem } from '../../services/listingsApi';
import { fetchSellerInventoryTotals, type SellerInventoryTotals } from '../../services/sellerHubApi';
import { parseApiError } from '../../lib/apiClient';
import { isSoldBucketStatus, type InventorySummary } from './types';

const PAGE_SIZE = 50;

/**
 * Owns the inventory data lifecycle: the initial/focus refetch, pull-to-refresh,
 * cursor pagination, server totals, the load error surfaced by the screen's
 * error state, and the derived summary strip.
 */
export function useInventoryData() {
  const { isOffline } = useConnectivity();
  const currentUser = useStore((state) => state.currentUser);

  const [listings, setListings] = useState<ListingApiItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [totals, setTotals] = useState<SellerInventoryTotals | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Tracks whether rows exist so focus revalidates silently instead of
  // unmounting the list behind a full-screen loading state.
  const hasRowsRef = useRef(false);
  // The cursor whose page already failed. Reaching the end of the inventory
  // list is a passive ask; without this it re-issues the same broken page on
  // every pass. The footer's retry is the deliberate one.
  const failedCursorRef = useRef<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!currentUser?.id) {
      setIsLoading(false);
      return;
    }
    if (!silent) setIsLoading(true);
    setError(null);
    setLoadMoreError(null);
    setCursor(null);
    setHasMore(false);
    failedCursorRef.current = null;
    try {
      const [res, invTotals] = await Promise.all([
        fetchUserListingsFromApi(currentUser.id, { limit: PAGE_SIZE }),
        fetchSellerInventoryTotals().catch(() => null),
      ]);
      setListings(res.items);
      hasRowsRef.current = res.items.length > 0;
      setCursor(res.nextCursor ?? null);
      setHasMore(Boolean(res.nextCursor));
      // `null` means the totals endpoint failed — keep the previous totals
      // if any, and let the summary mark itself partial otherwise. Each
      // load retries the fetch, so a transient failure self-heals.
      if (invTotals) setTotals(invTotals);
    } catch (err) {
      const isNetworkError = isOffline || (err instanceof Error && /network|fetch|timeout/i.test(err.message));
      const parsed = parseApiError(err, isNetworkError ? 'You appear to be offline. Check your connection and try again.' : undefined);
      setError(parsed.message);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [currentUser?.id, isOffline]);

  const requestMore = useCallback(async (explicitRetry: boolean) => {
    if (!currentUser?.id || isLoadingMore || !hasMore || !cursor) return;
    // Scrolling asks for the next window; the footer's retry asks for the one
    // that already failed. Without the distinction a weak connection turns the
    // end of the list into a request loop.
    if (!explicitRetry && failedCursorRef.current === cursor) return;
    setIsLoadingMore(true);
    setLoadMoreError(null);
    try {
      const res = await fetchUserListingsFromApi(currentUser.id, { limit: PAGE_SIZE, cursor });
      setListings((prev) => [...prev, ...res.items]);
      setCursor(res.nextCursor ?? null);
      setHasMore(Boolean(res.nextCursor));
      failedCursorRef.current = null;
    } catch (err) {
      // Non-fatal — the list footer renders a retry row so the failure is
      // visible and recoverable without a pull-to-refresh.
      failedCursorRef.current = cursor;
      setLoadMoreError(parseApiError(err, 'Could not load more listings').message);
    } finally {
      setIsLoadingMore(false);
    }
  }, [currentUser?.id, isLoadingMore, hasMore, cursor]);

  const loadMore = useCallback(() => requestMore(false), [requestMore]);

  // The footer's deliberate retry of the page that failed.
  const retryLoadMore = useCallback(() => {
    void requestMore(true);
  }, [requestMore]);

  useFocusEffect(
    useCallback(() => {
      // Silent revalidate: once rows exist, a focus refresh updates them in
      // place without toggling the full-screen loading state.
      void load(hasRowsRef.current);
    }, [load])
  );

  const onRefresh = useCallback(() => {
    setIsRefreshing(true);
    void load(true);
  }, [load]);

  // ── Derived summary from server totals (uncapped) ──
  const summary: InventorySummary = useMemo(() => {
    if (totals) {
      return {
        total: totals.active + totals.drafts + totals.paused + totals.sold,
        active: totals.active,
        sold: totals.sold,
        paused: totals.paused,
        draft: totals.drafts,
        totalValue: totals.listedValueGbp,
        isPartial: false,
      };
    }
    // Totals endpoint unreachable — the figures below count the loaded page
    // window (≤ PAGE_SIZE rows), not the store. isPartial tells the row to
    // label them as such instead of presenting them as store-wide totals.
    const active = listings.filter((l) => l.status === 'active');
    // 'reserved' files under Sold (sale pending payment) — the same bucket
    // predicate the filter rail uses, so the fallback count can never
    // disagree with the rows the Sold tab reveals.
    const sold = listings.filter((l) => isSoldBucketStatus(l.status));
    const paused = listings.filter((l) => l.status === 'paused');
    const draft = listings.filter((l) => l.status === 'draft');
    const totalValue = active.reduce((sum, l) => sum + l.priceGbp, 0);
    return {
      total: listings.length,
      active: active.length,
      sold: sold.length,
      paused: paused.length,
      draft: draft.length,
      totalValue,
      isPartial: true };
  }, [listings, totals]);

  return {
    listings,
    setListings,
    isLoading,
    isRefreshing,
    isLoadingMore,
    loadMoreError,
    isOffline,
    error,
    summary,
    load,
    loadMore,
    retryLoadMore,
    onRefresh,
  };
}
