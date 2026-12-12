import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { AuctionBidActivity } from '../../services/marketApi';
import { AUCTION_BID_LEDGER_ROW_BOUND } from '../../../../packages/domain/auctionBidLedger';

/** One page as the hook holds it — the same shape it declares, restated here so the test drives the
 *  hook's own `queryFn` and `getNextPageParam` instead of guessing at their results. */
interface LedgerPage {
  rows: AuctionBidActivity[];
  nextCursor: string | null;
  hasMore: boolean;
}

interface InfiniteOptions {
  queryFn: (context: { pageParam: string | null }) => Promise<LedgerPage>;
  getNextPageParam: (lastPage: LedgerPage) => string | null | undefined;
  initialPageParam: string | null;
  enabled: boolean;
}

const harness = vi.hoisted(() => ({
  state: {
    data: undefined as
      | { pages: LedgerPage[]; pageParams: (string | null)[] }
      | undefined,
    isPending: false,
    isFetching: false,
    isError: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    hasNextPage: undefined as boolean | undefined,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  },
  options: null as unknown,
  invalidate: vi.fn(),
}));

vi.mock('@tanstack/react-query', () => ({
  useInfiniteQuery: (options: unknown) => {
    harness.options = options;
    return harness.state;
  },
  useQueryClient: () => ({ invalidateQueries: harness.invalidate }),
}));
vi.mock('../../services/marketApi', () => ({ listAuctionBids: vi.fn() }));
vi.mock('../../store/useStore', () => ({
  useStore: (selector: (state: { currentUser: null }) => unknown) => selector({ currentUser: null }),
}));

import { listAuctionBids } from '../../services/marketApi';
import { useAuctionBidLedger } from './useAuctionBidLedger';

const listBids = listAuctionBids as unknown as Mock<(id: string, options?: unknown) => Promise<unknown>>;

function row(id: number, overrides: Partial<AuctionBidActivity> = {}): AuctionBidActivity {
  return {
    id,
    bidderId: `bidder-${id}`,
    bidderUsername: `b***${id}`,
    amountGbp: 20 + id,
    createdAt: `2026-11-01T11:5${id % 10}:00.000Z`,
    isAuto: false,
    isViewer: false,
    retractedAt: null,
    retractedReason: null,
    ...overrides,
  };
}

function page(rows: AuctionBidActivity[], nextCursor: string | null, hasMore: boolean): LedgerPage {
  return { rows, nextCursor, hasMore };
}

type StateOverrides = Partial<typeof harness.state>;

function mounted(seed?: AuctionBidActivity[], state: StateOverrides = {}) {
  // Each mount starts from its own spies: a claim that a control made no request is only meaningful if
  // the counter belongs to this mount.
  harness.state.fetchNextPage.mockClear();
  harness.state.refetch.mockClear();
  harness.invalidate.mockClear();
  Object.assign(harness.state, {
    data: undefined,
    isPending: false,
    isFetching: false,
    isError: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    hasNextPage: undefined,
  }, state);

  let result!: ReturnType<typeof useAuctionBidLedger>;
  function Probe() {
    result = useAuctionBidLedger({ auctionId: 'auction-a', active: true, seed });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<Probe />);
  });
  return {
    result,
    options: harness.options as InfiniteOptions,
    unmount: () => act(() => renderer.unmount()),
  };
}

describe('useAuctionBidLedger', () => {
  it('retains detail rows and offers retry when the ledger read fails', () => {
    const seed = [row(7)];
    const { result, unmount } = mounted(seed, { isPending: false, isFetching: false, isError: true });

    // The window the detail already painted stays on screen — it is disclosure, not a reading.
    expect(result.rows.map((r) => r.id)).toEqual([7]);
    expect(result.coverage).toEqual({ state: 'unknown', shown: 1 });
    expect(result.isError).toBe(true);

    act(() => result.retry());
    expect(harness.state.refetch).toHaveBeenCalledOnce();
    expect(result.canLoadOlder).toBe(false);
    unmount();
  });

  it('asks the first page at the server bound and continues with the cursor that page handed back', async () => {
    listBids.mockReset();
    listBids.mockResolvedValue({
      items: [row(1)],
      nextCursor: 'cursor-page-1',
      hasMore: true,
    });

    const { options, unmount } = mounted();

    expect(options.enabled).toBe(true);
    expect(options.initialPageParam).toBeNull();

    let first!: LedgerPage;
    await act(async () => {
      first = await options.queryFn({ pageParam: options.initialPageParam });
    });

    // A completeness claim about the bound is only honest if the page was asked for at the bound, and a
    // first page has no cursor to send.
    expect(listBids).toHaveBeenCalledWith('auction-a', { limit: AUCTION_BID_LEDGER_ROW_BOUND, cursor: undefined });
    expect(first.rows.map((r) => r.id)).toEqual([1]);
    expect(first.hasMore).toBe(true);

    // The continuation is exactly the position the server named. A page that says more exists but names
    // no position cannot be followed, and a page that ends is not followed either.
    expect(options.getNextPageParam(first)).toBe('cursor-page-1');
    expect(options.getNextPageParam(page([row(2)], null, false))).toBeUndefined();
    expect(options.getNextPageParam(page([row(2)], 'cursor-x', false))).toBeUndefined();
    expect(options.getNextPageParam(page([row(2)], null, true))).toBeUndefined();

    await act(async () => {
      await options.queryFn({ pageParam: 'cursor-page-1' });
    });
    expect(listBids).toHaveBeenLastCalledWith('auction-a', {
      limit: AUCTION_BID_LEDGER_ROW_BOUND,
      cursor: 'cursor-page-1',
    });
    unmount();
  });

  it('reads a full page that says nothing follows as the whole ledger, and offers no continuation', () => {
    const rows = Array.from({ length: AUCTION_BID_LEDGER_ROW_BOUND }, (_, i) => row(i + 1));
    const { result, unmount } = mounted(undefined, {
      data: { pages: [page(rows, null, false)], pageParams: [null] },
      hasNextPage: false,
    });

    expect(result.coverage).toEqual({ state: 'complete', shown: AUCTION_BID_LEDGER_ROW_BOUND });
    expect(result.canLoadOlder).toBe(false);
    // Nothing was ever asked for, so nothing can be closed: an ending nobody looked for is not stated.
    expect(result.reachedEnd).toBe(false);

    act(() => result.loadOlder());
    expect(harness.state.fetchNextPage).not.toHaveBeenCalled();
    unmount();
  });

  it('a full page that says more exists is bounded, and the reader may go on', () => {
    const rows = Array.from({ length: AUCTION_BID_LEDGER_ROW_BOUND }, (_, i) => row(i + 1));
    const { result, unmount } = mounted(undefined, {
      data: { pages: [page(rows, 'cursor-page-1', true)], pageParams: [null] },
      hasNextPage: true,
    });

    // The route's answer bounds the claim, and `shown` is how far this reading reaches — not the limit.
    expect(result.coverage).toEqual({ state: 'bounded', shown: AUCTION_BID_LEDGER_ROW_BOUND });
    expect(result.canLoadOlder).toBe(true);
    expect(result.reachedEnd).toBe(false);

    act(() => result.loadOlder());
    expect(harness.state.fetchNextPage).toHaveBeenCalledOnce();
    unmount();
  });

  it('will not ask for a second page while the first reading is still arriving', () => {
    const rows = Array.from({ length: AUCTION_BID_LEDGER_ROW_BOUND }, (_, i) => row(i + 1));
    const { result, unmount } = mounted(undefined, {
      data: { pages: [page(rows, 'cursor-page-1', true)], pageParams: [null] },
      hasNextPage: true,
      isFetchingNextPage: true,
    });

    expect(result.isReadingOlder).toBe(true);
    act(() => result.loadOlder());
    expect(harness.state.fetchNextPage).not.toHaveBeenCalled();
    unmount();
  });

  it('states an end only after the reader asked for more', () => {
    const first = Array.from({ length: AUCTION_BID_LEDGER_ROW_BOUND }, (_, i) => row(i + 1));
    const second = Array.from({ length: 60 }, (_, i) => row(1000 + i));
    const { result, unmount } = mounted(undefined, {
      data: {
        pages: [page(first, 'cursor-page-1', true), page(second, null, false)],
        pageParams: [null, 'cursor-page-1'],
      },
      hasNextPage: false,
    });

    // A walked reading is measured by what arrived, so the claim says 260 and not the page size.
    expect(result.coverage).toEqual({ state: 'complete', shown: AUCTION_BID_LEDGER_ROW_BOUND + 60 });
    expect(result.canLoadOlder).toBe(false);
    expect(result.reachedEnd).toBe(true);
    unmount();
  });

  it('a continuation that did not arrive is not a failed read of the ledger', () => {
    const rows = Array.from({ length: AUCTION_BID_LEDGER_ROW_BOUND }, (_, i) => row(i + 1));
    const { result, unmount } = mounted(undefined, {
      data: { pages: [page(rows, 'cursor-page-1', true)], pageParams: [null] },
      hasNextPage: true,
      isFetchNextPageError: true,
      isError: false,
    });

    // The pages that arrived are a real reading; only the page that did not arrive is missing.
    expect(result.olderReadFailed).toBe(true);
    expect(result.isError).toBe(false);
    expect(result.rows).toHaveLength(AUCTION_BID_LEDGER_ROW_BOUND);
    expect(result.coverage.state).toBe('bounded');
    unmount();
  });
});
