import type { Listing } from '@/lib/contracts/domain';

// ============================================================================
// PRICING — buyer-protection fee mirrors calculatePlatformChargeGbp:
// 5% + £0.70, floor 2%, zero-value carries no fee. Buyer pays the fee;
// the seller receives the listed price in full.
// ============================================================================

export function protectionFeeGbp(priceGbp: number): number {
  if (!Number.isFinite(priceGbp) || priceGbp <= 0) return 0;
  // Integer-pence mirror of backend platformChargePence — 5% + £0.70,
  // floor 2%, round-half-up — so the displayed fee equals the charged fee.
  const pence = Math.max(0, Math.round(priceGbp * 100));
  if (pence <= 0) return 0;
  return Math.round(Math.max(pence * 0.05 + 70, pence * 0.02)) / 100;
}

export function parsePriceInput(raw: string): number | null {
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Seller-declared postage cost (migration 424) — pounds text → integer
 *  pence. '' = undeclared (null on the wire, posture-only surfaces). 0 is a
 *  real declaration ("I cover postage"). Out-of-range/unparseable input
 *  degrades to null — the section's own input sanitizer keeps garbage out,
 *  and the server re-validates the bound with a coded error. */
export function parseShippingCostMinor(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const n = Number.parseFloat(trimmed);
  if (!Number.isFinite(n) || n < 0) return null;
  const minor = Math.round(n * 100);
  if (minor > 100_000) return null;
  return minor;
}

/** Keep digits + a single decimal point (mirrors sanitizeDecimalInput). */
export function sanitizePriceInput(raw: string): string {
  const normalized = raw.replace(',', '.').replace(/[^0-9.]/g, '');
  const firstDot = normalized.indexOf('.');
  if (firstDot === -1) return normalized;
  return (
    normalized.slice(0, firstDot + 1) +
    normalized.slice(firstDot + 1).replace(/\./g, '')
  );
}

/** Suggested price — median of the comparable pool. */
export function suggestedPriceFor(pool: Listing[]): number | null {
  return priceCompsFor(pool)?.median ?? null;
}

export interface PriceComps {
  min: number;
  max: number;
  median: number;
  count: number;
  /** True when the pool narrowed to same-brand listings — the caller
   *  labels the range accordingly so it never overstates its evidence. */
  branded: boolean;
}

/**
 * Comparable set derived from an already category-scoped pool — live asking
 * prices only (the pool carries no sold records, so nothing here claims
 * sold-price evidence). The caller owns the pool's provenance: fixture mode
 * filters the bundled catalogue, live mode fetches the category server-side
 * — fixture prices must never reach a live render as market evidence.
 *
 * When the draft carries a brand and at least two same-brand listings exist
 * in the pool, the range narrows to them — a two-listing range is still a
 * truthful range. Below that the whole pool stands.
 */
export function priceCompsFor(
  pool: Listing[],
  brand?: string | null,
): PriceComps | null {
  const wanted = brand?.trim().toLowerCase();
  const sameBrand = wanted
    ? pool.filter((l) => l.brand?.trim().toLowerCase() === wanted)
    : [];
  const branded = sameBrand.length >= 2;
  const prices = (branded ? sameBrand : pool)
    .map((l) => l.price)
    .filter((p) => Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);
  if (!prices.length) return null;
  return {
    min: prices[0] ?? 0,
    max: prices[prices.length - 1] ?? 0,
    median: Math.round(prices[Math.floor(prices.length / 2)] ?? 0),
    count: prices.length,
    branded,
  };
}

/**
 * Market position vs the comparable range — mirrors mobile's 20% band:
 * comfortably inside the range is "within", beyond ±20% of the range edges
 * is above/below, anything else is near an edge. Compares against the same
 * pool the hint displays, brand-narrowed included.
 */
export type PricePosition = 'below' | 'within' | 'above' | 'near-low' | 'near-high';

export function pricePosition(
  price: number,
  pool: Listing[],
  brand?: string | null,
): PricePosition | null {
  const comps = priceCompsFor(pool, brand);
  if (!comps || comps.count < 3 || !(price > 0)) return null;
  if (price < comps.min * 0.8) return 'below';
  if (price > comps.max * 1.2) return 'above';
  if (price >= comps.min && price <= comps.max) return 'within';
  return price < comps.min ? 'near-low' : 'near-high';
}

export const PRICE_POSITION_COPY: Record<PricePosition, { tone: 'good' | 'warn'; label: string }> = {
  below: { tone: 'good', label: 'Priced below similar listings — likely to move fast' },
  'near-low': { tone: 'good', label: 'At the lower end of similar listings' },
  within: { tone: 'good', label: 'Within the range buyers are browsing' },
  'near-high': { tone: 'warn', label: 'At the upper end of similar listings' },
  above: { tone: 'warn', label: 'Priced above similar listings — may sit longer' },
};
