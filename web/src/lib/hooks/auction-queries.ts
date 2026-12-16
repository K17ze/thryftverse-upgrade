'use client';

/**
 * Auction queries — the only path from auction surfaces to data.
 * Fixture mode runs on a session-scoped runtime store (the web mirror of
 * the mobile runtimeAuctions/runtimeState overlay): auctions created this
 * session, bids placed this session, and anti-sniping end extensions all
 * live here and dissolve on reload.
 */

import { useEffect, useMemo, useState } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import type {
  AuctionAntiSnipingPolicy,
  AuctionBid,
  AuctionLifecycle,
  AuctionMarketItem,
  AuctionTerminalReason,
  CreateAuctionInput,
} from '@/lib/contracts/auction';
import {
  ANTI_SNIPING_EXTENSION_MS,
  ANTI_SNIPING_WINDOW_MS,
  BID_INCREMENT_RATE,
} from '@/lib/contracts/auction';
import { formatPrice } from '@/lib/utils/format';
import type { MyBidRow } from '@/lib/data/fixtures-auctions';
import {
  AUCTION_BIDS,
  AUCTIONS,
  buildAuction,
  minNextBid,
  myBidRows,
  sortAuctions,
  toViewModel,
} from '@/lib/data/fixtures-auctions';
import { listingById } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import * as auctionsService from '@/lib/api/services/auctions';
import { mergeServerWatches } from '@/components/auctions/auctionWatchlist';
import { useSession } from '@/lib/session/SessionProvider';
import { invalidateListingSurfaces, invalidateWalletSurfaces } from '@/lib/queryFamilies';
import {
  AUCTION_BID_LEDGER_ROW_BOUND,
  resolveBidLedgerCoverage,
} from '../../../../packages/domain/auctionBidLedger';
import type { BidLedgerCoverage } from '../../../../packages/domain/auctionBidLedger';

const tick = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));

// ============================================================================
// Session runtime — created auctions, placed bids, anti-sniping extensions
// ============================================================================

const runtimeAuctions: AuctionMarketItem[] = [];
const runtimeBids: AuctionBid[] = [];
const runtimeBidState = new Map<string, { currentBid: number; bidCount: number }>();
const runtimeEnds = new Map<string, number>();
/** Extensions used per auction — mirrors the server-side cap
 *  (backend default maxExtensions: 10, index.ts:37421) so fixture bids
 *  inside the final window stop extending at the same honest limit. */
const runtimeExtCount = new Map<string, number>();
const FIXTURE_MAX_EXTENSIONS = 10;
/** Fixture-mode seller cancellations — session-scoped like the rest of
 *  the runtime: the row reads cancelled (terminalReason wins over the
 *  still-future endsAt) and lands in the seller's unsold bucket. */
const runtimeCancelled = new Set<string>();
/**
 * Fixture-mode terminal stamps — a buy-now purchase ends the run the
 * way the server ends it: the hammer falls now, terminalReason names
 * the outcome, and the buyer is bound as winner. Wins over every other
 * overlay — an open anti-sniping extension can't outlive the purchase.
 */
const runtimeTerminal = new Map<
  string,
  { reason: AuctionTerminalReason; endsAtMs: number; winnerBidderId?: string }
>();
/**
 * The viewer's proxy ceiling per auction — the "Set maximum bid" value
 * this session submitted. Session-scoped like the rest of the runtime.
 * In live mode it is the same-session record until the detail read's
 * `viewerMaxBidGbp` echoes the armed ceiling back; in fixture mode it
 * powers the honest "Automatic bidding" state. The fixture runtime has
 * no rival bidders, so the ceiling never auto-fires — it is a
 * user-declared preference, not a simulated outcome.
 */
const runtimeProxyMax = new Map<string, { bidderId: string; maxBid: number }>();
/**
 * Fixture-mode bid retractions — session-scoped like the rest of the
 * runtime. Retracting withdraws every one of the bidder's rows on the
 * auction (the wire's own grammar): the rows stay in the ledger marked
 * "Retracted" and the standing price/count recompute off what remains.
 */
const runtimeRetracted = new Map<
  string,
  { reason: auctionsService.BidRetractionReason; at: string }
>();
/**
 * Fixture-mode pre-bids — session-scoped like the rest of the runtime:
 * absentee commitments the viewer placed on scheduled lots this session.
 * They are LOCAL ONLY — the demo never claims a server-confirmed pre-bid;
 * every surface that renders them says "queued on this device". One
 * pending row per bidder per auction, mirroring the wire's unique index.
 */
const runtimePreBids = new Map<
  string,
  Map<
    string,
    {
      amount: number;
      maxBid: number | null;
      createdAt: string;
      bidderName: string;
      bidderAvatar: string | null;
    }
  >
>();

/**
 * Fixture go-live fold — the session mirror of the server's sweep pass.
 * When a scheduled lot's window opens its pending pre-bids become real
 * ledger rows in commitment order (createdAt ascending — the earliest
 * wins an equal ceiling, the wire's tie rule). No proxy fight is
 * simulated: the runtime never invents rival bidders, so each folded
 * row lands at its committed amount. Cancelled/bought-out lots void
 * their pending rows instead — a dead lot never opens.
 */
function foldFixturePreBids(auction: AuctionMarketItem, nowMs: number): void {
  const pending = runtimePreBids.get(auction.id);
  if (!pending || pending.size === 0) return;
  if (Date.parse(auction.startsAt) > nowMs) return;
  if (runtimeCancelled.has(auction.id) || runtimeTerminal.has(auction.id)) {
    runtimePreBids.delete(auction.id);
    return;
  }
  const ordered = [...pending.entries()].sort(
    (a, b) => Date.parse(a[1].createdAt) - Date.parse(b[1].createdAt),
  );
  const state = runtimeBidState.get(auction.id) ?? {
    currentBid: auction.currentBid,
    bidCount: auction.bidCount,
  };
  for (const [bidderId, record] of ordered) {
    runtimeBids.push({
      id: `rb-pre-${Date.now().toString(36)}-${bidderId.slice(0, 8)}`,
      auctionId: auction.id,
      bidderId,
      bidderName: record.bidderName,
      bidderAvatar: record.bidderAvatar,
      amount: record.amount,
      createdAt: record.createdAt,
    });
    state.currentBid = Math.max(state.currentBid, record.amount);
    state.bidCount += 1;
    if (record.maxBid != null) {
      runtimeProxyMax.set(auction.id, { bidderId, maxBid: record.maxBid });
    }
  }
  runtimeBidState.set(auction.id, state);
  runtimePreBids.delete(auction.id);
}

/** Pending pre-bid count on a lot — fixture-mode rows only; a seeded
 *  fixture lot carries none, so the number never lies about rivals. */
function fixturePreBidCount(auctionId: string): number {
  return runtimePreBids.get(auctionId)?.size ?? 0;
}

/** The device's own pending fixture pre-bid — the runtime map only ever
 *  holds rows this session placed, so its single pending row IS the
 *  viewer's own. `id: -1` marks it local — no server row exists. */
function fixtureViewerPreBid(
  auctionId: string,
): AuctionMarketItem['viewerPreBid'] {
  const record = runtimePreBids.get(auctionId);
  const first = record ? [...record.values()][0] : undefined;
  return first
    ? {
        id: -1,
        amountGbp: first.amount,
        maxBidGbp: first.maxBid,
        createdAt: first.createdAt,
      }
    : null;
}

/** The viewer's declared proxy ceiling, if any. `serverMaxBid` is the
 *  detail read's `viewerMaxBidGbp` — the armed ceiling the server holds —
 *  and wins whenever it reports one; the runtime map remains the
 *  same-session fallback until that echo lands (and the whole truth in
 *  fixture mode, where the field never arrives). */
export function viewerProxyMax(
  auctionId: string,
  bidderId: string | undefined,
  serverMaxBid?: number | null,
): number | null {
  if (!bidderId) return null;
  if (typeof serverMaxBid === 'number') return serverMaxBid;
  const entry = runtimeProxyMax.get(auctionId);
  return entry && entry.bidderId === bidderId ? entry.maxBid : null;
}

/** Every auction: session-created first, then the seeded board, overlaid. */
function allAuctions(): AuctionMarketItem[] {
  // Go-live fold first — a scheduled lot that just opened turns its
  // pending pre-bids into ledger rows before the overlays read them
  // (the sweep's pass-0 grammar, on the session runtime).
  const nowMs = Date.now();
  for (const seeded of [...runtimeAuctions, ...AUCTIONS]) {
    foldFixturePreBids(seeded, nowMs);
  }
  // Any bid row that ever existed — retracted rows stay in the ledger —
  // withdraws buy-now (the wire's ever-bid flag; a full retraction can
  // zero bidCount while the offer stays dead).
  const everBid = new Set(allBids().map((bid) => bid.auctionId));
  return [...runtimeAuctions, ...AUCTIONS].map((auction) => {
    const overlay = runtimeBidState.get(auction.id);
    const extendedEnd = runtimeEnds.get(auction.id);
    const cancelled = runtimeCancelled.has(auction.id);
    const terminal = runtimeTerminal.get(auction.id);
    const buyNowWithdrawn = everBid.has(auction.id);
    const preBidCount = (auction.preBidCount ?? 0) + fixturePreBidCount(auction.id);
    if (!overlay && extendedEnd == null && !cancelled && !terminal) {
      return buyNowWithdrawn || preBidCount !== (auction.preBidCount ?? 0)
        ? {
            ...auction,
            buyNowWithdrawn,
            preBidCount: preBidCount > 0 ? preBidCount : auction.preBidCount,
          }
        : auction;
    }
    return {
      ...auction,
      buyNowWithdrawn,
      preBidCount: preBidCount > 0 ? preBidCount : auction.preBidCount,
      currentBid: overlay?.currentBid ?? auction.currentBid,
      bidCount: overlay?.bidCount ?? auction.bidCount,
      // The runtime ledger is the extension truth — without this stamp an
      // extended fixture row still reports extensionCount 0, so the
      // close-policy copy claims capacity the cap already spent.
      extensionCount:
        (auction.extensionCount ?? 0) + (runtimeExtCount.get(auction.id) ?? 0),
      antiSniping: extendedEnd != null ? (auction.antiSniping ?? { enabled: true }) : auction.antiSniping,
      endsAt:
        terminal != null
          ? new Date(terminal.endsAtMs).toISOString()
          : extendedEnd != null
            ? new Date(extendedEnd).toISOString()
            : auction.endsAt,
      ...(terminal
        ? {
            terminalReason: terminal.reason,
            ...(terminal.winnerBidderId != null
              ? { winnerBidderId: terminal.winnerBidderId }
              : {}),
          }
        : cancelled
          ? { terminalReason: 'cancelled' as const }
          : {}),
    };
  });
}

function allBids(): AuctionBid[] {
  return [...runtimeBids, ...AUCTION_BIDS]
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map((bid) => {
      const mark = runtimeRetracted.get(bid.id);
      return mark ? { ...bid, retractedAt: mark.at, retractedReason: mark.reason } : bid;
    });
}

/**
 * Fixture buy-now — the purchase ends the run the way the live route
 * does (POST /buy-now binds the caller as winner and stamps
 * terminalReason 'buy_now'): the hammer falls at the buy-now figure, a
 * real bid row lands in the session ledger (the wire commits the same
 * keyed row — the buy-now lookup reads it), and the buyer is bound as
 * winner so my-bids and result surfaces resolve 'sold'. The caller runs
 * refreshAuctionCaches after stamping so every mounted surface reflects
 * it. Live mode buys through buyAuctionNow — this is fixture-only.
 */
export function recordFixtureBuyNow(
  auctionId: string,
  price: number,
  buyer: { id: string; username: string; avatar: string | null },
): void {
  const auction = allAuctions().find((item) => item.id === auctionId);
  if (!auction) return;
  runtimeTerminal.set(auctionId, {
    reason: 'buy_now',
    endsAtMs: Date.now(),
    winnerBidderId: buyer.id,
  });
  runtimeBids.push({
    id: `rb-buy-${Date.now().toString(36)}`,
    auctionId,
    bidderId: buyer.id,
    bidderName: buyer.username,
    bidderAvatar: buyer.avatar,
    amount: price,
    createdAt: new Date().toISOString(),
  });
  runtimeBidState.set(auctionId, {
    currentBid: price,
    bidCount: auction.bidCount + 1,
  });
}

// ============================================================================
// Clock — live `Date.now()` ticking. SSR and the first client render land
// a second or more apart by definition, so leaves that render now-derived
// text carry `suppressHydrationWarning` (the ClientTime contract): the SSR
// string is a best-effort fallback hydration patches in place.
// ============================================================================

export function useNowTick(intervalMs = 1000, enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs, enabled]);
  return now;
}

// ============================================================================
// Server clock — live responses stamp `serverNow`; paired with the
// query's dataUpdatedAt it approximates (server clock − device clock) at
// receipt. Countdown surfaces run on the corrected clock so a fast or
// slow device can't lie about the window. Fixture rows carry no stamp —
// skew resolves to 0.
// ============================================================================

function serverSkewMs(
  source: AuctionMarketItem | AuctionMarketItem[] | null | undefined,
  updatedAt: number,
): number {
  const list = source == null ? [] : Array.isArray(source) ? source : [source];
  const stamp = list.find((item) => item.serverNow)?.serverNow;
  const skew = stamp ? Date.parse(stamp) - updatedAt : NaN;
  return Number.isFinite(skew) ? skew : 0;
}

/** Union server-echoed watch flags into the local watchlist store — the
 *  same merge grammar the /auctions/watchlist seed runs (server truth on
 *  fetch; local flags are never deleted by a stale read). */
function mergeEchoedWatches(items: AuctionMarketItem[]): void {
  if (DATA_MODE !== 'live') return;
  mergeServerWatches(items.filter((item) => item.isWatched === true).map((item) => item.id));
}

/** Post-end states the server still mutates: an awaiting-payment run
 *  settles or expires on the sweep clock, a second-chance offer advances
 *  when its deadline lapses, and a reserve-not-met run converts the
 *  moment the seller accepts. These read 'ended' by timestamps but are
 *  not settled — the detail surface keeps polling until the server
 *  declares a terminal state. */
const POST_END_POLL_MS = new Map<string, number>([
  ['awaiting_payment', 15_000],
  ['second_chance_offered', 15_000],
  ['payment_expired', 15_000],
  ['reserve_not_met', 30_000],
]);

/** Lifecycle-keyed poll grammar — mirrors native useAuctionDetail:
 *  10s while live (rival bids, outbid state), 45s while upcoming (the
 *  window may open), and no polling once truly ended. Resolved through
 *  toViewModel so server-declared lifecycles decide, not timestamps. */
function auctionPollInterval(item: AuctionMarketItem | null | undefined): number | false {
  if (item === null) return false;
  if (item === undefined) return 10_000;
  const lifecycle = toViewModel(item, Date.now()).lifecycle;
  if (lifecycle === 'live') return 10_000;
  if (lifecycle === 'upcoming') return 45_000;
  return POST_END_POLL_MS.get(item.serverLifecycle ?? '') ?? false;
}

/** Board-level poll grammar — every loaded row votes for the cadence it
 *  needs through the detail's own lifecycle grammar and the tightest
 *  wins: one live row keeps the board at 10s, a board of only upcoming
 *  lots at 45s, a settled board rests. `emptyFallback` is the
 *  scope-appropriate cadence for an empty or unresolved board — a live
 *  scope can gain a lot at any moment, a results scope cannot. */
function boardPollInterval(
  items: AuctionMarketItem[] | null | undefined,
  emptyFallback: number | false,
): number | false {
  if (items === null) return false;
  if (items === undefined || items.length === 0) return emptyFallback;
  let tightest: number | false = false;
  for (const item of items) {
    const per = auctionPollInterval(item);
    if (per === 10_000) return 10_000;
    if (per !== false && (tightest === false || per < tightest)) tightest = per;
  }
  return tightest;
}

/** The detail serve carries its own bid ledger (top 20, with usernames).
 *  It seeds the bids cache so the first paint renders instantly; the
 *  standalone /bids route (≤200 rows, usernames included) is the
 *  full-history read that replaces it on resolve. */
const detailBidLedger = new Map<string, AuctionBid[]>();

// ============================================================================
// Queries
// ============================================================================

/** Live wire page size — the route's own bound is 60. */
const BOARD_PAGE_SIZE = 60;
/** The board's page shape — one cursor-sliced page of market rows.
 *  Fixture mode returns the same shape off the session runtime. */
interface BoardPage {
  items: AuctionMarketItem[];
  nextCursor: string | null;
}
/** Wire sort grammar — the GET /auctions `sort` enum
 *  (backend/api/src/index.ts:37067). */
export type AuctionBoardSort =
  | 'endingSoon'
  | 'newest'
  | 'mostBids'
  | 'priceLow'
  | 'priceHigh';
/** The fixture board is a dozen lots total — a small page keeps the
 *  load-more path exercised in demo mode instead of dormant. */
const FIXTURE_BOARD_PAGE_SIZE = 4;

/** The route's board predicates applied to the local set — scope
 *  (timestamp lifecycle), categories, title/brand query and price bounds
 *  — so the fixture 'server' filters before it slices the page, matching
 *  the live wire's semantics one-for-one. */
function fixtureBoardPredicate(
  filter: {
    scope?: AuctionLifecycle;
    categories?: string;
    query?: string;
    priceMin?: number;
    priceMax?: number;
  },
  now: number,
): (item: AuctionMarketItem) => boolean {
  const categorySet = new Set(
    (filter.categories ?? '').split(',').map((c) => c.trim()).filter(Boolean),
  );
  const needle = filter.query?.trim().toLowerCase() || undefined;
  return (item) => {
    if (filter.scope && toViewModel(item, now).lifecycle !== filter.scope) {
      return false;
    }
    if (
      categorySet.size > 0 &&
      !categorySet.has(listingById(item.listingId)?.category ?? '')
    ) {
      return false;
    }
    if (needle) {
      const brand = listingById(item.listingId)?.brand ?? '';
      if (
        !item.title.toLowerCase().includes(needle) &&
        !brand.toLowerCase().includes(needle)
      ) {
        return false;
      }
    }
    if (filter.priceMin !== undefined && item.currentBid < filter.priceMin) {
      return false;
    }
    if (filter.priceMax !== undefined && item.currentBid > filter.priceMax) {
      return false;
    }
    return true;
  };
}

/** Fixture paging — the filtered local set sliced by an offset cursor,
 *  the same page shape the wire returns ({items, nextCursor}). The
 *  wire's own orderBy grammar (index.ts:37160-37183) applies before the
 *  slice — a server-driven sort must hold across pages, not just inside
 *  the loaded window. 'newest' has no honest fixture counterpart (rows
 *  carry no createdAt) and keeps the session order: runtime-created
 *  first, then the seeded board. */
function fixtureBoardPage(
  filter: Parameters<typeof fixtureBoardPredicate>[0] & { sort?: string },
  cursor: string | undefined,
): BoardPage {
  const matches = fixtureBoardPredicate(filter, Date.now());
  const filtered = allAuctions().filter(matches);
  const byId = (a: AuctionMarketItem, b: AuctionMarketItem) =>
    b.id.localeCompare(a.id);
  if (filter.sort === 'mostBids') {
    filtered.sort((a, b) => b.bidCount - a.bidCount || byId(a, b));
  } else if (filter.sort === 'priceLow') {
    filtered.sort((a, b) => a.currentBid - b.currentBid || -byId(a, b));
  } else if (filter.sort === 'priceHigh') {
    filtered.sort((a, b) => b.currentBid - a.currentBid || byId(a, b));
  } else if (filter.sort === 'endingSoon') {
    filtered.sort(
      (a, b) => Date.parse(a.endsAt) - Date.parse(b.endsAt) || -byId(a, b),
    );
  }
  const start = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
  const end = Math.min(start + FIXTURE_BOARD_PAGE_SIZE, filtered.length);
  return {
    items: filtered.slice(start, end),
    nextCursor: end < filtered.length ? String(end) : null,
  };
}

/** Hub board — sorted live → upcoming → ended, recomputed on every tick.
 *
 *  Scoped calls (the hub) own a 'board' cache key and walk the route's
 *  keyset cursor via `useInfiniteQuery` — `hasNextPage`/`fetchNextPage`
 *  drive the hub's load-more. `scope` maps to the route's status enum;
 *  `categories`, `query` and `priceMin`/`priceMax` are wire filters the
 *  route ANDs in (the caller debounces query input before it lands
 *  here). Fixture mode runs the same predicates + page shape over the
 *  session runtime so both modes exercise identical UI. A zero-arg call
 *  keeps the legacy unscoped ['auctions'] read for non-board consumers. */
export function useAuctionBoard(
  scope?: AuctionLifecycle,
  options: {
    categories?: string;
    query?: string;
    priceMin?: number;
    priceMax?: number;
    /** Wire sort override — honoured server-side AND by the fixture
     *  runtime, so the ordering claim holds across every page (never a
     *  client sort over the loaded slice). When set, the board
     *  preserves the wire's order rather than re-sorting by lifecycle. */
    sort?: AuctionBoardSort;
    enabled?: boolean;
  } = {},
) {
  const enabled = options.enabled ?? true;
  const now = useNowTick(1000, enabled);
  const categories = options.categories?.trim() || undefined;
  const searchQuery = options.query?.trim() || undefined;
  const priceMin = options.priceMin;
  const priceMax = options.priceMax;
  const status =
    scope === 'live'
      ? 'live'
      : scope === 'upcoming'
        ? 'scheduled'
        : scope === 'ended'
          ? 'ended'
          : undefined;
  // Results read newest-first — 'endingSoon' would lead with the oldest
  // ended run. Live/upcoming keep the time-sensitive ordering. A caller
  // that names a wire sort (e.g. the hub's "Most bids") overrides both.
  const sort = options.sort ?? (scope === 'ended' ? 'newest' : 'endingSoon');
  const scoped = status !== undefined;

  // Legacy unscoped read — shared ['auctions'] cache, no filters, one
  // page. Non-board consumers (PDP deadline chip) keep this contract.
  const legacy = useQuery({
    queryKey: ['auctions'],
    enabled: enabled && !scoped,
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        const page = await auctionsService.fetchAuctionBoard(undefined, signal);
        mergeEchoedWatches(page.items);
        return page.items;
      }
      await tick();
      return allAuctions();
    },
    // The board's own rows set the cadence through the detail's
    // lifecycle grammar — prices and statuses revalidate while anything
    // is live instead of freezing at mount.
    refetchInterval: (query) => boardPollInterval(query.state.data, 10_000),
  });

  // Scoped board read — every constraint lands in the key AND the wire
  // request, so each refined view is server-side and cached on its own.
  const board = useInfiniteQuery({
    queryKey: [
      'auctions',
      'board',
      status ?? '',
      sort,
      categories ?? '',
      searchQuery ?? '',
      priceMin ?? '',
      priceMax ?? '',
    ],
    enabled: enabled && scoped,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      if (DATA_MODE === 'live') {
        const page = await auctionsService.fetchAuctionBoard(
          {
            status,
            sort,
            categories,
            query: searchQuery,
            priceMin,
            priceMax,
            cursor: pageParam,
            limit: BOARD_PAGE_SIZE,
          },
          signal,
        );
        mergeEchoedWatches(page.items);
        return page;
      }
      await tick();
      return fixtureBoardPage(
        { scope, categories, query: searchQuery, priceMin, priceMax, sort },
        pageParam,
      );
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: (d) => d.pages.flatMap((p) => p.items),
    // Same lifecycle grammar, run over every loaded page — the tightest
    // row cadence wins; an empty live scope keeps the 10s cadence a new
    // lot needs, a results scope rests.
    refetchInterval: (query) =>
      boardPollInterval(
        query.state.data?.pages.flatMap((page) => page.items),
        scope === 'live' ? 10_000 : scope === 'upcoming' ? 45_000 : false,
      ),
  });

  const data = scoped ? board.data : legacy.data;
  const dataUpdatedAt = scoped ? board.dataUpdatedAt : legacy.dataUpdatedAt;
  const skew = serverSkewMs(data, dataUpdatedAt);
  const auctions = useMemo(() => {
    const vms = (data ?? []).map((item) => toViewModel(item, now + skew));
    // An explicit wire sort IS the ordering claim — the lifecycle
    // re-sort would silently demote it back to ending-soon.
    return options.sort != null ? vms : sortAuctions(vms);
  }, [data, now, skew, options.sort]);
  return {
    auctions,
    isLoading: enabled && (scoped ? board.isLoading : legacy.isLoading),
    isError: scoped ? board.isError : legacy.isError,
    refetch: scoped ? board.refetch : legacy.refetch,
    hasNextPage: scoped && board.hasNextPage === true,
    isFetchingNextPage: board.isFetchingNextPage,
    isFetchNextPageError: scoped && board.isFetchNextPageError,
    fetchNextPage: board.fetchNextPage,
  };
}

/**
 * Hub facets — GET /auctions/facets in live mode: scope counts over the
 * whole inventory (not the loaded page), the selectable categories with
 * counts, and the price spectrum. The active `categories`/`query`/price
 * bounds are forwarded so the counts stay honest under filtering (the
 * route ignores a dimension's own constraint, so a facet never collapses
 * under its own selection). Fixture mode derives the same shape from the
 * session runtime — the counts are the real fixture board's, not
 * invented numbers.
 */
export function useAuctionFacets(
  options: {
    categories?: string;
    query?: string;
    priceMin?: number;
    priceMax?: number;
  } = {},
) {
  const now = useNowTick(60_000);
  const categories = options.categories?.trim() || undefined;
  const searchQuery = options.query?.trim() || undefined;
  const priceMin = options.priceMin;
  const priceMax = options.priceMax;
  const query = useQuery({
    queryKey: [
      'auctions',
      'facets',
      DATA_MODE === 'live'
        ? `${categories ?? ''}|${searchQuery ?? ''}|${priceMin ?? ''}|${priceMax ?? ''}`
        : 'fixture',
    ],
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        return auctionsService.fetchAuctionFacets(
          { categories, query: searchQuery, priceMin, priceMax },
          signal,
        );
      }
      await tick();
      return null;
    },
  });
  const fixture = useMemo<auctionsService.AuctionFacets>(() => {
    const items = allAuctions();
    // Mirror the route's faceted-search grammar: a dimension ignores its
    // own constraint while every other active one still applies — the
    // category facet sees query+price, the scope counts see everything,
    // the price spectrum sees query+categories.
    const matches = (withCategory: boolean, withPrice: boolean) =>
      fixtureBoardPredicate(
        {
          categories: withCategory ? categories : undefined,
          query: searchQuery,
          priceMin: withPrice ? priceMin : undefined,
          priceMax: withPrice ? priceMax : undefined,
        },
        now,
      );
    const statusCounts = { live: 0, upcoming: 0, results: 0, watching: 0 };
    const categoryCounts = new Map<string, number>();
    let spectrumMin = Infinity;
    let spectrumMax = 0;
    for (const item of items.filter(matches(true, true))) {
      const lifecycle = toViewModel(item, now).lifecycle;
      if (lifecycle === 'ended') statusCounts.results += 1;
      else statusCounts[lifecycle] += 1;
    }
    for (const item of items.filter(matches(false, true))) {
      const category = listingById(item.listingId)?.category;
      if (category) {
        categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
      }
    }
    const pricePool = items.filter(matches(true, false));
    for (const item of pricePool) {
      spectrumMin = Math.min(spectrumMin, item.currentBid);
      spectrumMax = Math.max(spectrumMax, item.currentBid);
    }
    return {
      categories: [...categoryCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([id, count]) => ({ id, label: id, count })),
      price: { min: pricePool.length ? spectrumMin : 0, max: spectrumMax },
      statusCounts,
    };
  }, [now, categories, searchQuery, priceMin, priceMax]);
  if (DATA_MODE === 'live') {
    return { facets: query.data ?? null, isLoading: query.isLoading };
  }
  return { facets: fixture, isLoading: false };
}

/**
 * The server's hub feed — attention pick (deduped across every rail),
 * per-viewer activity counts and the authored programmes. Fixture mode
 * derives the same envelope off the session board so the discovery tail
 * (worlds rail, results ledger) renders identically in both modes; the
 * personal rails stay empty — the local boards own those reads.
 */
export function useAuctionHome() {
  const { data, dataUpdatedAt, isLoading, isError } = useQuery({
    queryKey: ['auctions', 'home'],
    enabled: DATA_MODE === 'live',
    staleTime: 30_000,
    queryFn: async ({ signal }) => auctionsService.fetchAuctionHome(signal),
  });
  // The feed stamps serverNow onto every item — skew resolves off any of
  // them so the attention item's countdown runs on the corrected clock.
  const skew = serverSkewMs(
    data
      ? [
          ...(data.attention?.item ? [data.attention.item] : []),
          ...data.closingSoon,
          ...data.live,
        ]
      : null,
    dataUpdatedAt,
  );
  const fixtureHome = useMemo<auctionsService.AuctionHomeFeed | null>(() => {
    if (DATA_MODE === 'live') return null;
    const nowMs = Date.now();
    const items = allAuctions();
    const lifecycleOf = (item: AuctionMarketItem) =>
      toViewModel(item, nowMs).lifecycle;
    // Worlds rail — the server's grammar: live+upcoming grouped by
    // listing category, representative cover first-found, count real.
    const worlds = new Map<string, auctionsService.AuctionCategoryWorld>();
    for (const item of items) {
      const lifecycle = lifecycleOf(item);
      if (lifecycle !== 'live' && lifecycle !== 'upcoming') continue;
      const cat = listingById(item.listingId)?.category;
      if (!cat) continue;
      const w =
        worlds.get(cat) ?? {
          categoryKey: cat,
          displayName: cat.charAt(0).toUpperCase() + cat.slice(1),
          representativeImageUrl: null,
          // The web's derived worlds carry no media projection — null is
          // the honest absence (the tile renders the plain image).
          representativeCoverMedia: null,
          availableCount: 0,
        };
      if (!w.representativeImageUrl && item.image) {
        w.representativeImageUrl = item.image;
      }
      w.availableCount = (w.availableCount ?? 0) + 1;
      worlds.set(cat, w);
    }
    // Results ledger — the most recently closed runs, hammer-time desc.
    const recentlyClosed = items
      .filter((i) => lifecycleOf(i) === 'ended')
      .sort((a, b) => Date.parse(b.endsAt) - Date.parse(a.endsAt))
      .slice(0, 6);
    return {
      serverNow: null,
      attention: { item: null, reason: null },
      activity: {
        activeCount: 0,
        needsAttentionCount: 0,
        leadingCount: 0,
        outbidCount: 0,
        watchingCount: 0,
        unresolvedWonCount: 0,
      },
      closingSoon: [],
      live: [],
      upcoming: [],
      categoryWorlds: [...worlds.values()],
      recentlyClosed,
      sellerSummary: null,
      sellerAuctions: [],
      watchlist: [],
    };
  }, []);
  return { home: data ?? fixtureHome, skew, isLoading, isError };
}

/**
 * /search auction rail — a non-blocking read of the auctions matching
 * the search term. Live mode reads `status=live` + `endingSoon`: the
 * wire has no combined live+upcoming scope, and 'all' front-loads ended
 * runs under that ordering, so live is the only honest biddable rail.
 * Fixture mode title/brand-matches the session board and keeps
 * live+upcoming rows. A failed or empty read resolves to an empty list —
 * the rail renders nothing for either, never a broken block.
 */
export function useAuctionSearchRail(query: string) {
  const now = useNowTick(1000);
  const q = query.trim();
  const { data, dataUpdatedAt, isLoading, isError } = useQuery({
    queryKey: ['auctions', 'search-rail', q],
    enabled: q.length > 0,
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        const page = await auctionsService.fetchAuctionBoard(
          { status: 'live', sort: 'endingSoon', query: q, limit: 12 },
          signal,
        );
        mergeEchoedWatches(page.items);
        return page.items;
      }
      await tick();
      const matches = fixtureBoardPredicate({ query: q }, Date.now());
      return allAuctions().filter(matches);
    },
  });
  const skew = serverSkewMs(data, dataUpdatedAt);
  const auctions = useMemo(
    () =>
      sortAuctions(
        (data ?? [])
          .map((item) => toViewModel(item, now + skew))
          .filter((vm) => vm.lifecycle !== 'ended'),
      ),
    [data, now, skew],
  );
  return { auctions, isLoading: q.length > 0 && isLoading, isError };
}

export function useAuction(
  id: string,
  options?: { initialData?: AuctionMarketItem; enabled?: boolean },
) {
  const qc = useQueryClient();
  const now = useNowTick(1000);
  const { data, dataUpdatedAt, isLoading, isError, refetch } = useQuery({
    queryKey: ['auction', id],
    enabled: options?.enabled ?? true,
    // Server-shell seed — stamped "now", never epoch 0: the countdown
    // skew math reads serverNow against dataUpdatedAt, so a 0 stamp
    // would misread the clock until the poll's first tick. The default
    // freshness window skips the redundant mount refetch; the lifecycle
    // poll (refetchInterval) stays the revalidation channel.
    initialData: options?.initialData,
    initialDataUpdatedAt: options?.initialData ? Date.now() : undefined,
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        const bundle = await auctionsService.fetchAuctionDetailBundle(id, signal);
        if (!bundle) return null;
        mergeEchoedWatches([bundle.auction]);
        // The detail serve's own ledger (top 20) seeds the bids cache so
        // the first paint renders instantly; the dedicated /bids query
        // then replaces it with the full ≤200-row history.
        if (bundle.bids) {
          detailBidLedger.set(id, bundle.bids);
          // Written in the shape the ledger read owns, and as a seed: it paints the first frame and
          // carries no answer about the rows behind it.
          qc.setQueryData(['auction-bids', id], bidLedgerCache(bundle.bids));
        }
        return bundle.auction;
      }
      await tick();
      const found = allAuctions().find((a) => a.id === id) ?? null;
      // The detail read is the only surface that serves the viewer's
      // own pending pre-bid — the fixture overlay mirrors that scope.
      // Copy before stamping: unmodified seeds return the shared object.
      return found ? { ...found, viewerPreBid: fixtureViewerPreBid(id) } : null;
    },
    // Live-grammar poll (native parity): 10s while the hammer is up —
    // rival bids and outbid state land without a reload — 45s while
    // upcoming, nothing after the close.
    refetchInterval: (query) => auctionPollInterval(query.state.data),
  });
  const skew = serverSkewMs(data, dataUpdatedAt);
  const auction = useMemo(
    () => (data ? toViewModel(data, now + skew) : null),
    [data, now, skew],
  );
  return { auction, isLoading, isError, refetch };
}

/** One page of the ledger as this hook holds it: rows, plus what the route said
 *  about the rows behind them. */
interface BidLedgerPage {
  rows: AuctionBid[];
  nextCursor: string | null;
  /** `null` means no answer was given. The detail serve's top-20 window is
   *  painted as a first frame and is not a reading of the ledger, so it may
   *  not claim the ledger ends any more than it may claim it continues. */
  hasMore: boolean | null;
}

/** The cache shape this infinite read owns. A seed written here carries
 *  `hasMore: null` so it can paint rows without making a claim about them. */
function bidLedgerCache(rows: AuctionBid[]): InfiniteData<BidLedgerPage, string | null> {
  return {
    pages: [{ rows, nextCursor: null, hasMore: null }],
    pageParams: [null],
  };
}

/**
 * A lot's bid ledger, walked a page at a time.
 *
 * The coverage answer belongs here, not in the table that renders the rows:
 * only the reading knows the limit it asked for and what came back against it.
 * The surface is handed the resolved claim.
 */
export function useAuctionBids(auctionId: string) {
  const qc = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: ['auction-bids', auctionId],
    queryFn: async ({ pageParam, signal }): Promise<BidLedgerPage> => {
      if (DATA_MODE === 'live') {
        // One page at the server's bound. detail's bidActivity is a top-20
        // window and stays in the cache only as the instant-paint seed (the
        // query key already holds it). The bound is named by the shared domain
        // module because the coverage claim below is a claim about it; the
        // cursor is what turns the bound into a page instead of a ceiling.
        const page = await auctionsService.fetchAuctionBids(
          auctionId,
          { limit: AUCTION_BID_LEDGER_ROW_BOUND, cursor: pageParam },
          signal,
        );
        return { rows: page.rows, nextCursor: page.nextCursor, hasMore: page.hasMore };
      }
      // The fixture runtime holds the whole book, so it hands back one page
      // that says plainly there is nothing behind it — the same shape the
      // route uses, with nothing invented.
      await tick();
      return {
        rows: allBids().filter((bid) => bid.auctionId === auctionId),
        nextCursor: null,
        hasMore: false,
      };
    },
    initialPageParam: null as string | null,
    // Only follow a page when the route both says older rows exist and gives
    // the pair that reaches them.
    getNextPageParam: (page): string | null | undefined =>
      page.hasMore && typeof page.nextCursor === 'string' ? page.nextCursor : undefined,
    // Same lifecycle grammar as the detail poll, keyed off the resolved
    // auction so the ledger keeps pace while live and rests once ended.
    refetchInterval: () =>
      auctionPollInterval(
        qc.getQueryData<AuctionMarketItem | null>(['auction', auctionId]),
      ),
  });

  const pages = query.data?.pages ?? [];
  const bids = useMemo(() => pages.flatMap((page) => page.rows), [pages]);
  const lastPage = pages.length > 0 ? pages[pages.length - 1] : null;

  // What this reading may claim is answered here, from the pages that actually
  // arrived. A seed (hasMore === null) is given no `requested` either: it
  // asked for nothing, so a table painted from it may not read as complete.
  const coverage: BidLedgerCoverage = !lastPage
    ? { state: 'unknown', shown: bids.length }
    : lastPage.hasMore === null
      ? resolveBidLedgerCoverage({ returned: bids.length })
      : resolveBidLedgerCoverage({
          requested: AUCTION_BID_LEDGER_ROW_BOUND,
          returned: bids.length,
          // The route's own answer, where it gave one: it read a row past the
          // page it returned.
          hasMore: lastPage.hasMore,
        });

  const canLoadOlder = query.hasNextPage === true;
  return {
    data: bids,
    coverage,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
    canLoadOlder,
    isLoadingOlder: query.isFetchingNextPage,
    // A continuation that did not arrive is not a failed read of the ledger —
    // the rows already on screen are a real reading and stay claimed as one.
    olderFailed: query.isFetchNextPageError,
    reachedEnd: pages.length > 1 && query.hasNextPage === false,
    loadOlder: () => {
      if (!canLoadOlder || query.isFetchingNextPage) return;
      void query.fetchNextPage();
    },
  };
}

export interface MyBidsBoard {
  outbid: MyBidRow[];
  winning: MyBidRow[];
  /** Wire 'active' — a live bid whose lead the serve couldn't resolve.
   *  Kept distinct from 'winning' so the row never claims a lead it
   *  can't prove. */
  active: MyBidRow[];
  won: MyBidRow[];
  lost: MyBidRow[];
}

export function useMyBids(viewerId: string) {
  // The rows' countdowns tick per second — the status derivation ticks
  // with them or a 'winning' label can sit lit past the hammer.
  const now = useNowTick(1000);
  const {
    data: auctions,
    dataUpdatedAt: auctionsUpdatedAt,
    isLoading: auctionsLoading,
    isError: auctionsError,
    refetch: refetchAuctions,
  } = useQuery({
    queryKey: ['auctions'],
    // Fixture mode needs the session board to derive my-bids rows. Live
    // rows resolve entirely from the my-bids payload — the unscoped board
    // fetch only ever fed skew and the watch-merge here, so it stays off.
    enabled: DATA_MODE !== 'live',
    queryFn: async () => {
      await tick();
      return allAuctions();
    },
    refetchInterval: (query) => boardPollInterval(query.state.data, 10_000),
  });
  const {
    data: bidsPages,
    isLoading: bidsLoading,
    isError: bidsError,
    refetch: refetchBids,
    hasNextPage: hasMoreBids,
    fetchNextPage: fetchMoreBids,
    isFetchingNextPage: fetchingMoreBids,
  } = useInfiniteQuery<
    auctionsService.MyAuctionBidsPage,
    Error,
    InfiniteData<auctionsService.MyAuctionBidsPage>,
    readonly unknown[],
    string | undefined
  >({
    queryKey: ['auction-bids-all', viewerId],
    // Guests have no ledger — never hit the authed endpoint for them.
    enabled: viewerId !== '' || DATA_MODE !== 'live',
    initialPageParam: undefined,
    // The wire paginates bid history by keyset cursor — a win older than
    // the first page must stay reachable (the flat 30-row default used
    // to render a truthful-looking "No wins yet").
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    queryFn: async ({
      signal,
      pageParam,
    }): Promise<auctionsService.MyAuctionBidsPage> => {
      if (DATA_MODE === 'live') {
        return auctionsService.fetchMyAuctionBids('all', {
          cursor: pageParam as string | undefined,
          signal,
        });
      }
      await tick();
      return {
        items: allBids() as unknown as auctionsService.MyAuctionBidApi[],
        nextCursor: null,
      };
    },
    // Live rows poll on the wire lifecycle's own cadence — a live bid
    // re-reads at 10s so outbid/leading states can't freeze at mount.
    // Fixture bids are session-local writes that patch the cache on
    // commit; nothing external mutates them, so they never poll.
    refetchInterval: (query) => {
      if (DATA_MODE !== 'live') return false;
      const rows = (
        query.state.data as
          | InfiniteData<auctionsService.MyAuctionBidsPage>
          | undefined
      )?.pages.flatMap((p) => p.items);
      if (rows === undefined || rows === null) return 10_000;
      let tightest: number | false = false;
      for (const row of rows) {
        // Post-end rows must key the sweep cadence off the RAW status —
        // the canonical lifecycle flattens 'awaiting_payment' and
        // 'payment_expired' to 'ended', which is not a POST_END key.
        const per =
          row.auction.lifecycle === 'live'
            ? 10_000
            : POST_END_POLL_MS.get(row.auction.status ?? '') ?? false;
        if (per === 10_000) return 10_000;
        if (per !== false && (tightest === false || per < tightest)) tightest = per;
      }
      return tightest;
    },
  });
  const bids = useMemo(
    () => bidsPages?.pages.flatMap((p) => p.items),
    [bidsPages],
  );

  // /users/me/auction-bids stamps no serverNow the service surfaces, so
  // with the board read gone skew resolves to 0 in live mode — the 30s-
  // granular row labels tolerate the device clock. (Native made the same
  // call on its my-bids screen; it used a limit=1 probe — web prefers no
  // probe at all.)
  const skew = serverSkewMs(auctions, auctionsUpdatedAt);
  const board = useMemo<MyBidsBoard>(() => {
    const correctedNow = now + skew;
    // The wire returns one row per BID — collapse to one row per auction
    // keeping the viewer's highest bid (its own bidState decides the
    // label, so the kept row is the honest one). A viewer who bid twice
    // on a lot otherwise renders duplicate keys with contradictory
    // states.
    const myBidApis = DATA_MODE === 'live'
      ? (() => {
          const perAuction = new Map<string, auctionsService.MyAuctionBidApi>();
          for (const b of (bids ?? []) as auctionsService.MyAuctionBidApi[]) {
            const existing = perAuction.get(b.auction.id);
            if (
              !existing ||
              b.amountGbp > existing.amountGbp ||
              (b.amountGbp === existing.amountGbp && b.createdAt > existing.createdAt)
            ) {
              perAuction.set(b.auction.id, b);
            }
          }
          return [...perAuction.values()];
        })()
      : [];
    const rows: MyBidRow[] =
      DATA_MODE === 'live'
        ? myBidApis.map((b) => {
            // The wire distinguishes 'leading' from 'active' (bid placed,
            // lead unresolved). Mapping 'active' into the winning bucket
            // would claim a lead the serve never reported — keep it
            // honest.
            const status: MyBidRow['status'] =
              b.bidState === 'won'
                ? 'won'
                : b.bidState === 'lost'
                  ? 'lost'
                  : b.bidState === 'outbid'
                    ? 'outbid'
                    : b.bidState === 'leading'
                      ? 'winning'
                      : 'active';
            const item: AuctionMarketItem = {
              id: b.auction.id,
              // The wire carries the real listing id — pre-column rows
              // fall back to '' rather than aliasing the auction id into
              // a listing slot (the old seam sent listing lookups at the
              // wrong entity).
              listingId: b.auction.listingId ?? '',
              sellerId: b.auction.sellerId,
              title: b.auction.title,
              image: b.auction.imageUrl ?? '',
              // The lot's own opening instant. The my-bids card used to omit
              // it, and this seam substituted the bid's `createdAt` — a
              // fabricated start that made every unopened lot read the static
              // "Opening soon" and measured its progress bar from when the
              // viewer bid rather than when the lot opened.
              startsAt: b.auction.startsAt,
              endsAt: b.auction.endsAt,
              startingBid: b.amountGbp,
              currentBid: b.auction.currentBidGbp,
              bidCount: b.auction.bidCount,
              // Raw status wins over the canonical lifecycle when the wire
              // carries it — 'awaiting_payment'/'payment_expired' aren't
              // expressible from timestamps alone.
              serverLifecycle: b.auction.status ?? b.auction.lifecycle,
              paidAt: b.auction.paidAt ?? null,
              terminalReason: (b.auction.terminalReason ??
                null) as AuctionMarketItem['terminalReason'],
            };
            return { auction: toViewModel(item, correctedNow), myBid: b.amountGbp, status, placedAt: b.createdAt };
          })
        : myBidRows(
            (auctions ?? []).map((item) => toViewModel(item, correctedNow)),
            (bids ?? []) as unknown as AuctionBid[],
            viewerId,
          );
    const pick = (status: MyBidRow['status']) =>
      rows
        .filter((row) => row.status === status)
        .sort((a, b) => Date.parse(b.placedAt) - Date.parse(a.placedAt));
    return {
      outbid: pick('outbid'),
      winning: pick('winning'),
      active: pick('active'),
      won: pick('won'),
      lost: pick('lost'),
    };
  }, [auctions, bids, now, skew, viewerId]);

  return {
    board,
    // A disabled leg reports not-loading — in live mode only the bids
    // query runs, in fixture mode both legs resolve the rows.
    isLoading: auctionsLoading || bidsLoading,
    // The board reads both queries — either leg failing means the ledger
    // is incomplete, so surface it as one retryable error, never as empty.
    isError: auctionsError || bidsError,
    hasMoreBids: hasMoreBids ?? false,
    fetchingMoreBids,
    fetchMoreBids: () => {
      if (hasMoreBids) void fetchMoreBids();
    },
    refetch: () => {
      // The auctions query is disabled in live mode — a manual refetch
      // there would fire the unscoped board fetch this hook dropped.
      if (DATA_MODE !== 'live') void refetchAuctions();
      void refetchBids();
    },
  };
}

/**
 * Seller's own board — the same 'auctions' cache as the hub, narrowed to
 * auctions the viewer is selling. Session-created auctions land here too:
 * creation stamps the session identity as seller-of-record.
 */
export function useSellerAuctionBoard() {
  const now = useNowTick(1000);
  const { user } = useSession();
  // The board is the caller's own — the session identity decides. Guests
  // resolve to '' so they never borrow the fixture 'me' board.
  const effectiveSellerId = user?.id ?? '';
  const { data, dataUpdatedAt, isLoading, isError, refetch } = useQuery({
    // Live asks the backend for the seller's own page (seller=me) under
    // its own key — sharing ['auctions'] would let the filtered serve
    // overwrite the public board's cache. Fixture keeps the shared key
    // so session writes (created auctions, bid overlays) land here too.
    queryKey:
      DATA_MODE === 'live' ? ['auctions', 'seller', effectiveSellerId] : ['auctions'],
    // seller=me is authed-only — guests have no inventory to fetch.
    enabled: DATA_MODE !== 'live' || effectiveSellerId !== '',
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        const page = await auctionsService.fetchAuctionBoard({ seller: 'me' }, signal);
        mergeEchoedWatches(page.items);
        return page.items;
      }
      await tick();
      return allAuctions();
    },
    // Same lifecycle grammar — the seller's own rows move with rival
    // bids and post-end sweeps too.
    refetchInterval: (query) => boardPollInterval(query.state.data, 10_000),
  });
  const skew = serverSkewMs(data, dataUpdatedAt);
  const auctions = useMemo(
    () =>
      (data ?? [])
        .filter((item) => item.sellerId === effectiveSellerId)
        .map((item) => toViewModel(item, now + skew)),
    [data, now, skew, effectiveSellerId],
  );
  return { auctions, isLoading, isError, refetch };
}

/**
 * Watching board — the viewer's watchlist as a server-side scope. Live
 * asks the backend (watchedOnly) so the tab isn't bounded by board page
 * 1; fixture keeps the local-store intersection. Locally-toggled ids the
 * server hasn't echoed yet resolve from the detail/board caches so an
 * optimistic watch surfaces immediately.
 */
export function useWatchedAuctionBoard(
  watched: ReadonlySet<string>,
  options: { enabled?: boolean } = {},
) {
  const { isGuest } = useSession();
  const qc = useQueryClient();
  const now = useNowTick(1000);
  const live = DATA_MODE === 'live';
  // watchedOnly is authed-only — guests never hit the endpoint.
  const enabled = (options.enabled ?? true) && (!live || !isGuest);

  // Fixture leg — the session board is the whole source; the local
  // watchlist intersects it client-side below (the same shared
  // ['auctions'] key the other fixture surfaces overlay).
  const fixture = useQuery({
    queryKey: ['auctions'],
    enabled: enabled && !live,
    queryFn: async () => {
      await tick();
      return allAuctions();
    },
    refetchInterval: (query) => boardPollInterval(query.state.data, 10_000),
  });

  // Live leg — the server-side watchedOnly scope walks the route's
  // keyset cursor exactly like the hub board: a watchlist longer than
  // one page loads on demand instead of silently truncating at 60.
  const server = useInfiniteQuery({
    queryKey: ['auctions', 'watched'],
    enabled: enabled && live,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const page = await auctionsService.fetchAuctionBoard(
        { watchedOnly: true, cursor: pageParam, limit: BOARD_PAGE_SIZE },
        signal,
      );
      mergeEchoedWatches(page.items);
      return page;
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: (d) => d.pages.flatMap((p) => p.items),
    refetchInterval: (query) =>
      boardPollInterval(
        query.state.data?.pages.flatMap((p) => p.items),
        10_000,
      ),
  });

  const data = live ? server.data : fixture.data;
  const dataUpdatedAt = live ? server.dataUpdatedAt : fixture.dataUpdatedAt;
  const skew = serverSkewMs(data, dataUpdatedAt);
  const auctions = useMemo(() => {
    const items = new Map<string, AuctionMarketItem>();
    for (const item of data ?? []) items.set(item.id, item);
    // Optimistic overlay — a watch toggled this session lands in the
    // local store before the next server read; pull the row from
    // whichever cache the toggle happened on: the detail read, the
    // legacy board, or a scoped hub board page.
    for (const id of watched) {
      if (items.has(id)) continue;
      const cached =
        qc.getQueryData<AuctionMarketItem | null>(['auction', id]) ??
        qc.getQueryData<AuctionMarketItem[]>(['auctions'])?.find((a) => a.id === id);
      if (cached) {
        items.set(id, cached);
        continue;
      }
      for (const [, pages] of qc.getQueriesData<InfiniteData<BoardPage>>({
        queryKey: ['auctions', 'board'],
      })) {
        const hit = pages?.pages.flatMap((p) => p.items).find((a) => a.id === id);
        if (hit) {
          items.set(id, hit);
          break;
        }
      }
    }
    return sortAuctions(
      [...items.values()]
        .filter((item) => watched.has(item.id))
        .map((item) => toViewModel(item, now + skew)),
    );
  }, [data, watched, now, skew, qc]);
  return {
    auctions,
    isLoading: enabled && (live ? server.isLoading : fixture.isLoading),
    isError: live ? server.isError : fixture.isError,
    refetch: live ? server.refetch : fixture.refetch,
    hasNextPage: live && server.hasNextPage === true,
    isFetchingNextPage: server.isFetchingNextPage,
    isFetchNextPageError: live && server.isFetchNextPageError,
    fetchNextPage: server.fetchNextPage,
  };
}

// ============================================================================
// Place bid — optimistic commit with rollback, anti-sniping extension
// ============================================================================

interface BidSnapshot {
  bidState?: { currentBid: number; bidCount: number };
  bidsLength?: number;
  extendedEnd?: number;
  extCount?: number;
}

/** What a bid placement carries: the visible bid, the idempotency key for
 *  this user-initiated attempt (one key per confirm — retries of the same
 *  attempt reuse it so the backend dedupe replays rather than
 *  double-commits), and the optional proxy ceiling. In live mode `maxBid`
 *  rides the wire as `maxBidGbp` — the route validates it ≥ amountGbp and
 *  runs the second-price resolver server-side; in fixture mode it records
 *  the same honest "Automatic bidding" preference locally. */
export interface PlaceBidInput {
  amount: number;
  maxBid?: number;
  idempotencyKey?: string;
}

/** Post-bid-write cache refresh — live re-reads every surface the write
 *  can move; fixture writes the session runtime back into the query
 *  caches directly (the runtime IS the fixture server). Exported for the
 *  other session-runtime writes (fixture buy-now stamps terminal state
 *  through the same propagation). */
export function refreshAuctionCaches(
  qc: ReturnType<typeof useQueryClient>,
  auctionId: string,
) {
  if (DATA_MODE === 'live') {
    qc.invalidateQueries({ queryKey: ['auctions'] });
    qc.invalidateQueries({ queryKey: ['auction', auctionId] });
    qc.invalidateQueries({ queryKey: ['auction-bids', auctionId] });
    qc.invalidateQueries({ queryKey: ['auction-bids-all'] });
    return;
  }
  qc.setQueryData<AuctionMarketItem[]>(['auctions'], allAuctions());
  qc.setQueryData<AuctionMarketItem | null>(['auction', auctionId], () => {
    const found = allAuctions().find((a) => a.id === auctionId) ?? null;
    // Same viewer-scope stamp the fixture queryFn applies — a runtime
    // rewrite must not drop the device's own pending pre-bid row.
    return found
      ? { ...found, viewerPreBid: fixtureViewerPreBid(auctionId) }
      : null;
  });
  qc.setQueryData(['auction-bids', auctionId], () =>
    bidLedgerCache(allBids().filter((bid) => bid.auctionId === auctionId)),
  );
  // The scoped board keys cache {pages:[{items,nextCursor}]} off the
  // same runtime — every loaded page recomputes under its own key's
  // filter+sort (cursors replay page-to-page) so a detail-room write
  // lands on the hub board without a remount.
  for (const [key, data] of qc.getQueriesData<InfiniteData<BoardPage>>({
    queryKey: ['auctions', 'board'],
  })) {
    if (!data) continue;
    const status = typeof key[2] === 'string' ? key[2] : '';
    const scope: AuctionLifecycle | undefined =
      status === 'live'
        ? 'live'
        : status === 'scheduled'
          ? 'upcoming'
          : status === 'ended'
            ? 'ended'
            : undefined;
    const boardFilter = {
      scope,
      sort: typeof key[3] === 'string' && key[3] !== '' ? key[3] : undefined,
      categories: typeof key[4] === 'string' && key[4] !== '' ? key[4] : undefined,
      query: typeof key[5] === 'string' && key[5] !== '' ? key[5] : undefined,
      priceMin: typeof key[6] === 'number' ? key[6] : undefined,
      priceMax: typeof key[7] === 'number' ? key[7] : undefined,
    };
    let cursor: string | undefined;
    const pages = data.pages.map(() => {
      const page = fixtureBoardPage(boardFilter, cursor);
      cursor = page.nextCursor ?? undefined;
      return page;
    });
    qc.setQueryData(key, { ...data, pages });
  }
  // The /search rail caches a filtered slice of the same runtime —
  // re-derive it off the key's own query term.
  for (const [key, data] of qc.getQueriesData<AuctionMarketItem[]>({
    queryKey: ['auctions', 'search-rail'],
  })) {
    if (!data) continue;
    const q = typeof key[2] === 'string' ? key[2] : '';
    qc.setQueryData(
      key,
      allAuctions().filter(fixtureBoardPredicate({ query: q }, Date.now())),
    );
  }
  qc.invalidateQueries({ queryKey: ['auction-bids-all'] });
}

export function usePlaceBid(auctionId: string) {
  const qc = useQueryClient();
  const { user } = useSession();

  const refresh = () => refreshAuctionCaches(qc, auctionId);

  return useMutation({
    mutationFn: async (input: PlaceBidInput) => {
      if (DATA_MODE === 'live') {
        await auctionsService.placeAuctionBid(auctionId, {
          amountGbp: input.amount,
          ...(input.maxBid != null ? { maxBidGbp: input.maxBid } : {}),
          // The caller supplies one key per attempt; fall back to a fresh
          // one so a bare call can never go out unsigned.
          idempotencyKey: input.idempotencyKey ?? auctionsService.newBidAttemptKey(),
        });
        return input;
      }
      await tick(350);
      return input;
    },
    onMutate: (input: PlaceBidInput): BidSnapshot => {
      const { amount, maxBid } = input;
      if (DATA_MODE === 'live') {
        // Live mode re-reads on settle — no client-side bid store to mirror.
        return {};
      }
      const auction = allAuctions().find((item) => item.id === auctionId);
      if (!auction) throw new Error('This auction is no longer available');
      // Real identity only — a guest must never land a bid under the
      // fixture 'me' identity, and the seller can't bid on their own lot.
      if (user == null) throw new Error('Sign in to place a bid');
      if (auction.sellerId === user.id) {
        throw new Error("You can't bid on your own auction");
      }
      // The same rejections a server would return — the fixture runtime
      // exercises the real failure path rather than only the happy one.
      // A terminal stamp wins over any open extension — a bought-out
      // lot can't keep taking bids on borrowed time.
      const effectiveEndMs =
        runtimeTerminal.get(auctionId)?.endsAtMs ??
        runtimeEnds.get(auctionId) ??
        Date.parse(auction.endsAt);
      if (Date.parse(auction.startsAt) > Date.now()) {
        throw new Error('Bidding opens when the auction goes live');
      }
      if (effectiveEndMs <= Date.now()) {
        throw new Error('This auction has ended');
      }
      const floor = minNextBid({ ...auction, currentBid: auction.currentBid });
      if (amount < floor) {
        // The +5% rationale only applies to the locally-derived floor —
        // a server-declared minimumNextBid is quoted without a guessed rule.
        throw new Error(
          auction.minimumNextBid != null
            ? `Bid must be at least ${formatPrice(floor)}`
            : `Bid must be at least ${formatPrice(floor)} — the current bid plus ${Math.round(BID_INCREMENT_RATE * 100)}%`,
        );
      }
      if (maxBid != null && maxBid < amount) {
        throw new Error("Your maximum bid can't sit below the bid you're placing");
      }
      const bidder = user;
      const snapshot: BidSnapshot = {
        bidState: runtimeBidState.get(auctionId),
        bidsLength: runtimeBids.length,
        extendedEnd: runtimeEnds.get(auctionId),
        extCount: runtimeExtCount.get(auctionId),
      };
      // Optimistic commit — the bid is visible before the round-trip lands.
      runtimeBidState.set(auctionId, {
        currentBid: amount,
        bidCount: auction.bidCount + 1,
      });
      runtimeBids.push({
        id: `rb-${Date.now().toString(36)}`,
        auctionId,
        bidderId: bidder.id,
        bidderName: bidder.username,
        bidderAvatar: bidder.avatar,
        amount,
        createdAt: new Date().toISOString(),
      });
      // Anti-sniping — a bid inside the final two minutes pushes the end
      // out, up to the server's 10-extension cap (index.ts:37421).
      const extUsed = runtimeExtCount.get(auctionId) ?? 0;
      if (
        effectiveEndMs - Date.now() < ANTI_SNIPING_WINDOW_MS &&
        extUsed < FIXTURE_MAX_EXTENSIONS
      ) {
        runtimeEnds.set(auctionId, effectiveEndMs + ANTI_SNIPING_EXTENSION_MS);
        runtimeExtCount.set(auctionId, extUsed + 1);
      }
      refresh();
      return snapshot;
    },
    onError: (_error, _input, snapshot) => {
      if (snapshot?.bidState) runtimeBidState.set(auctionId, snapshot.bidState);
      else runtimeBidState.delete(auctionId);
      if (snapshot?.bidsLength != null && snapshot.bidsLength !== runtimeBids.length) {
        runtimeBids.splice(snapshot.bidsLength);
      }
      if (snapshot) {
        if (snapshot.extendedEnd != null) runtimeEnds.set(auctionId, snapshot.extendedEnd);
        else runtimeEnds.delete(auctionId);
        if (snapshot.extCount != null) runtimeExtCount.set(auctionId, snapshot.extCount);
        else runtimeExtCount.delete(auctionId);
      }
      refresh();
    },
    onSuccess: (input) => {
      // Record the viewer's proxy ceiling only once the placement
      // succeeded — a rejected bid leaves no "automatic bidding" state.
      // In live mode this stays the same-session record until the detail
      // read echoes viewerMaxBidGbp; in fixture mode it IS the state.
      if (input.maxBid != null && user) {
        runtimeProxyMax.set(auctionId, { bidderId: user.id, maxBid: input.maxBid });
      }
      refresh();
    },
  });
}

export interface PlacePreBidInput {
  amount: number;
  /** Optional proxy ceiling — armed when the pre-bid folds at go-live. */
  maxBid?: number;
  idempotencyKey?: string;
}

/**
 * Place or raise a pre-bid — POST /auctions/:auctionId/prebids. A
 * pre-bid is a real commitment on a scheduled lot: it sits in
 * auction_prebids until go-live, then folds into the ledger in
 * commitment order through the same proxy resolver. One pending row
 * per bidder — a repeat write raises it in place (the original
 * created_at keeps the tie-break).
 *
 * Fixture mode records the commitment in the session runtime and folds
 * it into the local ledger when the lot opens — local simulation only,
 * never a server-confirmed claim.
 */
export function usePlacePreBid(auctionId: string) {
  const qc = useQueryClient();
  const { user } = useSession();
  return useMutation({
    mutationFn: async (input: PlacePreBidInput) => {
      if (DATA_MODE === 'live') {
        return auctionsService.placeAuctionPreBid(auctionId, {
          amountGbp: input.amount,
          ...(input.maxBid != null ? { maxBidGbp: input.maxBid } : {}),
          idempotencyKey:
            input.idempotencyKey ?? auctionsService.newPreBidAttemptKey(),
        });
      }
      await tick(350);
      const auction = allAuctions().find((item) => item.id === auctionId);
      if (!auction) throw new Error('This auction is no longer available');
      if (user == null) throw new Error('Sign in to place a pre-bid');
      if (auction.sellerId === user.id) {
        throw new Error("You can't pre-bid on your own auction");
      }
      if (toViewModel(auction, Date.now()).lifecycle !== 'upcoming') {
        throw new Error('Pre-bids can only be placed while the auction is scheduled');
      }
      // Fixture floor — the seeded board's own first-bid rule (the
      // opening price); the live floor is starting + min_increment and
      // the route's 400 carries it when a serve projects the field.
      if (input.amount < auction.startingBid) {
        const err = new auctionsService.BidError(
          `Pre-bid must be at least ${formatPrice(auction.startingBid)}`,
        );
        err.code = 'PREBID_BELOW_MINIMUM';
        err.minimumNextBidGbp = auction.startingBid;
        throw err;
      }
      if (input.maxBid != null && input.maxBid < input.amount) {
        throw new Error("Your maximum can't sit below the pre-bid you're placing");
      }
      let perAuction = runtimePreBids.get(auctionId);
      if (!perAuction) {
        perAuction = new Map();
        runtimePreBids.set(auctionId, perAuction);
      }
      const existing = perAuction.get(user.id);
      perAuction.set(user.id, {
        amount: input.amount,
        maxBid: input.maxBid ?? null,
        // A raise keeps the original commitment instant — the earliest
        // row wins equal ceilings at the fold, matching the wire.
        createdAt: existing?.createdAt ?? new Date().toISOString(),
        bidderName: user.username,
        bidderAvatar: user.avatar,
      });
      return { ok: true as const, replaced: existing != null, preBidCount: perAuction.size };
    },
    onSuccess: () => refreshAuctionCaches(qc, auctionId),
  });
}

/**
 * Withdraw a pending pre-bid — DELETE /auctions/:auctionId/prebids/mine.
 * Open while the lot is still scheduled (and for cleanup on lots that
 * died before opening); once live, the folded bid follows the normal
 * retraction path. Naturally idempotent — a repeat call is a safe no-op.
 */
export function useCancelPreBid(auctionId: string) {
  const qc = useQueryClient();
  const { user } = useSession();
  return useMutation({
    mutationFn: async () => {
      if (DATA_MODE === 'live') {
        return auctionsService.cancelAuctionPreBid(auctionId);
      }
      await tick(250);
      if (user == null) throw new Error('Sign in to withdraw a pre-bid');
      const perAuction = runtimePreBids.get(auctionId);
      if (!perAuction?.delete(user.id)) {
        throw new Error('No active pre-bid on this auction');
      }
      if (perAuction.size === 0) runtimePreBids.delete(auctionId);
      return { ok: true as const, preBidCount: perAuction.size };
    },
    onSuccess: () => refreshAuctionCaches(qc, auctionId),
  });
}

/**
 * Retract a bid — POST /auctions/:auctionId/bids/:bidId/retract. The wire
 * withdraws ALL of the bidder's bids on the auction; the fixture runtime
 * performs the same honest write (rows marked "Retracted", price/count
 * recomputed off the remainder, the viewer's armed ceiling released).
 * Naturally idempotent — a retry after a lost response is a safe no-op.
 */
export function useRetractBid(auctionId: string) {
  const qc = useQueryClient();
  const { user } = useSession();
  return useMutation({
    mutationFn: async (input: {
      bidId: string;
      reason: auctionsService.BidRetractionReason;
    }) => {
      if (DATA_MODE === 'live') {
        return auctionsService.retractAuctionBid(auctionId, input.bidId, input.reason);
      }
      await tick(300);
      if (user == null) throw new Error('Sign in to retract a bid');
      const auction = allAuctions().find((a) => a.id === auctionId);
      if (!auction) throw new Error('This auction is no longer available');
      if (toViewModel(auction, Date.now()).lifecycle !== 'live') {
        const err = new auctionsService.BidError(
          'This auction is no longer live — bids can’t be retracted.',
        );
        err.code = 'AUCTION_NOT_LIVE';
        throw err;
      }
      const mine = allBids().filter(
        (b) => b.auctionId === auctionId && b.bidderId === user.id && !b.retractedAt,
      );
      if (mine.length === 0) throw new Error('You have no bids to retract on this auction');
      // The wire's window binds the bidder's OLDEST live MANUAL row —
      // auto rows never qualify. Inside the final 12h, a manual row
      // over an hour old can no longer retract, and an auto-only
      // participation never qualifies at all (the wire's epoch fallback
      // fails the freshness check).
      const oldestManual = mine
        .filter((b) => b.isAuto !== true)
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0];
      const msToEnd = Date.parse(auction.endsAt) - Date.now();
      if (
        msToEnd < 12 * 60 * 60 * 1000 &&
        Date.now() - (oldestManual ? Date.parse(oldestManual.createdAt) : 0) >
          60 * 60 * 1000
      ) {
        const err = new auctionsService.BidError(
          'Bids can no longer be retracted on this auction — fewer than 12 hours remain and this bid is over an hour old.',
        );
        err.code = 'RETRACTION_WINDOW_CLOSED';
        throw err;
      }
      const at = new Date().toISOString();
      for (const bid of mine) {
        runtimeRetracted.set(bid.id, { reason: input.reason, at });
      }
      // Standing price re-resolution, bidder-deduped (the wire's
      // second-price grammar): the leader's price anchors against the
      // top row of a DIFFERENT bidder plus the increment; a lone
      // bidder leads at their own top amount; nothing left reverts to
      // the opening bid.
      const remaining = allBids()
        .filter((b) => b.auctionId === auctionId && !b.retractedAt)
        .sort(
          // Wire grammar: amount DESC, newest row first on a tie
          // (ORDER BY amount_gbp DESC, id DESC — the unified winner rule).
          (a, b) => b.amount - a.amount || Date.parse(b.createdAt) - Date.parse(a.createdAt),
        );
      let currentBid = auction.startingBid;
      const leader = remaining[0];
      if (leader) {
        const otherTop = remaining.find((b) => b.bidderId !== leader.bidderId);
        currentBid = otherTop
          ? Math.min(
              leader.amount,
              otherTop.amount +
                (auction.minIncrement ?? Math.ceil(otherTop.amount * BID_INCREMENT_RATE)),
            )
          : leader.amount;
      }
      runtimeBidState.set(auctionId, { currentBid, bidCount: remaining.length });
      const proxy = runtimeProxyMax.get(auctionId);
      if (proxy && proxy.bidderId === user.id) runtimeProxyMax.delete(auctionId);
      return { ok: true as const, auction: null };
    },
    onSuccess: () => refreshAuctionCaches(qc, auctionId),
  });
}

// ============================================================================
// Create auction — simulated, session-scoped (fixture mode)
// ============================================================================

/** Session-scoped create input — `startsAt` widens the fixture contract
 *  so the create flow can schedule an auction ahead of the hammer (the
 *  service already accepts it; the shared contract type does not). */
export interface CreateAuctionSessionInput extends CreateAuctionInput {
  /** ISO — present when the auction is scheduled for later. */
  startsAt?: string;
  /** Seller's bid-step floor — carried forward on a relist; absent, the
   *  server's default ladder applies. */
  minIncrement?: number;
  /** Prior run's close policy — relist carry-forward; absent the
   *  platform default applies. */
  antiSniping?: AuctionAntiSnipingPolicy | null;
  /** One stable key per form session — the caller mints it once and holds
   *  it across retries so a lost response replays the created auction
   *  server-side instead of double-listing. Fixture mode ignores it. */
  idempotencyKey?: string;
}

export function useCreateAuction() {
  const qc = useQueryClient();
  const { user } = useSession();
  return useMutation({
    mutationFn: async (input: CreateAuctionSessionInput) => {
      const startsAtMs = input.startsAt ? Date.parse(input.startsAt) : Date.now();
      if (DATA_MODE === 'live') {
        const auction = await auctionsService.createAuction({
          listingId: input.listingId,
          startsAt: new Date(startsAtMs).toISOString(),
          endsAt: new Date(startsAtMs + input.durationHours * 3_600_000).toISOString(),
          startingBidGbp: input.startingBid,
          buyNowPriceGbp: input.buyNowPrice,
          reservePriceGbp: input.reservePrice,
          ...(input.minIncrement != null ? { minIncrementGbp: input.minIncrement } : {}),
          ...(input.antiSniping != null ? { antiSniping: input.antiSniping } : {}),
          // The caller supplies one key per form session; fall back to a
          // fresh one so a bare call can never go out unsigned.
          idempotencyKey:
            input.idempotencyKey ?? auctionsService.newAuctionCreateAttemptKey(),
        });
        return auction;
      }
      if (user == null) throw new Error('Sign in to create an auction');
      const created = buildAuction(input);
      if (!created) throw new Error('Pick one of your listings first');
      // Seller-of-record is the session identity — never a borrowed 'me'.
      // Scheduled auctions stamp their real window; buildAuction always
      // opens now, so a delayed start overrides both ends of the window.
      const stamped: AuctionMarketItem = {
        ...created,
        sellerId: user.id,
        startsAt: new Date(startsAtMs).toISOString(),
        endsAt: new Date(startsAtMs + input.durationHours * 3_600_000).toISOString(),
      };
      await tick(400);
      runtimeAuctions.unshift(stamped);
      return stamped;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['auctions'] });
      qc.invalidateQueries({ queryKey: ['auction-bids-all'] });
      // The source listing is now auction-bound — its PDP detail, the
      // browse grids and the seller's inventory all carry the change.
      invalidateListingSurfaces(qc);
      qc.invalidateQueries({ queryKey: ['seller'] });
    },
  });
}

// ============================================================================
// Seller lifecycle — cancel a running auction, accept a below-reserve hammer
// ============================================================================

/** Shared post-write refresh — every surface reading this auction
 *  (detail, hub scopes, seller board, my-bids) re-reads after a state
 *  transition the server owns. */
function invalidateAuctionSurfaces(qc: ReturnType<typeof useQueryClient>, auctionId: string) {
  qc.invalidateQueries({ queryKey: ['auction', auctionId] });
  qc.invalidateQueries({ queryKey: ['auctions'] });
  qc.invalidateQueries({ queryKey: ['auction-bids-all'] });
}

/**
 * POST /auctions/:auctionId/cancel — seller-only. The route refuses a
 * settled run and any run with a bound winner; surfaces only render this
 * while the auction can still legally cancel. Live hits the real route;
 * fixture marks the session auction cancelled (the row lands in Unsold —
 * an honest simulation of the same write, not a fake success).
 */
export function useCancelAuction(auctionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { reason?: string } = {}) => {
      if (DATA_MODE === 'live') {
        return auctionsService.cancelAuction(auctionId, input.reason);
      }
      await tick(300);
      runtimeCancelled.add(auctionId);
      // A cancelled lot never opens — its pending pre-bids die with it.
      runtimePreBids.delete(auctionId);
      return { ok: true as const, auctionId, cancelledAt: new Date().toISOString() };
    },
    onSuccess: () => invalidateAuctionSurfaces(qc, auctionId),
  });
}

/**
 * POST /auctions/:auctionId/accept-highest-bid — seller-only, and only
 * while the server holds status 'reserve_not_met'. Live-mode only by
 * construction: a fixture accept would mint a sale with no order behind
 * it, so the mutation refuses rather than fabricate one.
 */
export function useAcceptHighestBid(auctionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (DATA_MODE !== 'live') {
        throw new Error('Accepting bids isn’t supported in the demo');
      }
      return auctionsService.acceptHighestBid(auctionId);
    },
    onSuccess: () => {
      invalidateAuctionSurfaces(qc, auctionId);
      qc.invalidateQueries({ queryKey: ['orders'] });
      // The hammer mints a sale — the listing's reads (PDP status, grids,
      // closet) and the seller's wallet/ledger projections are stale.
      invalidateListingSurfaces(qc);
      qc.invalidateQueries({ queryKey: ['seller'] });
      invalidateWalletSurfaces(qc);
    },
  });
}
