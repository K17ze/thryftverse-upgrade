/**
 * Regression tests for PKG-07 FRESH-02 / FRESH-03 — search request identity
 * and append-page failure handling in useDiscoverySearch.
 *
 * FRESH-02: every async write (initial fetch AND paginated loadMore) is
 * keyed to a monotonic epoch bumped on each new query/filter/scope identity.
 * A slow page-2 response from query A must never append into query B's
 * results or clobber its paging state. These tests resolve deferred
 * responses out of order across two query identities — they FAIL on the
 * pre-fix hook, which appended page responses with no guard.
 *
 * FRESH-03: a failed page on a populated list is a distinct
 * `searchPageError` (inline failed-page retry), never the full-screen
 * `searchError`, and `retrySearchPage` re-issues the exact failed page.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

// ── Store mock — a mutable bag the test edits to simulate filter edits ──
const storeState = vi.hoisted(() => ({
  currentUser: { id: 'u1' } as { id: string } | null,
  browseFilters: {
    brands: [] as string[],
    sizes: [] as string[],
    condition: 'Any',
    priceMin: null as number | null,
    priceMax: null as number | null,
    sort: 'Recommended',
  },
  updateBrowseFilters: vi.fn(),
  activateBrowseContext: vi.fn(),
  isSavedProduct: () => false,
  savedSearches: [] as unknown[],
  addSavedSearch: vi.fn(),
}));

vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (s: typeof storeState) => unknown) => selector(storeState);
  useStore.getState = () => storeState;
  return { useStore };
});

const searchListings = vi.hoisted(() => vi.fn());
vi.mock('../services/feedApi', () => ({ searchListingsFromApi: searchListings }));

vi.mock('../services/profileApi', () => ({ searchUsers: vi.fn(async () => []) }));
vi.mock('../services/searchHistory', () => ({
  recordRecentSearch: vi.fn(async () => undefined),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), selection: vi.fn(), success: vi.fn() }),
}));
import { useDiscoverySearch } from '../hooks/discovery/useDiscoverySearch';
import { searchUsers } from '../services/profileApi';

const DEBOUNCE_MS = 180;

type HookValue = ReturnType<typeof useDiscoverySearch>;

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const apiItem = (id: string) => ({
  id,
  sellerId: `seller-${id}`,
  title: `Item ${id}`,
  priceGbp: 10,
  imageUrl: `https://img.test/${id}.jpg`,
  images: [],
  createdAt: '2026-01-01T00:00:00Z',
});

const pageOf = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => apiItem(`${prefix}${i}`));

let latest!: HookValue;
const Probe = ({ onRender }: { onRender?: (value: HookValue) => void }) => {
  latest = useDiscoverySearch();
  onRender?.(latest);
  return null;
};

const mount = async () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Probe />);
  });
  return renderer;
};

const unitIds = () => latest.searchResults.map((u) => u.id);

describe('useDiscoverySearch — request identity (FRESH-02)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    storeState.browseFilters = {
      brands: [],
      sizes: [],
      condition: 'Any',
      priceMin: null,
      priceMax: null,
      sort: 'Recommended',
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('drops a page response issued under a previous query identity', async () => {
    const d1 = deferred<any>();
    const d2 = deferred<any>();
    const d3 = deferred<any>();
    searchListings
      .mockImplementationOnce(() => d1.promise)
      .mockImplementationOnce(() => d2.promise)
      .mockImplementationOnce(() => d3.promise);

    const renderer = await mount();

    // Query A: initial page fills a full page so pagination is live.
    act(() => { latest.setQuery('aa'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    await act(async () => { d1.resolve({ items: pageOf('a', 50) }); });
    expect(unitIds()).toHaveLength(50);
    expect(latest.searchHasMore).toBe(true);

    // Query A page 2 is issued and stays in flight.
    act(() => { latest.loadMoreSearch(); });
    expect(latest.isSearchingMore).toBe(true);
    expect(searchListings).toHaveBeenLastCalledWith(
      'aa',
      expect.objectContaining({ page: 2 }),
    );

    // The query identity moves to B and serves its first page.
    act(() => { latest.setQuery('bb'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    await act(async () => { d3.resolve({ items: pageOf('b', 1) }); });
    expect(unitIds()).toEqual(['listing:b0']);

    // A's stale page-2 lands last — every write from it is dead.
    await act(async () => { d2.resolve({ items: pageOf('stale', 50) }); });
    expect(unitIds()).toEqual(['listing:b0']);
    expect(latest.searchHasMore).toBe(false);
    expect(latest.isSearchingMore).toBe(false);

    act(() => { renderer.unmount(); });
  });

  it('drops a stale page response when filters change mid-load', async () => {
    const d1 = deferred<any>();
    const d2 = deferred<any>();
    const d3 = deferred<any>();
    searchListings
      .mockImplementationOnce(() => d1.promise)
      .mockImplementationOnce(() => d2.promise)
      .mockImplementationOnce(() => d3.promise);

    const renderer = await mount();

    act(() => { latest.setQuery('aa'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    await act(async () => { d1.resolve({ items: pageOf('a', 50) }); });

    act(() => { latest.loadMoreSearch(); });
    expect(latest.isSearchingMore).toBe(true);

    // A filter edit is a new request identity — the pending page is dead.
    storeState.browseFilters = { ...storeState.browseFilters, brands: ['Nike'] };
    act(() => { renderer.update(<Probe />); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });

    // The re-issued fetch carries the new filter set and no page offset.
    expect(searchListings).toHaveBeenLastCalledWith(
      'aa',
      expect.objectContaining({ brands: ['Nike'] }),
    );
    expect(searchListings.mock.calls[2][1].page).toBeUndefined();

    await act(async () => { d3.resolve({ items: pageOf('n', 3) }); });
    expect(unitIds()).toEqual(['listing:n0', 'listing:n1', 'listing:n2']);

    await act(async () => { d2.resolve({ items: pageOf('stale', 50) }); });
    expect(unitIds()).toEqual(['listing:n0', 'listing:n1', 'listing:n2']);

    act(() => { renderer.unmount(); });
  });

  it('hides prior-account results and drops their pending page after an account switch', async () => {
    const firstPage = deferred<any>();
    const stalePage = deferred<any>();
    const replacement = deferred<any>();
    searchListings
      .mockImplementationOnce(() => firstPage.promise)
      .mockImplementationOnce(() => stalePage.promise)
      .mockImplementationOnce(() => replacement.promise);

    const renderer = await mount();
    act(() => { latest.setQuery('aa'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    await act(async () => { firstPage.resolve({ items: pageOf('account1', 50) }); });
    expect(unitIds()).toHaveLength(50);

    act(() => { latest.loadMoreSearch(); });
    storeState.currentUser = { id: 'u2' };
    act(() => { renderer.update(<Probe />); });
    expect(unitIds()).toEqual([]);
    expect(latest.searchHasMore).toBe(false);
    expect(latest.isSearching).toBe(true);

    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    await act(async () => { replacement.resolve({ items: pageOf('account2', 2) }); });
    await act(async () => { stalePage.resolve({ items: pageOf('stale', 50) }); });
    expect(unitIds()).toEqual(['listing:account20', 'listing:account21']);
    act(() => { renderer.unmount(); });
    storeState.currentUser = { id: 'u1' };
  });

  it('hides prior-filter results and paging state immediately while the replacement is debouncing', async () => {
    const first = deferred<any>();
    const replacement = deferred<any>();
    searchListings
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => replacement.promise);

    const renderer = await mount();
    act(() => { latest.setQuery('aa'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    await act(async () => {
      first.resolve({ items: pageOf('old', 50), fallback: true });
    });
    expect(unitIds()).toHaveLength(50);
    expect(latest.searchHasMore).toBe(true);
    expect(latest.searchUsedFallback).toBe(true);

    storeState.browseFilters = { ...storeState.browseFilters, brands: ['Nike'] };
    let filterTransition!: HookValue;
    act(() => { renderer.update(<Probe onRender={(value) => { filterTransition = value; }} />); });

    // Filter state is already the user's new intent; old rows and controls
    // must not survive for the debounce interval. Inspect the hook snapshot
    // taken during render, before passive request bookkeeping runs.
    expect(filterTransition.searchResults).toEqual([]);
    expect(filterTransition.searchHasMore).toBe(false);
    expect(filterTransition.searchUsedFallback).toBe(false);
    expect(filterTransition.searchError).toBeNull();
    expect(filterTransition.searchPageError).toBeNull();
    expect(filterTransition.isSearching).toBe(true);
    act(() => { latest.loadMoreSearch(); });
    expect(searchListings).toHaveBeenCalledTimes(1);

    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    expect(searchListings).toHaveBeenCalledTimes(2);
    await act(async () => { replacement.resolve({ items: pageOf('new', 2) }); });
    expect(unitIds()).toEqual(['listing:new0', 'listing:new1']);
    act(() => { renderer.unmount(); });
  });

  it('keeps filter-matched initial results when responses resolve out of order', async () => {
    const oldFilter = deferred<any>();
    const newFilter = deferred<any>();
    searchListings
      .mockImplementationOnce(() => oldFilter.promise)
      .mockImplementationOnce(() => newFilter.promise);

    const renderer = await mount();
    act(() => { latest.setQuery('aa'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });

    storeState.browseFilters = { ...storeState.browseFilters, brands: ['Nike'] };
    act(() => { renderer.update(<Probe />); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    expect(searchListings.mock.calls[1][1]).toEqual(expect.objectContaining({ brands: ['Nike'] }));

    await act(async () => { newFilter.resolve({ items: pageOf('nike', 2) }); });
    expect(unitIds()).toEqual(['listing:nike0', 'listing:nike1']);
    await act(async () => { oldFilter.resolve({ items: pageOf('all', 5) }); });
    expect(unitIds()).toEqual(['listing:nike0', 'listing:nike1']);
    expect(latest.searchHasMore).toBe(false);
    act(() => { renderer.unmount(); });
  });

  it('keeps the latest query result when initial searches resolve out of order', async () => {
    const d1 = deferred<any>();
    const d2 = deferred<any>();
    searchListings
      .mockImplementationOnce(() => d1.promise)
      .mockImplementationOnce(() => d2.promise);

    const renderer = await mount();

    act(() => { latest.setQuery('aa'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    act(() => { latest.setQuery('bb'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });

    await act(async () => { d2.resolve({ items: pageOf('b', 2) }); });
    expect(unitIds()).toEqual(['listing:b0', 'listing:b1']);

    // The earlier query's response is stale — it must not overwrite.
    await act(async () => { d1.resolve({ items: pageOf('a', 5) }); });
    expect(unitIds()).toEqual(['listing:b0', 'listing:b1']);

    act(() => { renderer.unmount(); });
  });

  it('clears fallback transparency when the replacement initial search fails', async () => {
    const first = deferred<any>();
    const failedReplacement = deferred<any>();
    searchListings
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => failedReplacement.promise);

    const renderer = await mount();
    act(() => { latest.setQuery('aa'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    await act(async () => { first.resolve({ items: pageOf('fallback', 2), fallback: true }); });
    expect(latest.searchUsedFallback).toBe(true);

    act(() => { latest.setQuery('bb'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    await act(async () => { failedReplacement.resolve({ items: [], error: 'offline' }); });
    expect(latest.searchError).toBeTruthy();
    expect(latest.searchUsedFallback).toBe(false);
    act(() => { renderer.unmount(); });
  });

  it('shows item loading synchronously when retry changes request identity', async () => {
    const failed = deferred<any>();
    const retry = deferred<any>();
    searchListings
      .mockImplementationOnce(() => failed.promise)
      .mockImplementationOnce(() => retry.promise);
    const renderer = await mount();
    act(() => { latest.setQuery('aa'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    await act(async () => { failed.resolve({ items: [], error: 'offline' }); });
    expect(latest.searchError).toBeTruthy();

    let retrySnapshot!: HookValue;
    act(() => {
      latest.retrySearch();
      renderer.update(<Probe onRender={(value) => { retrySnapshot = value; }} />);
    });
    expect(retrySnapshot.searchError).toBeNull();
    expect(retrySnapshot.isSearching).toBe(true);

    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    await act(async () => { retry.resolve({ items: pageOf('retried', 2) }); });
    expect(unitIds()).toEqual(['listing:retried0', 'listing:retried1']);
    act(() => { renderer.unmount(); });
  });
});

describe('useDiscoverySearch — failed page state (FRESH-03)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    storeState.browseFilters = {
      brands: [],
      sizes: [],
      condition: 'Any',
      priceMin: null,
      priceMax: null,
      sort: 'Recommended',
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps loaded results and flags a retryable page error when a page fetch fails', async () => {
    const d1 = deferred<any>();
    const d2 = deferred<any>();
    const d3 = deferred<any>();
    searchListings
      .mockImplementationOnce(() => d1.promise)
      .mockImplementationOnce(() => d2.promise)
      .mockImplementationOnce(() => d3.promise);

    const renderer = await mount();

    act(() => { latest.setQuery('aa'); });
    act(() => { vi.advanceTimersByTime(DEBOUNCE_MS + 20); });
    await act(async () => { d1.resolve({ items: pageOf('a', 50) }); });

    act(() => { latest.loadMoreSearch(); });
    await act(async () => { d2.resolve({ items: [], error: 'boom' }); });

    // The append failure is a page error — loaded results stay on screen
    // and the initial-load error channel stays clear.
    expect(latest.searchPageError).toBeTruthy();
    expect(latest.searchError).toBeNull();
    expect(latest.searchResults).toHaveLength(50);
    expect(latest.searchHasMore).toBe(true);
    expect(latest.isSearchingMore).toBe(false);

    // A list already at its end can emit onEndReached again after the failed
    // request settles. Keep that automatic path inert until the user retries.
    act(() => { latest.loadMoreSearch(); });
    expect(searchListings).toHaveBeenCalledTimes(2);
    expect(latest.searchPageError).toBeTruthy();

    // Retry re-issues the exact failed page — searchPage only advanced on
    // successful appends, so the request is page 2 again.
    act(() => { latest.retrySearchPage(); });
    expect(searchListings).toHaveBeenLastCalledWith(
      'aa',
      expect.objectContaining({ page: 2 }),
    );
    expect(latest.searchPageError).toBeNull();

    await act(async () => { d3.resolve({ items: pageOf('p2', 10) }); });
    expect(latest.searchResults).toHaveLength(60);
    expect(latest.searchPageError).toBeNull();

    act(() => { renderer.unmount(); });
  });
});

describe('useDiscoverySearch — people search pending state', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });
  afterEach(() => vi.useRealTimers());

  it('shows loading during debounce and only shows empty after the response', async () => {
    const request = deferred<Awaited<ReturnType<typeof searchUsers>>>();
    vi.mocked(searchUsers).mockReturnValueOnce(request.promise);
    const renderer = await mount();
    act(() => { latest.setQuery('sam'); latest.setSearchScope('people'); });
    expect(latest.isSearchingPeople).toBe(true);
    expect(searchUsers).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(300); });
    expect(searchUsers).toHaveBeenCalledWith('sam', 20);
    expect(latest.isSearchingPeople).toBe(true);
    await act(async () => { request.resolve([]); });
    expect(latest.isSearchingPeople).toBe(false);
    expect(latest.peopleResults).toEqual([]);
    expect(latest.peopleError).toBeNull();
    act(() => { renderer.unmount(); });
  });

  it('clears an old error immediately on retry and preserves the pending state', async () => {
    vi.mocked(searchUsers).mockRejectedValueOnce(new Error('offline'));
    const retry = deferred<Awaited<ReturnType<typeof searchUsers>>>();
    vi.mocked(searchUsers).mockReturnValueOnce(retry.promise);
    const renderer = await mount();
    act(() => { latest.setQuery('sam'); latest.setSearchScope('people'); });
    await act(async () => { vi.advanceTimersByTime(300); });
    expect(latest.peopleError).toBeTruthy();
    expect(latest.isSearchingPeople).toBe(false);
    act(() => { latest.retryPeopleSearch(); });
    expect(latest.peopleError).toBeNull();
    expect(latest.isSearchingPeople).toBe(true);
    act(() => { vi.advanceTimersByTime(300); });
    await act(async () => { retry.resolve([]); });
    expect(latest.isSearchingPeople).toBe(false);
    act(() => { renderer.unmount(); });
  });

  it('keys people loading and errors to query, scope, retry, and account before effects run', async () => {
    vi.mocked(searchUsers).mockRejectedValueOnce(new Error('offline'));
    const renderer = await mount();
    act(() => { latest.setQuery('sam'); latest.setSearchScope('people'); });
    act(() => { vi.advanceTimersByTime(300); });
    await act(async () => { await Promise.resolve(); });
    expect(latest.peopleError).toBeTruthy();

    // Capture the synchronous render inside the act callback, before React
    // flushes the passive bookkeeping effect for the changed identity.
    let transitionSnapshot!: HookValue;
    act(() => {
      latest.setQuery('sami');
      renderer.update(<Probe onRender={(value) => { transitionSnapshot = value; }} />);
    });
    expect(transitionSnapshot.peopleError).toBeNull();
    expect(transitionSnapshot.isSearchingPeople).toBe(true);
    expect(transitionSnapshot.peopleResults).toEqual([]);

    act(() => {
      latest.setSearchScope('items');
      renderer.update(<Probe onRender={(value) => { transitionSnapshot = value; }} />);
    });
    expect(transitionSnapshot.isSearchingPeople).toBe(false);
    expect(transitionSnapshot.peopleError).toBeNull();
    act(() => {
      latest.setSearchScope('people');
      renderer.update(<Probe onRender={(value) => { transitionSnapshot = value; }} />);
    });
    expect(transitionSnapshot.isSearchingPeople).toBe(true);
    expect(transitionSnapshot.peopleError).toBeNull();

    act(() => { vi.advanceTimersByTime(300); });
    act(() => { renderer.unmount(); });
  });

  it('hides account-scoped people results immediately when the active account changes', async () => {
    const results = [{ id: 'user-a', username: 'sam' }] as Awaited<ReturnType<typeof searchUsers>>;
    vi.mocked(searchUsers).mockResolvedValueOnce(results);
    const renderer = await mount();
    act(() => { latest.setQuery('sam'); latest.setSearchScope('people'); });
    act(() => { vi.advanceTimersByTime(300); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(latest.peopleResults).toEqual(results);

    storeState.currentUser = { id: 'u2' };
    act(() => { renderer.update(<Probe />); });
    expect(latest.peopleResults).toEqual([]);
    expect(latest.peopleError).toBeNull();
    expect(latest.isSearchingPeople).toBe(true);
    act(() => { renderer.unmount(); });
    storeState.currentUser = { id: 'u1' };
  });
});
