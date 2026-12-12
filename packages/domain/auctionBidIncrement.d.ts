/**
 * The bid step an auction enforces. Mirrors packages/domain/auctionBidIncrement.js.
 *
 * The tiers are denominated in GBP — the currency a lot is stored and bid in. A caller holding an
 * amount in the reader's display currency must convert before asking which band applies.
 */

export interface BidIncrementTier {
  /** A standing price strictly below this figure takes this step. */
  readonly belowGbp: number;
  /** The step, in GBP, that a bid must clear at that price. */
  readonly incrementGbp: number;
}

export const BID_INCREMENT_TIERS_GBP: readonly BidIncrementTier[];

/** The largest bid step a seller may set — the create route's own bound. */
export const MAX_SELLER_BID_INCREMENT_GBP: number;

/** Nothing below one penny is a bid step, whatever the seller asked for. */
export const MIN_ENFORCED_BID_INCREMENT_GBP: number;

/** The price-tiered step for a standing price, before the seller's floor. */
export function priceScaledBidIncrementGbp(standingPriceGbp: number): number;

export interface BidIncrementInput {
  /** The standing price the next bid has to beat, in GBP. */
  readonly currentBidGbp: number;
  /** auctions.min_increment_gbp. Absent or unusable means the app's own minimum, not "no floor". */
  readonly sellerMinIncrementGbp?: number | null;
}

/**
 * The step the bid route must enforce for the next bid: the larger of the seller's floor and the
 * tier at the standing price. The seller's number is a floor, not a promise.
 */
export function resolveEffectiveBidIncrementGbp(input: BidIncrementInput): number;

/** The minimum amount a bid must be to be accepted at a resolved standing price. */
export function resolveMinimumNextBidGbp(input: BidIncrementInput): number;

/** The step an auction carries when the seller did not choose one: the tier for the opening price. */
export function defaultSellerBidIncrementGbp(startingBidGbp: number): number;
