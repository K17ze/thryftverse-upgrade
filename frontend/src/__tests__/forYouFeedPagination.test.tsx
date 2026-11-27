/**
 * R20 — For You feed pagination (useForYouFeed).
 *
 * The home feed previously hard-stopped at a single 24-item slate. These
 * cover the client half of the cursor contract:
 *
 *  - a continuation appends the next window and never repeats a listing;
 *  - `hasMore` is taken from the backend, never assumed: when a page reports
 *    no more, no further request is made;
 *  - a failed page keeps the loaded feed on screen and reports only through
 *    `paginationError` — the feed is never blanked (mirrors FRESH-02);
 *  - a backend without a cursor (no `pagination`) keeps the old finite
 *    behaviour: `hasMore` stays false, nothing invented.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const fetchJsonMock = vi.hoisted(() => vi.fn());
vi.mock('../lib/apiClient', () => ({ fetchJson: fetchJsonMock }));

const storeState = vi.hoisted(() => ({
  currentUser: { id: 'u1' } as { id: string } | null,
}));
vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (s: typeof storeState) => unknown) => selector(storeState);
  useStore.getState = () => storeState;
  return { useStore };
});

vi.mock('../services/listingMapper', () => ({
  mapBackendListingToListing: (row: { id: string }) => ({
    id: row.id,
    sellerId: `seller-${row.id}`,
    title: `Listing ${row.id}`,
  }),
  isDisplayReadyListing: () => true,
}));
import { useForYouFeed } from '../hooks/useForYouFeed';

type HookValue = ReturnType<typeof useForYouFeed>;

const page = (
  ids: string[],
  requestId: string,
  pagination: { hasMore: boolean; nextCursor: number; limit: number },
) => ({
  source: 'decision_service',
  serveMode: 'personalized',
  intentVersion: 1,
  decision: {
    requestId,
    policyVersion: 'p1',
    featureSchemaVersion: 'f1',
    capabilityLevel: 'full',
    trainedModel: true,
    generatedAt: '2026-01-01T00:00:00Z',
    explorationRate: 0,
    coldStart: false,
    diagnostics: {},
  },
  items: ids.map((id, i) => ({
    listing: { id },
    score: 0.9 - i * 0.01,
    model: 'm1',
    policy: 'exploit' as const,
    position: i + 1,
    reasonCodes: [] as string[],
    componentScores: {},
  })),
  pagination,
});

let latest!: HookValue;
const Probe = () => {
  latest = useForYouFeed();
  return null;
};

const mount = async () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Probe />);
  });
  return renderer;
};

const ids = () => latest.listings.map((l) => l.id);
const requestedUrls = () => fetchJsonMock.mock.calls.map((c) => String(c[0]));

describe('useForYouFeed — pagination (R20)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storeState.currentUser = { id: 'u1' };
  });

  it('appends the next window and continues from the reported cursor', async () => {
    fetchJsonMock
      .mockImplementationOnce(() => Promise.resolve(page(['a1', 'a2', 'a3'], 'req-1', { hasMore: true, nextCursor: 3, limit: 24 })))
      .mockImplementationOnce(() => Promise.resolve(page(['b1', 'b2'], 'req-2', { hasMore: false, nextCursor: 5, limit: 24 })));

    const renderer = await mount();
    expect(ids()).toEqual(['a1', 'a2', 'a3']);
    expect(latest.hasMore).toBe(true);
    expect(latest.isPaginating).toBe(false);

    await act(async () => { await latest.loadNextPage(); });

    expect(ids()).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
    expect(latest.hasMore).toBe(false);
    // The continuation carried the server cursor, not a client guess.
    expect(requestedUrls()[1]).toContain('after=3');
    // Each item keeps the serve that produced it, for correct attribution.
    expect(latest.items.find((vm) => vm.listing.id === 'b1')?.serveRequestId).toBe('req-2');
    expect(latest.items.find((vm) => vm.listing.id === 'a1')?.serveRequestId).toBe('req-1');

    act(() => { renderer.unmount(); });
  });

  it('never repeats a listing when a shifted pool returns an overlap', async () => {
    fetchJsonMock
      .mockImplementationOnce(() => Promise.resolve(page(['a1', 'a2'], 'req-1', { hasMore: true, nextCursor: 2, limit: 24 })))
      .mockImplementationOnce(() => Promise.resolve(page(['a2', 'b1'], 'req-2', { hasMore: false, nextCursor: 3, limit: 24 })));

    const renderer = await mount();
    await act(async () => { await latest.loadNextPage(); });

    expect(ids()).toEqual(['a1', 'a2', 'b1']);
    act(() => { renderer.unmount(); });
  });

  it('requests nothing more once the feed honestly ends', async () => {
    fetchJsonMock.mockImplementation(() => Promise.resolve(page(['a1', 'a2'], 'req-1', { hasMore: false, nextCursor: 2, limit: 24 })));

    const renderer = await mount();
    expect(latest.hasMore).toBe(false);
    const callsAfterFirst = fetchJsonMock.mock.calls.length;

    await act(async () => { await latest.loadNextPage(); });
    await act(async () => { await latest.loadNextPage(); });

    // No invented pages — the footer's end state is truthful.
    expect(fetchJsonMock.mock.calls.length).toBe(callsAfterFirst);
    expect(ids()).toEqual(['a1', 'a2']);
    act(() => { renderer.unmount(); });
  });

  it('keeps the loaded feed when a page fails and reports only via paginationError', async () => {
    fetchJsonMock
      .mockImplementationOnce(() => Promise.resolve(page(['a1', 'a2'], 'req-1', { hasMore: true, nextCursor: 2, limit: 24 })))
      .mockImplementationOnce(() => Promise.reject(new Error('boom')));

    const renderer = await mount();
    await act(async () => { await latest.loadNextPage(); });

    expect(ids()).toEqual(['a1', 'a2']);
    expect(latest.error).toBeNull();
    expect(latest.paginationError).toBeTruthy();
    expect(latest.isPaginating).toBe(false);
    // hasMore stays true after a failed page, so a retry is possible.
    expect(latest.hasMore).toBe(true);
    act(() => { renderer.unmount(); });
  });

  it('does not re-issue a failed page from scrolling, and retries it on request', async () => {
    fetchJsonMock
      .mockImplementationOnce(() => Promise.resolve(page(['a1', 'a2'], 'req-1', { hasMore: true, nextCursor: 2, limit: 24 })))
      .mockImplementationOnce(() => Promise.reject(new Error('boom')))
      .mockImplementationOnce(() => Promise.resolve(page(['b1'], 'req-2', { hasMore: false, nextCursor: 3, limit: 24 })));

    const renderer = await mount();
    await act(async () => { await latest.loadNextPage(); });

    expect(latest.paginationError).toBeTruthy();
    const callsAfterFailure = fetchJsonMock.mock.calls.length;
    expect(requestedUrls()[1]).toContain('after=2');

    // A flaky connection plus an end-reached callback is otherwise a request
    // loop: the same cursor re-issued every time the user scrolls.
    await act(async () => { await latest.loadNextPage(); });
    await act(async () => { await latest.loadNextPage(); });
    expect(fetchJsonMock.mock.calls.length).toBe(callsAfterFailure);
    expect(ids()).toEqual(['a1', 'a2']);

    // The footer's retry is the deliberate path and reuses the held cursor.
    await act(async () => { await latest.retryPage(); });
    expect(requestedUrls()[2]).toContain('after=2');
    expect(ids()).toEqual(['a1', 'a2', 'b1']);
    expect(latest.paginationError).toBeNull();
    act(() => { renderer.unmount(); });
  });

  it('stays finite when the backend has no cursor (no invented pages)', async () => {
    const legacy = page(['a1', 'a2', 'a3'], 'req-1', { hasMore: false, nextCursor: 3, limit: 24 });
    delete (legacy as { pagination?: unknown }).pagination;
    fetchJsonMock.mockImplementation(() => Promise.resolve(legacy));

    const renderer = await mount();
    expect(latest.hasMore).toBe(false);
    const calls = fetchJsonMock.mock.calls.length;
    await act(async () => { await latest.loadNextPage(); });
    expect(fetchJsonMock.mock.calls.length).toBe(calls);
    act(() => { renderer.unmount(); });
  });
});
