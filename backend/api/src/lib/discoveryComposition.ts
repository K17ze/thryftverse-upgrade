import { REACH_LIMITED_MULTIPLIER } from './sellerReach.js';

/**
 * Constrained composition + candidate scoring for /feed/discover (§4.6).
 *
 * Extracted from routes/feed.ts so the mixer is a pure, unit-testable
 * function and the feed-diversity eval (scripts/run-feed-diversity-eval.ts)
 * exercises the REAL composition path over the fixture corpus instead of a
 * re-implementation that can silently drift from production behaviour.
 *
 * The composition contract (unchanged from the inline route version):
 *   • Sort by score desc, createdAt desc tiebreak
 *   • Max DISCOVER_MAX_CONSECUTIVE_SAME_TYPE consecutive same-type units
 *   • Max DISCOVER_MAX_SELLER_RATIO share of placed units per seller
 *   • Freshness floor: prefer a <24h item inside the first
 *     DISCOVER_FRESHNESS_FLOOR_FIRST_N placements until one lands
 *   • Relaxation: when no candidate satisfies the constraints, the
 *     highest-scored remaining candidate is placed so the feed never starves
 */

/** The minimal candidate shape the composition pass reads. Callers attach
 *  their own payload fields (mediaAspectRatio, data, …) via the generic. */
export interface DiscoveryCompositionCandidate {
  type: string;
  id: string;
  createdAt: string;
  sellerId: string | null;
  score: number;
  reasonCodes: string[];
}

export const DISCOVER_MAX_CONSECUTIVE_SAME_TYPE = 3;
export const DISCOVER_MAX_SELLER_RATIO = 0.3;
export const DISCOVER_FRESHNESS_WINDOW_MS = 24 * 60 * 60 * 1000;
export const DISCOVER_FRESHNESS_FLOOR_FIRST_N = 10;

/**
 * Freshness+quality score for a listing candidate on /feed/discover.
 * `now` is injected (epoch ms) so callers — including the eval harness —
 * control the clock and stays deterministic.
 */
export function scoreDiscoverListingCandidate(
  input: {
    createdAt: string;
    hasImages: boolean;
    brand: string | null;
    category: string | null;
    sellerReachState: string;
  },
  now: number,
): { score: number; reasonCodes: string[] } {
  const ageHours = Math.max(
    0,
    (now - new Date(input.createdAt).getTime()) / (60 * 60 * 1000),
  );
  const freshness = Math.exp(-ageHours / 168); // 1-week half-life
  const hasImages = input.hasImages ? 0.15 : 0;
  const hasBrand = input.brand ? 0.05 : 0;
  const hasCategory = input.category ? 0.05 : 0;
  const baseScore = Math.min(
    1,
    0.6 * freshness + hasImages + hasBrand + hasCategory,
  );
  // Reach demotion: 'limited' sellers keep 30% of scored distribution.
  const score =
    input.sellerReachState === 'limited'
      ? baseScore * REACH_LIMITED_MULTIPLIER
      : baseScore;
  return {
    score,
    reasonCodes: ['recent_listing', freshness > 0.5 ? 'fresh' : 'evergreen'],
  };
}

/**
 * Greedily places up to `limit` candidates under the composition constraints.
 * Pure: sorts a copy (the input array is not mutated), reads `opts.now` for
 * the freshness window, and augments `reasonCodes` with composition context
 * (`type_diversity_boundary`, `seller_concentration_near_cap`,
 * `freshness_floor_satisfied`) exactly as the inline route version did.
 */
export function composeDiscoveryPage<T extends DiscoveryCompositionCandidate>(
  candidates: T[],
  opts: { limit: number; now: number },
): T[] {
  const { limit, now } = opts;

  // Sort by score descending, then by createdAt descending as a tiebreaker.
  // We then greedily pick from this ranked list while enforcing constraints.
  const remaining = [...candidates].sort(
    (a, b) =>
      b.score - a.score ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  const placed: T[] = [];
  const sellerCounts = new Map<string, number>();
  let consecutiveType: string | null = null;
  let consecutiveCount = 0;
  let freshPlacedInFirstN = 0;

  while (placed.length < limit && remaining.length > 0) {
    let pickedIndex = -1;

    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i];

      // Constraint 1: max consecutive same-type
      if (
        candidate.type === consecutiveType &&
        consecutiveCount >= DISCOVER_MAX_CONSECUTIVE_SAME_TYPE
      ) {
        continue;
      }

      // Constraint 2: max 30% same-seller listings in the page
      if (candidate.sellerId) {
        const currentSellerCount = sellerCounts.get(candidate.sellerId) ?? 0;
        const projectedListingCount = placed.length + 1;
        if (
          currentSellerCount / projectedListingCount >=
          DISCOVER_MAX_SELLER_RATIO
        ) {
          continue;
        }
      }

      // Constraint 3: freshness floor — if we're in the first N and no fresh
      // item has been placed yet, prefer a fresh candidate.
      if (
        placed.length < DISCOVER_FRESHNESS_FLOOR_FIRST_N &&
        freshPlacedInFirstN === 0
      ) {
        const isFresh =
          now - new Date(candidate.createdAt).getTime() <
          DISCOVER_FRESHNESS_WINDOW_MS;
        if (!isFresh) {
          // Skip non-fresh candidates only if there's still a fresh one available
          const hasFreshRemaining = remaining.some(
            (c) =>
              now - new Date(c.createdAt).getTime() <
              DISCOVER_FRESHNESS_WINDOW_MS,
          );
          if (hasFreshRemaining) {
            continue;
          }
        }
      }

      pickedIndex = i;
      break;
    }

    // If no candidate satisfied all constraints, relax: pick the
    // highest-scored remaining candidate to avoid starving the feed.
    if (pickedIndex === -1) {
      pickedIndex = 0;
    }

    const picked = remaining[pickedIndex];
    remaining.splice(pickedIndex, 1);

    // Track consecutive type
    if (picked.type === consecutiveType) {
      consecutiveCount++;
    } else {
      consecutiveType = picked.type;
      consecutiveCount = 1;
    }

    // Track seller concentration
    if (picked.sellerId) {
      sellerCounts.set(
        picked.sellerId,
        (sellerCounts.get(picked.sellerId) ?? 0) + 1,
      );
    }

    // Track freshness floor
    if (
      placed.length < DISCOVER_FRESHNESS_FLOOR_FIRST_N &&
      now - new Date(picked.createdAt).getTime() < DISCOVER_FRESHNESS_WINDOW_MS
    ) {
      freshPlacedInFirstN++;
    }

    // Augment reason codes with composition context
    const reasonCodes = [...picked.reasonCodes];
    if (consecutiveCount === DISCOVER_MAX_CONSECUTIVE_SAME_TYPE) {
      reasonCodes.push('type_diversity_boundary');
    }
    if (picked.sellerId) {
      const sellerPct =
        (sellerCounts.get(picked.sellerId) ?? 0) / (placed.length + 1);
      if (sellerPct >= DISCOVER_MAX_SELLER_RATIO * 0.8) {
        reasonCodes.push('seller_concentration_near_cap');
      }
    }
    if (
      placed.length < DISCOVER_FRESHNESS_FLOOR_FIRST_N &&
      freshPlacedInFirstN === 1
    ) {
      reasonCodes.push('freshness_floor_satisfied');
    }

    placed.push({
      ...picked,
      reasonCodes,
    });
  }

  return placed;
}
