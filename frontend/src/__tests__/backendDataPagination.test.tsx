import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import type { Listing } from '../domain';

vi.mock('../lib/apiClient', () => ({
  fetchJson: vi.fn(),
  getApiBaseUrl: vi.fn(() => 'http://localhost:3000'),
}));

vi.mock('../services/feedApi', () => ({
  fetchHomeFeed: vi.fn(),
}));

vi.mock('../constants/runtimeFlags', () => ({
  ENABLE_RUNTIME_MOCKS: false,
  IS_INTEGRATION_TRUTH_MODE: false,
  MOCK_MODE: 'integration-truth',
  SHOW_BACKEND_DIAGNOSTICS: false,
}));

vi.mock('../lib/backendDiagnostics', () => ({
  recordListingsSync: vi.fn(),
}));

// mockData pulls native modules through transitive imports; fixtures are
// disabled in this suite so the data is never read.
vi.mock('../data/mockData', () => ({
  MOCK_LISTINGS: [],
  MOCK_USERS: [],
}));

vi.mock('../dev/BackendDiagnosticsOverlay', () => ({
  BackendDiagnosticsOverlay: () => null,
}));
import { fetchHomeFeed } from '../services/feedApi';
import { BackendDataProvider, useBackendData } from '../context/BackendDataContext';

const mockedFetchHomeFeed = vi.mocked(fetchHomeFeed);

const listing = (id: string): Listing =>
  ({ id, sellerId: `seller-${id}`, title: `Listing ${id}` }) as unknown as Listing;

const feedPage = (ids: string[], nextCursor: string | null) => ({
  listings: ids.map(listing),
  posterIds: [],
  lookIds: [],
  source: 'api' as const,
  nextCursor,
});

type Ctx = ReturnType<typeof useBackendData>;

let latest: Ctx;
const Probe = () => {
  latest = useBackendData();
  return null;
};

const mount = async () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <BackendDataProvider>
        <Probe />
      </BackendDataProvider>,
    );
  });
  return renderer;
};

describe('BackendDataContext — cursor pagination', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('appends the next page and advances the cursor', async () => {
    mockedFetchHomeFeed
      .mockResolvedValueOnce(feedPage(['a', 'b'], 'cursor-2'))
      .mockResolvedValueOnce(feedPage(['c'], 'cursor-3'));

    await mount();
    expect(latest.hasMore).toBe(true);
    expect(latest.listings.map((l) => l.id)).toEqual(['a', 'b']);

    await act(async () => { await latest.loadMoreListings(); });

    expect(mockedFetchHomeFeed).toHaveBeenLastCalledWith('cursor-2');
    expect(latest.listings.map((l) => l.id)).toEqual(['a', 'b', 'c']);
    expect(latest.hasMore).toBe(true);
  });

  it('dedupes listing ids across pages', async () => {
    mockedFetchHomeFeed
      .mockResolvedValueOnce(feedPage(['a', 'b'], 'cursor-2'))
      .mockResolvedValueOnce(feedPage(['b', 'c'], 'cursor-3'));

    await mount();
    expect(latest.hasMore).toBe(true);

    await act(async () => { await latest.loadMoreListings(); });

    expect(latest.listings.map((l) => l.id)).toEqual(['a', 'b', 'c']);
  });

  it('clears the cursor on an empty page and stops further pagination', async () => {
    // Regression: an empty page used to leave the cursor set while hasMore
    // went false — every subsequent onEndReached re-fetched the same cursor.
    mockedFetchHomeFeed
      .mockResolvedValueOnce(feedPage(['a'], 'cursor-2'))
      .mockResolvedValueOnce(feedPage([], null));

    await mount();
    expect(latest.hasMore).toBe(true);

    await act(async () => { await latest.loadMoreListings(); });
    expect(latest.hasMore).toBe(false);
    expect(latest.isLoadingMore).toBe(false);

    const callsBefore = mockedFetchHomeFeed.mock.calls.length;
    await act(async () => { await latest.loadMoreListings(); });
    await act(async () => { await latest.loadMoreListings(); });
    expect(mockedFetchHomeFeed.mock.calls.length).toBe(callsBefore);
  });

  it('issues one request when onEndReached fires twice before re-render', async () => {
    // FlashList can call onEndReached back-to-back from the same closure;
    // state alone has not flipped isLoadingMore yet, so the same cursor
    // would be requested twice.
    let release!: (v: ReturnType<typeof feedPage>) => void;
    mockedFetchHomeFeed
      .mockResolvedValueOnce(feedPage(['a'], 'cursor-2'))
      .mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));

    await mount();
    const sameClosure = latest.loadMoreListings;
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => { first = sameClosure(); second = sameClosure(); });
    await act(async () => { release(feedPage(['b'], null)); await Promise.all([first, second]); });

    expect(mockedFetchHomeFeed.mock.calls.filter(([c]) => c === 'cursor-2')).toHaveLength(1);
    expect(latest.listings.map((l) => l.id)).toEqual(['a', 'b']);
  });

  it('resets isLoadingMore when the page fetch resolves to an error', async () => {
    mockedFetchHomeFeed
      .mockResolvedValueOnce(feedPage(['a'], 'cursor-2'))
      .mockResolvedValueOnce({ ...feedPage([], null), error: 'boom' });

    await mount();
    expect(latest.hasMore).toBe(true);

    await act(async () => { await latest.loadMoreListings(); });

    expect(latest.isLoadingMore).toBe(false);
    expect(latest.listings.map((l) => l.id)).toEqual(['a']);
  });

  it('keeps the window open when a page fails and only the explicit retry re-reads it', async () => {
    // A failed page is not the end of the feed. Earlier the empty-with-error
    // response cleared the cursor and hasMore, turning a transient network
    // failure into a false "you're all caught up".
    mockedFetchHomeFeed
      .mockResolvedValueOnce(feedPage(['a'], 'cursor-2'))
      .mockResolvedValueOnce({ ...feedPage([], null), error: 'boom' });

    await mount();
    expect(latest.hasMore).toBe(true);

    await act(async () => { await latest.loadMoreListings(); });

    expect(latest.listings.map((l) => l.id)).toEqual(['a']);
    expect(latest.hasMore).toBe(true);
    expect(latest.loadMoreError).toBe(true);

    // Passive onEndReached must not keep re-reading the page that just failed.
    const callsBefore = mockedFetchHomeFeed.mock.calls.length;
    await act(async () => { await latest.loadMoreListings(); });
    await act(async () => { await latest.loadMoreListings(); });
    expect(mockedFetchHomeFeed.mock.calls.length).toBe(callsBefore);

    // The footer's deliberate retry re-issues the identical cursor and, on
    // success, the failure fact is cleared.
    mockedFetchHomeFeed.mockResolvedValueOnce(feedPage(['b'], 'cursor-3'));
    await act(async () => { await latest.retryLoadMoreListings(); });
    expect(mockedFetchHomeFeed).toHaveBeenLastCalledWith('cursor-2');
    expect(latest.listings.map((l) => l.id)).toEqual(['a', 'b']);
    expect(latest.loadMoreError).toBe(false);
    expect(latest.hasMore).toBe(true);
  });
});

describe('BackendDataContext — refresh failure keeps last-good (FRESH-02)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps last-good listings and surfaces the error when a refresh fails', async () => {
    // Regression: a failed refresh used to setListings([]), blanking cached
    // listing content app-wide. Now the last-good page stays on screen,
    // `lastError` carries the failure, and `source` degrades to 'cache'.
    mockedFetchHomeFeed
      .mockResolvedValueOnce(feedPage(['a', 'b'], 'cursor-2'))
      .mockResolvedValueOnce({ ...feedPage([], null), error: 'boom', failed: true });

    await mount();
    expect(latest.listings.map((l) => l.id)).toEqual(['a', 'b']);
    expect(latest.source).toBe('api');

    await act(async () => { await latest.refreshListings(); });

    expect(latest.listings.map((l) => l.id)).toEqual(['a', 'b']);
    expect(latest.lastError).toBe('boom');
    expect(latest.source).toBe('cache');
    // Pagination state belongs to the last-good page still on screen.
    expect(latest.hasMore).toBe(true);
    expect(latest.isSyncing).toBe(false);
  });

  it('recovers to a live source when the next refresh succeeds', async () => {
    mockedFetchHomeFeed
      .mockResolvedValueOnce(feedPage(['a'], 'cursor-2'))
      .mockResolvedValueOnce({ ...feedPage([], null), error: 'boom', failed: true })
      .mockResolvedValueOnce(feedPage(['c'], 'cursor-9'));

    await mount();
    await act(async () => { await latest.refreshListings(); });
    expect(latest.listings.map((l) => l.id)).toEqual(['a']);
    expect(latest.source).toBe('cache');

    await act(async () => { await latest.refreshListings(); });
    expect(latest.listings.map((l) => l.id)).toEqual(['c']);
    expect(latest.source).toBe('api');
    expect(latest.lastError).toBeNull();
  });

  it('carries classified error metadata with the display string on a failed refresh', async () => {
    mockedFetchHomeFeed
      .mockResolvedValueOnce(feedPage(['a', 'b'], 'cursor-2'))
      .mockResolvedValueOnce({
        ...feedPage([], null),
        error: 'Request cancelled.',
        failed: true,
        errorKind: 'cancelled',
        retryable: false,
      });

    await mount();
    await act(async () => { await latest.refreshListings(); });

    // The string stays the display copy; the typed metadata travels beside
    // it so the banner can refuse an immediate Retry for a cancellation.
    expect(latest.lastError).toBe('Request cancelled.');
    expect(latest.lastErrorKind).toBe('cancelled');
    expect(latest.lastErrorRetryable).toBe(false);
    expect(latest.listings.map((l) => l.id)).toEqual(['a', 'b']);
    expect(latest.source).toBe('cache');
  });

  it('a stale failure cannot overwrite a newer refresh’s error metadata', async () => {
    let releaseOld!: (value: ReturnType<typeof feedPage> & Record<string, unknown>) => void;
    mockedFetchHomeFeed
      .mockResolvedValueOnce(feedPage(['a'], 'cursor-2'))
      .mockImplementationOnce(() => new Promise((resolve) => { releaseOld = resolve; }))
      .mockResolvedValueOnce({
        ...feedPage([], null),
        error: 'Network hiccup.',
        failed: true,
        errorKind: 'network',
        retryable: true,
      });

    await mount();
    let older!: Promise<void>;
    let newer!: Promise<void>;
    act(() => {
      older = latest.refreshListings();
      newer = latest.refreshListings();
    });
    await act(async () => { await newer; });
    expect(latest.lastErrorKind).toBe('network');
    expect(latest.lastErrorRetryable).toBe(true);

    await act(async () => {
      releaseOld({ ...feedPage([], null), error: 'Superseded.', failed: true, errorKind: 'cancelled', retryable: false });
      await older;
    });
    // Older response is a dead identity: no state write at all.
    expect(latest.lastErrorKind).toBe('network');
    expect(latest.lastErrorRetryable).toBe(true);
    expect(latest.lastError).toBe('Network hiccup.');
  });

  it('reports the error without a cache source when there is nothing cached', async () => {
    mockedFetchHomeFeed
      .mockResolvedValueOnce({ ...feedPage([], null), error: 'boom', failed: true });

    await mount();
    expect(latest.listings).toEqual([]);
    expect(latest.lastError).toBe('boom');
    expect(latest.source).toBe('api');
  });

  it('still clears listings on a genuinely empty successful page', async () => {
    // An empty SUCCESS is truthful: the feed really is empty, so the
    // last-good page must not linger.
    mockedFetchHomeFeed
      .mockResolvedValueOnce(feedPage(['a'], 'cursor-2'))
      .mockResolvedValueOnce(feedPage([], null));

    await mount();
    await act(async () => { await latest.refreshListings(); });

    expect(latest.listings).toEqual([]);
    expect(latest.hasMore).toBe(false);
    expect(latest.source).toBe('api');
  });
});
