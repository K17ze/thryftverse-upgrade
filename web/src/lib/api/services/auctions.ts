/**
 * Web auctions service — mirrors frontend/src/services/marketApi.ts
 * (MarketAuction, AuctionBidActivity, watchlist).
 */

import { fetchJson, parseApiError } from '../http';
import {
  mapAuctionBidActivity,
  mapMarketAuctionToItem,
} from '../mappers';
import type {
  AuctionAntiSnipingPolicy,
  AuctionBid,
  AuctionMarketItem,
  AuctionTerminalReason,
} from '@/lib/contracts/auction';
import type {
  AuctionAwaitingPaymentEchoContract,
  AuctionAwaitingPaymentAuctionContract,
  AuctionBidLookupResponseContract,
  AuctionBidPageContract,
  AuctionBidRetractionReasonContract,
  AuctionBidTermsContract,
  AuctionBuyNowRequestContract,
  AuctionBuyNowResponseContract,
  AuctionCancelPreBidContract,
  AuctionCancelResponseContract,
  AuctionCardContract,
  AuctionCategoryWorldContract,
  AuctionCreateResponseContract,
  AuctionDetailContract,
  AuctionDetailResponseContract,
  AuctionFacetsContract,
  AuctionHomeAttentionReasonContract,
  AuctionHomeContract,
  AuctionListPageContract,
  AuctionMyBidContract,
  AuctionMyBidsPageContract,
  AuctionOnezeRateEntryContract,
  AuctionOnezeRatesContract,
  AuctionPaymentIntentContract,
  AuctionPaymentRequestContract,
  AuctionPaymentResponseContract,
  AuctionPreBidPlacedResponseContract,
  AuctionPreBidStateContract,
  AuctionRetractBidEchoContract,
  AuctionRetractBidResponseContract,
  AuctionSecondChanceDeclineContract,
  AuctionWatchlistPageContract,
  PlaceAuctionBidRequestContract,
  PlaceAuctionPreBidRequestContract,
} from '../../../../../packages/contracts/auctions.js';

/** Any auction serve row — the universal card plus whichever richer
 *  projection the route emitted (board list, home rail, watchlist,
 *  detail). Detail-only keys stay optional because the lighter surfaces
 *  genuinely omit them; every read below is already guarded. */
type AuctionServeRow = AuctionCardContract & Partial<AuctionDetailContract>;

/** Canonical terminal-reason vocabulary — mirrors
 *  AuctionTerminalReasonContract (auctionClock.ts TerminalReason). The
 *  post-end statuses double as reasons; the older client spellings
 *  ('second_chance', 'seller_accepted_below_reserve', 'seller_cancelled')
 *  are never emitted on the wire. */
const TERMINAL_REASONS: ReadonlySet<string> = new Set([
  'cancelled',
  'settled',
  'buy_now',
  'scheduled_end',
  'awaiting_payment',
  'reserve_not_met',
  'payment_expired',
  'second_chance_offered',
]);

/** Layered mapper — the shared card projection plus the post-end fields
 *  the board and detail surfaces need for honest outcome grammar. */
function mapAuction(a: AuctionServeRow): AuctionMarketItem {
  return {
    ...mapMarketAuctionToItem(a),
    reservePrice: typeof a.reservePriceGbp === 'number' ? a.reservePriceGbp : undefined,
    minimumNextBid:
      typeof a.minimumNextBidGbp === 'number' ? a.minimumNextBidGbp : undefined,
    // `status` is the sweep-written post-end vocabulary (awaiting_payment
    // /reserve_not_met/payment_expired/second_chance_offered) — prefer it
    // over `lifecycle`, which stays 'ended' through the settlement states
    // and would hide the pay-CTA preconditions.
    serverLifecycle:
      (typeof a.status === 'string' && a.status) ||
      (typeof a.lifecycle === 'string' ? a.lifecycle : undefined),
    terminalReason:
      a.terminalReason != null && TERMINAL_REASONS.has(a.terminalReason)
        ? (a.terminalReason as AuctionTerminalReason)
        : null,
    paymentDeadlineAt: a.paymentDeadlineAt ?? null,
    secondChanceOfferedTo: a.secondChanceOfferedTo ?? null,
    viewerIsSecondChanceRecipient: a.viewerIsSecondChanceRecipient === true,
    // Identity-privacy pair — the fact is public; the raw id is served
    // only to the winner and the seller (mask-proof fallback for rows
    // that predate the flag).
    hasWinner: typeof a.hasWinner === 'boolean' ? a.hasWinner : a.winnerBidderId != null,
    winnerBidderId: a.winnerBidderId ?? null,
    paidAt: a.paidAt ?? null,
    viewerHighestBid: typeof a.viewerHighestBid === 'number' ? a.viewerHighestBid : null,
    viewerMaxBidGbp: typeof a.viewerMaxBidGbp === 'number' ? a.viewerMaxBidGbp : null,
    antiSniping: a.antiSniping ?? null,
    extensionCount: typeof a.extensionCount === 'number' ? a.extensionCount : null,
    watcherCount: typeof a.watcherCount === 'number' ? a.watcherCount : undefined,
    minIncrement: typeof a.minIncrementGbp === 'number' ? a.minIncrementGbp : undefined,
    buyNowWithdrawn:
      typeof a.buyNowWithdrawn === 'boolean' ? a.buyNowWithdrawn : undefined,
    preBidCount: typeof a.preBidCount === 'number' ? a.preBidCount : undefined,
    viewerPreBid:
      a.viewerPreBid != null && typeof a.viewerPreBid.amountGbp === 'number'
        ? {
            id: a.viewerPreBid.id,
            amountGbp: a.viewerPreBid.amountGbp,
            maxBidGbp: a.viewerPreBid.maxBidGbp ?? null,
            createdAt: a.viewerPreBid.createdAt,
          }
        : null,
  };
}

function toQuery(params: Record<string, string | number | boolean | undefined | null>) {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    usp.set(k, String(v));
  }
  const s = usp.toString();
  return s ? `?${s}` : '';
}

/** Stamp the response-level serverNow onto each mapped item so a single
 *  field carries the server clock wherever the row travels. */
function stampServerNow(
  items: AuctionMarketItem[],
  serverNow: string | undefined,
): AuctionMarketItem[] {
  if (!serverNow) return items;
  for (const item of items) item.serverNow = serverNow;
  return items;
}

/** Map any auction serve row (board/home/watchlist/detail projection)
 *  and stamp the response clock. */
function stampAuctionRows(
  rows: readonly AuctionServeRow[],
  serverNow: string | undefined,
): AuctionMarketItem[] {
  return stampServerNow(rows.map(mapAuction), serverNow);
}

export async function fetchAuctionBoard(
  params: {
    /** Backend lifecycle filter — 'live' | 'scheduled' | 'ended' | 'all'
     *  (default 'all' server-side). */
    status?: string;
    sort?: string;
    category?: string;
    /** CSV multi-select form of `category` (filter-sheet grammar). */
    categories?: string;
    /** Free-text title/brand search. */
    query?: string;
    /** 'me' narrows to the caller's own auctions (authed only). */
    seller?: 'me';
    /** Authed-only server-side watchlist filter — replaces the old
     *  client intersection against board page 1. */
    watchedOnly?: boolean;
    priceMin?: number;
    priceMax?: number;
    cursor?: string;
    limit?: number;
  } = {},
  signal?: AbortSignal,
): Promise<{ items: AuctionMarketItem[]; nextCursor: string | null }> {
  const payload = await fetchJson<AuctionListPageContract>(`/auctions${toQuery(params)}`, undefined, {
    signal,
  });
  return {
    items: stampAuctionRows(payload.items, payload.serverNow),
    nextCursor: payload.nextCursor,
  };
}

/**
 * GET /auctions/home — the server's hub feed (backend/api/src/index.ts:36606;
 * mirrors AuctionHomeResponse in frontend/src/services/marketApi.ts). One
 * request returns the authored rails: the deterministic attention pick, the
 * closing-soon programme, the live floor, upcoming, category worlds,
 * recently closed, the viewer's seller rail and watchlist, plus per-viewer
 * activity counts computed over the whole inventory (not a bounded page).
 */
export type AuctionHomeAttentionReason = AuctionHomeAttentionReasonContract;

export type AuctionCategoryWorld = AuctionCategoryWorldContract;

export interface AuctionHomeFeed {
  serverNow: string | null;
  /** The one auction the server wants in front of the viewer — `reason` is
   *  null when the pick is a market highlight rather than personal state. */
  attention: { item: AuctionMarketItem | null; reason: AuctionHomeAttentionReason | null };
  activity: {
    activeCount: number;
    needsAttentionCount: number;
    leadingCount: number;
    outbidCount: number;
    watchingCount: number;
    unresolvedWonCount: number;
  };
  closingSoon: AuctionMarketItem[];
  live: AuctionMarketItem[];
  upcoming: AuctionMarketItem[];
  categoryWorlds: AuctionCategoryWorld[];
  recentlyClosed: AuctionMarketItem[];
  sellerSummary: { liveCount: number; scheduledCount: number; completedCount: number } | null;
  sellerAuctions: AuctionMarketItem[];
  watchlist: AuctionMarketItem[];
}

export async function fetchAuctionHome(signal?: AbortSignal): Promise<AuctionHomeFeed> {
  const payload = await fetchJson<AuctionHomeContract>('/auctions/home', undefined, { signal });
  const stamp = (rows: readonly AuctionServeRow[]) =>
    stampAuctionRows(rows, payload.serverNow);
  return {
    serverNow: payload.serverNow,
    attention: {
      item: payload.attention.item ? mapAuction(payload.attention.item) : null,
      reason: payload.attention.reason,
    },
    activity: payload.activity,
    closingSoon: stamp(payload.closingSoon),
    live: stamp(payload.live),
    upcoming: stamp(payload.upcoming),
    categoryWorlds: payload.categoryWorlds,
    recentlyClosed: stamp(payload.recentlyClosed),
    sellerSummary: payload.sellerSummary ?? null,
    sellerAuctions: stamp(payload.sellerAuctions),
    watchlist: stamp(payload.watchlist),
  };
}

/**
 * GET /auctions/facets — server-driven filter facets
 * (backend/api/src/index.ts:36914; mirrors getAuctionFacets in marketApi).
 * Faceted-search semantics: a dimension ignores its own constraint, every
 * other active constraint applies — so category counts stay honest while a
 * category filter is selected. The `status` param is accepted by the route
 * schema but unused by the facet queries — it is not sent.
 */
export type AuctionFacets = AuctionFacetsContract['facets'];

export async function fetchAuctionFacets(
  params: {
    query?: string;
    category?: string;
    /** CSV multi-select form of `category`. */
    categories?: string;
    priceMin?: number;
    priceMax?: number;
  } = {},
  signal?: AbortSignal,
): Promise<AuctionFacets> {
  const payload = await fetchJson<AuctionFacetsContract>(`/auctions/facets${toQuery(params)}`, undefined, { signal });
  return payload.facets;
}

/** The detail serve's companion payload — its own bid ledger (a top-20
 *  activity window with usernames) and the server clock. The standalone
 *  /bids route stays the full-history read (server-capped at 200). The
 *  serve always emits `bidActivity` (empty array when no bids yet), so
 *  `bids` is never null — an empty ledger is a real answer. */
export interface AuctionDetailBundle {
  auction: AuctionMarketItem;
  bids: AuctionBid[];
}

export async function fetchAuctionDetailBundle(
  id: string,
  signal?: AbortSignal,
): Promise<AuctionDetailBundle> {
  const payload = await fetchJson<AuctionDetailResponseContract>(
    `/auctions/${encodeURIComponent(id)}`,
    undefined,
    { signal },
  );
  const auction = mapAuction(payload.auction);
  auction.serverNow = payload.serverNow;
  return {
    auction,
    bids: payload.bidActivity.map((b) => mapAuctionBidActivity(b, auction.id)),
  };
}

export async function fetchAuctionDetail(
  id: string,
  signal?: AbortSignal,
): Promise<AuctionMarketItem> {
  return (await fetchAuctionDetailBundle(id, signal)).auction;
}

/**
 * GET /auctions/:auctionId/bids — one page of the standalone ledger
 * (backend/api/src/index.ts:40634; mirrors listAuctionBids in marketApi).
 * Rows arrive newest-first and carry bidderUsername on this deployment.
 *
 * A page is a page, not the ledger. `limit` is server-capped, and a lot whose
 * history is longer than the page continues through `nextCursor` — the
 * (created_at, id) pair the route already orders by. The route reads one row
 * beyond what it returns precisely so it can say whether it continues. (The
 * detail serve's bidActivity only ever carries the top 20.)
 */
export interface AuctionBidPageResult {
  rows: AuctionBid[];
  nextCursor: string | null;
  hasMore: boolean;
}

export async function fetchAuctionBids(
  auctionId: string,
  options: { limit?: number; cursor?: string | null } = {},
  signal?: AbortSignal,
): Promise<AuctionBidPageResult> {
  const payload = await fetchJson<AuctionBidPageContract>(
    `/auctions/${encodeURIComponent(auctionId)}/bids${toQuery({
      limit: options.limit,
      cursor: options.cursor ?? undefined,
    })}`,
    undefined,
    { signal },
  );
  return {
    rows: payload.items.map((b) => mapAuctionBidActivity(b, auctionId)),
    nextCursor: typeof payload.nextCursor === 'string' ? payload.nextCursor : null,
    hasMore: payload.hasMore === true,
  };
}

export class BidError extends Error {
  minimumNextBidGbp?: number;
  buyNowPriceGbp?: number;
  /** The server's machine code verbatim ('RETRACTION_WINDOW_CLOSED',
   *  'AUCTION_NOT_LIVE', 'BUY_NOW_PRICE_CHANGED', …) — callers map it to
   *  honest copy instead of guessing from the message string. */
  code?: string;
  /** The response was lost and reconciliation could not prove whether the
   *  write committed — the viewer must check My Bids rather than blindly
   *  retry. */
  outcomeUnknown?: boolean;
}

/** Fresh key for one user-initiated money attempt. Stable for the life of
 *  the attempt — every retry of the same attempt reuses it so the backend
 *  dedupe (auction_bids.idempotency_key / auction_transaction_idempotency)
 *  replays the original response instead of double-committing. */
function newAttemptKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  return `${prefix}-${rand}`;
}

export function newBidAttemptKey(): string {
  return newAttemptKey('web-bid');
}

/** Fresh key for one winner-pay attempt — same stability rule as bids:
 *  the backend replays the stored attempt for a same-key retry, so the
 *  caller must mint once per user-initiated payment and hold it across
 *  retries instead of minting per click. */
export function newAuctionPayAttemptKey(): string {
  return newAttemptKey('web-auction-pay');
}

/** Fresh key for one second-chance accept attempt. */
export function newSecondChanceAttemptKey(auctionId: string): string {
  return newAttemptKey(`web-sc-${auctionId}`);
}

/** Stable key for a buy-now attempt — minted per click-through and
 *  reused across retries of the same attempt. */
export function newBuyNowAttemptKey(): string {
  return newAttemptKey('web-buy-now');
}

/** Stable key for one auction-create form session — minted when the
 *  seller first commits the form and held across retries so a lost
 *  response replays the created auction instead of double-listing it. */
export function newAuctionCreateAttemptKey(): string {
  return newAttemptKey('web-auction-create');
}

/**
 * Bid payload — POST /auctions/:auctionId/bids.
 *
 * The live route schema (backend/api/src/index.ts:37587) accepts
 * `{ amountGbp, idempotencyKey, maxBidGbp }` — `maxBidGbp` is the
 * optional proxy ceiling, validated ≥ amountGbp server-side. When
 * present the bid enters the second-price resolver: the response's
 * `currentBidGbp` is the POST-RESOLUTION price (auto defence/advance
 * rows may move it beyond the submitted amount), and the ledger marks
 * those rows `isAuto`.
 */
export type PlaceAuctionBidInput = PlaceAuctionBidRequestContract & {
  /** The wire makes the key optional; the client requires it — every
   *  money attempt carries a stable idempotency key. */
  idempotencyKey: string;
};

/** One lookup poll — GET /users/me/auction-bids/lookup-by-key/:key
 *  (backend/api/src/routes/auctions.ts). The bid POST commits its row
 *  behind the auction FOR UPDATE lock a concurrent writer can hold past
 *  the client's timeout, so absence is never proof (the payout lookup's
 *  repaired grammar): a 200 'acknowledged' proves the bid committed; a
 *  200 'processing', a 404 mid-stall and every transient failure all keep
 *  the caller polling with its key. 'safe_to_retry' remains in the union
 *  for shared-type compatibility only — no failure mode emits it. */
export type BidLookupResult =
  | { status: 'acknowledged' }
  | { status: 'safe_to_retry' }
  | { status: 'processing' };

export async function lookupAuctionBidByIdempotencyKey(
  idempotencyKey: string,
): Promise<BidLookupResult> {
  try {
    const payload = await fetchJson<AuctionBidLookupResponseContract>(
      `/users/me/auction-bids/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
      undefined,
      // Never let GET-dedup fold a poll into a stale in-flight response.
      { skipDedup: true },
    );
    // Acknowledge only a VISIBLE bid row — the repaired backend answers
    // 200 {status:'processing'} for an invisible one (the bid commits
    // behind the auction lock); an older backend answers 404. Neither is
    // proof the bid is absent.
    if (payload.status === 'acknowledged' && payload.bid) {
      return { status: 'acknowledged' };
    }
    return { status: 'processing' };
  } catch {
    // A 404 can race the bid POST's uncommitted transaction. Absence is
    // never proof — every failure keeps the caller polling with its key.
    // Never 'safe_to_retry'.
    return { status: 'processing' };
  }
}

// Unknown-outcome reconciliation — the web port of mobile's
// useUnknownOutcomeReconciliation (frontend/src/hooks): when a bid POST's
// response is lost, poll the lookup endpoint before claiming failure.
const LOOKUP_MAX_ATTEMPTS = 8;
const LOOKUP_BASE_DELAY_MS = 1_500;
const LOOKUP_MAX_DELAY_MS = 10_000;

const waitMs = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 'acknowledged' → committed; 'unresolved' → the lookup stayed
 *  transiently broken through the poll budget. ('safe_to_retry' is
 *  unreachable from the repaired lookup — absence is never proof — but
 *  stays plumbed defensively for an adapter that claims evidence.) */
async function reconcileBidOutcome(
  idempotencyKey: string,
): Promise<'acknowledged' | 'safe_to_retry' | 'unresolved'> {
  let delayMs = LOOKUP_BASE_DELAY_MS;
  for (let attempt = 0; attempt < LOOKUP_MAX_ATTEMPTS; attempt += 1) {
    if (attempt > 0) {
      await waitMs(delayMs);
      delayMs = Math.min(delayMs * 2, LOOKUP_MAX_DELAY_MS);
    }
    const result = await lookupAuctionBidByIdempotencyKey(idempotencyKey);
    if (result.status === 'acknowledged') return 'acknowledged';
    if (result.status === 'safe_to_retry') return 'safe_to_retry';
  }
  return 'unresolved';
}

function toBidError(parsed: ReturnType<typeof parseApiError>, fallback: string): BidError {
  const err = new BidError(parsed.message || fallback);
  if (parsed.code) err.code = parsed.code;
  if (parsed.structuredDetails?.minimumNextBidGbp) {
    err.minimumNextBidGbp = parsed.structuredDetails.minimumNextBidGbp;
  }
  if (parsed.structuredDetails?.buyNowPriceGbp) {
    err.buyNowPriceGbp = parsed.structuredDetails.buyNowPriceGbp;
  }
  return err;
}

/** Ambiguous = the response may have been lost after the server committed:
 *  no response at all (network drop / timeout) or a 5xx. Mirrors the
 *  native mapApiErrorToTransactionError isAmbiguous classification —
 *  except OFFLINE_WRITE_NOT_SUBMITTED, the client-side guard that blocked
 *  the write before it left: provably not committed, so a plain failure. */
function isAmbiguousFailure(parsed: ReturnType<typeof parseApiError>): boolean {
  if (parsed.code === 'OFFLINE_WRITE_NOT_SUBMITTED') return false;
  return parsed.isNetworkError || (parsed.status !== undefined && parsed.status >= 500);
}

export async function placeAuctionBid(
  auctionId: string,
  input: PlaceAuctionBidInput,
): Promise<void> {
  try {
    await fetchJson(`/auctions/${encodeURIComponent(auctionId)}/bids`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amountGbp: input.amountGbp,
        idempotencyKey: input.idempotencyKey,
        // The proxy ceiling only goes on the wire when the viewer set
        // one — a null/absent field keeps the bid a plain fixed offer.
        ...(input.maxBidGbp != null ? { maxBidGbp: input.maxBidGbp } : {}),
      }),
    });
    return;
  } catch (e) {
    const parsed = parseApiError(e);
    if (!isAmbiguousFailure(parsed)) throw toBidError(parsed, 'Bid failed');
    // The bid may have committed — reconcile by idempotency key before
    // surfacing anything, so a retry can't double-place it.
    const outcome = await reconcileBidOutcome(input.idempotencyKey);
    if (outcome === 'acknowledged') return;
    const err = toBidError(parsed, 'Bid failed');
    if (outcome === 'unresolved') {
      err.outcomeUnknown = true;
      err.message =
        'We lost the connection while placing your bid — check My Bids before trying again, in case it went through.';
    }
    throw err;
  }
}

// ── Bid retraction — POST /auctions/:auctionId/bids/:bidId/retract ────────
// eBay grammar: the bidder names a reason; the route withdraws ALL of
// their bids on that auction (not just the named row) and recomputes the
// standing price. Errors: 403 not yours, 404, 409 {code:'AUCTION_NOT_LIVE'},
// 400 {code:'RETRACTION_WINDOW_CLOSED'|'REASON_REQUIRED'}.

export type BidRetractionReason = AuctionBidRetractionReasonContract;

/** Canonical bid-terms projection — packages/contracts/auctions
 *  AuctionBidTermsContract (adds minIncrementGbp to the auction echo). */
export type AuctionBidTerms = AuctionBidTermsContract;

/** Server projection is advisory; the bid writes recheck terms under lock. */
export async function fetchAuctionBidTerms(auctionId: string, signal?: AbortSignal): Promise<AuctionBidTerms | null> {
  try {
    const payload = await fetchJson<AuctionBidTerms>(`/auctions/${encodeURIComponent(auctionId)}/bid-terms`, undefined, { signal });
    return payload?.ok === true ? payload : null;
  } catch { return null; }
}

/** The post-retraction auction echo — the price/count after the
 *  bidder's rows came out, so callers can patch before the refetch.
 *  Canonical: packages/contracts/auctions AuctionRetractBidEchoContract. */
export type RetractAuctionBidEcho = AuctionRetractBidEchoContract;

export interface RetractAuctionBidResult {
  ok: true;
  auction: RetractAuctionBidEcho | null;
}

/** Bidder-only retraction. Naturally idempotent server-side — retracting
 *  an already-retracted bidder is a no-op — so it rides a plain POST with
 *  no attempt key; a lost response is safe to retry verbatim. Typed
 *  failures surface through BidError.code: 'RETRACTION_WINDOW_CLOSED'
 *  (inside the final 12h with a bid over an hour old),
 *  'AUCTION_NOT_LIVE' and 'REASON_REQUIRED'. */
export async function retractAuctionBid(
  auctionId: string,
  bidId: string,
  reason: BidRetractionReason,
): Promise<RetractAuctionBidResult> {
  try {
    const payload = await fetchJson<AuctionRetractBidResponseContract>(
      `/auctions/${encodeURIComponent(auctionId)}/bids/${encodeURIComponent(bidId)}/retract`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      },
    );
    return { ok: true, auction: payload.auction };
  } catch (e) {
    throw toBidError(parseApiError(e), 'Your bid could not be retracted');
  }
}

// ── Scheduled-auction pre-bids — /auctions/:auctionId/prebids ─────────
// Absentee commitments placed while a lot is still scheduled. The wire
// stores them outside the live ledger (auction_prebids) and folds them
// into auction_bids in commitment order the moment the lot opens — the
// same proxy resolver, tie-break (earlier wins equal ceilings) and
// retraction rules stay authoritative from there.

export function newPreBidAttemptKey(): string {
  return newAttemptKey('web-prebid');
}

export type PlaceAuctionPreBidInput = PlaceAuctionPreBidRequestContract & {
  /** The wire makes the key optional; the client requires it — every
   *  money attempt carries a stable idempotency key. */
  idempotencyKey: string;
};

export interface PlaceAuctionPreBidResult {
  ok: true;
  preBid: {
    id: number;
    auctionId: string;
    amountGbp: number;
    maxBidGbp: number | null;
    createdAt: string;
  };
  preBidCount: number;
  /** True when the bidder already held a pending row and this write
   *  raised it in place — the original created_at (tie-break order)
   *  is preserved. */
  replaced: boolean;
}

/** The service's normalized pre-bid state read — the wire's
 *  AuctionPreBidStateContract minus the envelope fields the caller
 *  never consumes (ok, serverNow). viewerPreBid is the canonical
 *  AuctionViewerPreBidContract shape. */
export type AuctionPreBidState = Omit<AuctionPreBidStateContract, 'ok' | 'serverNow'>;

/** The public count + the caller's own row — GET /auctions/:id/prebids.
 *  Doubles as the lost-response reconciler: a committed pre-bid reads
 *  back here even when the POST's answer never arrived. */
export async function fetchAuctionPreBids(
  auctionId: string,
  signal?: AbortSignal,
): Promise<AuctionPreBidState> {
  const payload = await fetchJson<AuctionPreBidStateContract>(`/auctions/${encodeURIComponent(auctionId)}/prebids`, undefined, { signal });
  return {
    preBidCount: payload.preBidCount,
    viewerPreBid: payload.viewerPreBid,
  };
}

/** Pre-bid reconciliation — GET /prebids proves what the wire holds.
 *  'acknowledged' requires the attempted amount AND ceiling to match
 *  (a stale row from an earlier commitment must not clear a raise whose
 *  response was lost); a mismatched row stays 'unresolved' because the
 *  read can't prove whether the write landed. */
async function reconcilePreBidOutcome(
  auctionId: string,
  input: PlaceAuctionPreBidInput,
): Promise<'acknowledged' | 'safe_to_retry' | 'unresolved'> {
  let delayMs = LOOKUP_BASE_DELAY_MS;
  for (let attempt = 0; attempt < LOOKUP_MAX_ATTEMPTS; attempt += 1) {
    if (attempt > 0) {
      await waitMs(delayMs);
      delayMs = Math.min(delayMs * 2, LOOKUP_MAX_DELAY_MS);
    }
    try {
      const state = await fetchAuctionPreBids(auctionId);
      const own = state.viewerPreBid;
      if (!own) return 'safe_to_retry';
      if (
        own.amountGbp === input.amountGbp &&
        (own.maxBidGbp ?? null) === (input.maxBidGbp ?? null)
      ) {
        return 'acknowledged';
      }
      // A pending row exists but doesn't match this attempt — can't
      // prove it isn't a committed earlier state; stay honest.
      return 'unresolved';
    } catch {
      // Transient read failure — keep polling inside the budget.
    }
  }
  return 'unresolved';
}

/** Place or raise the caller's pre-bid — POST /auctions/:id/prebids.
 *  One live commitment per bidder: a repeat write raises the pending
 *  row in place (earliest created_at keeps the tie-break at the fold).
 *  The route's own code vocabulary surfaces through BidError.code —
 *  PREBID_BELOW_MINIMUM (carries minimumPreBidGbp), BUY_NOW_REVIEW_REQUIRED,
 *  AUCTION_NOT_SCHEDULED, SELLER_AWAY/SELLER_RESTRICTED, AML_BLOCKED. */
export async function placeAuctionPreBid(
  auctionId: string,
  input: PlaceAuctionPreBidInput,
): Promise<PlaceAuctionPreBidResult> {
  try {
    const payload = await fetchJson<AuctionPreBidPlacedResponseContract>(`/auctions/${encodeURIComponent(auctionId)}/prebids`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amountGbp: input.amountGbp,
        idempotencyKey: input.idempotencyKey,
        ...(input.maxBidGbp != null ? { maxBidGbp: input.maxBidGbp } : {}),
      }),
    });
    if (!payload.ok || !payload.preBid) {
      throw new BidError('The pre-bid was not confirmed — try again.');
    }
    return {
      ok: true,
      preBid: payload.preBid,
      preBidCount: payload.preBidCount,
      replaced: payload.replaced,
    };
  } catch (e) {
    if (e instanceof BidError) throw e;
    const parsed = parseApiError(e);
    if (!isAmbiguousFailure(parsed)) {
      const err = toBidError(parsed, 'Pre-bid failed');
      // The route reports the floor as minimumPreBidGbp — fold it into
      // the shared field so the composer's minimum-bid copy reads it.
      if (parsed.structuredDetails?.minimumPreBidGbp) {
        err.minimumNextBidGbp = Number(parsed.structuredDetails.minimumPreBidGbp);
      }
      throw err;
    }
    const outcome = await reconcilePreBidOutcome(auctionId, input);
    if (outcome === 'acknowledged') {
      // The committed row reads back — return it verbatim.
      const state = await fetchAuctionPreBids(auctionId);
      if (state.viewerPreBid) {
        return {
          ok: true,
          preBid: {
            id: state.viewerPreBid.id,
            auctionId,
            amountGbp: state.viewerPreBid.amountGbp,
            maxBidGbp: state.viewerPreBid.maxBidGbp,
            createdAt: state.viewerPreBid.createdAt,
          },
          preBidCount: state.preBidCount,
          replaced: false,
        };
      }
    }
    const err = toBidError(parsed, 'Pre-bid failed');
    if (outcome === 'unresolved') {
      err.outcomeUnknown = true;
      err.message =
        'We lost the connection while placing your pre-bid — check the auction before trying again, in case it went through.';
    }
    throw err;
  }
}

/** Withdraw the caller's pending pre-bid — DELETE
 *  /auctions/:id/prebids/mine. Naturally idempotent server-side (a
 *  second call 404s harmlessly); once the lot is live the pre-bid has
 *  folded and withdrawal belongs to the bid-retraction route. */
export async function cancelAuctionPreBid(
  auctionId: string,
): Promise<{ ok: true; preBidCount: number }> {
  const payload = await fetchJson<AuctionCancelPreBidContract>(
    `/auctions/${encodeURIComponent(auctionId)}/prebids/mine`,
    { method: 'DELETE' },
  );
  return { ok: true, preBidCount: payload.preBidCount };
}

// ── Post-end actions — mirror mobile marketApi.ts ──────────────────────

/** The lifecycle writes return a REDUCED auction echo — {id, status:
 *  'awaiting_payment', paymentDeadlineAt} — not a market row. Mapping
 *  it through mapAuction would fabricate fields (and crash on the
 *  absent seller block), so the wire shape is returned verbatim and
 *  callers refresh the real reads. Canonical:
 *  packages/contracts/auctions AuctionAwaitingPaymentAuctionContract
 *  (end-early may add winnerBidderId/winningBidGbp). */
export type AuctionLifecycleEcho = AuctionAwaitingPaymentAuctionContract;

/** Second-chance recipient accepts the offer — POST
 *  /auctions/:auctionId/second-chance/accept
 *  (backend/api/src/routes/auctions.ts:1661). The backend deduplicates on
 *  the idempotency key; success binds this bidder as the winner at THEIR
 *  bid and reopens the 24h payment window. */
export async function acceptSecondChance(
  auctionId: string,
  idempotencyKey: string,
): Promise<{ ok: true; auction: AuctionLifecycleEcho }> {
  const payload = await fetchJson<AuctionAwaitingPaymentEchoContract>(
    `/auctions/${encodeURIComponent(auctionId)}/second-chance/accept`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idempotencyKey }),
    },
  );
  return { ok: true, auction: payload.auction };
}

/** Second-chance recipient declines — POST
 *  /auctions/:auctionId/second-chance/decline
 *  (routes/auctions.ts:1814). The wire reports where the chain advanced:
 *  `relisted` when no eligible bidder remained, else the next recipient. */
export type DeclineSecondChanceResult = AuctionSecondChanceDeclineContract;

export async function declineSecondChance(auctionId: string): Promise<DeclineSecondChanceResult> {
  return fetchJson<AuctionSecondChanceDeclineContract>(`/auctions/${encodeURIComponent(auctionId)}/second-chance/decline`, { method: 'POST' });
}

/** Seller accepts the standing highest bid below reserve — POST
 *  /auctions/:auctionId/accept-highest-bid (routes/auctions.ts:1900).
 *  Requires status 'reserve_not_met'; success binds the top bidder as
 *  winner with a 72h payment window. */
export async function acceptHighestBid(
  auctionId: string,
): Promise<{ ok: true; auction: AuctionLifecycleEcho }> {
  const payload = await fetchJson<AuctionAwaitingPaymentEchoContract>(
    `/auctions/${encodeURIComponent(auctionId)}/accept-highest-bid`,
    { method: 'POST' },
  );
  return { ok: true, auction: payload.auction };
}

/**
 * Buy Now payload — POST /auctions/:auctionId/buy-now requires BOTH
 * fields (backend/api/src/index.ts:38101): the key dedupes the purchase
 * (`buy_now:`-scoped claim replays the original response on retry) and
 * the expected price guards drift — the server 409s with
 * BUY_NOW_PRICE_CHANGED + currentBuyNowPriceGbp when it moved.
 */
export type BuyNowInput = AuctionBuyNowRequestContract;

/** Backend success payload — buy-now provisions the order server-side
 *  (orders.auction_id partial unique index → exactly one order) and ends
 *  the auction with the caller as winner. `orderId` is the fulfilment
 *  entry point; the order lands unpaid until the pay route settles it. */
export interface BuyNowResult {
  ok: true;
  isBuyNow: true;
  orderId?: string;
  idempotent?: boolean;
}

export async function buyAuctionNow(auctionId: string, input: BuyNowInput): Promise<BuyNowResult> {
  try {
    const payload = await fetchJson<AuctionBuyNowResponseContract>(
      `/auctions/${encodeURIComponent(auctionId)}/buy-now`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
    return payload;
  } catch (e) {
    const parsed = parseApiError(e);
    if (!isAmbiguousFailure(parsed)) throw toBidError(parsed, 'Purchase failed');
    // Same unknown-outcome posture as bidding — a buy-now commit also
    // lands an auction_bids row keyed by the idempotency key, so the
    // shared lookup resolves it.
    const outcome = await reconcileBidOutcome(input.idempotencyKey);
    // Acknowledged = the original commit landed; its response body is
    // gone, so orderId is unknown — callers navigate to /orders.
    if (outcome === 'acknowledged') return { ok: true, isBuyNow: true, idempotent: true };
    const err = toBidError(parsed, 'Purchase failed');
    if (outcome === 'unresolved') {
      err.outcomeUnknown = true;
      err.message =
        'We lost the connection while purchasing — check your orders before trying again, in case it went through.';
    }
    throw err;
  }
}

// ── Winner payment — POST /auctions/:auctionId/payment ─────────────────────
// (backend/api/src/routes/auctions.ts:800; mirrors mobile marketApi.ts
// payAuction + useAuctionDetail.handlePayNow). This is the ONLY winner-pay
// path: the route is winner-restricted, idempotent per (auction, winner),
// and provisions the canonical commerce order + provider intent itself.
// POST /orders can never serve a won auction — the listing stays 'paused'
// for the auction's life and that route hard-409s non-active listings.

/** The payment-intent handle the pay/status routes return. The backend
 *  reveals clientSecret/nextActionUrl only to the intent owner — other
 *  parties get nulls. */
export type AuctionPaymentIntentHandle = AuctionPaymentIntentContract;

/** Normalised winner-pay outcome. 'unpaid' is only reported by the
 *  payment-status poll — it proves no intent has been minted for the
 *  current winner (the POST response itself only ever reports the other
 *  three). 'pending' is a real in-flight attempt, never a success. */
export interface AuctionPaymentResult {
  paymentStatus: 'pending' | 'paid' | 'failed' | 'unpaid';
  /** The commerce order the capture settles — resolved on 'paid' replays
   *  and by the status poll once the attempt has provisioned it. */
  orderId?: string;
  intent: AuctionPaymentIntentHandle | null;
  /** Server auction lifecycle verbatim ('awaiting_payment', 'settled'…). */
  auctionStatus?: string;
  /** 'requires_reconciliation' when a capture exists but cannot settle —
   *  the auction is NOT paid even though money moved. */
  settlementState?: string;
  settlementReason?: string;
}

export class AuctionPaymentError extends Error {
  /** The response was lost and the status read could not prove whether
   *  the payment committed — the viewer must check their orders rather
   *  than blindly retry. */
  outcomeUnknown?: boolean;
}

function toAuctionPaymentResult(payload: AuctionPaymentResponseContract): AuctionPaymentResult {
  return {
    paymentStatus: payload.paymentStatus,
    orderId: payload.orderId,
    // `intent` is genuinely absent on the already-paid replay — the
    // optional-chaining normalisation stays.
    intent: payload.intent ?? null,
    auctionStatus: payload.auction?.status,
    settlementState: payload.settlementState,
    settlementReason: payload.settlementReason,
  };
}

/** GET /auctions/:auctionId/payment-status — the authoritative winner-pay
 *  read (routes/auctions.ts:1502, winner/seller/admin only). Beyond a
 *  status read it self-heals: a captured intent whose auction settle never
 *  landed is settled inside this route, so it is the ONLY poll a client
 *  should run while a capture is in flight. */
export async function fetchAuctionPaymentStatus(
  auctionId: string,
  signal?: AbortSignal,
): Promise<AuctionPaymentResult> {
  const payload = await fetchJson<AuctionPaymentResponseContract>(
    `/auctions/${encodeURIComponent(auctionId)}/payment-status`,
    undefined,
    // Never let GET-dedup fold a poll into a stale in-flight response.
    { signal, skipDedup: true },
  );
  return toAuctionPaymentResult(payload);
}

export type PayAuctionInput = AuctionPaymentRequestContract;

/** Ambiguous-pay reconciliation: poll the authoritative status read. A
 *  committed attempt (live intent, settle replay, terminal failure)
 *  resolves to its real state; 'unpaid' proves nothing left the ground so
 *  the original error stands; sustained read failure stays unresolved. */
async function reconcileAuctionPayment(
  auctionId: string,
): Promise<AuctionPaymentResult | null> {
  let delayMs = LOOKUP_BASE_DELAY_MS;
  for (let attempt = 0; attempt < LOOKUP_MAX_ATTEMPTS; attempt += 1) {
    if (attempt > 0) {
      await waitMs(delayMs);
      delayMs = Math.min(delayMs * 2, LOOKUP_MAX_DELAY_MS);
    }
    try {
      const status = await fetchAuctionPaymentStatus(auctionId);
      if (status.paymentStatus === 'unpaid') return null;
      return status;
    } catch {
      // Transient read failure — keep polling inside the budget.
    }
  }
  return null;
}

export async function payAuction(
  auctionId: string,
  input: PayAuctionInput,
): Promise<AuctionPaymentResult> {
  try {
    const payload = await fetchJson<AuctionPaymentResponseContract>(
      `/auctions/${encodeURIComponent(auctionId)}/payment`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: input.idempotencyKey,
          ...(input.paymentMethodId != null ? { paymentMethodId: input.paymentMethodId } : {}),
        }),
      },
    );
    return toAuctionPaymentResult(payload);
  } catch (e) {
    const parsed = parseApiError(e);
    if (!isAmbiguousFailure(parsed)) {
      throw new AuctionPaymentError(parsed.message || 'Payment could not be started');
    }
    // The response may have been lost after the server committed — an
    // in-flight or captured intent for this winner resolves through the
    // authoritative status read, never through a blind retry.
    const recovered = await reconcileAuctionPayment(auctionId);
    if (recovered) return recovered;
    const err = new AuctionPaymentError(
      'We lost the connection while starting the payment — check your orders before trying again, in case it went through.',
    );
    err.outcomeUnknown = true;
    throw err;
  }
}

/** Bounded settlement poll for a 'pending' winner-pay attempt — the web
 *  port of the native waitForPaymentIntentSettlement posture, but hitting
 *  the auction-scoped status route (the only read that also runs the
 *  verified-settle self-heal). Returns the last known result; a still-open
 *  attempt at exhaustion reports 'pending', never upgraded. When the
 *  provider surfaces a fresh next-action URL (3DS/SCA) mid-flight it is
 *  handed to onNextActionUrl — the component owns the window.open. */
export async function waitForAuctionPayment(
  auctionId: string,
  options: {
    maxWaitMs?: number;
    intervalMs?: number;
    shouldContinue?: () => boolean;
    onNextActionUrl?: (url: string) => void;
  } = {},
): Promise<AuctionPaymentResult> {
  const deadline = Date.now() + (options.maxWaitMs ?? 90_000);
  const intervalMs = options.intervalMs ?? 2_000;
  const shouldContinue = options.shouldContinue ?? (() => true);
  let openedUrl: string | null = null;
  let latest: AuctionPaymentResult | null = null;
  while (Date.now() < deadline && shouldContinue()) {
    try {
      latest = await fetchAuctionPaymentStatus(auctionId);
      if (latest.paymentStatus === 'paid' || latest.paymentStatus === 'failed') {
        return latest;
      }
      const url = latest.intent?.nextActionUrl ?? null;
      if (url && url !== openedUrl) {
        openedUrl = url;
        options.onNextActionUrl?.(url);
      }
    } catch {
      // A read failure isn't a payment failure — keep polling.
    }
    await waitMs(intervalMs);
  }
  return latest ?? { paymentStatus: 'pending', intent: null };
}

export async function setAuctionWatched(auctionId: string, watched: boolean): Promise<void> {
  await fetchJson(`/auctions/${encodeURIComponent(auctionId)}/watch`, {
    method: watched ? 'POST' : 'DELETE',
  });
}

/**
 * Seller cancellation — POST /auctions/:auctionId/cancel
 * (backend/api/src/routes/auctions.ts:625). Seller-only: the route 403s
 * non-owners, 409s an already-cancelled auction, a settled run, and any
 * run with a bound winner. Success ends the auction, notifies every
 * bidder, and unpauses the listing.
 */
export type CancelAuctionResult = AuctionCancelResponseContract;

export async function cancelAuction(
  auctionId: string,
  reason?: string,
): Promise<CancelAuctionResult> {
  return fetchJson<CancelAuctionResult>(
    `/auctions/${encodeURIComponent(auctionId)}/cancel`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reason ? { reason } : {}),
    },
  );
}

/**
 * POST /auctions payload — mirrors the live route's Zod schema
 * (backend/api/src/index.ts:37407-37414): reservePriceGbp,
 * minIncrementGbp and antiSniping are all accepted live.
 */
export interface CreateAuctionServiceInput {
  listingId: string;
  startsAt: string;
  endsAt: string;
  startingBidGbp: number;
  buyNowPriceGbp?: number;
  minIncrementGbp?: number;
  /** Seller's reserve floor — the hammer must reach it or nothing sells. */
  reservePriceGbp?: number;
  /** Per-auction close policy — the live schema accepts it; a relist
   *  carries the prior run's settings forward verbatim. */
  antiSniping?: AuctionAntiSnipingPolicy | null;
  /** One stable key per create form session (minted via
   *  newAuctionCreateAttemptKey) — the backend dedupes on
   *  (seller, idempotency_key) and replays the created auction. */
  idempotencyKey?: string;
}

/**
 * The create POST's honest echo — the reduced auction row
 * (packages/contracts/auctions AuctionCreateResponseContract): the
 * route answers {id, listingId, sellerId, schedule, bid fields, status}
 * on BOTH the fresh create and the idempotent replay (the replay adds
 * idempotent:true). Only the identity is contracted: the caller
 * navigates on the id and the detail read (['auction', id]) resolves
 * the true row, so the echo is never mapped through mapAuction — that
 * would fabricate the title and seller identity it doesn't carry, and
 * a committed auction would render 'Untitled' by 'unknown' until the
 * refetch landed.
 */
export interface CreateAuctionEcho {
  id: string;
  /** Server lifecycle verbatim — the raw auctions.status column. */
  status?: string;
}

export async function createAuction(
  input: CreateAuctionServiceInput,
): Promise<CreateAuctionEcho> {
  const payload = await fetchJson<AuctionCreateResponseContract>('/auctions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return { id: payload.auction.id, status: payload.auction.status };
}

export async function fetchAuctionWatchlist(signal?: AbortSignal): Promise<AuctionMarketItem[]> {
  const payload = await fetchJson<AuctionWatchlistPageContract>('/auctions/watchlist', undefined, { signal });
  // The watchlist page carries no serverNow — rows stamp nothing.
  return stampAuctionRows(payload.items, undefined);
}

// ── My bids — GET /users/me/auction-bids (MyAuctionBid in marketApi) ─────────

/** Canonical my-bids row — packages/contracts/auctions
 *  AuctionMyBidContract. The nested auction card is slimmer than the
 *  board row (no seller block/watch fields); both instants are present
 *  because the lifecycle it reports is derived from both. `status` is the
 *  raw column (required), `listingId` the auction's own FK (required),
 *  `paidAt` the bound order's capture instant (nullable). */
export type MyAuctionBidApi = AuctionMyBidContract;

export interface MyAuctionBidsPage {
  items: MyAuctionBidApi[];
  nextCursor: string | null;
}

export async function fetchMyAuctionBids(
  status?: 'active' | 'leading' | 'outbid' | 'won' | 'lost' | 'all',
  opts: { limit?: number; cursor?: string; signal?: AbortSignal } = {},
): Promise<MyAuctionBidsPage> {
  const params = new URLSearchParams();
  if (status && status !== 'all') params.set('status', status);
  params.set('limit', String(opts.limit ?? 60));
  if (opts.cursor) params.set('cursor', opts.cursor);
  const payload = await fetchJson<AuctionMyBidsPageContract>(`/users/me/auction-bids?${params.toString()}`, undefined, {
    signal: opts.signal,
  });
  return { items: payload.items, nextCursor: payload.nextCursor };
}

// ── 1ZE display rates — GET /auctions/1ze-rates ────────────────────────────
// (backend/api/src/index.ts:20521; mirrors frontend/src/services/
// onezeQuoteApi.ts). The platform's internal 1ZE↔fiat display rates —
// native folds them into its FX table for token-denominated price labels.
// Web auction surfaces are GBP-only today, so this is a contract binding,
// not a display feed; the route 503s when the pricing tables are absent
// and that failure propagates verbatim like every other read here.

export type AuctionOnezeRateEntry = AuctionOnezeRateEntryContract;

export interface AuctionOnezeRates {
  anchorCurrency: string;
  anchorValue: number;
  rates: Record<string, AuctionOnezeRateEntry>;
  source: string;
  updatedAt: string;
}

export async function fetchAuctionOnezeRates(signal?: AbortSignal): Promise<AuctionOnezeRates> {
  const payload = await fetchJson<AuctionOnezeRatesContract>('/auctions/1ze-rates', undefined, { signal });
  const rates: Record<string, AuctionOnezeRateEntry> = {};
  for (const [currency, entry] of Object.entries(payload.rates ?? {})) {
    if (typeof entry.rate !== 'number' || !Number.isFinite(entry.rate) || entry.rate <= 0) {
      continue;
    }
    rates[currency] = {
      rate: entry.rate,
      source: entry.source ?? 'unknown',
      updatedAt: entry.updatedAt ?? '',
      settlementSupported: entry.settlementSupported === true,
    };
  }
  return {
    anchorCurrency: payload.anchorCurrency ?? 'GBP',
    anchorValue: payload.anchorValue ?? 1,
    rates,
    source: payload.source ?? 'internal_pricing',
    updatedAt: payload.updatedAt ?? '',
  };
}
