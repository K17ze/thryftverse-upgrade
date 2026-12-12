/**
 * What a withdrawn bid row may say, what a bid ledger may claim about itself, and which bid row is the
 * standing one.
 * See packages/domain/auctionBidLedger.js.
 */

/** The retracted_reason value the seller's bid-cancel route stores; never client-supplied. */
export declare const SELLER_BID_CANCEL_REASON: 'seller_cancelled';

/** The server's own bound on one bid-ledger read. A read for this many rows is the full-history read. */
export declare const AUCTION_BID_LEDGER_ROW_BOUND: number;

export type BidRetractionActor = 'bidder' | 'seller' | 'unknown';

export declare const BID_RETRACTION_ACTORS: Readonly<Record<BidRetractionActor, BidRetractionActor>>;

export interface BidRetractionRecord {
  readonly actor: BidRetractionActor;
  /** Copy key relative to the auction namespace. */
  readonly labelKey: string;
  /** Null whenever the record has no reason to state, including the seller's own cancellation. */
  readonly reasonKey: string | null;
}

/**
 * The reading a withdrawn row is entitled to give. `reason` is the wire's `retractedReason`, which the
 * row contract types `string | null` because the column is written by two routes with two actors.
 */
export declare function resolveBidRetractionRecord(reason: unknown): BidRetractionRecord;

/**
 * Whether a bid row belongs to the reader. The server-declared flag wins where the projection carries
 * it; the bare identity comparison is the fallback where it does not; no identity claims no row.
 */
export declare function isBidRowOwnedBy(
  row: { isViewer?: boolean; bidderId?: unknown } | null | undefined,
  viewerId: string | null | undefined,
): boolean;

export type BidLedgerCoverageState = 'complete' | 'bounded' | 'unknown';

export declare const BID_LEDGER_COVERAGE_STATES: Readonly<Record<BidLedgerCoverageState, BidLedgerCoverageState>>;

export interface BidLedgerCoverage {
  readonly state: BidLedgerCoverageState;
  readonly shown: number;
}

/**
 * What a bid-ledger read may claim about its own completeness.
 *
 * `hasMore` is the route's stated answer and wins wherever it is present — the route reads one row
 * beyond its page so it can say whether older rows exist. `requested` / `returned` is the fallback for
 * a reading that was not given one, and is sound only for a single page. `bid_count` is not an input
 * here on purpose: it counts standing bids, and these rows include withdrawn ones.
 */
export declare function resolveBidLedgerCoverage(
  input?: { requested?: number; returned?: number; hasMore?: boolean },
): BidLedgerCoverage;

export type StandingBidState = 'named' | 'noneStanding' | 'unbackable';

export declare const STANDING_BID_STATES: Readonly<Record<StandingBidState, StandingBidState>>;

export interface StandingBidRowInput {
  id?: unknown;
  amountGbp?: unknown;
  retractedAt?: string | null;
}

/**
 * The engine's ordering over a set of bid rows: the highest un-withdrawn row, ties broken by id. For a
 * surface that holds the ledger read itself and can state which row tops that read.
 */
export declare function topStandingBidRow<T extends StandingBidRowInput>(rows?: readonly T[]): T | null;

export interface StandingBidResolution<T extends StandingBidRowInput = StandingBidRowInput> {
  readonly state: StandingBidState;
  /** The row that carries the auction's stated standing price, or null. */
  readonly row: T | null;
}

/**
 * Which bid row, if any, is the standing one — the engine's rule, not the recency order of whatever
 * window the surface is holding. `liveCount` is the auction's `bid_count` (standing axis) and
 * `standingPriceGbp` is its `current_bid_gbp`.
 */
export declare function resolveStandingBid<T extends StandingBidRowInput>(
  input?: { rows?: readonly T[]; liveCount?: number; standingPriceGbp?: number },
): StandingBidResolution<T>;
