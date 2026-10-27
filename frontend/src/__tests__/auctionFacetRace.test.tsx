import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { useAuctionHomeData, type UseAuctionHomeDataResult } from '../hooks/auction/useAuctionHomeData';
import { DEFAULT_BROWSE_STATE } from '../utils/auctionHomeLogic';
import { getAuctionFacets, type AuctionFacets } from '../services/marketApi';
vi.mock('@react-navigation/native', () => ({ useFocusEffect: vi.fn() }));
vi.mock('../hooks/useServerClock', () => ({ useBucketedServerClock: () => ({ needsResync: false }) }));
vi.mock('../services/marketApi', () => ({ getAuctionHome: vi.fn(), getAuctionFacets: vi.fn() }));
let value: UseAuctionHomeDataResult;
let tree: TestRenderer.ReactTestRenderer;
function Harness({ query = '', visible = true }: { query?: string; visible?: boolean }) {
  value = useAuctionHomeData({ filterSheetVisible: visible, draftBrowse: { ...DEFAULT_BROWSE_STATE, query } });
  return null;
}
afterEach(() => { act(() => tree?.unmount()); vi.useRealTimers(); vi.clearAllMocks(); });
it('rejects an old count during the next selection debounce and after dismissal', async () => {
  vi.useFakeTimers();
  let resolveFirst!: (value: AuctionFacets) => void;
  let resolveSecond!: (value: AuctionFacets) => void;
  vi.mocked(getAuctionFacets)
    .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { resolveSecond = resolve; }));
  act(() => { tree = TestRenderer.create(<Harness query="shoes" />); });
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  act(() => tree.update(<Harness query="bags" />));
  await act(async () => { resolveFirst({ categories: [], price: { min: 0, max: 500 }, statusCounts: { live: 8, upcoming: 0, results: 0, watching: 0 } }); });
  expect(value.facets).toBeNull();
  expect(value.facetsLoading).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(getAuctionFacets).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'bags' }));
  act(() => tree.update(<Harness query="bags" visible={false} />));
  await act(async () => { resolveSecond({ categories: [], price: { min: 0, max: 500 }, statusCounts: { live: 2, upcoming: 0, results: 0, watching: 0 } }); });
  expect(value.facets).toBeNull();
  expect(value.facetsLoading).toBe(false);
});
