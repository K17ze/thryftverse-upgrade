/**
 * Auction contracts — the client view-model layer over the canonical
 * wire shapes in packages/contracts/auctions.d.ts.
 *
 * Wire truth lives in the shared contract: every field the backend
 * serializers emit (board rows, detail projection, bid ledger,
 * pre-bids, watchlist, my-bids, mutation echoes, bid terms, 1ZE rates)
 * is declared once there. This file keeps ONLY what is genuinely
 * client-side:
 *
 *  - AuctionLifecycle / CountdownUrgency — derived display phases,
 *    never stored or emitted (the wire carries the 9-state canonical
 *    lifecycle plus the raw status column).
 *  - AuctionTerminalReason — the client superset: the canonical wire
 *    vocabulary plus the legacy fixture/derivation spellings
 *    ('seller_cancelled', 'second_chance', 'seller_accepted_below_reserve')
 *    the outcome grammar still honours. Live rows only ever carry
 *    canonical values (or null).
 *  - AuctionMarketItem / AuctionViewModel / AuctionBid / MyAuctionBid —
 *    view models the mappers derive from wire rows (GBP→client field
 *    names, seller flattening, countdown fields).
 *  - CreateAuctionInput — the seller form's client input (durationHours,
 *    not wire timestamps).
 *  - Fixture/runtime constants and derivation helpers.
 *
 * The wire-facing service layer (web/src/lib/api/services/auctions.ts)
 * and mappers alias the canonical types directly — see
 * packages/contracts/README.md "Adding a domain".
 */

import type {
  AuctionAntiSnipingContract,
  AuctionTerminalReasonContract,
} from '../../../../packages/contracts/auctions.js';

/** Client display lifecycle — derived from timestamps plus the
 *  authoritative server status; NEVER a wire field. The wire's
 *  9-state canonical lifecycle (awaiting_payment, reserve_not_met, …)
 *  collapses into 'ended' here; surfaces that need the post-end
 *  grammar read serverLifecycle/terminalReason instead. */
export type AuctionLifecycle = 'upcoming' | 'live' | 'ended';

/** Countdown heat — normal → soon (under an hour) → final (under 5m). */
export type CountdownUrgency = 'normal' | 'soon' | 'final' | 'ended';

/**
 * Server-declared terminal reason — the canonical wire vocabulary
 * (packages/contracts/auctions AuctionTerminalReasonContract) plus the
 * three legacy spellings fixture rows and older derivations still
 * reference. Absent on fixture rows; when present it is authoritative
 * over timestamp-derived outcomes. The wire never emits the three
 * aliases — they exist only so fixture/derivation comparisons keep
 * compiling.
 */
export type AuctionTerminalReason =
  | AuctionTerminalReasonContract
  | 'seller_cancelled'
  | 'second_chance'
  | 'seller_accepted_below_reserve';

/** The wire shape `auction.antiSniping` takes on the detail serve —
 *  seconds-based fields, absent on the board list and fixture rows.
 *  Canonical: packages/contracts/auctions AuctionAntiSnipingContract;
 *  this stays a tolerant partial because the same type doubles as the
 *  create-request member and older rows may omit keys. */
export type AuctionAntiSnipingPolicy = Partial<AuctionAntiSnipingContract>;

export interface AuctionMarketItem {
  id: string;
  /** The listing under the hammer — links the auction to the catalogue. */
  listingId: string;
  sellerId: string;
  title: string;
  image: string;
  startsAt: string;
  endsAt: string;
  startingBid: number;
  currentBid: number;
  bidCount: number;
  buyNowPrice?: number;
  /** Buy-now disarm — true once ANY bid row ever existed on the run,
   *  retracted rows included (the buy-now route 409s BUY_NOW_WITHDRAWN
   *  past that point). Strictly covers bidCount > 0: a full retraction
   *  can return the count to zero while the offer stays dead, so gates
   *  must read this flag, not just the count. Detail emit. */
  buyNowWithdrawn?: boolean;
  /** Reserve floor — the hammer must reach it or nothing sells. Never
   *  surfaced as a number; only the met/not-met state is public. */
  reservePrice?: number;
  /** Server-computed minimum next bid — wins over the local +5% rule. */
  minimumNextBid?: number;
  /** Server lifecycle verbatim ('live', 'ended', 'reserve_not_met',
   *  'awaiting_payment', 'payment_expired', 'second_chance_offered',
   *  'settled', 'cancelled'). Needed because the post-end states are not
   *  expressible from timestamps alone. */
  serverLifecycle?: string;
  terminalReason?: AuctionTerminalReason | null;
  /** Winner's payment deadline (ISO) while a win awaits payment. */
  paymentDeadlineAt?: string | null;
  /** Second-chance recipient id — entitlement-masked on the wire: raw for
   *  the named recipient and the seller, null for everyone else. */
  secondChanceOfferedTo?: string | null;
  /** True when the second-chance offer names the signed-in viewer. */
  viewerIsSecondChanceRecipient?: boolean;
  /** Whether the lot has a winner — the public fact every viewer gets. */
  hasWinner?: boolean;
  /** Winning bidder id — entitlement-masked on the wire: raw for the
   *  winner and the seller, null for everyone else (hasWinner carries the
   *  fact). Winner self-checks (`=== user.id`) keep working: the winner
   *  is served their own id. */
  winnerBidderId?: string | null;
  /** Payment-capture instant once the winner paid — detail read. */
  paidAt?: string | null;
  /** Server-computed max the viewer has bid — detail read; supersedes
   *  re-deriving the lead from a bounded bid-history window. */
  viewerHighestBid?: number | null;
  /** The viewer's armed proxy ceiling (their "Set maximum bid" value) —
   *  detail read; the server only reports it while they hold the top row
   *  of a live run, so a dead ceiling reads null. Absent on fixture rows. */
  viewerMaxBidGbp?: number | null;
  /** Per-viewer watch flag the live board/detail echoes when authed —
   *  seeds the local watchlist; the local store stays the optimistic
   *  write path. Absent on fixture rows. */
  isWatched?: boolean;
  /** Server clock at response time (ISO) — stamped on live detail/board
   *  rows so countdown surfaces can correct device-clock skew. */
  serverNow?: string;
  /** Pending absentee commitments on a scheduled lot — the public COUNT
   *  only; amounts stay private until the fold. Board + detail emit. */
  preBidCount?: number;
  /** The viewer's own pending pre-bid — the only party ever served an
   *  amount; sellers and spectators get null. Detail read. */
  viewerPreBid?: {
    id: number;
    amountGbp: number;
    maxBidGbp: number | null;
    createdAt: string;
  } | null;
  /** Per-auction close policy — detail read only; absent rows resolve
   *  to the platform default via resolveClosePolicy (fixtures honour it:
   *  the runtime genuinely extends endsAt on a late bid). */
  antiSniping?: AuctionAntiSnipingPolicy | null;
  /** Anti-sniping extensions applied so far — detail read. */
  extensionCount?: number | null;
  /** Members watching the run — detail read only; absent or 0 renders
   *  nothing (never a fabricated "0 watching"). */
  watcherCount?: number;
  /** The seller's configured bid-step floor — detail read when the serve
   *  projects it; a relist carries it forward to the next run. */
  minIncrement?: number;
  /** Seller summary from the market payload — live surfaces (Pulse
   *  creator rows) need it; fixture callers leave it undefined. */
  seller?: {
    id: string;
    username: string | null;
    displayName?: string | null;
    avatar: string | null;
  } | null;
}

export interface AuctionViewModel extends AuctionMarketItem {
  lifecycle: AuctionLifecycle;
  msToStart: number;
  msToEnd: number;
  /** 0–1 fraction of the auction window elapsed. */
  progress: number;
}

export interface AuctionBid {
  id: string;
  auctionId: string;
  /** Owner-only (contract 857faa40): the privacy projection nulls the raw
   *  id for every viewer but the bidder — a raw UUID beside the masked
   *  handle would resolve the bidder through the public profile read.
   *  Consumers compare it against the viewer id (via the shared
   *  `isBidRowOwnedBy` rule, where null resolves as "not you"); fixture
   *  rows always carry the real id. Never render or key identity off it. */
  bidderId: string | null;
  bidderName: string;
  bidderAvatar: string | null;
  amount: number;
  createdAt: string;
  /** Server-flagged proxy row — the second-price resolver's automatic
   *  defence/advance entries, not a manually placed bid. Ledger surfaces
   *  tag it quietly; absent on fixture rows. */
  isAuto?: boolean;
  /** Server-declared ownership — the bid routes emit it when they can
   *  prove the row is the caller's; the bidderId comparison stays the
   *  fallback on surfaces (and fixtures) where it's absent. */
  isViewer?: boolean;
  /** Withdrawn instant — set when the bidder retracted. The row stays in
   *  the ledger marked "Retracted"; its amount no longer sets the price. */
  retractedAt?: string | null;
  /** The bidder-declared retraction reason — the serve only projects it
   *  to the bidder/seller; surfaces never render it to other viewers. */
  retractedReason?: string | null;
}

/** Viewer's relationship to an auction — derived, never stored. 'active'
 *  is the wire's "bid placed, still running, lead unresolved" state — it
 *  must never collapse into 'winning'. */
export type MyBidStatus = 'outbid' | 'winning' | 'won' | 'lost' | 'active';

export interface MyAuctionBid {
  auction: AuctionViewModel;
  /** Viewer's highest bid on the auction. */
  myBid: number;
  status: MyBidStatus;
  placedAt: string;
}

export interface CreateAuctionInput {
  listingId: string;
  startingBid: number;
  durationHours: number;
  buyNowPrice?: number;
  /** Optional reserve — the lowest hammer the seller will accept. */
  reservePrice?: number;
}

/** 5% minimum increment, rounded up to the pound — mirrors the mobile ladder. */
export const BID_INCREMENT_RATE = 0.05;
/** Anti-sniping: a bid inside this window extends the end by the same. */
export const ANTI_SNIPING_WINDOW_MS = 2 * 60 * 1000;
export const ANTI_SNIPING_EXTENSION_MS = 2 * 60 * 1000;
/** Anti-sniping extension cap — the create route's default
 *  (backend/api/src/index.ts antiSniping.maxExtensions `.default(10)`)
 *  and the fixture runtime's enforced limit (auction-queries
 *  FIXTURE_MAX_EXTENSIONS). A per-auction wire value always wins. */
export const ANTI_SNIPING_MAX_EXTENSIONS = 10;
export const AUCTION_WINDOW_MS = 6 * 60 * 60 * 1000;
