/**
 * Qualified detail view — the PDP's backend view record.
 *
 * The locks:
 *  - A visit that holds the screen for the qualification dwell writes
 *    `qualified: true` (qualified_detail_view) — the moment the threshold is
 *    crossed, not at mount.
 *  - A visit that ends below the threshold writes `qualified: false`: the
 *    open is still recorded, honestly unqualified. Exactly ONE view write
 *    per visit either way.
 *  - Background time does not qualify: the dwell clock pauses with AppState,
 *    so a phone left on the listing cannot manufacture attention.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  trackListingView: vi.fn(async (..._args: unknown[]) => ({ ok: true, recorded: true })),
  appStateChange: null as null | ((state: string) => void),
  removeListener: vi.fn(),
}));

vi.mock('../services/listingsApi', () => ({
  trackListingView: (...args: unknown[]) => h.trackListingView(...args),
  createListingViewIdempotencyKey: (listingId: string, seed: string) => `view_${listingId}_${seed}`,
}));

vi.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: (_event: string, callback: (state: string) => void) => {
      h.appStateChange = callback;
      return { remove: h.removeListener };
    },
  },
}));

import {
  useQualifiedListingView,
  QUALIFIED_VIEW_DWELL_MS,
} from '../hooks/itemDetail/useQualifiedListingView';

let latestId: string | null = 'listing-9';
function Probe() {
  useQualifiedListingView(latestId, { source: 'recommendations' });
  return null;
}
async function mount() {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<Probe />); });
  return tree;
}
type ViewCall = [string, { qualified?: boolean; idempotencyKey?: string; source?: string }];
const viewCalls = () => h.trackListingView.mock.calls as unknown as ViewCall[];

beforeEach(() => {
  vi.useFakeTimers();
  h.trackListingView.mockClear();
  h.trackListingView.mockResolvedValue({ ok: true, recorded: true });
  h.appStateChange = null;
  h.removeListener.mockClear();
  latestId = 'listing-9';
});
afterEach(() => { vi.useRealTimers(); });

describe('useQualifiedListingView — the qualification decision', () => {
  it('writes the qualified action when the dwell threshold is crossed, exactly once', async () => {
    const tree = await mount();
    // Mount alone must NOT claim qualification — the old behaviour fired
    // qualified:true the moment data arrived.
    await act(async () => { vi.advanceTimersByTime(QUALIFIED_VIEW_DWELL_MS - 1); });
    expect(h.trackListingView).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(viewCalls()).toHaveLength(1);
    expect(viewCalls()[0][0]).toBe('listing-9');
    expect(viewCalls()[0][1]).toMatchObject({
      qualified: true,
      source: 'recommendations',
    });
    // And the visit ending afterwards must not write a second row.
    await act(async () => { vi.advanceTimersByTime(5000); });
    await act(async () => tree.unmount());
    expect(viewCalls()).toHaveLength(1);
  });

  it('an unqualified visit still records its open — below the threshold at exit', async () => {
    const tree = await mount();
    await act(async () => { vi.advanceTimersByTime(1200); });
    expect(h.trackListingView).not.toHaveBeenCalled();
    await act(async () => tree.unmount());
    expect(viewCalls()).toHaveLength(1);
    expect(viewCalls()[0][0]).toBe('listing-9');
    expect(viewCalls()[0][1].qualified).toBe(false);
  });

  it('background time does not qualify — the dwell clock pauses with AppState', async () => {
    const tree = await mount();
    await act(async () => { vi.advanceTimersByTime(1500); });
    // Backgrounded well past the threshold's wall-clock reach.
    act(() => { h.appStateChange?.('background'); });
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(h.trackListingView).not.toHaveBeenCalled();
    // Back to the foreground: only 500ms more of real dwell — still short.
    act(() => { h.appStateChange?.('active'); });
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(h.trackListingView).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(200); });
    expect(viewCalls()).toHaveLength(1);
    expect(viewCalls()[0][1].qualified).toBe(true);
    await act(async () => tree.unmount());
    expect(viewCalls()).toHaveLength(1);
  });

  it('a listing that never loads writes nothing — no phantom view', async () => {
    latestId = null;
    const tree = await mount();
    await act(async () => { vi.advanceTimersByTime(10_000); });
    await act(async () => tree.unmount());
    expect(h.trackListingView).not.toHaveBeenCalled();
  });

  it('removes the AppState subscription on unmount — no listener leak', async () => {
    const tree = await mount();
    await act(async () => tree.unmount());
    expect(h.removeListener).toHaveBeenCalled();
  });
});