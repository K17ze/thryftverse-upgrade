export interface CoOwnPreviewMoneyInput {
  grossNotionalGbpStr?: string | null;
  grossNotional?: number;
  feeGbpStr?: string | null;
  fee?: number;
  totalGbpStr?: string | null;
  total?: number;
  avgFillPriceGbpStr?: string | null;
  avgFillPrice?: number;
  worstPriceGbpStr?: string | null;
  worstPrice?: number;
}

export interface CoOwnPreviewMoney {
  grossNotional: number;
  fee: number;
  total: number;
  averageFillPrice: number;
  worstPrice: number;
}

function parseExactGbp(value: string | null | undefined): number | null {
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value.trim())) return null;
  try {
    // Co-Own's wire amounts use four decimal places, including per-unit
    // prices and fees. Converting to pence here would truncate a valid quote
    // before it reaches review (for example 1.0099 would become 1.00).
    const [whole, fraction = ''] = value.trim().split('.');
    if (/[1-9]/.test(fraction.slice(4))) return null;
    const units = BigInt(whole) * 10_000n + BigInt((fraction + '0000').slice(0, 4));
    if (units > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return Number(units) / 10_000;
  } catch {
    return null;
  }
}

function parseNumericGbp(value: number | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value <= Number.MAX_SAFE_INTEGER / 10_000 ? value : null;
}

/** Parse one preview amount, preferring a valid exact string over a legacy number. */
export function parseCoOwnPreviewGbp(
  exact: string | null | undefined,
  legacy: number | undefined,
): number | null {
  return parseExactGbp(exact) ?? parseNumericGbp(legacy);
}

/** Require every amount used by the review screen; zero is a valid estimate. */
export function parseCoOwnPreviewMoney(input: CoOwnPreviewMoneyInput): CoOwnPreviewMoney | null {
  const grossNotional = parseCoOwnPreviewGbp(input.grossNotionalGbpStr, input.grossNotional);
  const fee = parseCoOwnPreviewGbp(input.feeGbpStr, input.fee);
  const total = parseCoOwnPreviewGbp(input.totalGbpStr, input.total);
  const averageFillPrice = parseCoOwnPreviewGbp(input.avgFillPriceGbpStr, input.avgFillPrice);
  const worstPrice = parseCoOwnPreviewGbp(input.worstPriceGbpStr, input.worstPrice);
  if (
    grossNotional === null || fee === null || total === null
    || averageFillPrice === null || worstPrice === null
  ) return null;
  return { grossNotional, fee, total, averageFillPrice, worstPrice };
}
