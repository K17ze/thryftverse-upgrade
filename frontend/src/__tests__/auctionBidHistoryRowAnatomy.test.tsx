/**
 * Bid-history ledger anatomy (eBay `vi_bid_history_card` parity).
 *
 * The reference row is a two-column layout split on a 40% guideline: the
 * amount owns the left column's first line, the masked bidder handle sits
 * directly beneath it, and the timestamp owns the right column. The old row
 * inverted that — handle first, money last — so these assertions pin the
 * reading order of the rendered tree (amount → handle → time) rather than a
 * screenshot. Retraction evidence stacks under the timestamp; the viewer
 * badge, "Top bid" emphasis and Retract affordance stay.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { StyleSheet } from 'react-native';
import { AuctionBidHistorySheet } from '../components/auction/AuctionBidHistorySheet';
import { formatBidActivityRow } from '../utils/auctionDetailLogic';
import type { AuctionBidActivity } from '../services/marketApi';

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});

vi.mock('../components/BottomSheet', () => ({
  BottomSheet: ({ children }: { children: React.ReactNode }) => children,
}));

// The header is not the anatomy under test; the row body is.
vi.mock('../components/ui/Text', () => ({
  Headline: ({ children }: { children: React.ReactNode }) => children,
  Meta: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

const serverNow = '2026-11-01T12:00:00.000Z';
const formatFromFiat = (amount: number) => `£${amount.toFixed(2)}`;

const bids: AuctionBidActivity[] = [
  {
    id: 11,
    bidderId: 'bidder-other',
    // The wire already carries the masked handle; the row renders the
    // formatter's `bidderLabel` untouched.
    bidderUsername: 'j***n',
    amountGbp: 120,
    createdAt: '2026-11-01T11:58:00.000Z',
    isAuto: false,
    isViewer: false,
    retractedAt: null,
    retractedReason: null,
  },
  {
    id: 12,
    bidderId: 'viewer',
    bidderUsername: 'you',
    amountGbp: 110,
    createdAt: '2026-11-01T11:55:00.000Z',
    isAuto: false,
    isViewer: true,
    retractedAt: null,
    retractedReason: null,
  },
  {
    id: 13,
    bidderId: 'viewer',
    bidderUsername: 'you',
    amountGbp: 100,
    createdAt: '2026-11-01T11:50:00.000Z',
    isAuto: false,
    isViewer: true,
    retractedAt: '2026-11-01T11:51:00.000Z',
    retractedReason: 'wrong_amount',
  },
];

type Renderer = TestRenderer.ReactTestRenderer;

function renderSheet(onRetractBid = vi.fn(), activity = bids): { renderer: Renderer; onRetractBid: ReturnType<typeof vi.fn> } {
  let renderer!: Renderer;
  act(() => {
    renderer = TestRenderer.create(
      <AuctionBidHistorySheet
        visible
        onDismiss={vi.fn()}
        bidActivity={activity}
        bidActivityError={false}
        bidCount={activity.length}
        serverNow={serverNow}
        formatFromFiat={formatFromFiat}
        onRetry={vi.fn()}
        isLive
        onRetractBid={onRetractBid}
      />,
    );
  });
  return { renderer, onRetractBid };
}

function hostTestIds(renderer: Renderer): string[] {
  return renderer.root
    .findAll((node) => typeof node.type === 'string' && typeof node.props.testID === 'string')
    .map((node) => node.props.testID as string);
}

function rowHost(renderer: Renderer, bidId: number) {
  const [row] = renderer.root.findAll(
    (node) => typeof node.type === 'string' && node.props.testID === `bid-history-row-${bidId}`,
  );
  return row;
}

function rowChild(renderer: Renderer, bidId: number, part: string) {
  const [node] = rowHost(renderer, bidId).findAll(
    (child) => typeof child.type === 'string' && child.props.testID === `bid-history-row-${bidId}-${part}`,
  );
  return node;
}

describe('bid history row anatomy', () => {
  it('distinguishes retract actions for multiple bids by their amounts', () => {
    const activity = [bids[1], { ...bids[1], id: 14, amountGbp: 105 }];
    const { renderer, onRetractBid } = renderSheet(vi.fn(), activity);
    const actions = renderer.root.findAll((node) =>
      typeof node.type === 'string' && String(node.props.accessibilityLabel).startsWith('Retract your bid of '),
    );
    expect(actions.map((node) => node.props.accessibilityLabel)).toEqual([
      'Retract your bid of £110.00',
      'Retract your bid of £105.00',
    ]);
    act(() => actions[1].props.onPress());
    expect(onRetractBid.mock.calls[0][0].id).toBe(14);
    act(() => renderer.unmount());
  });

  it('reads amount, then masked handle, then timestamp in every row', () => {
    const { renderer } = renderSheet();
    const order = hostTestIds(renderer);

    for (const bidId of [11, 12, 13]) {
      const amountAt = order.indexOf(`bid-history-row-${bidId}-amount`);
      const handleAt = order.indexOf(`bid-history-row-${bidId}-handle`);
      const timeAt = order.indexOf(`bid-history-row-${bidId}-time`);

      expect(amountAt).toBeGreaterThanOrEqual(0);
      expect(handleAt).toBeGreaterThan(amountAt);
      expect(timeAt).toBeGreaterThan(handleAt);
    }

    // The masked handle is the formatter's label, not a re-derivation here.
    const expected = formatBidActivityRow(bids[0], 0, formatFromFiat, serverNow);
    expect(rowChild(renderer, 11, 'handle').props.children).toBe(expected.bidderLabel);

    act(() => renderer.unmount());
  });

  it('keeps the strike-through on a retracted amount and stacks the withdrawal under the timestamp', () => {
    const { renderer } = renderSheet();

    const liveAmountStyle = StyleSheet.flatten(rowChild(renderer, 12, 'amount').props.style) as {
      textDecorationLine?: string;
    };
    const retractedAmountStyle = StyleSheet.flatten(rowChild(renderer, 13, 'amount').props.style) as {
      textDecorationLine?: string;
    };
    expect(liveAmountStyle.textDecorationLine).toBeUndefined();
    expect(retractedAmountStyle.textDecorationLine).toBe('line-through');

    const order = hostTestIds(renderer);
    const timeAt = order.indexOf('bid-history-row-13-time');
    const retractionAt = order.indexOf('bid-history-row-13-retraction');
    expect(retractionAt).toBeGreaterThan(timeAt);

    const retraction = rowChild(renderer, 13, 'retraction');
    const retractionText = Array.isArray(retraction.props.children)
      ? retraction.props.children.join('')
      : retraction.props.children;
    expect(retractionText).toContain('Retracted');
    expect(retractionText).toContain('wrong amount');

    act(() => renderer.unmount());
  });

  it('keeps the viewer badge, Top bid emphasis and the Retract action wired to the right row', () => {
    const { renderer, onRetractBid } = renderSheet();

    const texts = (bidId: number, text: string) =>
      rowHost(renderer, bidId).findAll(
        (node) => typeof node.type === 'string' && node.props.children === text,
      );

    expect(texts(12, 'YOU')).toHaveLength(1);
    expect(texts(11, 'Top bid')).toHaveLength(1);
    expect(texts(12, 'Top bid')).toHaveLength(0);

    const retractActions = renderer.root.findAll(
      (node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'Retract your bid of £110.00',
    );
    // Only the live, non-retracted viewer row may retract.
    expect(retractActions).toHaveLength(1);
    act(() => retractActions[0].props.onPress());
    expect(onRetractBid).toHaveBeenCalledTimes(1);
    expect(onRetractBid.mock.calls[0][0].id).toBe(12);

    act(() => renderer.unmount());
  });
});
