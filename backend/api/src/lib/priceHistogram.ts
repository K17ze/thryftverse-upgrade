// ── Price histogram bucket math ─────────────────────────────────────────────
//
// GET /search/price-histogram (routes/searchExtended.ts) buckets the filtered
// listing set so the price-range slider can draw the real distribution
// (W29-B — the W28 slider shipped without a bucket endpoint). The rules:
//
//   • the domain is the actual MIN/MAX price of the filtered set — never a
//     configured or padded range
//   • boundaries are integer pence — a fractional-pound cut would split a
//     1p quantum across two buckets
//   • at most PRICE_HISTOGRAM_MAX_BUCKETS buckets regardless of the request
//   • an empty or degenerate (min == max) set yields NO buckets — the honest
//     signal for "no distribution to draw"; the client renders the plain
//     slider rather than a fabricated bar row
//
// The math lives here (not in SQL) so the boundary plan is unit-testable:
// the route runs MIN/MAX + per-bucket COUNT aggregates with the planned
// width bound as a parameter — the plan below is the single source of truth
// for both.

export const PRICE_HISTOGRAM_MAX_BUCKETS = 30;

export interface PriceBucketPlan {
  /** Inclusive integer-pence domain edges of the filtered set. */
  minPence: number;
  maxPence: number;
  /** Integer-pence bucket width — always ≥ 1. */
  widthPence: number;
  /**
   * Buckets actually emitted — ≤ the request, ≤ 30, and always enough to
   * cover the domain: `bucketCount * widthPence ≥ maxPence - minPence + 1`,
   * so `floor((p - min) / width)` can never index past the last bucket.
   */
  bucketCount: number;
}

/**
 * Derive the bucket layout for the inclusive domain [minPence, maxPence].
 * Returns null for an empty or degenerate domain (min ≥ max) — a single
 * price point has no distribution to draw.
 *
 * `positions` counts every integer pence value in the closed domain, so a
 * domain of N pence can always be split without a remainder column hanging
 * off the end. Width is `ceil(positions / wanted)` and the emitted count is
 * `ceil(positions / width)` — the last bucket clamps to `maxPence`.
 */
export function planPriceBuckets(
  minPence: number,
  maxPence: number,
  requestedBuckets: number,
): PriceBucketPlan | null {
  if (
    !Number.isFinite(minPence) ||
    !Number.isFinite(maxPence) ||
    !Number.isFinite(requestedBuckets) ||
    maxPence - minPence < 1
  ) {
    return null;
  }
  const positions = maxPence - minPence + 1;
  const wanted = Math.min(
    Math.max(1, Math.floor(requestedBuckets)),
    PRICE_HISTOGRAM_MAX_BUCKETS,
  );
  const widthPence = Math.max(1, Math.ceil(positions / wanted));
  const bucketCount = Math.ceil(positions / widthPence);
  return { minPence, maxPence, widthPence, bucketCount };
}

/** Inclusive integer-pence [startPence, endPence] of bucket `index`. */
export function bucketBounds(
  plan: PriceBucketPlan,
  index: number,
): { startPence: number; endPence: number } {
  const startPence = plan.minPence + index * plan.widthPence;
  const endPence = Math.min(startPence + plan.widthPence - 1, plan.maxPence);
  return { startPence, endPence };
}
