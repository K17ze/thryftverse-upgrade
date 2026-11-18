'use strict';
/**
 * The Co-Own protected-market price rule. One definition, used by the native app, the browser
 * client, and the API gate that refuses an order that breaks it.
 *
 * A protected market order makes one promise: "trade now, but never worse than X." X is only
 * meaningful against the price the order can actually trade with at the moment it is placed — the
 * touch of the opposite side: the best ask when buying, the best bid when selling.
 *
 * Why the touch and not a two-sided mid. Before this module the native app priced the bound off
 * the touch (±2%) and the browser client priced it off the book mid (±1.5%), which the 2026-11-09
 * audits measured as a real divergence: on a £90 bid / £100 ask book a buy was promised £102 in
 * the app and £96.43 on the web (docs/audits/2026-11-09-deep-reverse-engineering-index.md,
 * docs/audits/2026-11-09-deep-auctions-trading.md). A mid-based buy bound can sit *below* the
 * best ask whenever the spread is wider than the band, and then the walk the order performs
 * (web/src/components/trading/orderExecution.ts, backend/api/src/routes/coOwn.ts resting-order
 * match) finds no level inside the bound: the user was shown a protected price for an order that
 * fills nothing. The bound is only honest when it is measured from the first price the order can
 * actually execute against.
 *
 * What the band means now, in one sentence a user can be told: never more than 2% worse than the
 * best price available to this order right now. Tighter is always allowed; wider is not.
 *
 * When there is no book to anchor to, an asset reference price is used for *pricing* (a primary
 * offering has a fixed issue price and no secondary book yet) and the band check is not applied:
 * with no opposite side there is no slippage to guard against. A missing reference is never
 * invented into a number — it is returned as `null` so the caller cannot show a protection it
 * cannot honour.
 */

/** Slippage allowance over the touch price, in either direction. */
const PROTECTION_BAND_RATE = 0.02;

/** Market prices in this product are carried to 4 decimal places. */
const PROTECTION_PRICE_DECIMALS = 4;

/**
 * Comparison slack for the API-side check: clients round the bound to 4 decimals and float
 * multiplication is not exact, so a bound that is the rule's own value must not be rejected.
 * Anything larger than this is a different rule, not a rounding difference.
 */
const BOUND_TOLERANCE_GBP = 1e-4;

const roundTo = (value) => {
  if (!Number.isFinite(value)) return null;
  return Number(value.toFixed(PROTECTION_PRICE_DECIMALS));
};

const positiveNumber = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);

/**
 * Resolve the price a protected order's bound must be measured from.
 *
 * @param {object} input
 * @param {'buy'|'sell'} input.side
 * @param {number|null|undefined} [input.bestBidGbp] Best resting bid the client was shown.
 * @param {number|null|undefined} [input.bestAskGbp] Best resting ask the client was shown.
 * @param {number|null|undefined} [input.assetReferenceGbp] The asset's current unit/issue price,
 *   used only when the side the order would trade against is empty.
 * @returns {{ referenceGbp: number|null, source: 'best_ask'|'best_bid'|'asset_reference'|'none' }}
 */
function resolveProtectionReference(input) {
  const { side, bestBidGbp, bestAskGbp, assetReferenceGbp } = input ?? {};
  const bid = positiveNumber(bestBidGbp);
  const ask = positiveNumber(bestAskGbp);
  const asset = positiveNumber(assetReferenceGbp);

  if (side === 'buy') {
    // A buy lifts asks: the ask side is what it can trade with.
    if (ask !== null) return { referenceGbp: ask, source: 'best_ask' };
    if (asset !== null) return { referenceGbp: asset, source: 'asset_reference' };
    return { referenceGbp: null, source: 'none' };
  }

  if (side === 'sell') {
    // A sell hits bids.
    if (bid !== null) return { referenceGbp: bid, source: 'best_bid' };
    if (asset !== null) return { referenceGbp: asset, source: 'asset_reference' };
    return { referenceGbp: null, source: 'none' };
  }

  return { referenceGbp: null, source: 'none' };
}

/**
 * The bound a protected order may promise for a reference price: worse than the reference by at
 * most the band. Returns null when there is no reference to measure from.
 *
 * @param {object} input
 * @param {'buy'|'sell'} input.side
 * @param {number|null|undefined} input.referenceGbp
 * @returns {{ boundGbp: number|null, referenceGbp: number|null, bandRate: number }}
 */
function protectionBound(input) {
  const { side, referenceGbp } = input ?? {};
  const reference = positiveNumber(referenceGbp);
  if (reference === null) return { boundGbp: null, referenceGbp: null, bandRate: PROTECTION_BAND_RATE };
  const raw = side === 'buy'
    ? reference * (1 + PROTECTION_BAND_RATE)
    : side === 'sell'
      ? reference * (1 - PROTECTION_BAND_RATE)
      : null;
  return { boundGbp: roundTo(raw), referenceGbp: reference, bandRate: PROTECTION_BAND_RATE };
}

/**
 * Resolve the reference and its bound in one call — the shape the trading surfaces want.
 *
 * @param {object} input see resolveProtectionReference
 * @returns {{ referenceGbp: number|null, boundGbp: number|null, source: string, bandRate: number }}
 */
function protectionPriceFor(input) {
  const resolved = resolveProtectionReference(input);
  const bound = protectionBound({ side: input?.side, referenceGbp: resolved.referenceGbp });
  return {
    referenceGbp: resolved.referenceGbp,
    boundGbp: bound.boundGbp,
    source: resolved.source,
    bandRate: PROTECTION_BAND_RATE,
  };
}

/**
 * The API-side rule: a protected order may promise a bound no wider than the band over the price
 * it can actually trade at. A tighter bound is always accepted — the user asked for more
 * protection, not less. When no touch is supplied the check does not run: no opposite side means
 * no slippage, and inventing a reference would make the rejection a guess.
 *
 * @param {object} input
 * @param {'buy'|'sell'} input.side
 * @param {number|null|undefined} input.capGbp The bound the client asked the server to honour.
 * @param {number|null|undefined} input.touchGbp The server's own best price on the side the
 *   order would trade with.
 * @returns {{ ok: boolean, checked: boolean, code?: string, reason?: string,
 *   allowedBoundGbp?: number|null, rejectedBoundGbp?: number|null, bandRate: number }}
 */
function checkProtectionCap(input) {
  const { side, capGbp, touchGbp } = input ?? {};
  const cap = positiveNumber(capGbp);
  const touch = positiveNumber(touchGbp);
  if (cap === null || touch === null) {
    return { ok: true, checked: false, reason: 'no_book_touch', bandRate: PROTECTION_BAND_RATE };
  }
  const allowed = protectionBound({ side, referenceGbp: touch });
  if (allowed.boundGbp === null) {
    return { ok: true, checked: false, reason: 'no_book_touch', bandRate: PROTECTION_BAND_RATE };
  }
  const widerThanBand = side === 'buy'
    ? cap > allowed.boundGbp + BOUND_TOLERANCE_GBP
    : side === 'sell'
      ? cap < allowed.boundGbp - BOUND_TOLERANCE_GBP
      : false;
  if (!widerThanBand) return { ok: true, checked: true, bandRate: PROTECTION_BAND_RATE, allowedBoundGbp: allowed.boundGbp };
  return {
    ok: false,
    checked: true,
    code: 'PROTECTION_CAP_OUT_OF_BAND',
    reason: side === 'buy'
      ? `A protected buy may not promise more than ${(PROTECTION_BAND_RATE * 100).toFixed(1)}% above the best ask (${touch.toFixed(PROTECTION_PRICE_DECIMALS)}).`
      : `A protected sell may not promise less than ${(PROTECTION_BAND_RATE * 100).toFixed(1)}% below the best bid (${touch.toFixed(PROTECTION_PRICE_DECIMALS)}).`,
    allowedBoundGbp: allowed.boundGbp,
    rejectedBoundGbp: cap,
    bandRate: PROTECTION_BAND_RATE,
  };
}

/**
 * The two numbers a trading surface needs before it shows a protected price, so the label it
 * prints and the number it sends are the same rule.
 *
 * @param {object} input see resolveProtectionReference
 * @returns {{ referenceGbp: number|null, boundGbp: number|null, source: string,
 *   bandPercent: number, canOffer: boolean }}
 */
function describeProtectionPrice(input) {
  const priced = protectionPriceFor(input);
  return {
    referenceGbp: priced.referenceGbp,
    boundGbp: priced.boundGbp,
    source: priced.source,
    bandPercent: Number((PROTECTION_BAND_RATE * 100).toFixed(2)),
    canOffer: priced.boundGbp !== null,
  };
}

module.exports = {
  PROTECTION_BAND_RATE,
  PROTECTION_PRICE_DECIMALS,
  BOUND_TOLERANCE_GBP,
  resolveProtectionReference,
  protectionBound,
  protectionPriceFor,
  checkProtectionCap,
  describeProtectionPrice,
};
