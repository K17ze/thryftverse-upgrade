import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  useAuctionBoard,
  useAuctionFacets,
  useAuctionHome,
  useMyBids,
  useWatchedAuctionBoard,
} from '@/lib/hooks/auction-queries';
import { useAuctionWatchlist } from '@/components/auctions/auctionWatchlist';
import { useSession } from '@/lib/session/SessionProvider';
import { useHydrated } from '@/lib/store/useStore';
import { DATA_MODE } from '@/lib/api/client';
import { listingById } from '@/lib/data/fixtures';
import { toViewModel, type MyBidRow } from '@/lib/data/fixtures-auctions';
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue';
import type { AuctionViewModel, MyBidStatus } from '@/lib/contracts/auction';
import type { AttentionKind } from '@/components/auctions';
import {
  type AuctionPriceBand,
  type AuctionScope,
  ATTENTION_REASON_KIND,
} from './AuctionsHubPrimitives';

export function useAuctionsHubWorkflow() {
  const router = useRouter();
  const { user, isGuest } = useSession();
  const hydrated = useHydrated();
  const [scope, setScope] = useState<AuctionScope>('live');
  const [selectedCategories, setSelectedCategories] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // Board search — the input is immediate, the wire term trails typing by
  // 400ms so each pause re-keys the query once, not per keystroke.
  const [queryInput, setQueryInput] = useState('');
  const boardQuery = useDebouncedValue(queryInput, 400).trim();
  // Single-select price band — tap the active chip again to clear.
  const [priceBand, setPriceBand] = useState<AuctionPriceBand | null>(null);

  const categoriesCsv = useMemo(
    () => (selectedCategories.size ? [...selectedCategories].join(',') : undefined),
    [selectedCategories],
  );
  const [liveSort, setLiveSort] = useState<'ending' | 'bids'>('ending');

  const {
    auctions,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = useAuctionBoard(
    scope === 'watching' ? 'live' : scope,
    {
      categories: categoriesCsv,
      query: boardQuery,
      priceMin: priceBand?.priceMin,
      priceMax: priceBand?.priceMax,
      // "Most bids" rides the wire's own sort grammar — the route
      // keyset-paginates it, so the ordering claim holds across every
      // page, not just the slice already loaded.
      sort: scope === 'live' && liveSort === 'bids' ? 'mostBids' : undefined,
      enabled: scope !== 'watching' || DATA_MODE !== 'live',
    },
  );

  const { watched } = useAuctionWatchlist();
  const { board } = useMyBids(user?.id ?? '');
  const watchedBoard = useWatchedAuctionBoard(watched, { enabled: scope === 'watching' });
  // The same constraints go to facets so scope counts and the price
  // spectrum stay honest while a filter is active.
  const { facets } = useAuctionFacets({
    categories: categoriesCsv,
    query: boardQuery,
    priceMin: priceBand?.priceMin,
    priceMax: priceBand?.priceMax,
  });
  const { home, skew: homeSkew } = useAuctionHome();

  const boardRowsById = useMemo(() => {
    const map = new Map<string, MyBidRow>();
    for (const rows of Object.values(board)) {
      for (const row of rows) map.set(row.auction.id, row);
    }
    return map;
  }, [board]);

  const viewerStatus = useMemo(() => {
    const map = new Map<string, MyBidStatus>();
    for (const row of boardRowsById.values()) map.set(row.auction.id, row.status);
    return map;
  }, [boardRowsById]);

  const scoped = useMemo(() => {
    if (scope === 'watching') {
      return hydrated ? watchedBoard.auctions : [];
    }
    // The board read already applies scope/categories/query/price (on the
    // wire in live mode, over the session runtime in fixture) — the
    // lifecycle pass still stands so a lot that crosses its hammer
    // between fetch and render drops out of the live view honestly.
    let rows = auctions.filter((a) => a.lifecycle === scope);
    if (DATA_MODE !== 'live' && selectedCategories.size > 0) {
      rows = rows.filter((a) =>
        selectedCategories.has(listingById(a.listingId)?.category ?? ''),
      );
    }
    return rows;
  }, [auctions, scope, watchedBoard.auctions, hydrated, selectedCategories]);

  /** A constraint that can empty the board — drives the filtered-empty
   *  copy (never the create CTA under an active filter). Watching has no
   *  filter controls, so it never claims a filtered empty. */
  const filtersActive =
    scope !== 'watching' &&
    (boardQuery !== '' || priceBand !== null || selectedCategories.size > 0);

  const clearFilters = () => {
    setQueryInput('');
    setPriceBand(null);
    setSelectedCategories(() => new Set());
  };

  const loadMore = () => {
    // The watching tab walks its own cursor — the shared board query is
    // disabled there (live) or isn't the tab's source (fixture).
    if (scope === 'watching') {
      if (watchedBoard.isFetchingNextPage) return;
      void watchedBoard.fetchNextPage();
      return;
    }
    if (isFetchingNextPage) return;
    void fetchNextPage();
  };

  const counts = useMemo(() => {
    // Facet totals are the honest counts — they cover the whole filtered
    // inventory, not the loaded page. The fixture facet derives the same
    // shape locally, so both modes read the same source.
    if (facets) {
      return {
        live: facets.statusCounts.live,
        upcoming: facets.statusCounts.upcoming,
        ended: facets.statusCounts.results,
        // Fixture facets can't see the watchlist store — the local set
        // stays the count source there.
        watching:
          DATA_MODE === 'live'
            ? facets.statusCounts.watching
            : hydrated
              ? watched.size
              : 0,
      };
    }
    const c = { live: 0, upcoming: 0, ended: 0, watching: 0 };
    for (const a of auctions) {
      if (
        DATA_MODE !== 'live' &&
        selectedCategories.size > 0 &&
        !selectedCategories.has(listingById(a.listingId)?.category ?? '')
      ) {
        continue;
      }
      c[a.lifecycle] += 1;
    }
    c.watching = hydrated ? watched.size : 0;
    return c;
  }, [auctions, watched, hydrated, facets, selectedCategories]);

  const attention = useMemo((): {
    kind: AttentionKind;
    auction: AuctionViewModel;
    myBid?: number;
  } | null => {
    if (isGuest) return null;
    const serverPick = home?.attention;
    if (serverPick?.item && serverPick.reason && ATTENTION_REASON_KIND[serverPick.reason]) {
      const vm = toViewModel(serverPick.item, Date.now() + homeSkew);
      return {
        kind: ATTENTION_REASON_KIND[serverPick.reason],
        auction: vm,
        myBid: boardRowsById.get(vm.id)?.myBid,
      };
    }
    const outbid = [...board.outbid].sort((a, b) => a.auction.msToEnd - b.auction.msToEnd)[0];
    if (outbid) return { kind: 'outbid', auction: outbid.auction, myBid: outbid.myBid };
    const won = board.won[0];
    if (won) return { kind: 'won', auction: won.auction, myBid: won.myBid };
    const leading = board.winning
      .filter((row) => row.auction.lifecycle === 'live' && row.auction.msToEnd < 60 * 60_000)
      .sort((a, b) => a.auction.msToEnd - b.auction.msToEnd)[0];
    if (leading) return { kind: 'leading', auction: leading.auction, myBid: leading.myBid };
    return null;
  }, [board, isGuest, home, homeSkew, boardRowsById]);

  // Discovery tail — the server's authored categories rail and results
  // ledger (native DiscoverySections parity). Fixture mode derives the
  // same envelope in useAuctionHome so both modes render the sections.
  const discoveryResults = useMemo(
    () =>
      (home?.recentlyClosed ?? []).map((item) =>
        toViewModel(item, Date.now() + homeSkew),
      ),
    [home, homeSkew],
  );

  const toggleCategory = (categoryId: string) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

  return {
    router,
    isGuest,
    hydrated,
    scope,
    setScope,
    selectedCategories,
    toggleCategory,
    facets,
    liveSort,
    setLiveSort,
    queryInput,
    setQueryInput,
    priceBand,
    setPriceBand,
    filtersActive,
    clearFilters,
    isLoading,
    isError,
    refetch,
    // Scope-aware pagination handles — the watching tab reads its own
    // cursor, every other scope reads the shared board's.
    hasNextPage: scope === 'watching' ? watchedBoard.hasNextPage : hasNextPage,
    isFetchingNextPage:
      scope === 'watching' ? watchedBoard.isFetchingNextPage : isFetchingNextPage,
    isFetchNextPageError:
      scope === 'watching' ? watchedBoard.isFetchNextPageError : isFetchNextPageError,
    loadMore,
    watchedBoard,
    viewerStatus,
    scoped,
    counts,
    attention,
    categoryWorlds: home?.categoryWorlds ?? [],
    discoveryResults,
  };
}
