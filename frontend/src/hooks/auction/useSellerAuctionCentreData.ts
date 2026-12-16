import React, { useCallback, useMemo, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useBucketedServerClock, resolveAuctionTiming } from '../useServerClock';
import { listAuctions } from '../../services/marketApi';
import type { AuctionHomeItem } from '../../utils/auctionHomeLogic';
import { sellerAuctionBucket } from '../../utils/sellerAuctionState';
import {
  computeStats,
  toViewModel,
  type FlatListItem,
  type SellerStats,
  type SellerTab } from '../../components/auction/sellerAuctionCentreViewModels';

export interface UseSellerAuctionCentreDataResult {
  activeTab: SellerTab;
  setActiveTab: React.Dispatch<React.SetStateAction<SellerTab>>;
  stats: SellerStats;
  flatData: FlatListItem[];
  secondClock: number;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  /** Refresh failure with auctions on screen — the inline-notice channel.
   *  `error` stays null whenever this is true. */
  refreshFailed: boolean;
  cursor: string | null;
  loadingMore: boolean;
  /** The last page fetch failed. A fact only — the footer supplies the words. */
  pageError: boolean;
  fetchAuctions: (isRefresh: boolean) => Promise<void>;
  handleRefresh: () => void;
  handleLoadMore: () => Promise<void>;
  /** Clears the pagination failure and re-reads the same cursor. */
  retryLoadMore: () => void;
}

export function useSellerAuctionCentreData(): UseSellerAuctionCentreDataResult {
  const [activeTab, setActiveTab] = React.useState<SellerTab>('scheduled');
  const [allItems, setAllItems] = React.useState<AuctionHomeItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  // Error-channel split (useWalletData's refreshError pattern, 4cb4ad5b).
  // `error` is the LOAD channel: no read has ever succeeded, so nothing is on
  // screen and the in-list error state is the honest surface. `refreshFailed`
  // is the REFRESH channel: the auctions are on screen and a later read
  // failed — they stay, and the inline notice carries the failure instead of
  // a silent stale list.
  const [error, setError] = React.useState<string | null>(null);
  const [refreshFailed, setRefreshFailed] = React.useState(false);
  const [cursor, setCursor] = React.useState<string | null>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [pageError, setPageError] = React.useState(false);
  // Whether a read has ever succeeded. An empty bucket is a legitimate
  // result, so the items cannot answer this — the ledger lives here. Reset on
  // every non-refresh (load) fetch: the load channel's failed first read is
  // never a refresh failure over retained auctions.
  const hasLoadedRef = useRef(false);

  const requestIdRef = useRef(0);
  // The cursor whose page already failed, so passive scrolling cannot re-fire it.
  const failedCursorRef = useRef<string | null>(null);

  const fetchAuctions = React.useCallback(async (isRefresh: boolean) => {
    const reqId = ++requestIdRef.current;
    if (!isRefresh) {
      setLoading(true);
      // Non-refresh = this list's first read (mount) or an explicit retry from
      // the error state. The ledger resets so a failed read here surfaces as
      // the load channel, never as a refresh failure over retained auctions.
      hasLoadedRef.current = false;
    }
    setError(null);
    // A new attempt supersedes the previous failure: the inline notice
    // describes the last attempt, and this one is in flight.
    setRefreshFailed(false);
    try {
      const result = await listAuctions({ seller: 'me', status: 'all', sort: 'endingSoon', limit: 50 });
      if (reqId !== requestIdRef.current) return;
      // The read succeeded: these auctions are now last-good data, so a later
      // failed refetch is a refresh failure over them, not a load failure.
      hasLoadedRef.current = true;
      setAllItems(result.items.map(toViewModel));
      setCursor(result.nextCursor);
      // A successful fresh page supersedes any stale pagination error.
      setPageError(false);
      failedCursorRef.current = null;
    } catch {
      if (reqId === requestIdRef.current) {
        // Channel split: with auctions on screen a failed refetch is a REFRESH
        // failure — the retained list stays and the inline notice carries it.
        // The in-list error state is reserved for the load channel: a read
        // that never succeeded, so nothing is on screen to keep.
        if (hasLoadedRef.current) {
          setRefreshFailed(true);
        } else {
          setError('Unable to load your auctions');
        }
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    }
  }, []);

  React.useEffect(() => {
    void fetchAuctions(false);
  }, [fetchAuctions]);

  const { secondClock, minuteClock, needsResync } =
    useBucketedServerClock(null);

  React.useEffect(() => {
    if (needsResync) void fetchAuctions(true);
  }, [needsResync, fetchAuctions]);

  // Refetch on screen focus — pushed screens (auction detail actions,
  // create auction) keep this list mounted, so auctions cancelled,
  // settled, or created elsewhere would stay invisible until remount.
  // Skip the initial focus (the mount effect owns the first load) and use
  // the silent isRefresh path so the list never flashes skeletons.
  const hasFocusedOnceRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }
      void fetchAuctions(true);
    }, [fetchAuctions])
  );

  const stats = useMemo(() => computeStats(allItems, minuteClock), [allItems, minuteClock]);

  // Land on the highest-priority non-empty bucket once, on first load —
  // eBay's Seller Hub opens on Active, not on a fixed tab. Without this a
  // seller with live auctions but none scheduled opened on an empty rail.
  const didAutoSelectTab = useRef(false);
  React.useEffect(() => {
    if (didAutoSelectTab.current || loading || allItems.length === 0) return;
    didAutoSelectTab.current = true;
    const priority: SellerTab[] = ['live', 'scheduled', 'pending', 'sold', 'unsold', 'cancelled'];
    const first = priority.find((key) => stats[key] > 0);
    if (first && first !== activeTab) setActiveTab(first);
  }, [loading, allItems.length, stats, activeTab]);

  const filteredItems = useMemo(() => {
    const clock = minuteClock;
    return allItems.filter((item) => {
      const timing = resolveAuctionTiming(item, clock);
      return sellerAuctionBucket({
        effectiveState: timing.effectiveState,
        bidCount: item.bidCount,
        winnerBidderId: item.winnerBidderId,
        terminalReason: item.terminalReason,
      }) === activeTab;
    });
  }, [allItems, activeTab, minuteClock]);

  // Flatten the single section into a plain array for FlashList:
  //   [header(activeTab), ...filteredItems]
  // The header is always at index 0 so it can be made sticky. When the section
  // has no rows, an explicit 'empty' item is emitted so the loading / error /
  // empty-state content still renders beneath the sticky tab rail — mirroring
  // SectionList's ListEmptyComponent behaviour (which FlashList cannot trigger
  // because the header keeps `data` non-empty).
  const flatData = useMemo<FlatListItem[]>(() => {
    if (filteredItems.length === 0) {
      return [{ type: 'empty' }];
    }
    return filteredItems.map((i) => ({ type: 'item', ...i }));
  }, [filteredItems]);

  const handleRefresh = React.useCallback(() => {
    setRefreshing(true);
    void fetchAuctions(true);
  }, [fetchAuctions]);

  const requestMorePage = React.useCallback(async (explicitRetry: boolean) => {
    if (!cursor || loadingMore) return;
    // Reaching the end of the seller's auction list is a passive ask; the
    // footer's retry is the deliberate one. Left undifferentiated the failed
    // page re-fires on every scroll.
    if (!explicitRetry && failedCursorRef.current === cursor) return;
    setLoadingMore(true);
    setPageError(false);
    try {
      const result = await listAuctions({ seller: 'me', status: 'all', sort: 'endingSoon', cursor, limit: 50 });
      setAllItems((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const newItems = result.items.map(toViewModel).filter((a) => !existingIds.has(a.id));
        return [...prev, ...newItems];
      });
      setCursor(result.nextCursor);
      failedCursorRef.current = null;
    } catch {
      // Non-fatal — the footer renders a retry row so the failure is visible
      // and recoverable without a pull-to-refresh. The screen owns the wording.
      failedCursorRef.current = cursor;
      setPageError(true);
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadingMore]);

  const handleLoadMore = React.useCallback(
    () => requestMorePage(false),
    [requestMorePage]
  );

  const retryLoadMore = React.useCallback(() => {
    void requestMorePage(true);
  }, [requestMorePage]);

  return {
    activeTab,
    setActiveTab,
    stats,
    flatData,
    secondClock,
    loading,
    refreshing,
    error,
    refreshFailed,
    cursor,
    loadingMore,
    pageError,
    fetchAuctions,
    handleRefresh,
    handleLoadMore,
    retryLoadMore };
}
