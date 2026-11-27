import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useDiscoveryCategoryListings } from '../hooks/discovery/useDiscoveryCategoryListings';
import { fetchFilteredListings, type ListingsSyncResult } from '../services/listingsApi';
import type { Listing } from '../domain';
import type { DynamicSignalChip } from '../services/algorithmicSignalsService';

vi.mock('../services/listingsApi', () => ({ fetchFilteredListings: vi.fn() }));
let value: ReturnType<typeof useDiscoveryCategoryListings>;
let tree: TestRenderer.ReactTestRenderer;
function Harness({ category = 'Shoes', kind = 'category' }: { category?: string; kind?: DynamicSignalChip['kind'] }) {
  value = useDiscoveryCategoryListings(category, { id: category, label: category, filterKey: category.toLowerCase(), kind, score: 1, isPersonalized: false });
  return null;
}
const result = (ids: string[], cursor?: string): ListingsSyncResult => ({ listings: ids.map(id => ({ id } as Listing)), source: 'api', nextCursor: cursor });
beforeEach(() => { vi.mocked(fetchFilteredListings).mockResolvedValue(result([])); });
afterEach(() => { act(() => tree?.unmount()); vi.resetAllMocks(); });

it('uses server category, brand and newest filters and leaves All to the existing feed', async () => {
  await act(async () => { tree = TestRenderer.create(<Harness />); });
  expect(fetchFilteredListings).toHaveBeenLastCalledWith({ category: 'shoes', limit: 30 });
  await act(async () => { tree.update(<Harness category="Nike" kind="brand" />); });
  expect(fetchFilteredListings).toHaveBeenLastCalledWith({ brand: 'nike', limit: 30 });
  await act(async () => { tree.update(<Harness category="New" />); });
  expect(fetchFilteredListings).toHaveBeenLastCalledWith({ sort: 'newest', limit: 30 });
  await act(async () => { tree.update(<Harness category="All" />); });
  expect(fetchFilteredListings).toHaveBeenCalledTimes(3);
});

it('rejects stale category responses after a new selection', async () => {
  let finish!: (response: ListingsSyncResult) => void;
  vi.mocked(fetchFilteredListings).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(result(['bag']));
  await act(async () => { tree = TestRenderer.create(<Harness />); });
  await act(async () => { tree.update(<Harness category="Bags" />); });
  await act(async () => { finish(result(['shoe'], 'old-cursor')); });
  expect(value.listings.map(item => item.id)).toEqual(['bag']);
  expect(value.hasMore).toBe(false);
});

it('guards duplicate page requests, preserves rows on failure, and retries the same cursor', async () => {
  vi.mocked(fetchFilteredListings).mockResolvedValueOnce(result(['one'], 'next'));
  await act(async () => { tree = TestRenderer.create(<Harness />); });
  let finish!: (response: ListingsSyncResult) => void;
  vi.mocked(fetchFilteredListings).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => { void value.loadMore(); void value.loadMore(); });
  expect(fetchFilteredListings).toHaveBeenCalledTimes(2);
  await act(async () => { finish({ ...result([]), error: 'Network failed' }); });
  expect(value.listings.map(item => item.id)).toEqual(['one']);
  expect(value.hasMore).toBe(true);
  expect(value.error).toBe('Network failed');
  // A page that already failed is not re-read by passive scrolling. The window
  // still says more data exists, so without this the wall would re-request the
  // same failing page on every further scroll.
  vi.mocked(fetchFilteredListings).mockClear();
  act(() => { void value.loadMore(); void value.loadMore(); });
  expect(fetchFilteredListings).not.toHaveBeenCalled();
  expect(value.pageError).toBe(true);
  // The deliberate affordance re-reads the identical cursor.
  vi.mocked(fetchFilteredListings).mockResolvedValueOnce(result(['one', 'two', 'two']));
  await act(async () => { await value.retryPage(); });
  expect(fetchFilteredListings).toHaveBeenLastCalledWith({ category: 'shoes', limit: 30, cursor: 'next' });
  expect(value.listings.map(item => item.id)).toEqual(['one', 'two']);
  expect(value.error).toBeUndefined();
  expect(value.pageError).toBe(false);
  expect(value.hasMore).toBe(false);
});

it('blocks a stale scroll callback during refresh and keeps pagination after refresh failure', async () => {
  vi.mocked(fetchFilteredListings).mockResolvedValueOnce(result(['one'], 'next'));
  await act(async () => { tree = TestRenderer.create(<Harness />); });
  const oldLoadMore = value.loadMore;
  let finish!: (response: ListingsSyncResult) => void;
  vi.mocked(fetchFilteredListings).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => { void value.refresh(); void oldLoadMore(); });
  expect(fetchFilteredListings).toHaveBeenCalledTimes(2);
  await act(async () => { finish({ ...result([]), error: 'Refresh failed' }); });
  expect(value.listings.map(item => item.id)).toEqual(['one']);
  expect(value.hasMore).toBe(true);
  vi.mocked(fetchFilteredListings).mockResolvedValueOnce(result(['two']));
  await act(async () => { await value.loadMore(); });
  expect(fetchFilteredListings).toHaveBeenLastCalledWith({ category: 'shoes', limit: 30, cursor: 'next' });
  expect(value.listings.map(item => item.id)).toEqual(['one', 'two']);
});

it('ignores old scroll and refresh callbacks after changing category', async () => {
  vi.mocked(fetchFilteredListings).mockResolvedValueOnce(result(['shoe'], 'shoe-page')).mockResolvedValueOnce(result(['bag'], 'bag-page'));
  await act(async () => { tree = TestRenderer.create(<Harness />); });
  const oldPage = value.loadMore;
  const oldRefresh = value.refresh;
  await act(async () => { tree.update(<Harness category="Bags" />); });
  await act(async () => { await oldPage(); await oldRefresh(); });
  expect(fetchFilteredListings).toHaveBeenCalledTimes(2);
  expect(value.listings.map(item => item.id)).toEqual(['bag']);
});
