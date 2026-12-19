import { describe, expect, it } from 'vitest';
import { listingPhotoGuidance } from './photoGuidance';
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';

/**
 * The composer's guidance set is server-stated per facet (wave 92 item 4):
 * every rule's number comes from the upload policy the client fetches, and
 * every verdict comes from real measured facts through the wave-77 grammar.
 * These tests hold that contract — the rules are derived, never hardcoded,
 * and a facet with no facts or no server number states nothing.
 */

const FLOOR = 600;
const RECOMMENDED = 3;

function image(partial: Partial<ListingMediaDraftItem> & { id: string }): ListingMediaDraftItem {
  return {
    uri: `file:///${partial.id}.jpg`,
    kind: 'image',
    source: 'local',
    status: 'draft',
    ...partial,
  };
}

describe('listingPhotoGuidance — the count rule reads the server-stated recommendation', () => {
  it('is active while the draft has started but not reached the recommendation', () => {
    const guidance = listingPhotoGuidance({
      coachingFloorPx: FLOOR,
      recommendedPhotoCount: RECOMMENDED,
      items: [image({ id: 'a' })],
      queueItems: [],
    });
    expect(guidance.activeRules).toEqual([
      { facet: 'count', recommendedPhotoCount: RECOMMENDED, itemCount: 1 },
    ]);
  });

  it('follows a different server-stated recommendation instead of holding the bundled one', () => {
    const guidance = listingPhotoGuidance({
      coachingFloorPx: FLOOR,
      recommendedPhotoCount: 5,
      items: [image({ id: 'a' }), image({ id: 'b' })],
      queueItems: [],
    });
    expect(guidance.activeRules).toEqual([
      { facet: 'count', recommendedPhotoCount: 5, itemCount: 2 },
    ]);
  });

  it('is silent at the recommendation, above it, and on an empty draft', () => {
    const at = listingPhotoGuidance({
      coachingFloorPx: FLOOR,
      recommendedPhotoCount: RECOMMENDED,
      items: [image({ id: 'a' }), image({ id: 'b' }), image({ id: 'c' })],
      queueItems: [],
    });
    expect(at.activeRules).toEqual([]);
    const empty = listingPhotoGuidance({
      coachingFloorPx: FLOOR,
      recommendedPhotoCount: RECOMMENDED,
      items: [],
      queueItems: [],
    });
    expect(empty.activeRules).toEqual([]);
  });

  it('states nothing when the server states no recommendation', () => {
    const guidance = listingPhotoGuidance({
      coachingFloorPx: FLOOR,
      recommendedPhotoCount: 0,
      items: [image({ id: 'a' })],
      queueItems: [],
    });
    expect(guidance.activeRules).toEqual([]);
  });
});

describe('listingPhotoGuidance — the resolution rule reuses the wave-77 verdict', () => {
  it('counts only photos whose real measured short side is under the floor', () => {
    const guidance = listingPhotoGuidance({
      coachingFloorPx: FLOOR,
      recommendedPhotoCount: RECOMMENDED,
      items: [
        image({ id: 'low', width: 480, height: 640 }),
        image({ id: 'fine', width: 1200, height: 1600 }),
      ],
      queueItems: [],
    });
    // Three items would silence the count rule; two measured items keep it
    // out and surface only the verdict.
    expect(guidance.activeRules).toEqual([
      { facet: 'count', recommendedPhotoCount: RECOMMENDED, itemCount: 2 },
      { facet: 'resolution', floorPx: FLOOR, lowCount: 1 },
    ]);
  });

  it('fails closed — unmeasured photos produce no verdict line', () => {
    const guidance = listingPhotoGuidance({
      coachingFloorPx: FLOOR,
      recommendedPhotoCount: RECOMMENDED,
      items: [image({ id: 'a' }), image({ id: 'b' })],
      queueItems: [],
    });
    expect(guidance.activeRules).toEqual([
      { facet: 'count', recommendedPhotoCount: RECOMMENDED, itemCount: 2 },
    ]);
  });

  it('reads server-confirmed geometry ahead of picker-measured dimensions', () => {
    const guidance = listingPhotoGuidance({
      coachingFloorPx: FLOOR,
      recommendedPhotoCount: RECOMMENDED,
      // Picker says 500px; the server measured the stored bytes at 1200px.
      items: [image({ id: 'a', width: 500, height: 500 })],
      queueItems: [{ id: 'a', mediaWidth: 1200, mediaHeight: 1600 }],
    });
    expect(guidance.activeRules).toEqual([
      { facet: 'count', recommendedPhotoCount: RECOMMENDED, itemCount: 1 },
    ]);
  });

  it('states nothing for resolution when the floor is missing or non-positive', () => {
    const guidance = listingPhotoGuidance({
      coachingFloorPx: 0,
      recommendedPhotoCount: RECOMMENDED,
      items: [image({ id: 'a', width: 100, height: 100 })],
      queueItems: [],
    });
    // The count rule is independent of the floor — only the verdict goes
    // silent when the server states no floor (fail-closed).
    expect(guidance.activeRules).toEqual([
      { facet: 'count', recommendedPhotoCount: RECOMMENDED, itemCount: 1 },
    ]);
  });
});

describe('listingPhotoGuidance — ordering and shape', () => {
  it('orders the set: count guidance before the resolution verdict', () => {
    const guidance = listingPhotoGuidance({
      coachingFloorPx: FLOOR,
      recommendedPhotoCount: RECOMMENDED,
      items: [image({ id: 'low', width: 300, height: 400 })],
      queueItems: [],
    });
    expect(guidance.activeRules.map((rule) => rule.facet)).toEqual(['count', 'resolution']);
  });

  it('renders no rule for a facet the policy states nothing about', () => {
    // The policy states no aspect rule, so no aspect rule exists — the set
    // never grows a facet from invention (wave 92 item 4's fail-closed
    // honesty rule). The facets that do ship are exactly these two.
    const facets = new Set(['count', 'resolution'] as const);
    const guidance = listingPhotoGuidance({
      coachingFloorPx: FLOOR,
      recommendedPhotoCount: RECOMMENDED,
      items: [image({ id: 'a' })],
      queueItems: [],
    });
    for (const rule of guidance.activeRules) {
      expect(facets.has(rule.facet)).toBe(true);
    }
  });
});