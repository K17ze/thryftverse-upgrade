import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as usersService from '@/lib/api/services/users';
import { useRouter } from 'next/navigation';
import { useMasonryColumns } from '@/components/feed/MasonryGrid';
import {
  deriveHomeSignals,
  matchesHomeSignal,
  type HomeSignal,
} from '@/components/home/homeSignals';
import { rankFeedUnits } from '@/components/home/rankFeed';
import {
  applyEditorialRhythm,
  mergeFeedByRecency,
} from '@/components/home/homeFeedEditorial';
import { useStableFeedOrder } from '@/components/home/useStableFeedOrder';
import { DATA_MODE } from '@/lib/api/client';
import {
  useFollowingFeed,
  useHomeFeed,
  useIntentTopics,
  type FeedSource,
  type ServeItemMeta,
} from '@/lib/hooks/feed-queries';
import { useSession } from '@/lib/session/SessionProvider';
import { useListingIds } from '@/lib/hooks/listing-resolution';
import { useFeedPrefs } from '@/lib/feedPrefs';
import { useHydrated, useStore } from '@/lib/store/useStore';
import { useFollows } from '@/lib/store/follows';
import { useRecentlyViewed, useRecentlyViewedServerSync } from '@/lib/store/recentlyViewed';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import type { FeedMode } from './HomeControlBar';

export function useHomeFeedWorkflow() {
  const router = useRouter();
  const columns = useMasonryColumns();
  const feed = useHomeFeed();
  const { user } = useSession();
  // Cross-device history seeds the recently-viewed rail once per session
  // (the store reacts; the rail re-renders from the seeded ids).
  useRecentlyViewedServerSync();
  const { data: intentTopics } = useIntentTopics();
  const [mode, setMode] = useState<FeedMode>('foryou');
  const [signal, setSignal] = useState<HomeSignal>({ label: 'All', key: 'all' });
  const [newDrops, setNewDrops] = useState(0);
  const [orderEpoch, setOrderEpoch] = useState(0);
  const seenUnitIds = useRef<Set<string> | null>(null);

  const hydrated = useHydrated();
  const wishlist = useStore((s) => s.wishlist);
  const followedIds = useFollows((s) => s.followingIds);
  const hiddenIds = useFeedPrefs((s) => s.hiddenListingIds);
  const downweightedKeys = useFeedPrefs((s) => s.downweightedKeys);
  const downweightedSizes = useFeedPrefs((s) => s.downweightedSizes);
  const priceCeilings = useFeedPrefs((s) => s.priceCeilings);
  const viewedListingIds = useRecentlyViewed((s) => s.listingIds);

  // Declared My Sizes (/me/sizes) as a positive feed-relevance signal — the
  // buyer's explicit size profile. Guests and fixture mode have no profile;
  // a failed read degrades to no size boost, exactly as before this existed.
  const { data: mySizes } = useQuery({
    queryKey: ['me', 'sizes'],
    queryFn: ({ signal }) => usersService.fetchMySizes(signal),
    enabled: DATA_MODE === 'live' && !!user,
    staleTime: 60_000,
  });
  const mySizeLabels = useMemo(
    () => (mySizes ?? []).map((s) => s.sizeLabel),
    [mySizes],
  );

  const likedIds = useMemo(() => (hydrated ? wishlist : []), [hydrated, wishlist]);
  const followingIds = useMemo(() => (hydrated ? followedIds : []), [hydrated, followedIds]);
  const followedSellers = useMemo(() => new Set(followingIds), [followingIds]);
  const hiddenSet = useMemo(
    () => new Set(hydrated ? hiddenIds : []),
    [hydrated, hiddenIds],
  );
  const downKeys = useMemo(
    () => (hydrated ? downweightedKeys : []),
    [hydrated, downweightedKeys],
  );
  const downSizes = useMemo(
    () => (hydrated ? downweightedSizes : []),
    [hydrated, downweightedSizes],
  );
  const ceilings = useMemo(
    () => (hydrated ? priceCeilings : []),
    [hydrated, priceCeilings],
  );
  const viewedIds = useMemo(
    () => (hydrated ? viewedListingIds : []),
    [hydrated, viewedListingIds],
  );

  // Like/view → affinity resolution. Fixture ids resolve against the
  // catalogue; live ids need the batch-settled GET /listings/:id read —
  // without it the whole like→suggest loop silently no-ops in live mode.
  // Capped: explicit likes first, then the most recent views.
  const affinityIds = useMemo(
    () => [...new Set([...likedIds, ...viewedIds])].slice(0, 80),
    [likedIds, viewedIds],
  );
  const affinityResolved = useListingIds(affinityIds);
  const resolveListing = useMemo(() => {
    const byId = affinityResolved.byId;
    return (id: string) => byId.get(id);
  }, [affinityResolved.byId]);

  const followingFeed = useFollowingFeed(mode === 'following');
  const followingLive = mode === 'following' && DATA_MODE === 'live' && user != null;
  // The Following tab is ONE feed over two sources — the union the
  // backend's /feed/following serves: followed sellers' listings and
  // followed creators' looks (GET /looks?sort=following), interleaved by
  // createdAt DESC. Recency decides, not lane: a followed creator's look
  // competes with a followed seller's listing on freshness. Deduped on
  // identity — a keyset cursor can hand back a row the client already
  // holds when the source changed between requests. The editorial rhythm
  // downstream counts listing tiles only, so a look never claims the
  // hero slot (applyEditorialRhythm's own rule).
  const followingUnits = useMemo<DiscoveryFeedUnit[]>(() => {
    const seenListings = new Set<string>();
    const seenLooks = new Set<string>();
    const listingEntries: Array<{ item: DiscoveryFeedUnit; at: string | null }> = [];
    const lookEntries: Array<{ item: DiscoveryFeedUnit; at: string | null }> = [];
    for (const p of followingFeed.data?.pages ?? []) {
      for (const listing of p.items) {
        if (seenListings.has(listing.id)) continue;
        seenListings.add(listing.id);
        listingEntries.push({
          item: { type: 'listing', id: `listing-${listing.id}`, listing },
          at: listing.createdAt ?? null,
        });
      }
      for (const look of p.looks) {
        if (seenLooks.has(look.id)) continue;
        seenLooks.add(look.id);
        lookEntries.push({
          item: {
            type: 'look',
            id: `look-${look.id}`,
            lookId: look.id,
            coverImageUri: look.coverImageUri,
            coverAspectRatio: look.coverAspectRatio,
            coverWidth: look.coverWidth ?? null,
            coverHeight: look.coverHeight ?? null,
            creatorUsername: look.creator?.username ?? null,
            creatorAvatarUri: look.creator?.avatar ?? null,
            itemCount: look.itemIds.length,
          },
          at: look.createdAt ?? null,
        });
      }
    }
    return mergeFeedByRecency(listingEntries, lookEntries);
  }, [followingFeed.data]);

  const pages = useMemo(() => feed.data?.pages ?? [], [feed.data]);
  const firstPage = pages[0];
  const feedSource: FeedSource = followingLive
    ? 'feed'
    : (firstPage?.source ?? (DATA_MODE === 'live' ? 'feed' : 'fixture'));

  const allUnits = useMemo(() => {
    const seen = new Set<string>();
    const out: DiscoveryFeedUnit[] = [];
    for (const p of pages) {
      for (const u of p.units) {
        if (seen.has(u.id)) continue;
        seen.add(u.id);
        out.push(u);
      }
    }
    return out;
  }, [pages]);

  const metaByListing = useMemo<Record<string, ServeItemMeta>>(
    () => Object.assign({}, ...pages.map((p) => p.metaByListing)),
    [pages],
  );

  useEffect(() => {
    const data = feed.data;
    if (!data) return;
    const seen = seenUnitIds.current;
    const headIds = data.pages[0]?.units.map((u) => u.id) ?? [];
    if (seen === null) {
      seenUnitIds.current = new Set(data.pages.flatMap((p) => p.units.map((u) => u.id)));
      return;
    }
    const fresh = headIds.filter((id) => !seen.has(id)).length;
    for (const p of data.pages) for (const u of p.units) seen.add(u.id);
    if (fresh > 0) setNewDrops(fresh);
  }, [feed.data]);

  const signals = useMemo(
    () =>
      deriveHomeSignals({
        units: allUnits,
        likedIds,
        resolveListing,
        intentTopics,
        metaByListing,
      }),
    [allUnits, likedIds, resolveListing, intentTopics, metaByListing],
  );

  const signalChips = useMemo(() => {
    if (signal.key !== 'all' && !signals.some((s) => s.key === signal.key)) {
      return [signals[0], signal, ...signals.slice(1)];
    }
    return signals;
  }, [signals, signal]);

  const followingCount = useMemo(() => {
    if (DATA_MODE === 'live') return undefined;
    return allUnits.filter(
      (u) => u.type === 'listing' && followedSellers.has(u.listing.sellerId),
    ).length;
  }, [allUnits, followedSellers]);

  // The ranking pipeline works per served page: each page is deduped,
  // filtered and re-ranked independently, then concatenated. Global
  // ranking across the flattened list would let a boosted page-2+ unit
  // claim an earlier listing slot and visibly move tiles already on
  // screen — per-page ranking keeps appends strictly append-only.
  const sourcePages = useMemo<DiscoveryFeedUnit[][]>(() => {
    if (followingLive) return [followingUnits];
    const seen = new Set<string>();
    return pages.map((p) =>
      p.units.filter((u) => {
        if (seen.has(u.id)) return false;
        seen.add(u.id);
        return true;
      }),
    );
  }, [pages, followingLive, followingUnits]);

  // Filter and rank are separate stages. The filter output is what the
  // rank pass rewrites, so it stays memoized on its own deps — feed/pref
  // changes that can't move a unit never touch the O(n) rank below.
  const filteredPages = useMemo<DiscoveryFeedUnit[][]>(() => {
    const hide = (list: DiscoveryFeedUnit[]) =>
      list.filter((u) => u.type !== 'listing' || !hiddenSet.has(u.listing.id));
    if (followingLive) {
      return sourcePages.map((page) => {
        const source = hide(page);
        if (signal.key === 'all') return source;
        const key = signal.key;
        return source.filter(
          (u) => u.type === 'listing' && matchesHomeSignal(u.listing, key),
        );
      });
    }
    return sourcePages.map((page) => {
      let source = hide(page);
      if (mode === 'following') {
        source = source.filter(
          (u) => u.type === 'listing' && followedSellers.has(u.listing.sellerId),
        );
      }
      if (signal.key !== 'all') {
        const key = signal.key;
        source = source.filter(
          (u) => u.type !== 'listing' || matchesHomeSignal(u.listing, key),
        );
      }
      return source;
    });
  }, [
    sourcePages,
    mode,
    signal.key,
    followedSellers,
    hiddenSet,
    followingLive,
  ]);

  // Local affinity rank only applies to the baseline feed — the
  // recommendations serve is already server-ranked and the live
  // following feed keeps server order — so likes/views/follows are only
  // rank inputs when this flag is on. Gating them this way keeps a
  // wishlist toggle or a PDP view from re-running the O(n) pass on feeds
  // whose order they cannot change.
  const localRank = !followingLive && firstPage?.source !== 'recommendations';
  const units = useMemo<DiscoveryFeedUnit[]>(() => {
    const signals = {
      likedIds: localRank ? likedIds : [],
      followingIds: localRank ? followingIds : [],
      viewedIds: localRank ? viewedIds : [],
      mySizes: localRank ? mySizeLabels : [],
      downweightedKeys: downKeys,
      downweightedSizes: downSizes,
      priceCeilings: ceilings,
      resolveListing,
    };
    const hasSignals =
      signals.likedIds.length +
        signals.followingIds.length +
        (signals.viewedIds?.length ?? 0) +
        signals.mySizes.length +
        downKeys.length +
        downSizes.length +
        ceilings.length >
      0;
    // No signals → pass the filtered pages through by reference. A no-op
    // rankFeedUnits call still allocates a fresh list, which would
    // invalidate every downstream memo (chunks, band segments, cells).
    return filteredPages.flatMap((page) =>
      hasSignals ? rankFeedUnits(page, signals) : page,
    );
  }, [
    filteredPages,
    localRank,
    likedIds,
    followingIds,
    viewedIds,
    mySizeLabels,
    downKeys,
    downSizes,
    ceilings,
    resolveListing,
  ]);

  const scopeKey = [
    hydrated ? 'hydrated' : 'pending',
    user?.id ?? 'guest',
    mode,
    signal.key,
    feedSource,
    String(orderEpoch),
    downKeys.join(','),
    downSizes.map((s) => `${s.category}:${s.size}`).join(','),
    ceilings.map((c) => `${c.category}:${c.maxPrice}`).join(','),
  ].join('|');
  const stableUnits = useStableFeedOrder<DiscoveryFeedUnit>(units, scopeKey, localRank);
  const orderedUnits = useMemo(() => Array.from(stableUnits), [stableUnits]);

  // The editorial rhythm (components/home/homeFeedEditorial — the web
  // twin of the native single source): product 0 opens as the dominant
  // editorial hero at the authored frame; later featured breaks follow
  // the varied 6–10 cadence, so the wall never reads as a uniform card
  // field. Applied AFTER stable ordering — a pure function of position
  // over real serve data, never a reorder, and append-only pages never
  // move an existing tile's geometry.
  const editorialUnits = useMemo(
    () => applyEditorialRhythm(orderedUnits, columns),
    [orderedUnits, columns],
  );

  const activeFeed = followingLive ? followingFeed : feed;
  const committedScope = useRef(scopeKey);
  useEffect(() => {
    committedScope.current = scopeKey;
  }, [scopeKey]);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const refreshFeed = useCallback(async (): Promise<void> => {
    const scopeAtCall = scopeKey;
    const result = await activeFeed.refetch();
    if (!mountedRef.current || committedScope.current !== scopeAtCall) return;
    if (result.isError) return;
    setOrderEpoch((epoch) => epoch + 1);
    setNewDrops(0);
  }, [activeFeed, scopeKey]);
  const acceptNewDrops = useCallback(() => {
    setOrderEpoch((epoch) => epoch + 1);
    setNewDrops(0);
  }, []);
  const loadMore = useCallback(() => {
    void activeFeed.fetchNextPage();
  }, [activeFeed]);
  const hasContent = followingLive ? followingUnits.length > 0 : allUnits.length > 0;
  const isInitialLoad = activeFeed.isPending;
  const fatalError = activeFeed.isError && !hasContent;
  const refreshFailed = activeFeed.isRefetchError;
  const loadMoreError = activeFeed.isFetchNextPageError;
  const isRefreshing = activeFeed.isRefetching && !activeFeed.isFetchingNextPage;

  const emptyConfig = useMemo(() => {
    if (mode === 'following') {
      if (DATA_MODE === 'live' && user == null) {
        return {
          title: 'Sign in to see your Following feed',
          subtitle: 'New listings from members you follow land here.',
          actionLabel: 'Sign in',
          onAction: () => router.push('/auth/login'),
        };
      }
      if (followingIds.length === 0 && !followingLive) {
        return {
          title: 'You\u2019re not following anyone yet',
          subtitle: 'Follow members and their new listings land here.',
          actionLabel: 'Discover members',
          onAction: () => router.push('/explore'),
        };
      }
      if (signal.key === 'all') {
        return {
          title: 'Nothing from members you follow yet',
          subtitle: 'When members you follow list new items, they land here.',
          actionLabel: 'Find more members',
          onAction: () => router.push('/explore'),
        };
      }
      return {
        title: 'Nothing in this signal yet',
        subtitle: 'Members you follow have nothing here — try another signal.',
      };
    }
    return {
      title: 'No drops live yet',
      subtitle: 'New drops land here as sellers post them.',
      actionLabel: 'Browse all',
      onAction: () => router.push('/explore'),
    };
  }, [mode, user, followingIds, followingLive, signal.key, router]);

  return {
    router,
    columns,
    mode,
    setMode,
    signal,
    setSignal,
    newDrops,
    setNewDrops,
    signalChips,
    followingCount,
    feedSource,
    metaByListing,
    firstPage,
    followingLive,
    units: editorialUnits,
    activeFeed,
    refreshFeed,
    acceptNewDrops,
    loadMore,
    isInitialLoad,
    fatalError,
    refreshFailed,
    loadMoreError,
    isRefreshing,
    emptyConfig,
  };
}
