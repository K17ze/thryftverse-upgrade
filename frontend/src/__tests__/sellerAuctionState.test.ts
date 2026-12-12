import { describe, expect, it } from 'vitest';
import { resolveAuctionTiming } from '../hooks/useServerClock';
import { sellerAuctionBucket } from '../utils/sellerAuctionState';

const NOW = Date.parse('2026-09-03T00:00:00Z');

function closedState(lifecycle: string) {
  return resolveAuctionTiming({
    startsAt: '2026-09-01T00:00:00Z',
    endsAt: '2026-09-02T00:00:00Z',
    lifecycle,
  }, NOW).effectiveState;
}

describe('seller auction results', () => {
  it.each(['awaiting_payment', 'second_chance_offered', 'payment_expired', 'reserve_not_met'] as const)(
    'preserves server lifecycle %s when a winner exists', (lifecycle) => {
      const timing = resolveAuctionTiming({
        startsAt: '2026-09-01T00:00:00Z', endsAt: '2026-09-02T00:00:00Z',
        winnerBidderId: 'winner', lifecycle,
      }, Date.parse('2026-09-03T00:00:00Z'));
      expect(timing.effectiveState).toBe(lifecycle);
      expect(sellerAuctionBucket({
        effectiveState: timing.effectiveState,
        bidCount: 8,
        winnerBidderId: 'winner',
      })).not.toBe('sold');
    },
  );

  it('keeps unconfirmed bid results pending and counts only settlement as sold', () => {
    expect(sellerAuctionBucket({ effectiveState: closedState('ended'), bidCount: 8 })).toBe('pending');
    expect(sellerAuctionBucket({ effectiveState: closedState('ended'), bidCount: 0 })).toBe('unsold');
    expect(sellerAuctionBucket({ effectiveState: closedState('settled'), bidCount: 8 })).toBe('sold');
    expect(sellerAuctionBucket({ effectiveState: closedState('reserve_not_met'), bidCount: 8 })).toBe('unsold');
  });

  /* The Sold/Unsold counts are the numbers a seller acts on. Each of these was decided by a
   * catch-all before, so the reading was whatever the switch happened to fall through to. */
  it('a sale the API records as complete is counted as sold, whatever its bid count says', () => {
    expect(sellerAuctionBucket({
      effectiveState: closedState('ended'), bidCount: 0, terminalReason: 'buy_now',
    })).toBe('sold');
    expect(sellerAuctionBucket({
      effectiveState: closedState('ended'), bidCount: 0, winnerBidderId: 'u_1',
    })).toBe('sold');
  });

  it('a lot that reached the end of its run without a sale is unsold, not pending', () => {
    for (const lifecycle of ['payment_expired', 'reserve_not_met']) {
      expect(sellerAuctionBucket({ effectiveState: closedState(lifecycle), bidCount: 0 })).toBe('unsold');
    }
  });

  it('a cancelled lot is cancelled even with bids and a winner in it', () => {
    expect(sellerAuctionBucket({
      effectiveState: closedState('cancelled'), bidCount: 6, winnerBidderId: 'u_1',
    })).toBe('cancelled');
  });

  it('a running lot is in the tab its clock says it is in', () => {
    const live = resolveAuctionTiming({
      startsAt: '2026-09-01T00:00:00Z', endsAt: '2026-09-04T00:00:00Z', lifecycle: 'live',
    }, NOW).effectiveState;
    const upcoming = resolveAuctionTiming({
      startsAt: '2026-09-05T00:00:00Z', endsAt: '2026-09-06T00:00:00Z', lifecycle: 'upcoming',
    }, NOW).effectiveState;
    expect(sellerAuctionBucket({ effectiveState: live, bidCount: 0 })).toBe('live');
    expect(sellerAuctionBucket({ effectiveState: upcoming, bidCount: 0 })).toBe('scheduled');
  });

  /* A row must stay reachable in the seller's ledger. A lot whose schedule cannot be read is not
   * filed under a sale in progress by accident — Pending is the only tab whose meaning is honest
   * for it, and the row says its result is awaiting confirmation. */
  it('a lot whose lifecycle cannot be resolved stays reachable and is not claimed as a sale', () => {
    /* No declared status, and instants that cannot carry a countdown: this is the only input the
     * resolver answers as unknown. A lot that the API *says* is closed stays classified as that
     * closed state even with bad instants, because a declared state is not something a client
     * clock may re-answer. */
    const unresolvable = resolveAuctionTiming({ startsAt: '', endsAt: '' }, NOW);
    expect(unresolvable.effectiveState).toBe('unknown');
    const bucket = sellerAuctionBucket({ effectiveState: unresolvable.effectiveState, bidCount: 4 });
    expect(bucket).toBe('pending');
    expect(bucket).not.toBe('sold');
    expect(bucket).not.toBe('unsold');
  });

  it('no lot falls outside the six tabs', () => {
    const tabs = new Set(['scheduled', 'live', 'pending', 'sold', 'unsold', 'cancelled']);
    for (const lifecycle of ['live', 'upcoming', 'ended', 'settled', 'cancelled', 'awaiting_payment', 'payment_expired', 'reserve_not_met', 'second_chance_offered', 'unknown', 'garbage']) {
      for (const bidCount of [0, 5]) {
        const state = closedState(lifecycle);
        expect(tabs.has(sellerAuctionBucket({ effectiveState: state, bidCount }))).toBe(true);
      }
    }
  });
});
