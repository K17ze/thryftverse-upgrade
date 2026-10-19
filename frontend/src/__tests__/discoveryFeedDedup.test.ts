import { describe, expect, it } from 'vitest';
import type { Listing } from '../domain';
import { assembleDiscoveryFeed, mergeRankedWithBackfill } from '../utils/discoveryFeedAssembly';

const listing = (id: string, extra: Partial<Listing> = {}): Listing =>
  ({
    id,
    sellerId: `seller-${id}`,
    title: `Listing ${id}`,
    images: ['https://img.test/x.jpg'],
    ...extra,
  }) as unknown as Listing;

const listingIds = (units: ReturnType<typeof assembleDiscoveryFeed>) =>
  units.filter((u) => u.type === 'listing').map((u) => u.id);

describe('assembleDiscoveryFeed — listing dedup', () => {
  it('renders a duplicated listing id exactly once', () => {
    // Mixed recommendation/cursor sources can serve the same listing twice;
    // the feed must never render duplicate tiles.
    const units = assembleDiscoveryFeed(
      [listing('a'), listing('b'), listing('a'), listing('c'), listing('b')],
      2,
    );
    expect(listingIds(units)).toEqual(['listing:a', 'listing:b', 'listing:c']);
  });

  it('preserves first-occurrence ordering', () => {
    const units = assembleDiscoveryFeed(
      [listing('x'), listing('a'), listing('x')],
      2,
    );
    expect(listingIds(units)).toEqual(['listing:x', 'listing:a']);
  });

  it('produces stable unique unit ids for a mixed listing set', () => {
    const units = assembleDiscoveryFeed(
      [listing('a'), listing('a'), listing('b')],
      2,
    );
    const ids = units.map((u) => u.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('mergeRankedWithBackfill — personalised feed never dead-ends', () => {
  const ids = (items: Listing[]) => items.map((item) => item.id);

  it('keeps the ranked slate first and continues with unseen cursor listings', () => {
    const merged = mergeRankedWithBackfill(
      [listing('r1'), listing('r2')],
      [listing('c1'), listing('r2'), listing('c2')],
    );
    expect(ids(merged)).toEqual(['r1', 'r2', 'c1', 'c2']);
  });

  it('falls back to the cursor alone when no slate was served', () => {
    const cursor = [listing('c1'), listing('c2')];
    expect(mergeRankedWithBackfill([], cursor)).toBe(cursor);
  });

  it('grows as the cursor pages in, without reordering what is already placed', () => {
    const ranked = [listing('r1'), listing('r2')];
    const page1 = mergeRankedWithBackfill(ranked, [listing('c1')]);
    const page2 = mergeRankedWithBackfill(ranked, [listing('c1'), listing('c2'), listing('c3')]);
    expect(ids(page2).slice(0, page1.length)).toEqual(ids(page1));
    expect(ids(page2)).toEqual(['r1', 'r2', 'c1', 'c2', 'c3']);
  });
});
