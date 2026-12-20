/**
 * Recommendation impression ledger + dwell verdicts.
 *
 * The grammar this file locks:
 *
 *  - `rendered` is confirmed the moment a listing draws on screen (identity
 *    extraction: canonical Home listing IDs, Looks/support excluded).
 *  - `viewable` is a DWELL claim (migration 141: dwell + exposure). Exposure
 *    alone no longer confirms it — the tile must hold the viewport for
 *    VIEWABLE_DWELL_MS, and the confirmation carries the measured
 *    `viewability.dwellMs` record the impression endpoint stores.
 *  - A tile that leaves before the threshold produces exactly one rapid-skip
 *    verdict per listing per lifecycle — the negative attention signal the
 *    ranking contract consumes. Below-threshold behaviour never claims
 *    viewability; above-threshold behaviour never claims a skip.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import type { ViewToken } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useRecommendationImpressions,
  VIEWABLE_DWELL_MS,
} from '../hooks/useRecommendationImpressions';

const flush = vi.fn();
const skip = vi.fn();
let latest!: ReturnType<typeof useRecommendationImpressions>;
function Probe() {
  latest = useRecommendationImpressions(flush, skip);
  return null;
}
async function mount() {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<Probe />); });
  return tree;
}
/** A batch of tokens becoming viewable (entries in viewableItems). */
function reportEntered(...items: unknown[]) {
  const tokens: ViewToken[] = items.map((item, index) => ({ item, index, key: `render-${index}`, isViewable: true }));
  latest.onViewableItemsChanged({ changed: tokens, viewableItems: tokens });
}
/** The same tokens leaving the viewport (exits arrive via `changed`). */
function reportExited(...items: unknown[]) {
  const tokens: ViewToken[] = items.map((item, index) => ({ item, index, key: `render-${index}`, isViewable: false }));
  latest.onViewableItemsChanged({ changed: tokens, viewableItems: [] });
}

describe('recommendation viewability identity', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    flush.mockClear();
    skip.mockClear();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('posts canonical Home listing IDs and excludes the Looks rail', async () => {
    const tree = await mount();
    act(() => reportEntered(
      { id: 'item_listing-1', routeId: 'listing-1' },
      { id: 'looks-rail-1', type: 'looks', looks: [] },
      { id: 'home-discovery-support', type: 'support' },
    ));
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(flush).toHaveBeenCalledExactlyOnceWith([{ listingId: 'listing-1', status: 'rendered' }]);
    await act(async () => tree.unmount());
  });

  it('does not replace a missing canonical route ID with a rendering key', async () => {
    const tree = await mount();
    act(() => reportEntered(
      { id: 'item_missing', routeId: '' },
      { id: 'item_null', routeId: null },
      { id: 'recommendation-key', listing: { id: 'canonical-2' } },
      { id: 'canonical-3' },
    ));
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(flush).toHaveBeenCalledExactlyOnceWith([
      { listingId: 'canonical-2', status: 'rendered' },
      { listingId: 'canonical-3', status: 'rendered' },
    ]);
    await act(async () => tree.unmount());
  });

  it('deduplicates a serve and cancels pending work on reset or unmount', async () => {
    const tree = await mount();
    const item = { id: 'item_listing-1', routeId: 'listing-1' };
    act(() => reportEntered(item));
    await act(async () => { vi.advanceTimersByTime(500); });
    act(() => reportEntered(item));
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(flush).toHaveBeenCalledOnce();
    act(() => { latest.reset(); reportEntered(item); latest.reset(); });
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(flush).toHaveBeenCalledOnce();
    act(() => reportEntered(item));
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
});

describe('dwell verdicts — the attention half of the impression contract', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    flush.mockClear();
    skip.mockClear();
  });
  afterEach(() => { vi.useRealTimers(); });

  const item = { id: 'item_listing-1', routeId: 'listing-1' };

  it('exposure alone does not claim viewability — the dwell threshold does, with the measured record', async () => {
    const tree = await mount();
    act(() => reportEntered(item));
    // Exposure confirmed at rendered; still short of the dwell threshold.
    await act(async () => { vi.advanceTimersByTime(VIEWABLE_DWELL_MS - 1); });
    const statuses = flush.mock.calls.map((c) => (c[0] as Array<{ status: string }>)[0]?.status);
    expect(statuses).toEqual(['rendered']);
    expect(skip).not.toHaveBeenCalled();
    // The threshold crossing while still on screen confirms viewable with the
    // viewability record the backend stores.
    await act(async () => { vi.advanceTimersByTime(1); });
    await act(async () => { vi.advanceTimersByTime(500); });
    const viewableCall = flush.mock.calls.find(
      (c) => (c[0] as Array<{ status: string }>)[0]?.status === 'viewable',
    );
    expect(viewableCall).toBeTruthy();
    expect(viewableCall![0]).toEqual([
      { listingId: 'listing-1', status: 'viewable', viewability: { dwellMs: VIEWABLE_DWELL_MS } },
    ]);
    expect(skip).not.toHaveBeenCalled();
    await act(async () => tree.unmount());
  });

  it('a tile that leaves below the threshold is a rapid skip, never a viewability claim', async () => {
    const tree = await mount();
    act(() => reportEntered(item));
    await act(async () => { vi.advanceTimersByTime(400); });
    act(() => reportExited(item));
    expect(skip).toHaveBeenCalledExactlyOnceWith('listing-1', 400);
    await act(async () => { vi.advanceTimersByTime(VIEWABLE_DWELL_MS + 500); });
    await act(async () => { vi.advanceTimersByTime(500); });
    // The only impression claim is the rendered rung.
    expect(flush.mock.calls.map((c) => (c[0] as Array<{ status: string }>)[0]?.status)).toEqual(['rendered']);
    await act(async () => tree.unmount());
  });

  it('a tile that leaves above the threshold confirms viewable with its actual dwell — no skip', async () => {
    const tree = await mount();
    act(() => reportEntered(item));
    await act(async () => { vi.advanceTimersByTime(1500); });
    // The timer already confirmed at the threshold while visible; the exit
    // must not add a second claim and must not report a skip.
    expect(skip).not.toHaveBeenCalled();
    act(() => reportExited(item));
    expect(skip).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(500); });
    const viewableCalls = flush.mock.calls.filter(
      (c) => (c[0] as Array<{ status: string }>)[0]?.status === 'viewable',
    );
    expect(viewableCalls).toHaveLength(1);
    expect(viewableCalls[0][0]).toEqual([
      { listingId: 'listing-1', status: 'viewable', viewability: { dwellMs: VIEWABLE_DWELL_MS } },
    ]);
    await act(async () => tree.unmount());
  });

  it('dwell accumulates across exposure sessions — a skipped glance can still grow into a viewable look', async () => {
    const tree = await mount();
    act(() => reportEntered(item));
    await act(async () => { vi.advanceTimersByTime(600); });
    act(() => reportExited(item));
    // The first session closed below the threshold: an honest skip verdict.
    expect(skip).toHaveBeenCalledExactlyOnceWith('listing-1', 600);
    // The person returns for a longer look; the accumulated 600ms carries, so
    // the threshold is crossed 400ms into the second session.
    act(() => reportEntered(item));
    await act(async () => { vi.advanceTimersByTime(400); });
    await act(async () => { vi.advanceTimersByTime(500); });
    const viewableCall = flush.mock.calls.find(
      (c) => (c[0] as Array<{ status: string }>)[0]?.status === 'viewable',
    );
    expect(viewableCall).toBeTruthy();
    expect((viewableCall![0] as Array<{ viewability?: { dwellMs: number } }>)[0]?.viewability?.dwellMs)
      .toBe(VIEWABLE_DWELL_MS);
    // Still exactly one skip — the later qualified look does not erase the
    // earlier verdict, and the re-entry does not manufacture a second one.
    expect(skip).toHaveBeenCalledOnce();
    await act(async () => tree.unmount());
  });

  it('one skip verdict per listing per lifecycle — repeated bounces are one signal', async () => {
    const tree = await mount();
    act(() => reportEntered(item));
    await act(async () => { vi.advanceTimersByTime(300); });
    act(() => reportExited(item));
    act(() => reportEntered(item));
    await act(async () => { vi.advanceTimersByTime(200); });
    act(() => reportExited(item));
    expect(skip).toHaveBeenCalledOnce();
    await act(async () => tree.unmount());
  });

  it('an unresolved exposure at unmount is dropped — neither a skip nor a claim', async () => {
    const tree = await mount();
    act(() => reportEntered(item));
    await act(async () => { vi.advanceTimersByTime(300); });
    // Unmount mid-dwell: the exposure session and every pending timer die
    // with the surface — the person left the screen, not the tile.
    await act(async () => tree.unmount());
    await act(async () => { vi.advanceTimersByTime(VIEWABLE_DWELL_MS + 1000); });
    expect(skip).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
  });
});