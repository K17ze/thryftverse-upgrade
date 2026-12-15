/**
 * `packages/domain/auctionStatus.js` in TypeScript. One lifecycle vocabulary for an
 * auction, shared by the native app, the browser client and the API's own rules.
 *
 * The states are the members of `CanonicalLifecycle` in
 * backend/api/src/lib/auctionClock.ts; the reasons are its `TerminalReason`. The test
 * for this module reads that file and compares, so a client cannot invent a state or
 * keep one the resolver no longer produces.
 */

/** What `resolveCanonicalLifecycle` can answer. */
export type CanonicalAuctionStatus =
  | 'cancelled'
  | 'settled'
  | 'ended'
  | 'live'
  | 'upcoming'
  | 'awaiting_payment'
  | 'reserve_not_met'
  | 'payment_expired'
  | 'second_chance_offered';

/** A canonical state, plus the fail-closed 'unknown' a client holds when a payload contradicts itself. */
export type ResolvedAuctionStatus = CanonicalAuctionStatus | 'unknown';

/** Why an auction is over, or null while it is not. `null` is part of the vocabulary. */
export type DomainAuctionTerminalReason =
  | 'cancelled'
  | 'settled'
  | 'buy_now'
  | 'scheduled_end'
  | 'awaiting_payment'
  | 'reserve_not_met'
  | 'payment_expired'
  | 'second_chance_offered';

export type AuctionTerminalReason = DomainAuctionTerminalReason | null;

export interface ResolveAuctionStatusInput {
  cancelledAt?: string | null;
  settledAt?: string | null;
  winnerBidderId?: string | null;
  /** Whether the row has a winner — the identity-privacy fact. A masked
   *  payload (winner id null for a third party) still answers the
   *  ended-with-winner question from this. */
  hasWinner?: boolean | null;
  startsAt?: string | number | Date | null;
  endsAt?: string | number | Date | null;
  /** A persisted `auctions.status`. Only the four outcomes in AUCTION_PERSISTED_OUTCOME_STATUSES are read from it. */
  status?: string | null;
  /** The lifecycle the API already resolved for this row. Clients pass it; the backend has nothing to be told. */
  declaredStatus?: string | null;
  terminalReason?: string | null;
  /** The instant to decide under. A client passes its synchronised server clock. */
  nowMs?: number;
}

export interface ResolvedAuction {
  status: ResolvedAuctionStatus;
  terminalReason: AuctionTerminalReason;
}

/** Every state this vocabulary can name, including 'unknown', in a stable order. */
export const AUCTION_STATUSES: readonly ResolvedAuctionStatus[];
/** The canonical states only, in the order the vocabulary is enumerated. */
export const AUCTION_STATUS_ORDER: readonly CanonicalAuctionStatus[];
export const CANONICAL_AUCTION_STATUSES: ReadonlySet<string>;
/** Outcomes a row may persist about how it ended, which outrank the clock. */
export const AUCTION_PERSISTED_OUTCOME_STATUSES: ReadonlySet<string>;
/** 'live' and 'upcoming': the only states a client must re-answer from its own clock. */
export const AUCTION_EXPIRING_STATUSES: ReadonlySet<string>;
export const AUCTION_TERMINAL_REASONS: ReadonlySet<string>;
/** Which reasons the authority pairs with which state. `'ended'` takes two; `'live'` and `'upcoming'` take none. */
export const AUCTION_STATUS_TERMINAL_REASONS: Readonly<Record<CanonicalAuctionStatus, readonly DomainAuctionTerminalReason[]>>;
/**
 * Catalogue paths under `<namespace>.auction.` — `namespaceT('commerce')` plus
 * `'auction.' + key` on native. Each one resolves to copy in the shipped catalogues, which
 * `auctionStatus.test.cjs` asserts rather than trusting.
 */
export const AUCTION_STATUS_LABEL_KEYS: Readonly<Record<CanonicalAuctionStatus, string>>;
/** Per-viewer standing, same qualification. 'not_participating' has no entry by design. */
export const AUCTION_VIEWER_LABEL_KEYS: Readonly<Record<string, string>>;
/** Relative-deadline frames, same qualification. */
export const AUCTION_TIME_LABEL_KEYS: Readonly<{
  startsIn: string;
  endsIn: string;
  daysLeft: string;
  hoursMinutesLeft: string;
  minutesLeft: string;
  deadlineUnavailable: string;
}>;
/** Which price a lot is showing. A truth about the lot, not a label or a colour. */
export type AuctionPriceStanding = 'starting' | 'current' | 'final' | 'no_bids';
export const AUCTION_PRICE_STANDINGS: readonly AuctionPriceStanding[];
/** Same qualification as every other entry here. */
export const AUCTION_PRICE_LABEL_KEYS: Readonly<Record<AuctionPriceStanding, string>>;
/** The qualifier beside an amount. Only 'starting' and 'final' have one. */
export const AUCTION_PRICE_PREFIX_KEYS: Readonly<{ starting: string; final: string }>;
/** What a closed lot is as a commercial fact. 'ended' is absent: see the two names below. */
export const AUCTION_SALE_OUTCOME_LABEL_KEYS: Readonly<{
  settled: string;
  awaiting_payment: string;
  cancelled: string;
  reserve_not_met: string;
  payment_expired: string;
  second_chance_offered: string;
}>;
/** An ended lot that had bids in it: a sale whose settlement is not confirmed. */
export const AUCTION_SALE_PENDING_LABEL_KEY: string;
/** A lot with no bids, in a surface where the outcome is the question. */
export const AUCTION_NO_BID_OUTCOME_LABEL_KEY: string;

/** What a closed lot actually is, before any surface decides what to call it. */
export type AuctionSaleFact = 'completed' | 'in_flight' | 'not_completed' | 'void';
export const AUCTION_SALE_FACTS: readonly AuctionSaleFact[];
/** The reading of each canonical closed status whose answer does not depend on the bid count. */
export const AUCTION_SALE_FACT_BY_STATUS: Readonly<Record<string, AuctionSaleFact>>;

/** Which activity vocabulary a lot shows, and what its tally counts. */
export type AuctionActivityFrameKind = 'preBids' | 'liveBids' | 'bidActivity';
export interface AuctionActivityFrame {
  readonly kind: AuctionActivityFrameKind;
  readonly labelKey: string;
  readonly tallyKey: string;
  readonly emptyKey: string | null;
}
export const AUCTION_ACTIVITY_FRAMES: Readonly<Record<AuctionActivityFrameKind, AuctionActivityFrame>>;
export function resolveAuctionActivityFrame(status: unknown): AuctionActivityFrame;

/** How little time is left on an auction deadline, as a named band. See the module note. */
export type AuctionUrgencyBand = 'none' | 'endingSoon' | 'finalMinutes';
export const AUCTION_URGENCY_BANDS: readonly AuctionUrgencyBand[];
/** At or below this, a deadline is in its final minutes. */
export const AUCTION_URGENCY_FINAL_MINUTES_MS: number;
/** At or below this, a deadline is closing. */
export const AUCTION_URGENCY_ENDING_SOON_MS: number;
/**
 * Which band a remaining deadline falls in. One answer for every auction clock — a lot's close,
 * a lot's open, a payment window — so no two surfaces disagree about the same deadline. A value
 * at or below zero, or not a number, is `none`: a clock that ran out is over, not urgent.
 */
export function resolveAuctionUrgencyBand(msRemaining: number): AuctionUrgencyBand;

/** Whether a second-chance offer is open, and to whom. `none` when the row names no recipient or
 *  the lot is not in a state an offer can exist in; `lapsed` when the offer's deadline has passed. */
export type AuctionSecondChanceState = 'none' | 'offeredToViewer' | 'offeredToOther' | 'lapsed';
export const AUCTION_SECOND_CHANCE_STATES: readonly AuctionSecondChanceState[];
export function resolveAuctionSecondChance(input: {
  status?: unknown;
  secondChanceOfferedTo?: string | null;
  paymentDeadlineAt?: string | number | Date | null;
  nowMs?: number;
  viewerId?: string | null;
}): AuctionSecondChanceState;

export function normaliseAuctionStatus(value: unknown): ResolvedAuctionStatus;
export function normaliseAuctionTerminalReason(value: unknown): AuctionTerminalReason;
export function resolveAuctionStatus(input: ResolveAuctionStatusInput): ResolvedAuction;
/** True when bidding is over: the terminal states plus the persisted outcomes. */
export function isAuctionPostAuctionStatus(status: unknown): boolean;
/** True for the four outcomes a row can hold open after bidding ends. */
export function isAuctionPostEndStatus(status: unknown): boolean;
/** True when bidding is over with nothing still in flight — ended, cancelled or settled. */
export function isAuctionTerminalStatus(status: unknown): boolean;
/** True only while the lot is live — the only state a bid is accepted in. */
export function isAuctionBiddingOpen(status: unknown): boolean;
/** True only before the lot opens — the only state a pre-bid is accepted in. */
export function isAuctionPreBidOpen(status: unknown): boolean;
/** Whether the instants can carry a countdown; the authority throws for the same conditions. */
export function isAuctionScheduleValid(input: {
  startsAt?: string | number | Date | null;
  endsAt?: string | number | Date | null;
  nowMs?: number;
}): boolean;
/** The catalogue entry naming a state, or null for 'unknown'. */
export function auctionStatusLabelKey(status: unknown): string | null;
/**
 * Which price the lot is showing, from the state the caller already resolved. `effectiveState`
 * is the caller's resolved state, not a payload field. An 'unknown' schedule keeps the
 * running reading.
 */
export function resolveAuctionPriceStanding(input: {
  effectiveState: ResolvedAuctionStatus;
  bidCount?: number | null;
}): AuctionPriceStanding;
/** The catalogue entry naming a standing, or null for a standing the vocabulary does not have. */
export function auctionPriceLabelKey(standing: unknown): string | null;
/** The qualifier beside an amount, or null where the amount needs no qualifier. */
export function auctionPricePrefixKey(standing: unknown): string | null;
/**
 * What a closed lot actually is: a completed sale, a sale still settling, a run that ended
 * without a sale, or a lot that never had a run. Null for a lifecycle that cannot be resolved —
 * an unresolvable schedule is not evidence of a sale in progress.
 */
export function resolveAuctionSaleFact(input: {
  effectiveState: ResolvedAuctionStatus;
  bidCount?: number | null;
  winnerBidderId?: string | null;
  /** Whether the row has a winner — the masked-payload equivalent of a
   *  present winnerBidderId for the completion reading. */
  hasWinner?: boolean | null;
  terminalReason?: string | null;
}): AuctionSaleFact | null;
