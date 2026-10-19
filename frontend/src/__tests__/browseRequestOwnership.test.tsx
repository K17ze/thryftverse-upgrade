import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BROWSE_FILTERS } from '../store/browseFilterContexts';
import type { BrowseFilterState } from '../store/useStore';
import type { Listing } from '../domain';
import { useBrowseBackendListings } from '../hooks/browse/useBrowseBackendListings';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), state: {} as { browseFilters: BrowseFilterState; browseContextKey: string; updateBrowseFilters: ReturnType<typeof vi.fn> } }));
vi.mock('../store/useStore', () => ({ useStore: (select: (state: typeof mocks.state) => unknown) => select(mocks.state) }));
vi.mock('../services/listingsApi', () => ({ fetchFilteredListings: mocks.fetch }));
vi.mock('../services/listingMapper', () => ({ friendlyBackendError: (error: unknown) => String(error) }));

type Result = { listings: Listing[]; nextCursor?: string | null; error?: string };
function deferred() {
  let resolve!: (value: Result) => void;
  const promise = new Promise<Result>(done => { resolve = done; });
  return { promise, resolve };
}
const row = (id: string): Listing => ({ id, sellerId: 'seller', title: id, price: 40, brand: null, size: null, condition: 'Very good' as const, category: 'Outerwear', images: [], likes: 0, status: 'active', description: '' });
let current!: ReturnType<typeof useBrowseBackendListings>;
const timer = { current: null };
function Harness({ version: _version }: { version: number }) {
  current = useBrowseBackendListings({ categoryId: 'all', contextKey: 'browse:all', refreshTimerRef: timer });
  return null;
}
beforeEach(() => {
  mocks.fetch.mockReset();
  mocks.state = { browseFilters: { ...DEFAULT_BROWSE_FILTERS, brands: ['Nike'] }, browseContextKey: 'browse:all', updateBrowseFilters: vi.fn() };
});

describe('browse request ownership', () => {
  it('clears pending/error state when the last filter is removed and ignores the old first page', async () => {
    const pending = deferred(); mocks.fetch.mockReturnValueOnce(pending.promise);
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness version={0} />); });
    expect(current.backendLoading).toBe(true);
    mocks.state.browseFilters = { ...DEFAULT_BROWSE_FILTERS };
    await act(async () => tree.update(<Harness version={1} />));
    expect(current.backendLoading).toBe(false);
    expect(current.backendListings).toBeNull();
    await act(async () => pending.resolve({ listings: [row('old-filter')] }));
    expect(current.backendListings).toBeNull();
    expect(current.backendError).toBeNull();
    await act(async () => tree.unmount());
  });

  it('does not append an old-filter page into a replacement query and deduplicates simultaneous end events', async () => {
    const oldPage = deferred(); const newFirst = deferred();
    mocks.fetch.mockResolvedValueOnce({ listings: [row('nike')], nextCursor: 'nike-page-2' });
    mocks.fetch.mockReturnValueOnce(oldPage.promise).mockReturnValueOnce(newFirst.promise);
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness version={0} />); });
    await act(async () => { current.loadMoreBackendListings(); current.loadMoreBackendListings(); });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    mocks.state.browseFilters = { ...DEFAULT_BROWSE_FILTERS, brands: ['Adidas'] };
    await act(async () => tree.update(<Harness version={1} />));
    await act(async () => newFirst.resolve({ listings: [row('adidas')], nextCursor: 'adidas-page-2' }));
    await act(async () => oldPage.resolve({ listings: [row('late-nike')], nextCursor: 'wrong-cursor' }));
    expect(current.backendListings?.map(item => item.id)).toEqual(['adidas']);
    expect(current.backendNextCursor).toBe('adidas-page-2');
    expect(current.backendLoadingMore).toBe(false);
    await act(async () => tree.unmount());
  });

  it('preserves the failed page cursor for an explicit retry', async () => {
    mocks.fetch.mockResolvedValueOnce({ listings: [row('first')], nextCursor: 'page-2' })
      .mockResolvedValueOnce({ listings: [], error: 'Page failed' })
      .mockResolvedValueOnce({ listings: [row('second')], nextCursor: null });
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness version={0} />); });
    await act(async () => current.loadMoreBackendListings());
    expect(current.backendNextCursor).toBe('page-2');
    expect(current.backendPageError).toBe('Page failed');
    expect(current.backendListings?.map(item => item.id)).toEqual(['first']);
    await act(async () => current.loadMoreBackendListings());
    expect(mocks.fetch.mock.calls[1][0]).toEqual(mocks.fetch.mock.calls[2][0]);
    expect(current.backendListings?.map(item => item.id)).toEqual(['first', 'second']);
    expect(current.backendPageError).toBeNull();
    await act(async () => tree.unmount());
  });
});
