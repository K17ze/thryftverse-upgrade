// ── Pre-listing price guidance ──────────────────────────────────────────
//
// GET /listings/price-guidance (routes/listingPricing.ts) answers the
// sell-form question the per-listing sold-comparables endpoint cannot:
// "what should I price this at" — before the listing exists (BE3; GAP #8,
// R4#7 honest-missing). eBay grammar (R3 §4): "Market data (similar sold,
// last 90 days)", a SELL FASTER ↔ SELL SLOWER spectrum and competitiveness
// bands; the median carries "maximum buyer visibility".
//
// Data policy:
//   • Primary basis is real money — orders.subtotal_gbp joined to the sold
//     listing, the exact join shape GET /listings/:id/sold-comparables
//     uses (index.ts) — restricted to the 90-day market window.
//   • When sold-order comps are thin (< PRICE_GUIDANCE_MIN_ORDER_SAMPLES)
//     the basis falls back to 'listings': asking/final prices on active
//     listings plus recently-sold listings whose sale left no order row
//     (sale_type='external' marks off-platform sales that are still real
//     market facts). The response's `basis` says which source produced
//     the numbers so the UI can label it honestly ("recent sales" vs
//     "similar asking prices").
//   • freshness:'stale' when the newest comp is older than half the
//     window — a market whose freshest evidence is >45 days old is not a
//     live signal. An empty sample is stale by definition.
//   • competitiveBand is eBay's band verdict for a proposed ?price=:
//     below the observed range → 'extremely' (priced to sell fastest),
//     at/under the median → 'very', above the median inside the range →
//     'moderate', above the range → 'low'. Emitted only with a proposed
//     price AND sampleSize ≥ 3 — a band off a 1–2-row sample would be a
//     fabricated verdict.
//
// The SQL builders and all verdict math live here (not inline in the
// route) so the shapes are unit-testable without a database.

export const PRICE_GUIDANCE_WINDOW_DAYS = 90;
export const PRICE_GUIDANCE_MIN_ORDER_SAMPLES = 3;
export const PRICE_GUIDANCE_SAMPLE_LIMIT = 100;
export const PRICE_GUIDANCE_CURRENCY = 'GBP';
/** Sanity ceiling for the optional proposed-price param. */
export const PRICE_GUIDANCE_MAX_PRICE_GBP = 1_000_000;

export type PriceGuidanceBasis = 'orders' | 'listings';
export type PriceGuidanceFreshness = 'live' | 'stale';
export type PriceGuidanceBand = 'extremely' | 'very' | 'moderate' | 'low';
export type PriceGuidancePricePosition = 'below' | 'in' | 'above';

/** Comp-match dimensions — every field optional; absent = unfiltered. */
export interface PriceGuidanceFilters {
  category?: string | null;
  subcategory?: string | null;
  brand?: string | null;
  condition?: string | null;
  /** Structured item specifics (listings.attributes JSONB containment). */
  attributes?: Record<string, string | number | boolean> | null;
}

export interface PriceSample {
  priceGbp: number;
  occurredAt: Date | null;
}

export interface PriceGuidanceSummary {
  median: number | null;
  min: number | null;
  max: number | null;
  sampleSize: number;
  /** Most recent comp timestamp — drives the freshness verdict. */
  newestAt: Date | null;
}

/** True when at least one comp dimension filters the sample space. */
export function hasAnyGuidanceFilter(filters: PriceGuidanceFilters): boolean {
  return Boolean(
    filters.category ||
      filters.subcategory ||
      filters.brand ||
      filters.condition ||
      (filters.attributes && Object.keys(filters.attributes).length > 0),
  );
}

/** Coerce pg date values (Date | ISO string | null) to a Date or null. */
function coerceDate(value: Date | string | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

/**
 * Median/min/max + recency of a comp sample set. Median mirrors the
 * sold-comparables convention: mean of the two middle values on even
 * counts, rounded to pence. Non-finite and negative prices are dropped —
 * they are never honest evidence.
 */
export function summarizePriceSamples(
  samples: ReadonlyArray<{
    priceGbp: number | string;
    occurredAt: Date | string | null;
  }>,
): PriceGuidanceSummary {
  const usable = samples
    .map((sample) => ({
      price: Number(sample.priceGbp),
      occurredAt: coerceDate(sample.occurredAt),
    }))
    .filter((sample) => Number.isFinite(sample.price) && sample.price >= 0);
  const prices = usable.map((sample) => sample.price).sort((a, b) => a - b);
  const middle = Math.floor(prices.length / 2);
  const median =
    prices.length === 0
      ? null
      : prices.length % 2 === 0
        ? round2((prices[middle - 1] + prices[middle]) / 2)
        : prices[middle];
  const newestAt = usable.reduce<Date | null>((latest, sample) => {
    if (!sample.occurredAt) return latest;
    return !latest || sample.occurredAt > latest ? sample.occurredAt : latest;
  }, null);
  return {
    median,
    min: prices.length === 0 ? null : round2(prices[0]),
    max: prices.length === 0 ? null : round2(prices[prices.length - 1]),
    sampleSize: prices.length,
    newestAt,
  };
}

/**
 * 'live' when the newest comp is within the trailing half-window
 * (≤45 days on the default 90-day market window); 'stale' otherwise —
 * including the empty sample, which has no live evidence at all.
 */
export function resolveGuidanceFreshness(
  newestAt: Date | null,
  now: Date,
  windowDays: number = PRICE_GUIDANCE_WINDOW_DAYS,
): PriceGuidanceFreshness {
  if (!newestAt || Number.isNaN(newestAt.getTime())) return 'stale';
  const halfWindowMs = (windowDays / 2) * 24 * 60 * 60 * 1000;
  return now.getTime() - newestAt.getTime() <= halfWindowMs ? 'live' : 'stale';
}

/** Where a proposed price sits against the observed comp range. */
export function resolvePricePosition(
  priceGbp: number,
  min: number | null,
  max: number | null,
): PriceGuidancePricePosition | null {
  if (min === null || max === null || !Number.isFinite(priceGbp)) return null;
  if (priceGbp < min) return 'below';
  if (priceGbp > max) return 'above';
  return 'in';
}

/**
 * eBay spectrum verdict for a proposed price (R3 §4 compressed to the
 * four-band contract): below market → 'extremely' competitive, at/under
 * the median → 'very', above the median inside the range → 'moderate',
 * above the range → 'low'.
 */
export function resolveCompetitiveBand(
  priceGbp: number,
  min: number | null,
  median: number | null,
  max: number | null,
): PriceGuidanceBand | null {
  if (
    min === null ||
    median === null ||
    max === null ||
    !Number.isFinite(priceGbp)
  ) {
    return null;
  }
  if (priceGbp < min) return 'extremely';
  if (priceGbp <= median) return 'very';
  if (priceGbp <= max) return 'moderate';
  return 'low';
}

/**
 * Basis selection. Sold orders are authoritative whenever they reach the
 * minimum sample; below it, the listings basis wins only when it produces
 * strictly more evidence — at a tie the real sale rows stay primary.
 */
export function chooseGuidanceBasis(
  orderSampleSize: number,
  listingSampleSize: number,
): PriceGuidanceBasis {
  if (orderSampleSize >= PRICE_GUIDANCE_MIN_ORDER_SAMPLES) return 'orders';
  return listingSampleSize > orderSampleSize ? 'listings' : 'orders';
}

/**
 * Parse the `attributes` query param — a JSON-encoded flat map of scalar
 * item specifics (`{"boxIncluded":true,"colour":"black"}`). Nested values,
 * arrays and nulls are rejected: listings.attributes is a flat scalar map
 * (lib/categoryAttributes.ts ListingAttributeValue) so anything richer
 * could never match a real row anyway.
 */
export function parseAttributesParam(
  raw: string,
):
  | { ok: true; value: Record<string, string | number | boolean> }
  | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'attributes must be valid JSON' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'attributes must be a flat JSON object' };
  }
  const value: Record<string, string | number | boolean> = {};
  for (const [key, entry] of Object.entries(parsed)) {
    if (key.length === 0 || key.length > 80) {
      return { ok: false, error: 'attributes keys must be 1-80 characters' };
    }
    if (
      typeof entry !== 'string' &&
      typeof entry !== 'number' &&
      typeof entry !== 'boolean'
    ) {
      return {
        ok: false,
        error: 'attributes values must be strings, numbers or booleans',
      };
    }
    if (typeof entry === 'number' && !Number.isFinite(entry)) {
      return { ok: false, error: 'attributes numbers must be finite' };
    }
    if (typeof entry === 'string' && entry.length > 200) {
      return { ok: false, error: 'attributes values must be ≤ 200 characters' };
    }
    value[key] = entry;
  }
  return { ok: true, value };
}

// ── SQL builders ────────────────────────────────────────────────────────
//
// Param layout is identical for both bases so the route can hold one
// filter record:
//   $1 windowDays (int, days)   $2 category    $3 subcategory
//   $4 brand                    $5 condition   $6 attributes JSONB
//   $7 row limit
// Every text filter uses the LOWER() = LOWER() match sold-comparables
// established for category/brand; attributes match by JSONB containment
// (the row must hold every supplied key/value).

function sharedListingFilters(): string {
  return `
       AND ($2::text IS NULL OR LOWER(l.category) = LOWER($2))
       AND ($3::text IS NULL OR LOWER(l.subcategory) = LOWER($3))
       AND ($4::text IS NULL OR LOWER(l.brand) = LOWER($4))
       AND ($5::text IS NULL OR LOWER(l.condition) = LOWER($5))
       AND ($6::jsonb IS NULL OR l.attributes @> $6::jsonb)`;
}

function toParams(
  filters: PriceGuidanceFilters,
  windowDays: number,
  limit: number,
): unknown[] {
  return [
    windowDays,
    filters.category ?? null,
    filters.subcategory ?? null,
    filters.brand ?? null,
    filters.condition ?? null,
    filters.attributes ? JSON.stringify(filters.attributes) : null,
    limit,
  ];
}

/**
 * Primary basis — sold orders joined to their listings, the same
 * commercial-completion + sold-status join GET /listings/:id/sold-comparables
 * runs, plus the 90-day market window and the extended match dimensions.
 */
export function buildOrderCompsQuery(
  filters: PriceGuidanceFilters,
  windowDays: number = PRICE_GUIDANCE_WINDOW_DAYS,
  limit: number = PRICE_GUIDANCE_SAMPLE_LIMIT,
): { text: string; params: unknown[] } {
  return {
    text: `SELECT o.subtotal_gbp AS price_gbp, o.paid_at AS occurred_at
     FROM orders o
     INNER JOIN listings l ON l.id = o.listing_id
     WHERE o.status IN ('paid', 'shipped', 'delivered', 'completed')
       AND o.paid_at IS NOT NULL
       AND o.paid_at >= NOW() - make_interval(days => $1)
       AND l.status = 'sold'${sharedListingFilters()}
     ORDER BY o.paid_at DESC
     LIMIT $7`,
    params: toParams(filters, windowDays, limit),
  };
}

/**
 * Fallback basis — current asking prices on active listings plus final
 * prices of recently-sold listings (an off-platform sale still anchors
 * the market when no order row exists; its recency is the status-change
 * timestamp, so sold rows are windowed on GREATEST(created_at,
 * updated_at)). Active asks are never window-filtered — a live ask is
 * live market evidence; its age feeds freshness instead.
 */
export function buildListingCompsQuery(
  filters: PriceGuidanceFilters,
  windowDays: number = PRICE_GUIDANCE_WINDOW_DAYS,
  limit: number = PRICE_GUIDANCE_SAMPLE_LIMIT,
): { text: string; params: unknown[] } {
  return {
    text: `SELECT l.price_gbp AS price_gbp,
            GREATEST(l.created_at, l.updated_at) AS occurred_at
     FROM listings l
     WHERE l.price_gbp IS NOT NULL
       AND (
         l.status = 'active'
         OR (l.status = 'sold'
             AND GREATEST(l.created_at, l.updated_at)
                  >= NOW() - make_interval(days => $1))
       )${sharedListingFilters()}
     ORDER BY occurred_at DESC
     LIMIT $7`,
    params: toParams(filters, windowDays, limit),
  };
}
