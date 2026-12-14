/**
 * Seller bid removal — the client half of POST /auctions/:id/bids/:bidId/cancel.
 *
 * The route has always existed (seller gate before the bid lookup, live-only,
 * not window-bound, stored reason pinned to 'seller_cancelled'); what was
 * missing was any client that could reach it. These tests pin the client
 * contract the route was built for:
 *
 *  - the Remove action is the SELLER's, on the bidder's rows — a non-seller
 *    viewer never sees it even with the handler wired, and no viewer sees it
 *    on a closed lot or a withdrawn row;
 *  - the confirm names the two facts that make the act consequential for
 *    someone else: the bidder's ENTIRE participation comes out, and the
 *    bidder is notified. The seller supplies no reason — the only free text
 *    is the optional note, and a blank note is not sent;
 *  - the seller's stored reason is never client-supplied (the wire body
 *    carries only the note; the route pins the reason — pinned backend-side
 *    in __tests__/auctionBidRetraction.test.ts).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { Text as RNText } from 'react-native';
import '../i18n/i18n';
import { AuctionBidHistorySheet } from '../components/auction/AuctionBidHistorySheet';
import { AuctionRemoveBidSheet } from '../components/auction/AuctionRemoveBidSheet';
import type { AuctionBidActivity } from '../services/marketApi';
import type { AuctionBidLedgerState } from '../hooks/auctiondetail/useAuctionBidLedger';

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }) };
});

vi.mock('../components/BottomSheet', () => ({
  BottomSheet: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('../components/ui/Text', () => ({
  Headline: ({ children }: { children: React.ReactNode }) => children,
  Meta: ({ children }: { children: React.ReactNode }) => children,
}));

// The alert glyph is reinforcement; the message carries the alert.
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));

// The real button carries press physics and haptics that are not the
// contract under test; the mock keeps the title, the label and the gate.
vi.mock('../components/ui/AppButton', () => ({
  AppButton: ({
    title,
    onPress,
    disabled,
    accessibilityLabel,
  }: {
    title: string;
    onPress: () => void;
    disabled?: boolean;
    accessibilityLabel?: string;
  }) => (
    <RNText
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={disabled ? undefined : onPress}
    >
      {title}
    </RNText>
  ),
}));

vi.mock('@shopify/flash-list', () => ({
  FlashList: ({
    data,
    renderItem,
  }: {
    data: unknown[];
    renderItem: (args: { item: unknown; index: number }) => React.ReactNode;
  }) => (
    <>
      {data.map((item, index) => renderItem({ item, index }))}
    </>
  ),
}));

const serverNow = '2026-11-01T12:00:00.000Z';
const formatFromFiat = (amount: number) => `£${amount.toFixed(2)}`;

/** A bidder's live row — the row the seller's action targets. */
const bidderBid: AuctionBidActivity = {
  id: 11,
  bidderId: 'bidder-other',
  bidderUsername: 'j***n',
  amountGbp: 120,
  createdAt: '2026-11-01T11:58:00.000Z',
  isAuto: false,
  isViewer: false,
  retractedAt: null,
  retractedReason: null,
};

function ledgerState(rows: AuctionBidActivity[]): AuctionBidLedgerState {
  return {
    rows,
    isReading: false,
    isError: false,
    coverage: { state: 'complete', shown: rows.length },
    retry: vi.fn(),
    canLoadOlder: false,
    isReadingOlder: false,
    olderReadFailed: false,
    reachedEnd: false,
    loadOlder: vi.fn(),
  };
}

/** Every string the rendered tree actually holds — the flat JSON view, so
 *  nested emphasis runs inside a sentence are collected, not stringified. */
function renderedText(renderer: TestRenderer.ReactTestRenderer): string {
  const parts: string[] = [];
  const walk = (node: unknown): void => {
    if (node == null || typeof node === 'boolean') return;
    if (typeof node === 'string' || typeof node === 'number') {
      parts.push(String(node));
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const record = node as { children?: unknown };
    if (record.children != null) walk(record.children);
  };
  walk(renderer.toJSON());
  return parts.join('\n');
}

type RemoveSpy = Mock<(bid: AuctionBidActivity) => void>;

function renderHistory(options: {
  viewerIsSeller: boolean;
  status?: 'live' | 'ended';
  onRemoveBid?: RemoveSpy;
  rows?: AuctionBidActivity[];
}) {
  const onRemoveBid = options.onRemoveBid ?? vi.fn<(bid: AuctionBidActivity) => void>();
  const rows = options.rows ?? [bidderBid];
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <AuctionBidHistorySheet
        visible
        onDismiss={vi.fn()}
        ledger={ledgerState(rows)}
        serverNow={serverNow}
        formatFromFiat={formatFromFiat}
        status={options.status ?? 'live'}
        viewerIsSeller={options.viewerIsSeller}
        onRemoveBid={onRemoveBid}
      />,
    );
  });
  return { renderer, onRemoveBid };
}

function removeActions(renderer: TestRenderer.ReactTestRenderer) {
  return renderer.root.findAll(
    (node) =>
      typeof node.type === 'string' &&
      String(node.props.accessibilityLabel ?? '').startsWith('Remove this bid of '),
  );
}

describe('the seller Remove action on bidder rows', () => {
  it('never appears for a non-seller viewer, even with the handler wired', () => {
    // The route answers a non-seller with SELLER_RESTRICTED before it even
    // looks the bid up — offering the control to anyone else would be
    // offering a refusal.
    const { renderer } = renderHistory({ viewerIsSeller: false });
    expect(removeActions(renderer)).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('appears on the bidder live row for the seller and targets that row', () => {
    const { renderer, onRemoveBid } = renderHistory({ viewerIsSeller: true });
    const actions = removeActions(renderer);
    expect(actions).toHaveLength(1);
    expect(actions[0].props.accessibilityLabel).toBe('Remove this bid of £120.00');
    act(() => actions[0].props.onPress());
    expect(onRemoveBid).toHaveBeenCalledTimes(1);
    expect(onRemoveBid.mock.calls[0][0].id).toBe(11);
    act(() => renderer.unmount());
  });

  it('stays away once the lot is closed or the row is already withdrawn', () => {
    const closed = renderHistory({ viewerIsSeller: true, status: 'ended' });
    expect(removeActions(closed.renderer)).toHaveLength(0);
    act(() => closed.renderer.unmount());

    const withdrawn = renderHistory({
      viewerIsSeller: true,
      rows: [{ ...bidderBid, retractedAt: '2026-11-01T11:59:00.000Z', retractedReason: 'seller_cancelled' }],
    });
    expect(removeActions(withdrawn.renderer)).toHaveLength(0);
    act(() => withdrawn.renderer.unmount());
  });
});

describe('the remove confirm sheet', () => {
  function renderConfirm(options: {
    bid?: AuctionBidActivity | null;
    onConfirm?: Mock<(note?: string) => void>;
    error?: string | null;
  } = {}) {
    const onConfirm = options.onConfirm ?? vi.fn<(note?: string) => void>();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <AuctionRemoveBidSheet
          bid={options.bid === undefined ? bidderBid : options.bid}
          error={options.error ?? null}
          formatFromFiat={formatFromFiat}
          onDismiss={vi.fn()}
          onConfirm={onConfirm}
        />,
      );
    });
    return { renderer, onConfirm, text: renderedText(renderer) };
  }

  function findButton(renderer: TestRenderer.ReactTestRenderer, label: string) {
    const [node] = renderer.root.findAll(
      (n) => typeof n.type === 'string' && n.props.accessibilityLabel === label,
    );
    return node;
  }

  function typeNote(renderer: TestRenderer.ReactTestRenderer, value: string) {
    const [input] = renderer.root.findAll(
      (n) => typeof n.type === 'string' && n.props.testID === 'remove-bid-note',
    );
    act(() => input.props.onChangeText(value));
  }

  it('names the consequence — the whole participation, the re-resolved price, the notified bidder — before committing', () => {
    const { renderer, text } = renderConfirm();
    // The whole participation — not just the tapped row.
    expect(text).toContain('entire participation');
    // The price re-resolves over what remains.
    expect(text).toContain('re-resolves');
    // The bidder hears about it.
    expect(text).toContain('bidder is notified');
    // And it cannot be walked back.
    expect(text).toContain("can't be undone");
    // The amount the seller is removing is named.
    expect(text).toContain('£120.00');
    act(() => renderer.unmount());
  });

  it('offers no reason picker — the seller supplies no retraction reason', () => {
    const { renderer, text } = renderConfirm();
    // The bidder's sheet demands one of three enum reasons; the seller's
    // must not imply one — the stored value is the route's own constant.
    expect(text).not.toMatch(/reason/i);
    expect(text).toContain('Note for the bidder (optional)');
    act(() => renderer.unmount());
  });

  it('commits with no note when the field is blank', () => {
    const blank = renderConfirm();
    act(() => findButton(blank.renderer, 'Remove bid').props.onPress());
    expect(blank.onConfirm).toHaveBeenCalledWith(undefined);
    act(() => blank.renderer.unmount());
  });

  it('commits the trimmed note when the seller typed one', () => {
    const typed = renderConfirm();
    typeNote(typed.renderer, '  Sold elsewhere — sorry!  ');
    act(() => findButton(typed.renderer, 'Remove bid').props.onPress());
    expect(typed.onConfirm).toHaveBeenCalledWith('Sold elsewhere — sorry!');
    act(() => typed.renderer.unmount());
  });

  it('reads a server-declared failure back inside the sheet', () => {
    const { renderer, text } = renderConfirm({
      error: 'This auction is no longer live — bids can’t be removed now.',
    });
    expect(text).toContain('no longer live');
    act(() => renderer.unmount());
  });
});