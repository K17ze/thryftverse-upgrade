/**
 * The featured runway card and supporting tiles render their price through
 * the auction price-standing authority.
 *
 * The composition used to hand-pick the number (`currentBidGbp ||
 * startingBidGbp`) and hardcode `valueState="current"` on every card. Both
 * decisions belong to the shared authority the sibling grid cards already
 * use: `resolvePriceAmount` picks the headline number (a lot whose bids were
 * retracted has bids and a zeroed current bid, and must not print its
 * opening ask under a current word), and `resolvePriceStanding` +
 * `valueStateForStanding` decide the qualifier — a lot nobody bid on states
 * its opening ask, a running lot states its current bid, a closed lot states
 * its final. One lot cannot be "Current bid" on the home composition and
 * "Final bid" on the screen it opens.
 *
 * The leaf cards are captured as prop sinks: the contract under test is the
 * derivation that FEEDS them, and AuctionValueLockup renders whatever state
 * it is given.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: new Proxy({}, { get: () => '#111' }),
    isDark: false,
  }),
}));

// The leaf cards are captured as prop sinks. The contract under test is the
// derivation that feeds them; the real cards render whatever state and text
// they are given through AuctionValueLockup (covered by their own suites).
const runwayCalls: Array<Record<string, unknown>> = [];
const supportingCalls: Array<Record<string, unknown>> = [];

vi.mock('../components/auction', () => ({
  AuctionRunwayCard: (props: Record<string, unknown>) => {
    runwayCalls.push(props);
    return null;
  },
  AuctionSupportingTile: (props: Record<string, unknown>) => {
    supportingCalls.push(props);
    return null;
  },
}));
vi.mock('../components/auctionhome/AuctionGridItem', () => ({
  AuctionGridItem: () => null,
}));

import { LiveComposition } from '../components/auctionhome/LiveComposition';
import type { AuctionHomeItem } from '../utils/auctionHomeLogic';
import type { AuctionHomeLayout } from '../hooks/auctionhome';

const NOW = Date.parse('2026-12-13T12:00:00Z');
const hours = (n: number) => n * 60 * 60 * 1000;

function makeItem(overrides: Partial<AuctionHomeItem> & { id: string }): AuctionHomeItem {
  return {
    listingId: `list_${overrides.id}`,
    sellerId: 'seller_1',
    sellerUsername: 'seller_one',
    sellerDisplayName: null,
    sellerAvatarUrl: null,
    title: `Piece ${overrides.id}`,
    imageUrl: '',
    brand: null,
    startsAt: new Date(NOW - hours(1)).toISOString(),
    endsAt: new Date(NOW + hours(1)).toISOString(),
    startingBidGbp: 80,
    currentBidGbp: 0,
    minimumNextBidGbp: 0,
    bidCount: 0,
    buyNowPriceGbp: null,
    reservePriceGbp: null,
    viewerState: 'not_participating',
    isWatched: false,
    winnerBidderId: null,
    cancelledAt: null,
    settledAt: null,
    lifecycle: 'unknown',
    terminalReason: null,
    ...overrides,
  };
}

const layout: AuctionHomeLayout = {
  width: 390,
  fullWidth: 342,
  gridColumns: 2,
  gridCardWidth: 167,
  categoryColumns: 3,
  categoryCardWidth: 108,
  isSmallWidth: false,
  featuredWidth: 208,
  supportingColumnWidth: 126,
};

describe('LiveComposition price standing', () => {
  const amountsSeen: number[] = [];
  const formatValueLockup = (amountGbp: number) => {
    amountsSeen.push(amountGbp);
    return { primaryText: `GBP:${amountGbp}`, equivalentText: null };
  };

  beforeEach(() => {
    runwayCalls.length = 0;
    supportingCalls.length = 0;
    amountsSeen.length = 0;
  });

  const render = (items: AuctionHomeItem[]) => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <LiveComposition
          items={items}
          secondClock={NOW}
          formatValueLockup={formatValueLockup}
          onPressItem={() => {}}
          layout={layout}
        />,
      );
    });
    return renderer;
  };

  it('the featured card states the standing the authority resolved, not a hardcoded "current"', () => {
    // A running lot with bids: current standing, current amount.
    render([
      makeItem({ id: 'a_live', bidCount: 2, currentBidGbp: 150 }),
      makeItem({ id: 'b_scheduled', startsAt: new Date(NOW + hours(1)).toISOString(), endsAt: new Date(NOW + hours(2)).toISOString() }),
      makeItem({ id: 'c_ended', startsAt: new Date(NOW - hours(3)).toISOString(), endsAt: new Date(NOW - hours(1)).toISOString(), bidCount: 3, currentBidGbp: 210 }),
    ]);
    expect(runwayCalls).toHaveLength(1);
    expect(runwayCalls[0].valueState).toBe('current');
    expect(runwayCalls[0].primaryText).toBe('GBP:150');
  });

  it('a scheduled lot with no bids states its opening ask, never a current bid', () => {
    render([
      makeItem({
        id: 'a_scheduled_featured',
        startsAt: new Date(NOW + hours(2)).toISOString(),
        endsAt: new Date(NOW + hours(4)).toISOString(),
      }),
      makeItem({ id: 'b_live', bidCount: 1, currentBidGbp: 95 }),
      makeItem({ id: 'c_ended', startsAt: new Date(NOW - hours(5)).toISOString(), endsAt: new Date(NOW - hours(2)).toISOString(), bidCount: 1, currentBidGbp: 60 }),
    ]);
    expect(runwayCalls[0].valueState).toBe('starting');
    expect(runwayCalls[0].primaryText).toBe('GBP:80');
  });

  it('a closed lot states the final standing it last reached', () => {
    render([
      makeItem({ id: 'a_ended', startsAt: new Date(NOW - hours(6)).toISOString(), endsAt: new Date(NOW - hours(1)).toISOString(), bidCount: 4, currentBidGbp: 320 }),
      makeItem({ id: 'b_live', bidCount: 1, currentBidGbp: 95 }),
      makeItem({ id: 'c_live2', bidCount: 2, currentBidGbp: 110 }),
    ]);
    expect(runwayCalls[0].valueState).toBe('final');
    expect(runwayCalls[0].primaryText).toBe('GBP:320');
  });

  it('the supporting tiles route through the same authority — amount and qualifier together', () => {
    render([
      makeItem({ id: 'a_live', bidCount: 2, currentBidGbp: 150 }),
      makeItem({
        id: 'b_scheduled',
        startsAt: new Date(NOW + hours(1)).toISOString(),
        endsAt: new Date(NOW + hours(2)).toISOString(),
      }),
      makeItem({
        id: 'c_retracted',
        // Bids exist but the current bid was retracted to zero: the number is
        // the standing's number (0), never the `|| startingBidGbp` fallback,
        // and the qualifier is the running one.
        bidCount: 2,
        currentBidGbp: 0,
      }),
    ]);
    expect(supportingCalls).toHaveLength(2);
    const [scheduled, retracted] = supportingCalls;
    expect(scheduled.valueState).toBe('starting');
    expect(scheduled.primaryText).toBe('GBP:80');
    expect(retracted.valueState).toBe('current');
    expect(retracted.primaryText).toBe('GBP:0');
  });

  it('every card prints the amount resolvePriceAmount selected — the forbidden fallback is gone', () => {
    render([
      makeItem({ id: 'a_live', bidCount: 2, currentBidGbp: 0 }),
      makeItem({
        id: 'b_scheduled',
        startsAt: new Date(NOW + hours(1)).toISOString(),
        endsAt: new Date(NOW + hours(2)).toISOString(),
      }),
      makeItem({
        id: 'c_no_bids_live',
        bidCount: 0,
        currentBidGbp: 0,
      }),
    ]);
    // The old `currentBidGbp || startingBidGbp` would have printed 80 for the
    // retracted featured lot; the authority prints the standing's own number
    // (0) and only the no-bid lot falls to its opening ask.
    expect(amountsSeen).toEqual([0, 80, 80]);
    expect(supportingCalls[1].valueState).toBe('starting');
  });
});