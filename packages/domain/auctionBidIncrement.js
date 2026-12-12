'use strict';

/**
 * The bid step an auction enforces.
 *
 * A flat seller-set step lets a £2,000 lot be outbid by a penny, so the enforced step is the LARGER of
 * two things: the seller's configured floor — their choice, honoured — and a price-tiered floor for the
 * standing price the next bid has to beat. The seller's number is therefore a floor, not a promise: at a
 * high enough price the app requires a bigger step than the seller asked for.
 *
 * The tiers are denominated in the auction's own currency (GBP), which is the unit the lot is stored in
 * and the unit the bid routes compare against. A surface that chooses a tier from a number in the
 * reader's display currency picks the wrong band: a ¥10,000 opening is about £50 and belongs in the £10
 * tier, not the band for "2,000 and above". Display is a rendering concern; the band is decided in GBP.
 *
 * Every projection of a minimum next bid — bid terms, the auction detail, home rows, outbid
 * notifications, the seller's ladder preview — resolves through these functions, because two
 * implementations of the same floor disagree about what a bid has to be.
 */

/** Price-tiered steps, keyed on the standing price in GBP. */
const BID_INCREMENT_TIERS_GBP = Object.freeze([
  Object.freeze({ belowGbp: 50, incrementGbp: 2 }),
  Object.freeze({ belowGbp: 200, incrementGbp: 5 }),
  Object.freeze({ belowGbp: 500, incrementGbp: 10 }),
  Object.freeze({ belowGbp: 2000, incrementGbp: 25 }),
  Object.freeze({ belowGbp: Number.POSITIVE_INFINITY, incrementGbp: 50 }),
]);

/** Nothing below one penny is a bid step, whatever the seller asked for. */
const MIN_ENFORCED_BID_INCREMENT_GBP = 0.01;

/** The largest step a seller may set — the create route's own bound. */
const MAX_SELLER_BID_INCREMENT_GBP = 1000;

function roundToTwo(value) {
  return Math.round(value * 100) / 100;
}

/** A money input the caller can actually mean: finite and above zero, otherwise nothing. */
function positiveAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

/**
 * The standing price, read exactly as the bid route reads it. A value that is not a finite number is
 * not a price in disguise: it is no price, and no price takes the lowest tier.
 */
function standingPrice(value) {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * The price-tiered step for a standing price, before the seller's floor.
 * A price that is not a number is treated as no price at all — the lowest tier.
 */
function priceScaledBidIncrementGbp(standingPriceGbp) {
  const price = standingPrice(standingPriceGbp);
  for (const tier of BID_INCREMENT_TIERS_GBP) {
    if (price < tier.belowGbp) return tier.incrementGbp;
  }
  return 50;
}

/**
 * The step the bid route must enforce for the NEXT bid: the larger of the seller's floor and the
 * tier at the standing price. An absent or unusable seller floor is not "no floor" — it is the minimum
 * the app enforces on every lot.
 */
function resolveEffectiveBidIncrementGbp(input) {
  const sellerFloor = roundToTwo(Math.max(positiveAmount(input && input.sellerMinIncrementGbp), MIN_ENFORCED_BID_INCREMENT_GBP));
  return roundToTwo(Math.max(sellerFloor, priceScaledBidIncrementGbp(input && input.currentBidGbp)));
}

/** The minimum amount a bid must be to be accepted at a resolved standing price. */
function resolveMinimumNextBidGbp(input) {
  return roundToTwo(positiveAmount(input && input.currentBidGbp) + resolveEffectiveBidIncrementGbp(input));
}

/**
 * The step an auction carries when the seller did not choose one: the tier for the opening price. The
 * preview and the payload take the same answer from here, so the ladder cannot promise a step the lot
 * will not enforce.
 */
function defaultSellerBidIncrementGbp(startingBidGbp) {
  return priceScaledBidIncrementGbp(startingBidGbp);
}

/* The plain literal export form is what Node's CommonJS lexer can read, and the backend consumes these
 * modules as named ES imports. Freezing each value keeps the answer fixed without hiding it. */
module.exports = {
  BID_INCREMENT_TIERS_GBP,
  MAX_SELLER_BID_INCREMENT_GBP,
  MIN_ENFORCED_BID_INCREMENT_GBP,
  defaultSellerBidIncrementGbp,
  priceScaledBidIncrementGbp,
  resolveEffectiveBidIncrementGbp,
  resolveMinimumNextBidGbp,
};
