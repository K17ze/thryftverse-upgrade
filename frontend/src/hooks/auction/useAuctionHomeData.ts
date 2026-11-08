import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useBucketedServerClock } from '../useServerClock';
import { useDebouncedValue } from '../useDebouncedValue';
import { useRealtimeSafe } from '../../platform/realtime/RealtimeProvider';
import {
  getAuctionHome,
  getAuctionFacets,
  type AuctionFacets,
} from '../../services/marketApi';
import {
  toViewModel,
  EMPTY_HOME_DATA,
  type HomeData,
  type AuctionBrowseState,
} from '../../utils/auctionHomeLogic';

export interface UseAuctionHomeDataResult {
  homeData: HomeData;
  loading: boolean;
  refreshing: boolean;
  setRefreshing: React.Dispatch<React.SetStateAction<boolean>>;
  error: string | null;
  facets: AuctionFacets | null;
  facetsLoading: boolean;
  browseRefreshTick: number;
  setBrowseRefreshTick: React.Dispatch<React.SetStateAction<number>>;
  fetchHome: () => Promise<void>;
  secondClock: number;
  minuteClock: number;
  needsResync: boolean;
}

export function useAuctionHomeData({
  filterSheetVisible,
  draftBrowse,
}: {
  filterSheetVisible: boolean;
  draftBrowse: AuctionBrowseState;
}): UseAuctionHomeDataResult {
  const [homeData, setHomeData] = useState<HomeData>(EMPTY_HOME_DATA);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [facets, setFacets] = useState<AuctionFacets | null>(null);
  const [facetsLoading, setFacetsLoading] = useState(false);
  const facetsReqIdRef = useRef(0);

  const [browseRefreshTick, setBrowseRefreshTick] = useState(0);

  // Debounce arm ticks — the shared useDebouncedValue consumes a value, not
  // an action, so each trigger bumps a counter and an effect on the debounced
  // counter performs the trailing-edge work (same 2500ms/300ms windows the
  // hand-rolled setTimeouts kept).
  const [realtimeTick, setRealtimeTick] = useState(0);
  const [facetsTick, setFacetsTick] = useState(0);

  const { secondClock, minuteClock, resync, needsResync, markResyncFailed, clearResyncFailed } = useBucketedServerClock(homeData.serverNow);

  const requestIdRef = useRef(0);

  const fetchHome = useCallback(async (opts?: { silent?: boolean }) => {
    // Silent refreshes (realtime-triggered) update the rails in place —
    // a market tick must never flash the full-screen loader over cards
    // the user is already reading.
    const silent = opts?.silent === true;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    const reqId = ++requestIdRef.current;
    try {
      const response = await getAuctionHome();
      if (reqId !== requestIdRef.current) return;

      const attentionItem = response.attention.item ? toViewModel(response.attention.item) : null;
      setHomeData({
        attentionItem,
        attentionReason: response.attention.reason,
        activity: response.activity,
        closingSoon: response.closingSoon.map(toViewModel),
        live: response.live.map(toViewModel),
        upcoming: response.upcoming.map(toViewModel),
        categoryWorlds: response.categoryWorlds,
        recentlyClosed: response.recentlyClosed.map(toViewModel),
        sellerSummary: response.sellerSummary,
        sellerAuctions: response.sellerAuctions.map(toViewModel),
        watchlist: response.watchlist.map(toViewModel),
        serverNow: response.serverNow,
      });

      if (response.serverNow) {
        resync(response.serverNow);
        clearResyncFailed();
      }
    } catch (err) {
      if (reqId === requestIdRef.current) {
        if (!silent) {
          setError('Unable to load auctions');
        }
        markResyncFailed();
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [resync, clearResyncFailed, markResyncFailed]);

  // useFocusEffect ensures the auction home re-fetches whenever the user
  // navigates back to it (e.g., after creating a new auction).
  useFocusEffect(
    useCallback(() => {
      void fetchHome();
    }, [fetchHome])
  );

  useEffect(() => {
    if (needsResync) {
      void fetchHome();
    }
  }, [needsResync, fetchHome]);

  // ── G-10: realtime auction home ──
  // `auctions.market` is the public market-wide topic — every bid, fold,
  // going-live and settlement transition already publishes there. Until
  // now home only refreshed on focus, pull, or clock resync, so a bid
  // placed while the screen sat open left stale prices on the rails.
  // Subscribe and trailing-debounce a SILENT refetch: the rails converge
  // to server truth within ~2.5s of activity without a loading flash.
  const realtimeClient = useRealtimeSafe()?.client;
  useEffect(() => {
    if (!realtimeClient) return;
    realtimeClient.subscribe(['auctions.market']);
    // Events that can change what the home rails render. Lifecycle
    // transitions (going_live/awaiting_payment/reserve_not_met/cancelled)
    // move lots between rails; bid/prebid events change prices and counts.
    const MARKET_HOME_EVENTS = new Set([
      'auction.created',
      'auction.bid.created',
      'auction.bid.retracted',
      'auction.prebid.updated',
      'auction.prebid.folded',
      'auction.going_live',
      'auction.awaiting_payment',
      'auction.reserve_not_met',
      'auction.cancelled',
      'auction.sold',
      'auction.settled',
      'auction.payment_expired',
      'auction.second_chance_offered',
    ]);
    const unsubscribe = realtimeClient.on('auctions.market', (event) => {
      const type = (event as { type?: unknown } | null)?.type;
      if (typeof type !== 'string' || !MARKET_HOME_EVENTS.has(type)) return;
      // Each qualifying event re-arms the 2500ms trailing debounce below.
      setRealtimeTick((tick) => tick + 1);
    });
    return () => {
      unsubscribe();
      realtimeClient.unsubscribe(['auctions.market']);
    };
  }, [realtimeClient]);

  // Silent refetch 2500ms after the last qualifying market event — the same
  // trailing edge the hand-rolled per-event setTimeout kept. Tick 0 means no
  // event has arrived yet, so the mount commit never fetches.
  const debouncedRealtimeTick = useDebouncedValue(realtimeTick, 2500);
  useEffect(() => {
    if (debouncedRealtimeTick === 0) return;
    void fetchHome({ silent: true });
  }, [debouncedRealtimeTick, fetchHome]);

  // ── Fetch server-driven facets when the filter sheet opens ──
  // Provides canonical category list + price range + status counts
  // independent of loaded home inventory (Phase 2 Finding D fix).
  // Passes the full draft state so the CTA count reflects all active
  // filters, not just the scope (2026 best practice: live counts).
  const fetchFacets = useCallback(async (draft: AuctionBrowseState) => {
    setFacetsLoading(true);
    const reqId = ++facetsReqIdRef.current;
    try {
      const result = await getAuctionFacets({
        scope: draft.scope,
        query: draft.query,
        categories: draft.categories.length > 0 ? draft.categories.join(',') : undefined,
        priceMin: draft.priceMin,
        priceMax: draft.priceMax,
      });
      if (reqId !== facetsReqIdRef.current) return;
      setFacets(result);
    } catch {
      // Non-fatal — filter sheet falls back to derived categories
      if (reqId === facetsReqIdRef.current) {
        setFacets(null);
      }
    } finally {
      if (reqId === facetsReqIdRef.current) {
        setFacetsLoading(false);
      }
    }
  }, []);

  // Facets only depend on scope/query/categories/price — sort is not a
  // facets param, so sort taps no longer issue requests at all. A ref keeps
  // the latest draft readable inside the debounce without making the whole
  // object a dependency.
  const draftRef = useRef(draftBrowse);
  draftRef.current = draftBrowse;
  // Latest sheet visibility for the debounced fetch below — the hand-rolled
  // version cancelled its timer on close via effect cleanup; the shared
  // debounce has no per-subscriber cancel, so the fetch effect re-checks
  // visibility at fire time instead.
  const facetsVisibleRef = useRef(filterSheetVisible);
  facetsVisibleRef.current = filterSheetVisible;
  const facetsKey = `${draftBrowse.scope}|${draftBrowse.query ?? ''}|${draftBrowse.categories.join(',')}|${draftBrowse.priceMin ?? ''}|${draftBrowse.priceMax ?? ''}`;
  useEffect(() => {
    // Invalidate immediately, including the debounce window and dismissal.
    // Otherwise a response for the previous selection can publish a stale count.
    facetsReqIdRef.current += 1;
    // Keep category labels stable while refreshing; consumers suppress counts
    // while facetsLoading is true. Failed requests clear facets in the catch.
    setFacetsLoading(filterSheetVisible);
    // Every signature/visibility change re-arms the 300ms trailing debounce —
    // bumping unconditionally (open or closed) keeps a settle-back to a
    // previously-fetched signature from stranding facetsLoading on true.
    setFacetsTick((tick) => tick + 1);
    return () => {
      // Same invalidation the hand-rolled cleanup ran on dep change/unmount:
      // a response for a superseded selection must never publish.
      facetsReqIdRef.current += 1;
    };
  }, [filterSheetVisible, facetsKey]);

  // Debounce — 300ms collapses a tap burst into one request, fired from an
  // effect on the debounced tick exactly like the hand-rolled setTimeout did.
  // The tick (not the key string) is debounced so a signature that changes
  // and settles back within the window still issues its fetch.
  const debouncedFacetsTick = useDebouncedValue(facetsTick, 300);
  useEffect(() => {
    if (debouncedFacetsTick === 0) return;
    if (!facetsVisibleRef.current) return;
    void fetchFacets(draftRef.current);
  }, [debouncedFacetsTick, fetchFacets]);

  return {
    homeData,
    loading,
    refreshing,
    setRefreshing,
    error,
    facets,
    facetsLoading,
    browseRefreshTick,
    setBrowseRefreshTick,
    fetchHome,
    secondClock,
    minuteClock,
    needsResync,
  };
}
