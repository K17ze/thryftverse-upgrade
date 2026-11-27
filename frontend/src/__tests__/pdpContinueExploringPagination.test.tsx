/**
 * PDP "Explore more" rail continuation (useContinueExploringFeed).
 *
 * The GET /listings/:id/recommendations continue_exploring section already
 * keyset-pages and returns a nextCursor, but the rail used to render one page
 * and stop. These cover the client half of that cursor contract, mirroring the
 * validated home-feed pagination suite:
 *
 *  - the rail seeds from the first page the query delivered and only claims a
 *    continuation when the backend actually handed back a cursor;
 *  - a continuation carries the server cursor, appends the next window, and
 *    never repeats an item when a shifted pool overlaps;
 *  - `hasMore` is read from the returned cursor, never assumed: a page with no
 *    nextCursor ends the feed and triggers no further request;
 *  - a failed page keeps every loaded tile on screen and reports only through
 *    `error` — the rail is never blanked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const fetchRecommendationsMock = vi.hoisted(() => vi.fn());
vi.mock('../platform/product/recommendationService', () => ({
  fetchRecommendations: fetchRecommendationsMock,
}));

import {
  useContinueExploringFeed,
  mergeSectionItems,
} from '../hooks/itemDetail/useContinueExploringFeed';
import type { RecommendationItem } from '../platform/product';

type FeedValue = NonNullable<ReturnType<typeof useContinueExploringFeed>>;
type Section = Parameters<typeof useContinueExploringFeed>[0];

const listing = (id: string): RecommendationItem =>
  ({ id, title: `Item ${id}`, type: 'listing' } as unknown as RecommendationItem);

const section = (ids: string[], nextCursor?: string): Section => ({
  key: 'continue_exploring',
  title: 'Explore more',
  personalised: false,
  items: ids.map(listing),
  nextCursor,
});

const response = (ids: string[], nextCursor?: string) => ({
  listingId: 'listing-1',
  sections: [section(ids, nextCursor)],
});

let latest!: FeedValue;
let seed: Section;
const Probe = () => {
  latest = useContinueExploringFeed(seed, 'listing-1')!;
  return null;
};

const mount = async () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Probe />);
  });
  return renderer;
};

const ids = () => latest.section.items.map((i) => i.id);
const requests = () => fetchRecommendationsMock.mock.calls.map((c) => c[0] as { cursor?: string; sections?: string[] });

describe('useContinueExploringFeed — PDP rail continuation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('seeds from the first page and only offers more when a cursor was returned', async () => {
    seed = section(['a1', 'a2', 'a3'], 'c1');
    const renderer = await mount();

    expect(ids()).toEqual(['a1', 'a2', 'a3']);
    expect(latest.hasMore).toBe(true);
    expect(latest.isPaginating).toBe(false);

    await act(async () => {
      await latest.loadMore();
    });

    expect(ids()).toEqual(['a1', 'a2', 'a3']);
    // The request carried the server cursor and asked for this one section only.
    const req = requests()[0];
    expect(req.cursor).toBe('c1');
    expect(req.sections).toEqual(['continue_exploring']);
    act(() => renderer.unmount());
  });

  it('appends the next window and advances the cursor until it runs out', async () => {
    seed = section(['a1', 'a2'], 'c1');
    fetchRecommendationsMock
      .mockImplementationOnce(() => Promise.resolve(response(['b1', 'b2'], 'c2')))
      .mockImplementationOnce(() => Promise.resolve(response(['c1x'])));

    const renderer = await mount();

    await act(async () => {
      await latest.loadMore();
    });
    expect(ids()).toEqual(['a1', 'a2', 'b1', 'b2']);
    expect(latest.hasMore).toBe(true);

    await act(async () => {
      await latest.loadMore();
    });
    expect(ids()).toEqual(['a1', 'a2', 'b1', 'b2', 'c1x']);
    // No nextCursor returned means the feed has honestly ended.
    expect(latest.hasMore).toBe(false);
    expect(requests()[1].cursor).toBe('c2');
    act(() => renderer.unmount());
  });

  it('never repeats a tile when a shifted window overlaps the loaded one', async () => {
    seed = section(['a1', 'a2'], 'c1');
    fetchRecommendationsMock.mockImplementationOnce(() => Promise.resolve(response(['a2', 'b1'])));

    const renderer = await mount();
    await act(async () => {
      await latest.loadMore();
    });

    expect(ids()).toEqual(['a1', 'a2', 'b1']);
    act(() => renderer.unmount());
  });

  it('makes no request at all when the first page returned no cursor', async () => {
    seed = section(['a1', 'a2']);
    const renderer = await mount();

    expect(latest.hasMore).toBe(false);
    const calls = fetchRecommendationsMock.mock.calls.length;
    await act(async () => {
      await latest.loadMore();
    });
    expect(fetchRecommendationsMock.mock.calls.length).toBe(calls);
    act(() => renderer.unmount());
  });

  it('keeps every loaded tile on a failed page and reports only through error', async () => {
    seed = section(['a1', 'a2'], 'c1');
    fetchRecommendationsMock.mockImplementationOnce(() => Promise.reject(new Error('boom')));

    const renderer = await mount();
    await act(async () => {
      await latest.loadMore();
    });

    expect(ids()).toEqual(['a1', 'a2']);
    expect(latest.error).toBeTruthy();
    expect(latest.isPaginating).toBe(false);
    // hasMore stays true after a failed page so the retry control is real.
    expect(latest.hasMore).toBe(true);

    // Swiping the rail past a page that already failed is not a reason to ask
    // for it again; the footer's retry is.
    const callsAfterFailure = fetchRecommendationsMock.mock.calls.length;
    await act(async () => {
      await latest.loadMore();
      await latest.loadMore();
    });
    expect(fetchRecommendationsMock.mock.calls.length).toBe(callsAfterFailure);

    fetchRecommendationsMock.mockImplementationOnce(() =>
      Promise.resolve(response(['b1'])),
    );
    await act(async () => {
      await latest.retryPage();
    });
    expect(ids()).toEqual(['a1', 'a2', 'b1']);
    expect(latest.error).toBeNull();
    act(() => renderer.unmount());
  });
});

describe('mergeSectionItems', () => {
  it('appends new ids and drops overlaps without mutating inputs', () => {
    const existing = [listing('a1'), listing('a2')];
    const incoming = [listing('a2'), listing('b1')];
    const merged = mergeSectionItems(existing, incoming);
    expect(merged.map((i) => i.id)).toEqual(['a1', 'a2', 'b1']);
    expect(existing.map((i) => i.id)).toEqual(['a1', 'a2']);
  });

  it('returns the incoming page untouched when there is nothing loaded yet', () => {
    const merged = mergeSectionItems([], [listing('x1'), listing('x2')]);
    expect(merged.map((i) => i.id)).toEqual(['x1', 'x2']);
  });
});
