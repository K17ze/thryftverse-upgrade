import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ listAuctions: vi.fn() }));

vi.mock('../../services/marketApi', () => ({ listAuctions: api.listAuctions }));

// The clock and the row view models are not what this test is about; they are
// stubbed so the pagination lane can be exercised on its own.
vi.mock('../useServerClock', () => ({
  useBucketedServerClock: () => ({ secondClock: 0, minuteClock: 0, needsResync: false }),
  resolveAuctionTiming: (item: { id: string }) => ({ effectiveState: 'live', item }),
}));
vi.mock('../../utils/sellerAuctionState', () => ({ sellerAuctionBucket: () => 'live' }));
vi.mock('../../components/auction/sellerAuctionCentreViewModels', () => ({
  toViewModel: (raw: { id: string }) => ({ id: raw.id, bidCount: 0 }),
  computeStats: (items: { id: string }[]) => ({
    total: items.length,
    live: items.length,
    scheduled: 0,
    pending: 0,
    sold: 0,
    unsold: 0,
    cancelled: 0,
  }),
}));

vi.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect: () => void) => {
    React.useEffect(effect, [effect]);
  },
}));

import { useSellerAuctionCentreData } from './useSellerAuctionCentreData';

function renderHook<TResult>(render: () => TResult) {
  const result = { current: undefined as unknown as TResult };
  function TestComponent() {
    result.current = render();
    return null;
  }
  let testRenderer: TestRenderer.ReactTestRenderer;
  act(() => {
    testRenderer = TestRenderer.create(React.createElement(TestComponent));
  });
  return { result, unmount: () => testRenderer.unmount() };
}

function page(ids: string[], nextCursor: string | null) {
  return { items: ids.map((id) => ({ id })), nextCursor };
}

/** Only the auction rows matter here; the section header and empty sentinels
 *  are part of the list's own structure, not the window's contents. */
function auctionRowIds(rows: readonly { type: string }[]) {
  return rows.filter((row) => row.type === 'item').map((row) => (row as unknown as { id: string }).id);
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('seller auction centre window continuation', () => {
  beforeEach(() => {
    api.listAuctions.mockReset();
  });

  it('stops re-reading a failed page passively and re-reads it only on retry', async () => {
    api.listAuctions
      .mockResolvedValueOnce(page(['a1', 'a2'], 'CURSOR_1'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(page(['a3'], null));

    const { result, unmount } = renderHook(() => useSellerAuctionCentreData());
    await settle();

    expect(auctionRowIds(result.current.flatData)).toEqual(['a1', 'a2']);
    expect(result.current.cursor).toBe('CURSOR_1');

    await act(async () => { await result.current.handleLoadMore(); });

    // The failed page must be visible as a fact without discarding the rows
    // already on screen, and without pretending the ledger ended.
    expect(result.current.pageError).toBe(true);
    expect(auctionRowIds(result.current.flatData)).toEqual(['a1', 'a2']);
    expect(result.current.cursor).toBe('CURSOR_1');

    // This list previously had no passive lane at all. Adding one without the
    // guard would re-fire the same failing request on every further scroll.
    const callsAfterFailure = api.listAuctions.mock.calls.length;
    await act(async () => {
      await result.current.handleLoadMore();
      await result.current.handleLoadMore();
    });
    expect(api.listAuctions.mock.calls.length).toBe(callsAfterFailure);

    // The footer's retry is the deliberate ask, and it asks for the same page.
    await act(async () => { result.current.retryLoadMore(); });
    expect(api.listAuctions).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: 'CURSOR_1' }),
    );
    expect(result.current.pageError).toBe(false);
    expect(auctionRowIds(result.current.flatData)).toEqual(['a1', 'a2', 'a3']);

    unmount();
  });
});
