/**
 * Sliding-window intra-list diversity metric (audit finding O12).
 *
 * Discovery and recommendation surfaces have composition constraints
 * (seller caps, consecutive-type limits, per-seller top-5 caps) but nothing
 * measured their *output*: a mixer regression could silently collapse the
 * served page into monotone brand/category/seller repetition and no check
 * would notice. `feedDiversity` is that measurement — a pure function over
 * an ordered, already-served item list.
 *
 * What it measures, per sliding window (default size 10 — roughly one
 * viewport-plus-scroll of a masonry feed):
 *
 *   • distinct sellers / brands / categories — headline "how many different
 *     things did the user just see" counts
 *   • normalized Simpson concentration per facet over KNOWN values:
 *     λ = Σ pᵢ², reported as diversity (1 − λ) / (1 − 1/n) so a perfectly
 *     mixed window scores exactly 1 and a monotone window exactly 0
 *     regardless of window size.
 *   • same-seller cluster penalty — fraction of adjacent pairs sharing a
 *     seller. A window can be brand-diverse yet still be one seller's shop
 *     dump; adjacency catches what distribution statistics miss.
 *
 * Facets are coverage-weighted: a facet known on only 30% of a window's
 * items contributes 30% of its weight, so metadata-poor units (looks /
 * posters / moodboards carry no brand/category) are neither scored as
 * "diverse" nor silently counted as a distinct value. `coverage` in the
 * report makes the metadata floor explicit.
 *
 * Composite `score` ∈ [0, 1]: coverage-weighted mean Gini–Simpson across
 * facets, minus the seller cluster penalty, averaged across windows.
 * `worstWindowScore` is the minimum — a feed that is diverse on average but
 * collapses for one stretch still surfaces.
 *
 * HONEST SCOPE: this is a per-serve (per-page) measurement. A genuinely
 * *rolling* metric across serves needs the analytics sink
 * (recommendation_impressions / feed-serve logs), not a pure function —
 * that is tracked as follow-up. Items may carry a `slot` label
 * ('exploit' | 'explore', 'organic' | 'promoted', …); when present the
 * report adds a per-slice summary so feed-vs-holdout can be compared once
 * the local mixer allocates explore slots.
 */

export interface FeedDiversityItem {
  /** Seller or creator id — the producer axis. Null counts as unknown. */
  sellerId?: string | null;
  brand?: string | null;
  category?: string | null;
  /** Optional slice label for holdout/explore-slot comparisons. */
  slot?: string;
}

export interface FeedDiversityOptions {
  /** Sliding window length in items. Default 10. */
  windowSize?: number;
}

export interface FeedDiversityWindowReport {
  /** 0-based index of the window's first item. */
  start: number;
  size: number;
  distinctSellers: number;
  distinctBrands: number;
  distinctCategories: number;
  /** 1 − Simpson λ over known seller ids; null when none are known. */
  sellerDiversity: number | null;
  brandDiversity: number | null;
  categoryDiversity: number | null;
  /** Fraction of adjacent pairs in the window sharing a seller, [0, 1]. */
  sellerClusterPenalty: number;
  /** Coverage-weighted facet mix minus cluster penalty, [0, 1]. */
  score: number;
}

export interface FeedDiversityReport {
  schema: 'feed-diversity/v1';
  itemCount: number;
  windowSize: number;
  windowCount: number;
  /** Fraction of items carrying a known value for each facet. */
  coverage: {
    seller: number;
    brand: number;
    category: number;
  };
  meanDistinctSellers: number;
  meanDistinctBrands: number;
  meanDistinctCategories: number;
  meanSellerDiversity: number | null;
  meanBrandDiversity: number | null;
  meanCategoryDiversity: number | null;
  meanSellerClusterPenalty: number;
  /** Largest share of the whole list held by one known value. */
  topSellerShare: number;
  topBrandShare: number;
  topCategoryShare: number;
  /** Longest run of consecutive items sharing one non-null value. */
  maxConsecutiveSameSeller: number;
  maxConsecutiveSameBrand: number;
  maxConsecutiveSameCategory: number;
  /** Mean window score, [0, 1]; null on an empty input list. */
  score: number | null;
  /** Minimum window score, [0, 1]; null on an empty input list. */
  worstWindowScore: number | null;
  windows: FeedDiversityWindowReport[];
  /** Per-slot summary, present only when at least one item carries `slot`. */
  slots?: Record<
    string,
    { itemCount: number; score: number | null; topSellerShare: number }
  >;
}

const DEFAULT_WINDOW_SIZE = 10;

/**
 * Facet weights in the composite. Seller is weighted highest: on a
 * peer-to-peer marketplace the worst monotone-collapse mode is one seller's
 * shop dominating a viewport. Brand edges out category because
 * "10 items, all Nike" is the failure O12 names.
 */
const FACET_WEIGHTS = { seller: 0.45, brand: 0.3, category: 0.25 } as const;

function known(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function facetValues(
  items: readonly FeedDiversityItem[],
  key: 'sellerId' | 'brand' | 'category',
): Array<string | null> {
  return items.map((item) => (known(item[key]) ? item[key].trim() : null));
}

function countDistinct(values: ReadonlyArray<string | null>): number {
  return new Set(values.filter((v): v is string => v !== null)).size;
}

/**
 * Normalized Gini–Simpson diversity over known values:
 *   λ = Σ pᵢ²  →  d = (1 − λ) / (1 − 1/n)
 * where n is the count of items with a known value. The 1/(1−1/n)
 * rescaling makes a perfectly mixed window score exactly 1 regardless of
 * window size (raw 1 − λ tops out at 1 − 1/n), while a monotone window
 * still scores exactly 0. Returns null when no value is known, 0 when only
 * one distinct value exists (there is nothing to be diverse across).
 */
function normalizedSimpsonDiversity(
  values: ReadonlyArray<string | null>,
): number | null {
  const counts = new Map<string, number>();
  let knownCount = 0;
  for (const v of values) {
    if (v === null) continue;
    knownCount++;
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  if (knownCount === 0) return null;
  if (knownCount < 2) return 0;
  let lambda = 0;
  for (const c of counts.values()) {
    const p = c / knownCount;
    lambda += p * p;
  }
  return (1 - lambda) / (1 - 1 / knownCount);
}

/** Share of the whole list held by the single most common known value. */
function topShare(
  values: ReadonlyArray<string | null>,
  itemCount: number,
): number {
  if (itemCount === 0) return 0;
  const counts = new Map<string, number>();
  for (const v of values) {
    if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let max = 0;
  for (const c of counts.values()) max = Math.max(max, c);
  return max / itemCount;
}

/** Fraction of adjacent pairs that share one non-null value. */
function adjacentRepeatRate(values: ReadonlyArray<string | null>): number {
  if (values.length < 2) return 0;
  let repeats = 0;
  for (let i = 1; i < values.length; i++) {
    if (values[i] !== null && values[i] === values[i - 1]) repeats++;
  }
  return repeats / (values.length - 1);
}

/** Longest run of consecutive items sharing one non-null value. */
function maxConsecutiveRun(values: ReadonlyArray<string | null>): number {
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const v of values) {
    if (v !== null && v === prev) {
      run++;
    } else {
      run = v === null ? 0 : 1;
    }
    prev = v;
    best = Math.max(best, run);
  }
  return best;
}

function windowReport(
  items: readonly FeedDiversityItem[],
  start: number,
  size: number,
): FeedDiversityWindowReport {
  const slice = items.slice(start, start + size);
  const sellers = facetValues(slice, 'sellerId');
  const brands = facetValues(slice, 'brand');
  const categories = facetValues(slice, 'category');

  const sellerDiversity = normalizedSimpsonDiversity(sellers);
  const brandDiversity = normalizedSimpsonDiversity(brands);
  const categoryDiversity = normalizedSimpsonDiversity(categories);
  const sellerClusterPenalty = adjacentRepeatRate(sellers);

  // Coverage-weighted Gini–Simpson mix. A facet with zero known values in
  // this window is excluded entirely (its weight redistributes); a partially
  // known facet contributes proportionally to how much of the window it
  // describes.
  let weightSum = 0;
  let acc = 0;
  const facets: Array<{
    weight: number;
    knownCount: number;
    diversity: number | null;
  }> = [
    {
      weight: FACET_WEIGHTS.seller,
      knownCount: sellers.filter((v) => v !== null).length,
      diversity: sellerDiversity,
    },
    {
      weight: FACET_WEIGHTS.brand,
      knownCount: brands.filter((v) => v !== null).length,
      diversity: brandDiversity,
    },
    {
      weight: FACET_WEIGHTS.category,
      knownCount: categories.filter((v) => v !== null).length,
      diversity: categoryDiversity,
    },
  ];
  for (const facet of facets) {
    if (facet.knownCount === 0 || facet.diversity === null) continue;
    const effectiveWeight =
      facet.weight * (facet.knownCount / Math.max(1, slice.length));
    weightSum += effectiveWeight;
    acc += effectiveWeight * facet.diversity;
  }
  const base = weightSum > 0 ? acc / weightSum : 0;
  const score = Math.max(0, base - sellerClusterPenalty);

  return {
    start,
    size: slice.length,
    distinctSellers: countDistinct(sellers),
    distinctBrands: countDistinct(brands),
    distinctCategories: countDistinct(categories),
    sellerDiversity,
    brandDiversity,
    categoryDiversity,
    sellerClusterPenalty: Number(sellerClusterPenalty.toFixed(6)),
    score: Number(score.toFixed(6)),
  };
}

function mean(values: Array<number | null>): number | null {
  const knownValues = values.filter((v): v is number => v !== null);
  if (knownValues.length === 0) return null;
  return knownValues.reduce((a, b) => a + b, 0) / knownValues.length;
}

function round(value: number | null): number | null {
  return value === null ? null : Number(value.toFixed(6));
}

/**
 * Measure the intra-list diversity of an ordered, already-served item list.
 * Pure and deterministic — same input, same report.
 */
export function feedDiversity(
  items: readonly FeedDiversityItem[],
  opts: FeedDiversityOptions = {},
): FeedDiversityReport {
  const windowSize = Math.max(
    1,
    Math.trunc(opts.windowSize ?? DEFAULT_WINDOW_SIZE),
  );

  if (items.length === 0) {
    return {
      schema: 'feed-diversity/v1',
      itemCount: 0,
      windowSize,
      windowCount: 0,
      coverage: { seller: 0, brand: 0, category: 0 },
      meanDistinctSellers: 0,
      meanDistinctBrands: 0,
      meanDistinctCategories: 0,
      meanSellerDiversity: null,
      meanBrandDiversity: null,
      meanCategoryDiversity: null,
      meanSellerClusterPenalty: 0,
      topSellerShare: 0,
      topBrandShare: 0,
      topCategoryShare: 0,
      maxConsecutiveSameSeller: 0,
      maxConsecutiveSameBrand: 0,
      maxConsecutiveSameCategory: 0,
      score: null,
      worstWindowScore: null,
      windows: [],
    };
  }

  // Full windows slide by 1; a list shorter than the window is measured as
  // a single partial window rather than dropped.
  const starts: number[] =
    items.length <= windowSize
      ? [0]
      : Array.from({ length: items.length - windowSize + 1 }, (_, i) => i);
  const windows = starts.map((start) =>
    windowReport(items, start, Math.min(windowSize, items.length - start)),
  );

  const sellers = facetValues(items, 'sellerId');
  const brands = facetValues(items, 'brand');
  const categories = facetValues(items, 'category');

  const slotLabels = new Set<string>();
  for (const item of items) {
    if (known(item.slot)) slotLabels.add(item.slot.trim());
  }
  const slots: FeedDiversityReport['slots'] =
    slotLabels.size > 0 ? {} : undefined;
  if (slots) {
    for (const label of slotLabels) {
      const slice = items
        .filter((item) => item.slot === label)
        .map((item) => ({ ...item, slot: undefined }));
      const sub = feedDiversity(slice, opts);
      slots[label] = {
        itemCount: slice.length,
        score: sub.score,
        topSellerShare: sub.topSellerShare,
      };
    }
  }

  const windowScores = windows.map((w) => w.score);

  return {
    schema: 'feed-diversity/v1',
    itemCount: items.length,
    windowSize,
    windowCount: windows.length,
    coverage: {
      seller: Number(
        (sellers.filter((v) => v !== null).length / items.length).toFixed(6),
      ),
      brand: Number(
        (brands.filter((v) => v !== null).length / items.length).toFixed(6),
      ),
      category: Number(
        (categories.filter((v) => v !== null).length / items.length).toFixed(
          6,
        ),
      ),
    },
    meanDistinctSellers: Number(
      (windows.reduce((a, w) => a + w.distinctSellers, 0) / windows.length).toFixed(6),
    ),
    meanDistinctBrands: Number(
      (windows.reduce((a, w) => a + w.distinctBrands, 0) / windows.length).toFixed(6),
    ),
    meanDistinctCategories: Number(
      (windows.reduce((a, w) => a + w.distinctCategories, 0) / windows.length).toFixed(6),
    ),
    meanSellerDiversity: round(mean(windows.map((w) => w.sellerDiversity))),
    meanBrandDiversity: round(mean(windows.map((w) => w.brandDiversity))),
    meanCategoryDiversity: round(mean(windows.map((w) => w.categoryDiversity))),
    meanSellerClusterPenalty: Number(
      (
        windows.reduce((a, w) => a + w.sellerClusterPenalty, 0) /
        windows.length
      ).toFixed(6),
    ),
    topSellerShare: Number(topShare(sellers, items.length).toFixed(6)),
    topBrandShare: Number(topShare(brands, items.length).toFixed(6)),
    topCategoryShare: Number(topShare(categories, items.length).toFixed(6)),
    maxConsecutiveSameSeller: maxConsecutiveRun(sellers),
    maxConsecutiveSameBrand: maxConsecutiveRun(brands),
    maxConsecutiveSameCategory: maxConsecutiveRun(categories),
    score: round(mean(windowScores)),
    worstWindowScore: round(Math.min(...windowScores)),
    windows,
    ...(slots ? { slots } : {}),
  };
}
