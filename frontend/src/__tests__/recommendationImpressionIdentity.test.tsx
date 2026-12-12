import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import type { ViewToken } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRecommendationImpressions } from '../hooks/useRecommendationImpressions';

const flush = vi.fn();
let latest!: ReturnType<typeof useRecommendationImpressions>;
function Probe() {
  latest = useRecommendationImpressions(flush);
  return null;
}
async function mount() {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<Probe />); });
  return tree;
}
function report(...items: unknown[]) {
  const tokens: ViewToken[] = items.map((item, index) => ({ item, index, key: `render-${index}`, isViewable: true }));
  latest.onViewableItemsChanged({ changed: tokens, viewableItems: tokens });
}

describe('recommendation viewability identity', () => {
  beforeEach(() => { vi.useFakeTimers(); flush.mockClear(); });
  afterEach(() => { vi.useRealTimers(); });

  it('posts canonical Home listing IDs and excludes the Looks rail', async () => {
    const tree = await mount();
    act(() => report(
      { id: 'item_listing-1', routeId: 'listing-1' },
      { id: 'looks-rail-1', type: 'looks', looks: [] },
      { id: 'home-discovery-support', type: 'support' },
    ));
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(flush).toHaveBeenCalledExactlyOnceWith([{ listingId: 'listing-1', status: 'viewable' }]);
    await act(async () => tree.unmount());
  });

  it('does not replace a missing canonical route ID with a rendering key', async () => {
    const tree = await mount();
    act(() => report(
      { id: 'item_missing', routeId: '' },
      { id: 'item_null', routeId: null },
      { id: 'recommendation-key', listing: { id: 'canonical-2' } },
      { id: 'canonical-3' },
    ));
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(flush).toHaveBeenCalledExactlyOnceWith([
      { listingId: 'canonical-2', status: 'viewable' },
      { listingId: 'canonical-3', status: 'viewable' },
    ]);
    await act(async () => tree.unmount());
  });

  it('deduplicates a serve and cancels pending work on reset or unmount', async () => {
    const tree = await mount();
    const item = { id: 'item_listing-1', routeId: 'listing-1' };
    act(() => report(item));
    await act(async () => { vi.advanceTimersByTime(500); });
    act(() => report(item));
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(flush).toHaveBeenCalledOnce();
    act(() => { latest.reset(); report(item); latest.reset(); });
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(flush).toHaveBeenCalledOnce();
    act(() => report(item));
    await act(async () => tree.unmount());
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(flush).toHaveBeenCalledOnce();
  });

  it('a non-virtualized grid reports at rendered, and never claims viewability it cannot measure', async () => {
    const tree = await mount();
    act(() => {
      latest.markRendered(['listing-1', 'listing-2']);
      // The grid re-reports whenever the screen re-renders; the serve must still
      // be confirmed once per item.
      latest.markRendered(['listing-1']);
      latest.markRendered(['  ', '']);
    });
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(flush).toHaveBeenCalledExactlyOnceWith([
      { listingId: 'listing-1', status: 'rendered' },
      { listingId: 'listing-2', status: 'rendered' },
    ]);
    await act(async () => tree.unmount());
  });

  it('viewability upgrades an item the grid already reported', async () => {
    const tree = await mount();
    act(() => latest.markRendered(['listing-1']));
    await act(async () => { vi.advanceTimersByTime(500); });
    act(() => report({ id: 'item_listing-1', routeId: 'listing-1' }));
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(flush).toHaveBeenCalledTimes(2);
    expect(flush.mock.calls[1]![0]).toEqual([{ listingId: 'listing-1', status: 'viewable' }]);
    await act(async () => tree.unmount());
  });
});
