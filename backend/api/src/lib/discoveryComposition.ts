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
/**
 * Hard ceiling on a same-type run under relaxation. Tier 1 of the relaxation
 * ladder yields to the consecutive-type cap so the seller cap stays intact —
 * but unbounded, that degenerates into a wall of one type (measured: ten
 * consecutive looks on a two-type pool). Twice the soft cap tolerates a long
 * run when the constraints genuinely corner the mixer, and no more.
 */
export const DISCOVER_MAX_CONSECUTIVE_SAME_TYPE_HARD =
  DISCOVER_MAX_CONSECUTIVE_SAME_TYPE * 2;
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
 * Would placing `candidate` from `sellerId` push that seller's share of the
 * projected page over the concentration cap?
 *
 * The cap binds on the share the page WOULD have after this placement. The
 * previous check read the pre-placement share (current / projected) against
 * the cap, so a seller sitting just under 30% could still be placed again and
 * cross it — measured 5/14 = 35.7% from one seller on a mixed-type pool.
 * Below 1/ratio placements the cap cannot bind without emptying the page (a
 * single item is already over 30%), so the first few placements stay exempt —
 * the same best-effort window the old check had, now without the leak.
 */
function isSellerCapBlocked(
  sellerId: string | null,
  currentSellerCount: number,
  projectedListingCount: number,
): boolean {
  if (!sellerId) return false;
  const capCanBind = projectedListingCount * DISCOVER_MAX_SELLER_RATIO >= 1;
  return capCanBind &&
    (currentSellerCount + 1) / projectedListingCount > DISCOVER_MAX_SELLER_RATIO;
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

  const isTypeBlocked = (candidate: T): boolean =>
    candidate.type === consecutiveType &&
    consecutiveCount >= DISCOVER_MAX_CONSECUTIVE_SAME_TYPE;

  const sellerCountOf = (candidate: T): number =>
    candidate.sellerId ? sellerCounts.get(candidate.sellerId) ?? 0 : 0;

  const isSellerBlocked = (candidate: T): boolean =>
    isSellerCapBlocked(
      candidate.sellerId,
      sellerCountOf(candidate),
      placed.length + 1,
    );

  /** The freshness floor: in the first N placements, a non-fresh candidate
   *  yields to any fresh one that is still available. */
  const isFreshnessBlocked = (candidate: T): boolean => {
    if (placed.length >= DISCOVER_FRESHNESS_FLOOR_FIRST_N || freshPlacedInFirstN > 0) {
      return false;
    }
    const isFresh =
      now - new Date(candidate.createdAt).getTime() < DISCOVER_FRESHNESS_WINDOW_MS;
    if (isFresh) return false;
    return remaining.some(
      (c) => now - new Date(c.createdAt).getTime() < DISCOVER_FRESHNESS_WINDOW_MS,
    );
  };

  while (placed.length < limit && remaining.length > 0) {
    let pickedIndex = -1;

    // Main scan: the highest-scored candidate that satisfies every constraint.
    for (let i = 0; i < remaining.length; i++) {
      if (
        !isTypeBlocked(remaining[i]) &&
        !isSellerBlocked(remaining[i]) &&
        !isFreshnessBlocked(remaining[i])
      ) {
        pickedIndex = i;
        break;
      }
    }

    // No candidate satisfied every constraint. Relax in order of least harm —
    // the feed must never starve, but a relaxed page still keeps the
    // constraints that protect marketplace fairness:
    //   Tier 1 — candidates blocked ONLY by the consecutive-type cap, and
    //     only while the run stays under the hard ceiling. Placing one keeps
    //     the seller cap intact: a type run is monotony, seller concentration
    //     is a fairness defect, and the blind top-scorer relaxation always
    //     fed the dominant seller through the gap.
    //   Tier 2 — the highest-scored remaining candidate (the original
    //     behaviour) when even tier 1 is empty.
    if (pickedIndex === -1) {
      const runWouldStayBounded =
        consecutiveCount + 1 <= DISCOVER_MAX_CONSECUTIVE_SAME_TYPE_HARD;
      if (runWouldStayBounded) {
        for (let i = 0; i < remaining.length; i++) {
          const candidate = remaining[i];
          if (
            isTypeBlocked(candidate) &&
            !isSellerBlocked(candidate) &&
            !isFreshnessBlocked(candidate)
          ) {
            pickedIndex = i;
            break;
          }
        }
      }
    }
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
