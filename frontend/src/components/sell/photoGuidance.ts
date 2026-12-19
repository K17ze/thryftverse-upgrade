/**
 * The composer's ordered photo-guidance set — one owner for the sell-side
 * guidance grammar (eBay 6.280 audit, wave 92 item 4: "ordered per-facet
 * rules reusing the wave-77 verdict grammar").
 *
 * Every rule here is SERVER-STATED (the number comes from the upload policy
 * the client already fetches — `ListingMediaSpec`) or VERIFIABLY
 * CLIENT-COMPUTED from real facts (the draft's real contents, real measured
 * dimensions). No invented ML verdicts, no inferred quality scores: the
 * guidance says what the policy states and what the pixels measure, nothing
 * else.
 *
 * The facets, honestly:
 *   - count — the server-stated recommended minimum, checked against the
 *     draft's real photo count. Active while the seller has started but not
 *     reached it. (The server-stated MAXIMUM is a different rule with a
 *     different owner: the studio's "N of M" counter and its limit line
 *     already state it with the policy's own number — re-stating it here
 *     would be the same sentence twice.)
 *   - resolution — the server-stated soft coaching floor, with the wave-77
 *     verdict: the count of photos whose REAL measured short side
 *     (server-confirmed geometry when present, picker-measured otherwise)
 *     falls under the floor. Fail-closed exactly as that grammar is: a photo
 *     with no measured dimensions produces no verdict and is never counted.
 *   - aspect — NOT SHIPPED, and the omission is the point: the upload policy
 *     states no aspect rule, and inventing one ("prefer 3:4") would be a
 *     rule with no source behind it. A facet joins this set when the policy
 *     states a rule for it, not before.
 *
 * The verdict grammar is reused, not reimplemented: the resolution rule's
 * count comes from `countLowResolutionPhotos`, the module wave 77 wrote for
 * the fail-closed per-photo verdict.
 */
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';
import { countLowResolutionPhotos, type QueueGeometrySlice } from './photoQualityCoaching';

/** The facets this guidance set speaks for. */
export type PhotoGuidanceFacet = 'count' | 'resolution';

/** One active guidance rule — a server-stated number plus the real facts
 *  it is checked against. */
export type PhotoGuidanceRule =
  | {
      facet: 'count';
      /** Server-stated recommended photo count. */
      recommendedPhotoCount: number;
      /** Photos currently in the draft. */
      itemCount: number;
    }
  | {
      facet: 'resolution';
      /** Server-stated soft coaching floor (px, short side). */
      floorPx: number;
      /** Photos whose real measured short side is under the floor. */
      lowCount: number;
    };

export interface PhotoGuidance {
  /** The ordered active rules — the set the composer renders, in facet
   *  order (count guidance before the resolution verdict). Empty when
   *  nothing has something true to say about this draft. */
  activeRules: PhotoGuidanceRule[];
}

export interface PhotoGuidanceInput {
  /** Server-stated soft coaching floor (px, short side) —
   *  `ListingMediaSpec.coachingMinImageShortSide`. A non-positive floor
   *  states nothing (fail-closed). */
  coachingFloorPx: number;
  /** Server-stated recommended photo count —
   *  `ListingMediaSpec.recommendedPhotoCount`. */
  recommendedPhotoCount: number;
  /** The draft's real media items. */
  items: readonly ListingMediaDraftItem[];
  /** The upload queue's confirmed geometry (server-measured dimensions). */
  queueItems: readonly QueueGeometrySlice[];
}

/**
 * Derives the ordered, active guidance rules for the current draft. Pure —
 * the caller owns rendering; this owns which rules are true and in what
 * order they read.
 */
export function listingPhotoGuidance({
  coachingFloorPx,
  recommendedPhotoCount,
  items,
  queueItems,
}: PhotoGuidanceInput): PhotoGuidance {
  const activeRules: PhotoGuidanceRule[] = [];

  // Count — the seller has started and has not reached the server-stated
  // recommendation. An empty draft is not "below the recommendation", it is
  // no draft yet: the empty state owns that moment.
  const itemCount = items.length;
  if (
    Number.isFinite(recommendedPhotoCount) &&
    recommendedPhotoCount > 0 &&
    itemCount > 0 &&
    itemCount < recommendedPhotoCount
  ) {
    activeRules.push({ facet: 'count', recommendedPhotoCount, itemCount });
  }

  // Resolution — the wave-77 verdict over real measured dimensions. The
  // count is zero both when nothing measured exists and when everything
  // measured is fine; either way there is no line to render, so the rule is
  // inactive (fail-closed: no facts, no verdict).
  const lowResolutionCount = countLowResolutionPhotos(items, queueItems, coachingFloorPx);
  if (lowResolutionCount > 0) {
    activeRules.push({ facet: 'resolution', floorPx: coachingFloorPx, lowCount: lowResolutionCount });
  }

  return { activeRules };
}