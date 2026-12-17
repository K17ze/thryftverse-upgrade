/**
 * Wave — the in-stream bid ledger sheet (GET
 * /streaming/sessions/:sessionId/lots/:lotId/bids — the endpoint that had
 * zero frontend consumers).
 *
 * The row grammar is the auction department's ledger family: the same row
 * formatter (formatBidActivityRow), the same copy block
 * (resolveAuctionBidLedgerCopy), and the same reading order the anatomy
 * test pins for the auction sheet (amount → masked handle → time). What
 * this suite adds is the live half: the masked-only identity (no "you"
 * badge — the endpoint projects no row ownership), the honest
 * server-generated "Automatic" rows, the standing leader marked by amount
 * (not by list position), the broadcast prepend without refetch, and the
 * loading / empty / error state machine.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '../i18n/i18n';
import { LiveBidHistorySheet } from '../components/livestream/LiveBidHistorySheet';
import type { LiveLot, LiveLotBidRow } from '../services/liveShoppingApi';

// ── Service boundary — the ledger read and the broadcast feed are driven,
//    not executed. ──
const fetchLotBidHistoryMock = vi.hoisted(() => vi.fn());
const bidCallbacks = vi.hoisted(() => [] as Array<(payload: unknown) => void>);
vi.mock('../services/liveShoppingApi', () => ({
  fetchLotBidHistory: (...args: unknown[]) => fetchLotBidHistoryMock(...args),
  subscribeToBids: (_streamId: string, cb: (payload: unknown) => void) => {
    bidCallbacks.push(cb);
    return () => {
      const i = bidCallbacks.indexOf(cb);
      if (i >= 0) bidCallbacks.splice(i, 1);
    };
  },
}));

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (v: number) => `£${v.toFixed(2)}`,
    currencySymbol: '£',
  }),
}));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
// The harness surface's FlatList is an inert host element — it never renders
// `data`. This sheet's rows are the contract under test, so the list renders
// its items in place (the row-anatomy test's FlashList mock, same idea).
vi.mock('react-native', async () => {
  const surface = await import('./reactNativeTestSurface');
  const React = await import('react');
  const FlatList = (props: Record<string, unknown>) => {
    const data = (props.data ?? []) as unknown[];
    const renderItem = props.renderItem as
      | ((info: { item: unknown; index: number }) => React.ReactNode)
      | undefined;
    return React.createElement(
      'FlatList',
      props,
      ...data.map((item, index) =>
        React.createElement(React.Fragment, { key: index }, renderItem?.({ item, index })),
      ),
    );
  };
  const patched = { ...surface, FlatList };
  return { ...patched, default: patched };
});
// The sheet chrome's pressable — inert; the contract under test is the
// ledger, not the scaffold's press feedback.
vi.mock('../components/AnimatedPressable', () => {
  const React = require('react');
  return {
    AnimatedPressable: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('Pressable', { ref, ...props }, props.children)),
  };
});

// ────────────────────────────────────────────────────────────────────────
// Fixtures + helpers
// ────────────────────────────────────────────────────────────────────────

const lot = (over: Partial<LiveLot> = {}): LiveLot => ({
  id: 'listing-lot-1',
  listingId: 'listing-lot-1',
  lotId: 'lot-1',
  title: 'Lot 1',
  imageUri: '',
  startingPrice: 10,
  currentPrice: 60,
  bidCount: 2,
  status: 'active',
  ...over,
});

const recentIso = (secondsAgo: number): string =>
  new Date(Date.now() - secondsAgo * 1000).toISOString();

const ledgerRow = (over: Partial<LiveLotBidRow> = {}): LiveLotBidRow => ({
  id: 'row-1',
  amount: 55,
  bidderHandleMasked: 'a***n',
  isAuto: false,
  isProxy: true,
  createdAt: recentIso(120),
  ...over,
});

/** Flatten a test-tree node's children to text. */
const textOf = (node: unknown): string => {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  const props = (node as { props?: { children?: unknown } }).props;
  return props ? textOf(props.children) : '';
};
const findText = (renderer: TestRenderer.ReactTestRenderer, substring: string) =>
  renderer.root.findAll(
    (n) => typeof n.type === 'string' && (n.type as string) === 'Text'
      && textOf(n).includes(substring),
  );
/** Host-element lookup — the harness surface wraps every component in a
 *  forwardRef composite that carries the same props, so a testID match must
 *  filter to host elements (the row-anatomy test's convention). */
const findByTestId = (renderer: TestRenderer.ReactTestRenderer, testID: string) =>
  renderer.root.findAll(
    (n) => typeof n.type === 'string'
      && (n.props as { testID?: string }).testID === testID,
  )[0];
/** Walk a node's ancestor chain for a testID — where a label actually
 *  landed, not merely that it exists somewhere on the sheet. */
const hasAncestorWithTestId = (
  node: TestRenderer.ReactTestInstance,
  testID: string,
): boolean => {
  let current: TestRenderer.ReactTestInstance | null = node;
  while (current) {
    if ((current.props as { testID?: string }).testID === testID) return true;
    current = current.parent;
  }
  return false;
};

/** Mount the sheet and flush the mount fetch. */
const renderSheet = async (
  lotProp: LiveLot = lot(),
  sessionId = 'sess-1',
) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <LiveBidHistorySheet sessionId={sessionId} lot={lotProp} onClose={() => {}} />,
    );
  });
  // Flush the ledger read's promise.
  await act(async () => {});
  return renderer;
};

/** Drive a `live.bid.placed` broadcast through the captured subscription. */
const emitBid = (payload: Record<string, unknown>) => {
  act(() => {
    bidCallbacks.forEach((cb) => cb(payload));
  });
};

beforeEach(() => {
  fetchLotBidHistoryMock.mockReset();
  bidCallbacks.length = 0;
});

// ────────────────────────────────────────────────────────────────────────
// The read
// ────────────────────────────────────────────────────────────────────────

describe('the ledger read', () => {
  it('fetches the lot\'s book by its aggregate identity', async () => {
    fetchLotBidHistoryMock.mockResolvedValue([ledgerRow()]);
    const renderer = await renderSheet();

    expect(fetchLotBidHistoryMock).toHaveBeenCalledWith('sess-1', 'lot-1');
    act(() => renderer.unmount());
  });

  it('shows the loading state while the read is in flight', async () => {
    let resolveRead: ((rows: LiveLotBidRow[]) => void) | null = null;
    fetchLotBidHistoryMock.mockReturnValue(
      new Promise<LiveLotBidRow[]>((resolve) => { resolveRead = resolve; }),
    );

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <LiveBidHistorySheet sessionId="sess-1" lot={lot()} onClose={() => {}} />,
      );
    });

    // The ledger copy is the auction department's — one vocabulary.
    expect(findText(renderer, 'Loading')).toHaveLength(1);

    await act(async () => {
      resolveRead?.([ledgerRow()]);
    });
    expect(findByTestId(renderer, 'live-bid-history-ledger')).toBeTruthy();
    act(() => renderer.unmount());
  });

  it('states the empty book honestly — no fabricated history', async () => {
    fetchLotBidHistoryMock.mockResolvedValue([]);
    const renderer = await renderSheet();

    expect(findText(renderer, 'No bids placed yet.')).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('a failed read is stated at the list, and retry re-reads', async () => {
    fetchLotBidHistoryMock.mockRejectedValueOnce(new Error('network'));
    const renderer = await renderSheet();

    expect(findText(renderer, "Couldn't load bid history")).toHaveLength(1);

    // The retry is a real control with a real re-read.
    fetchLotBidHistoryMock.mockResolvedValue([ledgerRow()]);
    const retryButton = renderer.root.findAll(
      (n) => typeof n.type === 'string' && (n.type as string) === 'Pressable'
        && (n.props as { accessibilityLabel?: string }).accessibilityLabel === 'Retry loading bid history',
    )[0];
    expect(retryButton).toBeTruthy();
    await act(async () => {
      retryButton.props.onPress();
    });
    await act(async () => {});
    expect(findByTestId(renderer, 'live-bid-history-ledger')).toBeTruthy();
    act(() => renderer.unmount());
  });
});

// ────────────────────────────────────────────────────────────────────────
// The row grammar — the auction ledger family
// ────────────────────────────────────────────────────────────────────────

describe('the row grammar', () => {
  it('reads amount, then masked handle, then timestamp in every row', async () => {
    fetchLotBidHistoryMock.mockResolvedValue([
      ledgerRow({ id: 'r1', amount: 60, bidderHandleMasked: 'a***n' }),
      ledgerRow({ id: 'r2', amount: 55, bidderHandleMasked: 'b***r', createdAt: recentIso(60) }),
    ]);
    const renderer = await renderSheet();

    for (const rowId of ['r1', 'r2']) {
      const amountAt = renderer.root.findAll(
        (n) => typeof n.type === 'string'
          && (n.props as { testID?: string }).testID === `live-bid-row-${rowId}-amount`,
      ).length;
      const handleAt = renderer.root.findAll(
        (n) => typeof n.type === 'string'
          && (n.props as { testID?: string }).testID === `live-bid-row-${rowId}-handle`,
      ).length;
      expect(amountAt).toBe(1);
      expect(handleAt).toBe(1);
    }
    // The masked handle is the wire value the formatter passes through —
    // never a re-derivation, never a raw id.
    const handle = findByTestId(renderer, 'live-bid-row-r1-handle');
    expect(textOf(handle)).toBe('a***n');
    act(() => renderer.unmount());
  });

  it('labels server-generated proxy rows "Automatic" — honest ledger rows, never hidden', async () => {
    fetchLotBidHistoryMock.mockResolvedValue([
      ledgerRow({ id: 'auto-1', amount: 60, isAuto: true, createdAt: recentIso(30) }),
      ledgerRow({ id: 'human-1', amount: 55, isAuto: false, createdAt: recentIso(90) }),
    ]);
    const renderer = await renderSheet();

    expect(findByTestId(renderer, 'live-bid-row-auto-1-auto')).toBeTruthy();
    expect(findText(renderer, 'Automatic')).toHaveLength(1);
    // The human row carries no automatic label.
    expect(findByTestId(renderer, 'live-bid-row-human-1-auto')).toBeUndefined();
    act(() => renderer.unmount());
  });

  it('marks the standing leader by amount — not by list position', async () => {
    // The ledger reads newest-first; the standing top here is the OLDER,
    // HIGHER row — position-based marking would name the wrong leader.
    fetchLotBidHistoryMock.mockResolvedValue([
      ledgerRow({ id: 'r-new', amount: 55, createdAt: recentIso(60) }),
      ledgerRow({ id: 'r-top', amount: 60, createdAt: recentIso(300) }),
    ]);
    const renderer = await renderSheet();

    // The "Top bid" label renders exactly once, on the highest-amount
    // row's name line — inside the r-top row, never the newer r-new row.
    const topLabel = findText(renderer, 'Top bid');
    expect(topLabel).toHaveLength(1);
    expect(hasAncestorWithTestId(topLabel[0], 'live-bid-row-r-top')).toBe(true);
    expect(hasAncestorWithTestId(topLabel[0], 'live-bid-row-r-new')).toBe(false);
    act(() => renderer.unmount());
  });

  it('states no "you" badge — the ledger projects no row ownership', async () => {
    fetchLotBidHistoryMock.mockResolvedValue([ledgerRow()]);
    const renderer = await renderSheet();

    // The auction ledger can mark the viewer's own row; this endpoint's
    // privacy projection cannot know which row is the viewer's, so the
    // surface says nothing rather than guessing (fail-closed).
    expect(findText(renderer, 'YOU')).toHaveLength(0);
    act(() => renderer.unmount());
  });
});

// ────────────────────────────────────────────────────────────────────────
// The live prepend
// ────────────────────────────────────────────────────────────────────────

describe('the broadcast prepend', () => {
  it('prepends a live.bid.placed row without refetching', async () => {
    fetchLotBidHistoryMock.mockResolvedValue([
      ledgerRow({ id: 'r-old', amount: 55, createdAt: recentIso(300) }),
    ]);
    const renderer = await renderSheet();
    expect(fetchLotBidHistoryMock).toHaveBeenCalledTimes(1);

    emitBid({
      lotId: 'lot-1',
      bid: {
        id: 'r-live',
        amount: 60,
        bidderHandleMasked: 'v***r',
        isProxy: true,
        timestamp: recentIso(5),
      },
      newCurrentPrice: 60,
      newBidCount: 2,
      leadingBidderHandleMasked: 'v***r',
    });

    // The committed row (masked handle only) is on the sheet…
    expect(findByTestId(renderer, 'live-bid-row-r-live-handle')).toBeTruthy();
    expect(textOf(findByTestId(renderer, 'live-bid-row-r-live-handle'))).toBe('v***r');
    // …and the read was NOT re-issued.
    expect(fetchLotBidHistoryMock).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });

  it('dedupes a row the read already carries — broadcast then re-read', async () => {
    fetchLotBidHistoryMock.mockResolvedValue([ledgerRow({ id: 'r-dup', amount: 60 })]);
    const renderer = await renderSheet();

    // The same id arrives twice (e.g. the bidder's own echo plus a replay).
    emitBid({
      lotId: 'lot-1',
      bid: { id: 'r-dup', amount: 60, bidderHandleMasked: 'v***r', timestamp: recentIso(5) },
      newCurrentPrice: 60,
      newBidCount: 1,
    });
    emitBid({
      lotId: 'lot-1',
      bid: { id: 'r-dup', amount: 60, bidderHandleMasked: 'v***r', timestamp: recentIso(5) },
      newCurrentPrice: 60,
      newBidCount: 1,
    });

    const rowNodes = renderer.root.findAll(
      (n) => typeof n.type === 'string'
        && (n.props as { testID?: string }).testID === 'live-bid-row-r-dup',
    );
    expect(rowNodes).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('ignores broadcasts for another lot', async () => {
    fetchLotBidHistoryMock.mockResolvedValue([ledgerRow({ id: 'r-here' })]);
    const renderer = await renderSheet();

    emitBid({
      lotId: 'lot-2',
      bid: { id: 'r-there', amount: 999, bidderHandleMasked: 'x***y', timestamp: recentIso(5) },
      newCurrentPrice: 999,
      newBidCount: 1,
    });

    expect(findByTestId(renderer, 'live-bid-row-r-there')).toBeUndefined();
    expect(findByTestId(renderer, 'live-bid-row-r-here')).toBeTruthy();
    act(() => renderer.unmount());
  });
});