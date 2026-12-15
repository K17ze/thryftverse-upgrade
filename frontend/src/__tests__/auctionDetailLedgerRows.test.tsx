/**
 * The detail body's ledger rows — the standing bid anchored by up to two
 * recent un-withdrawn rows in the same scannable grammar.
 *
 * REA grounding (eBay 6.280.0.4, sha256 799f3f3b…, evidence ev_f1cf78fc):
 * the bid surface is a card ledger (`vi_bid_history_card` family under
 * `BidHistoryActivity`) and every row reads the same three facts — who,
 * how much, how long ago. These tests pin the body's half of that grammar:
 *
 *  - the standing row stays the anchor, and the recent rows never restate
 *    it (the standing row is filtered out of the window);
 *  - withdrawn rows are never presented as ledger rows;
 *  - the window is capped at two rows — the section is scannable, not the
 *    ledger it links to;
 *  - a window the engine cannot anchor to a leader states no rows at all;
 *  - each row opens the history like the disclosure below it does.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { AuctionDetailInfoSections } from '../components/auctiondetail/AuctionDetailInfoSections';
// The ledger rows are AnimatedPressable controls, and that control reads the
// in-app reduced-motion preference. Production always renders this subtree
// under the preferences provider, so the test reproduces it — the same
// posture auctionDetailInfoRuntime.test.tsx takes.
import { AccessibilityPreferencesProvider } from '../context/AccessibilityPreferencesContext';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: { textPrimary: '#111111', textSecondary: '#666666', textMuted: '#767676', borderSubtle: '#eeeeee' } }),
}));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn() }) }));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value.toFixed(2)}` }),
}));

// Wire-masked handles pass through anonymizeBidder unchanged, so the rows
// below assert on the exact strings they render. serverNow is fixed so the
// relative times are deterministic regardless of the clock.
const SERVER_NOW = '2026-11-01T12:10:00Z';

const bid = (
  id: number,
  bidderUsername: string,
  amountGbp: number,
  minutesAgo: number,
  retractedAt: string | null = null,
) => {
  const createdAt = new Date(new Date(SERVER_NOW).getTime() - minutesAgo * 60_000).toISOString();
  return {
    id,
    bidderId: `bidder-${bidderUsername}`,
    bidderUsername,
    amountGbp,
    createdAt,
    isAuto: false,
    isViewer: false,
    retractedAt,
    retractedReason: null,
  };
};

const render = (props: {
  bidCount: number;
  currentBidGbp: number;
  bidActivity: ReturnType<typeof bid>[];
  onViewAllBids: () => void;
}) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<AccessibilityPreferencesProvider>
      <AuctionDetailInfoSections
        auction={{ id: 'test-auction', description: null, category: null, brand: null, conditionLabel: null, bidCount: props.bidCount, currentBidGbp: props.currentBidGbp, buyerProtection: false }}
        bidActivity={props.bidActivity}
        serverNow={SERVER_NOW}
        onViewAllBids={props.onViewAllBids}
        onShowRules={vi.fn()}
      />
    </AccessibilityPreferencesProvider>);
  });
  return renderer;
};

// The ledger rows are the buttons whose accessible name carries a bidder
// handle and an amount — the disclosure row's name is only "View bid history".
const ledgerRowButtons = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root.findAll((node) =>
    node.props.accessibilityRole === 'button' &&
    // Host nodes only: AnimatedPressable's composite wrappers carry the same
    // accessibilityLabel, and counting them would count the row thrice.
    (node.type as unknown as string) === 'Pressable' &&
    typeof node.props.accessibilityLabel === 'string' &&
    /View bid history/.test(node.props.accessibilityLabel) &&
    /£/.test(node.props.accessibilityLabel) &&
    /\*/.test(node.props.accessibilityLabel)
  );

describe('auction detail ledger rows', () => {
  it('anchors the standing bid with up to two recent un-withdrawn rows, never restating the leader', () => {
    // Recency window: k***y (newest AND the highest un-withdrawn bid, £35 —
    // the standing bid the lot's current_bid_gbp points at), s***e (£30),
    // b***o (£25), m***y (withdrawn), a***z (oldest un-withdrawn — beyond
    // the two-row budget).
    const onViewAllBids = vi.fn();
    const renderer = render({
      bidCount: 4,
      currentBidGbp: 35,
      bidActivity: [
        bid(9, 'k***y', 35, 2),
        bid(8, 's***e', 30, 5),
        bid(7, 'b***o', 25, 9),
        bid(6, 'm***y', 20, 12, '2026-11-01T12:00:00Z'),
        bid(5, 'a***z', 18, 15),
      ],
      onViewAllBids,
    });
    const json = JSON.stringify(renderer.toJSON());
    // The standing row is still the anchor and is stated exactly once…
    expect(json).toContain('Leading bid');
    expect(json.match(/k\*\*\*y/g)?.length).toBe(1);
    // …the two most recent un-withdrawn non-standing rows ride below it…
    expect(json).toContain('s***e');
    expect(json).toContain('£30.00');
    expect(json).toContain('b***o');
    // …the withdrawn row and the row beyond the budget never render.
    expect(json).not.toContain('m***y');
    expect(json).not.toContain('a***z');
    expect(ledgerRowButtons(renderer)).toHaveLength(2);
    act(() => renderer.unmount());
  });

  it('opens the ledger when a ledger row is tapped', () => {
    const onViewAllBids = vi.fn();
    const renderer = render({
      bidCount: 3,
      currentBidGbp: 30,
      bidActivity: [
        bid(8, 's***e', 30, 5),
        bid(7, 'k***y', 25, 9),
        bid(6, 'b***o', 20, 13),
      ],
      onViewAllBids,
    });
    const row = ledgerRowButtons(renderer).find((node) =>
      /k\*\*\*y/.test(node.props.accessibilityLabel)
    );
    expect(row).toBeDefined();
    act(() => row!.props.onPress());
    expect(onViewAllBids).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });

  it('states no leader and no ledger rows when every row is withdrawn', () => {
    const onViewAllBids = vi.fn();
    const renderer = render({
      bidCount: 0,
      currentBidGbp: 0,
      bidActivity: [
        bid(2, 'b***o', 25, 4, '2026-11-01T12:02:00Z'),
        bid(1, 'a***z', 20, 8, '2026-11-01T12:04:00Z'),
      ],
      onViewAllBids,
    });
    const json = JSON.stringify(renderer.toJSON());
    // No anchored leader means no ledger rows — the window is a stale read,
    // and rows without their anchor would invite the guess the standing
    // resolver exists to refuse. The history still opens.
    expect(json).not.toContain('Leading bid');
    expect(json).not.toContain('£25.00');
    expect(json).toContain('View bid history');
    expect(ledgerRowButtons(renderer)).toHaveLength(0);
    act(() => renderer.unmount());
  });
});