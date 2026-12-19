import { describe, expect, it } from 'vitest';
import { countLowResolutionPhotos } from './photoQualityCoaching';
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';

/**
 * The composer's low-resolution verdict is a trust signal (§37.5): it renders
 * only from real measured dimensions against the server-stated floor. These
 * tests hold the fail-closed contract — no facts, no verdict — and the exact
 * boundary of the floor, so the line can never drift into fabricated coaching.
 */

const FLOOR = 600;

function image(partial: Partial<ListingMediaDraftItem> & { id: string }): ListingMediaDraftItem {
  return {
    uri: `file:///${partial.id}.jpg`,
    kind: 'image',
    source: 'local',
    status: 'draft',
    ...partial,
  };
}

describe('countLowResolutionPhotos — fail-closed on missing facts', () => {
  it('counts nothing when no photo has any measured dimension', () => {
    const items = [image({ id: 'a' }), image({ id: 'b' })];
    expect(countLowResolutionPhotos(items, [], FLOOR)).toBe(0);
  });

  it('counts nothing when the floor is missing or non-positive', () => {
    const items = [image({ id: 'a', width: 100, height: 100 })];
    expect(countLowResolutionPhotos(items, [], 0)).toBe(0);
    expect(countLowResolutionPhotos(items, [], Number.NaN)).toBe(0);
  });

  it('ignores non-finite and zero dimensions instead of treating them as low', () => {
    const items = [
      image({ id: 'a', width: 0, height: 0 }),
      image({ id: 'b', width: Number.NaN, height: 500 }),
      image({ id: 'c', width: 400, height: Number.POSITIVE_INFINITY }),
    ];
    expect(countLowResolutionPhotos(items, [], FLOOR)).toBe(0);
  });
});

describe('countLowResolutionPhotos — real measured facts', () => {
  it('counts a photo whose picker-measured short side is under the floor', () => {
    const items = [image({ id: 'a', width: 480, height: 640 })];
    expect(countLowResolutionPhotos(items, [], FLOOR)).toBe(1);
  });

  it('does not count a photo AT the floor — the boundary is inclusive-safe', () => {
    const items = [image({ id: 'a', width: 600, height: 600 })];
    expect(countLowResolutionPhotos(items, [], FLOOR)).toBe(0);
  });

  it('does not count photos above the floor on either axis', () => {
    const items = [
      image({ id: 'a', width: 1200, height: 900 }),
      image({ id: 'b', width: 900, height: 1200 }),
    ];
    expect(countLowResolutionPhotos(items, [], FLOOR)).toBe(0);
  });

  it('uses the SHORT side — a tall narrow image under the floor counts', () => {
    const items = [image({ id: 'a', width: 300, height: 2000 })];
    expect(countLowResolutionPhotos(items, [], FLOOR)).toBe(1);
  });

  it('prefers the server-confirmed geometry over picker dimensions', () => {
    // Picker reported 400×400, but the bytes the server stored measure
    // 1600×1200 after an upscale-free re-encode — the server's measurement
    // of the actual bytes wins, so no verdict line renders.
    const items = [image({ id: 'a', width: 400, height: 400 })];
    const queue = [{ id: 'a', mediaWidth: 1600, mediaHeight: 1200 }];
    expect(countLowResolutionPhotos(items, queue, FLOOR)).toBe(0);
  });

  it('falls back to picker dimensions when the queue carries no confirmed geometry', () => {
    const items = [image({ id: 'a', width: 400, height: 400 })];
    const queue = [{ id: 'a', mediaWidth: null, mediaHeight: null }];
    expect(countLowResolutionPhotos(items, queue, FLOOR)).toBe(1);
  });

  it('does not let a queue row for a different item decide this photo', () => {
    const items = [image({ id: 'a', width: 300, height: 300 })];
    const queue = [{ id: 'other', mediaWidth: 2000, mediaHeight: 2000 }];
    expect(countLowResolutionPhotos(items, queue, FLOOR)).toBe(1);
  });

  it('never coaches about videos — the verdict is about photos', () => {
    const items = [
      { ...image({ id: 'v', kind: 'video' as const, width: 100, height: 100 }) },
    ] as ListingMediaDraftItem[];
    expect(countLowResolutionPhotos(items, [], FLOOR)).toBe(0);
  });

  it('counts each low-resolution photo once across a mixed set', () => {
    const items = [
      image({ id: 'a', width: 480, height: 640 }), // low
      image({ id: 'b', width: 1200, height: 900 }), // fine
      image({ id: 'c' }), // unmeasured — excluded, never counted low
      { ...image({ id: 'd', kind: 'video' as const, width: 200, height: 200 }) },
      image({ id: 'e', width: 599, height: 800 }), // low by one pixel
    ];
    expect(countLowResolutionPhotos(items, [], FLOOR)).toBe(2);
  });
});