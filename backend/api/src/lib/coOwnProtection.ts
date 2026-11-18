import { checkProtectionCap } from '../../../../packages/domain/coownProtectedBand.js';

/**
 * The API half of the protected-market rule.
 *
 * A client sends `maxPriceGbp` / `minPriceGbp` for a protected order, and until now the API took
 * whatever number arrived. That is how "protected" became a label rather than a guarantee: the
 * bound decided how much book the order could walk, and — on the reserve endpoint — how much of
 * the buyer's balance was frozen, so a bound of £500 against a £2 asset reserved for £500.
 *
 * The rule itself lives in packages/domain/coownProtectedBand.js and is computed by every client.
 * This function is the gate: a bound may be tighter than the rule (the user asked for more
 * protection) and must never be wider than the band over the price the order can actually trade
 * at. The touch is read from the resting-order rows the order endpoints already fetch, price-
 * ordered for the side the order would trade with — no second read of the book, and no invented
 * reference when the book is empty.
 */

/** A resting-order row in the shape the Co-Own order endpoints already query. */
export interface RestingPriceRow {
  unit_price_gbp: string | number;
}

export interface ProtectionCapViolation {
  code: 'PROTECTION_CAP_OUT_OF_BAND';
  message: string;
  allowedBoundGbp: number;
  rejectedBoundGbp: number;
}

/**
 * @param input.side  The order's side, as the endpoint received it.
 * @param input.capGbp  The bound the client asked the server to honour.
 * @param input.restingRows  The opposite-side resting orders the endpoint already selected, in
 *   the order it selected them: cheapest ask first for a buy, highest bid first for a sell.
 * @returns null when the bound is honourable (or when there is no book to measure it against).
 */
export function evaluateProtectionCap(input: {
  side: 'buy' | 'sell';
  capGbp: number | null;
  restingRows: readonly RestingPriceRow[];
}): ProtectionCapViolation | null {
  const first = Number(input.restingRows[0]?.unit_price_gbp);
  const touchGbp = Number.isFinite(first) && first > 0 ? first : null;
  const check = checkProtectionCap({ side: input.side, capGbp: input.capGbp, touchGbp });
  if (check.ok) return null;
  return {
    code: 'PROTECTION_CAP_OUT_OF_BAND',
    message: check.reason ?? 'The protection bound is wider than the market rule allows.',
    allowedBoundGbp: check.allowedBoundGbp ?? 0,
    rejectedBoundGbp: check.rejectedBoundGbp ?? 0,
  };
}
