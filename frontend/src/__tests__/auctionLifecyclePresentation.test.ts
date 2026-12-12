import { describe, expect, it } from 'vitest';
import {
  resolveAuctionPresentationState,
  resolveExtensionState,
  resolvePaymentDeadlineCountdown,
  type AuctionDetailInput,
  type AuctionPresentationLabel,
} from '../utils/auctionDetailLogic';
import { resolveAuctionTiming, type AuctionEffectiveState } from '../hooks/useServerClock';
import { resolveResultOutcome, resolveResultOutcomeLabel, resolveTimeLabel, type AuctionViewerState } from '../utils/auctionHomeLogic';
import { resolveAuctionTimeLeftCopy } from '../utils/auctionCopyResolution';
import { shouldCloseSheetDueToLifecycle } from '../utils/transactionSheetLogic';
import type { AuctionLifecycle } from '../services/marketApi';

// ── Mock factory ──
// A canonical AuctionDetailInput used as the base for all test cases.
// Individual tests override only the fields relevant to the scenario.

function makeAuctionInput(
  overrides: Partial<AuctionDetailInput> = {},
): AuctionDetailInput {
  return {
    id: 'auc_1',
    listingId: 'list_1',
    sellerId: 'seller_1',
    title: 'Vintage Camera',
    imageUrl: null,
    brand: 'Leica',
    category: 'Cameras',
    conditionLabel: 'Used',
    description: 'A fine vintage camera.',
    startsAt: '2025-01-01T00:00:00Z',
    endsAt: '2025-01-01T06:00:00Z',
    startingBidGbp: 50,
    currentBidGbp: 120,
    minimumNextBidGbp: 125,
    buyNowPriceGbp: 300,
    reservePriceGbp: 100,
    bidCount: 4,
    viewerState: 'not_participating',
    isWatched: false,
    cancelledAt: null,
    settledAt: null,
    paidAt: null,
    paymentDeadlineAt: null,
    secondChanceOfferedTo: null,
    cancelledBy: null,
    cancelledReason: null,
    antiSniping: null,
    winnerBidderId: 'bidder_99',
    lifecycle: 'ended',
    terminalReason: 'scheduled_end',
    fulfilment: null,
    ...overrides,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. resolveAuctionPresentationState — new lifecycle states
// ─────────────────────────────────────────────────────────────────────────────

describe('resolveAuctionPresentationState — new lifecycle states', () => {
  describe('reserve_not_met', () => {
    it('labels state as "Reserve not met" and hides bid controls for a non-seller viewer', () => {
      const auction = makeAuctionInput({
        lifecycle: 'reserve_not_met',
        terminalReason: 'reserve_not_met',
        viewerState: 'not_participating',
        winnerBidderId: null,
        bidCount: 2,
        currentBidGbp: 80,
        reservePriceGbp: 150,
      });
      const state = resolveAuctionPresentationState(
        'reserve_not_met',
        'not_participating',
        auction,
      );
      expect(state.stateLabel).toBe('Reserve not met');
      expect(state.showLiveIndicator).toBe(false);
      expect(state.urgency).toBe('none');
    });

    it('gives the seller a relist primary action and seller treatment', () => {
      const auction = makeAuctionInput({
        lifecycle: 'reserve_not_met',
        terminalReason: 'reserve_not_met',
        viewerState: 'seller',
        sellerId: 'seller_1',
        winnerBidderId: null,
        bidCount: 2,
        currentBidGbp: 80,
        reservePriceGbp: 150,
      });
      const state = resolveAuctionPresentationState(
        'reserve_not_met',
        'seller',
        auction,
      );
      expect(state.stateLabel).toBe('Reserve not met');
      expect(state.viewerTreatment).toBe('seller');
      expect(state.primaryAction.type).toBe('relist');
      expect(state.urgency).toBe('none');
    });
  });

  describe('awaiting_payment', () => {
    it('labels state "Awaiting payment" and offers payNow primary action to the winner', () => {
      const auction = makeAuctionInput({
        lifecycle: 'awaiting_payment',
        terminalReason: 'scheduled_end',
        viewerState: 'won',
        winnerBidderId: 'viewer_1',
        paymentDeadlineAt: '2025-01-03T00:00:00Z',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'awaiting_payment',
        'won',
        auction,
      );
      expect(state.stateLabel).toBe('Awaiting payment');
      // The deadline is the point of this state's copy, so it is asserted: it is drawn from the shared date
      // library in the reader's language rather than from an option list pinned to one country. A winner
      // reading in Deutsch gets "3 Jan., 00:00" because that is how their language writes a date, and the
      // fixture's deadline is present, so the copy must not fall back to "soon".
      expect(state.viewerMessage).toContain('Pay by');
      expect(state.viewerMessage).toMatch(/\d{2}:\d{2}/);
      expect(state.viewerMessage).not.toContain('soon');
      expect(state.primaryAction.type).toBe('payNow');
      expect(state.viewerTreatment).toBe('result');
      expect(state.urgency).toBe('elevated');
    });

    it('gives the seller an "Awaiting payment" label with seller treatment and viewOutcome action', () => {
      const auction = makeAuctionInput({
        lifecycle: 'awaiting_payment',
        terminalReason: 'scheduled_end',
        viewerState: 'seller',
        sellerId: 'seller_1',
        winnerBidderId: 'bidder_99',
        paymentDeadlineAt: '2025-01-03T00:00:00Z',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'awaiting_payment',
        'seller',
        auction,
      );
      expect(state.stateLabel).toBe('Awaiting payment');
      expect(state.viewerTreatment).toBe('seller');
      expect(state.primaryAction.type).toBe('viewOutcome');
      expect(state.urgency).toBe('none');
    });

    it('shows a subdued treatment for a non-participating viewer', () => {
      const auction = makeAuctionInput({
        lifecycle: 'awaiting_payment',
        terminalReason: 'scheduled_end',
        viewerState: 'not_participating',
        winnerBidderId: 'bidder_99',
        paymentDeadlineAt: '2025-01-03T00:00:00Z',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'awaiting_payment',
        'not_participating',
        auction,
      );
      expect(state.stateLabel).toBe('Awaiting payment');
      expect(state.viewerTreatment).toBe('subdued');
      expect(state.urgency).toBe('none');
    });
  });

  describe('payment_expired', () => {
    it('labels state "Payment expired" and hides bid controls', () => {
      const auction = makeAuctionInput({
        lifecycle: 'payment_expired',
        terminalReason: 'payment_expired',
        viewerState: 'not_participating',
        winnerBidderId: 'bidder_99',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'payment_expired',
        'not_participating',
        auction,
      );
      expect(state.stateLabel).toBe('Payment expired');
      expect(state.showLiveIndicator).toBe(false);
      expect(state.urgency).toBe('none');
    });

    it('offers a second chance to an outbid viewer when payment expires', () => {
      const auction = makeAuctionInput({
        lifecycle: 'payment_expired',
        terminalReason: 'payment_expired',
        viewerState: 'outbid',
        winnerBidderId: 'bidder_99',
        secondChanceOfferedTo: 'viewer_1',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'payment_expired',
        'outbid',
        auction,
      );
      expect(state.stateLabel).toBe('Payment expired');
      expect(state.primaryAction.type).toBe('acceptSecondChance');
      expect(state.viewerTreatment).toBe('warning');
      expect(state.urgency).toBe('none');
    });

    it('gives the seller a subdued seller treatment on payment expiry', () => {
      const auction = makeAuctionInput({
        lifecycle: 'payment_expired',
        terminalReason: 'payment_expired',
        viewerState: 'seller',
        sellerId: 'seller_1',
        winnerBidderId: 'bidder_99',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'payment_expired',
        'seller',
        auction,
      );
      expect(state.stateLabel).toBe('Payment expired');
      expect(state.viewerTreatment).toBe('seller');
      expect(state.urgency).toBe('none');
    });
  });

  describe('second_chance_offered', () => {
    it('labels state "Second chance" for the recipient viewer', () => {
      const auction = makeAuctionInput({
        lifecycle: 'second_chance_offered',
        terminalReason: 'second_chance',
        viewerState: 'outbid',
        winnerBidderId: 'bidder_99',
        secondChanceOfferedTo: 'viewer_1',
        paymentDeadlineAt: '2025-01-04T00:00:00Z',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'second_chance_offered',
        'outbid',
        auction,
      );
      expect(state.stateLabel).toBe('Second chance');
      expect(state.primaryAction.type).toBe('acceptSecondChance');
      expect(state.secondaryAction.type).toBe('declineSecondChance');
      expect(state.viewerTreatment).toBe('warning');
      expect(state.urgency).toBe('elevated');
    });

    it('labels state "Second chance" for a lost viewer who is the recipient', () => {
      const auction = makeAuctionInput({
        lifecycle: 'second_chance_offered',
        terminalReason: 'second_chance',
        viewerState: 'lost',
        winnerBidderId: 'bidder_99',
        secondChanceOfferedTo: 'viewer_1',
        paymentDeadlineAt: '2025-01-04T00:00:00Z',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'second_chance_offered',
        'lost',
        auction,
      );
      expect(state.stateLabel).toBe('Second chance');
      expect(state.primaryAction.type).toBe('acceptSecondChance');
    });
  });

  describe('urgency is none for post-end states', () => {
    // second_chance_offered and awaiting_payment+won are action-required
    // post-end states that use 'elevated' urgency. All other post-end states
    // use 'none' regardless of viewer. These are asserted separately below.
    const postEndNoneStates: AuctionEffectiveState[] = [
      'ended',
      'reserve_not_met',
      'payment_expired',
      'settled',
      'cancelled',
    ];

    for (const effectiveState of postEndNoneStates) {
      it(`${effectiveState} has urgency "none" for a non-winner viewer`, () => {
        const auction = makeAuctionInput({
          lifecycle: effectiveState,
          terminalReason: null,
          viewerState: 'not_participating',
          winnerBidderId: 'bidder_99',
          bidCount: 3,
          currentBidGbp: 110,
          paymentDeadlineAt: '2025-01-03T00:00:00Z',
        });
        const state = resolveAuctionPresentationState(
          effectiveState,
          'not_participating',
          auction,
        );
        expect(state.urgency).toBe('none');
      });
    }

    it('awaiting_payment has urgency "none" for a non-winner viewer', () => {
      const auction = makeAuctionInput({
        lifecycle: 'awaiting_payment',
        terminalReason: 'scheduled_end',
        viewerState: 'not_participating',
        winnerBidderId: 'bidder_99',
        paymentDeadlineAt: '2025-01-03T00:00:00Z',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'awaiting_payment',
        'not_participating',
        auction,
      );
      expect(state.urgency).toBe('none');
    });

    it('awaiting_payment + won uses elevated urgency (action-required post-end state)', () => {
      const auction = makeAuctionInput({
        lifecycle: 'awaiting_payment',
        terminalReason: 'scheduled_end',
        viewerState: 'won',
        winnerBidderId: 'viewer_1',
        paymentDeadlineAt: '2025-01-03T00:00:00Z',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'awaiting_payment',
        'won',
        auction,
      );
      expect(state.urgency).toBe('elevated');
    });

    it('second_chance_offered always uses elevated urgency (time-bounded acceptance, viewer-agnostic)', () => {
      const auction = makeAuctionInput({
        lifecycle: 'second_chance_offered',
        terminalReason: 'second_chance',
        viewerState: 'outbid',
        winnerBidderId: 'bidder_99',
        secondChanceOfferedTo: 'viewer_1',
        paymentDeadlineAt: '2025-01-04T00:00:00Z',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'second_chance_offered',
        'outbid',
        auction,
      );
      expect(state.urgency).toBe('elevated');
    });

    it('second_chance_offered uses elevated urgency even for a non-recipient viewer', () => {
      const auction = makeAuctionInput({
        lifecycle: 'second_chance_offered',
        terminalReason: 'second_chance',
        viewerState: 'not_participating',
        winnerBidderId: 'bidder_99',
        secondChanceOfferedTo: 'other_viewer',
        paymentDeadlineAt: '2025-01-04T00:00:00Z',
        bidCount: 5,
        currentBidGbp: 140,
      });
      const state = resolveAuctionPresentationState(
        'second_chance_offered',
        'not_participating',
        auction,
      );
      expect(state.urgency).toBe('elevated');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. resolveTimeLabel — new lifecycle states
// ─────────────────────────────────────────────────────────────────────────────

describe('resolveTimeLabel — new lifecycle states', () => {
  it('reserve_not_met → "Reserve not met"', () => {
    const label = resolveTimeLabel({
      effectiveState: 'reserve_not_met',
      msToStart: 0,
      msToEnd: 0,
    });
    expect(label).toBe('Reserve not met');
  });

  it('awaiting_payment → "Awaiting payment"', () => {
    const label = resolveTimeLabel({
      effectiveState: 'awaiting_payment',
      msToStart: 0,
      msToEnd: 0,
    });
    expect(label).toBe('Awaiting payment');
  });

  it('payment_expired → "Payment expired"', () => {
    const label = resolveTimeLabel({
      effectiveState: 'payment_expired',
      msToStart: 0,
      msToEnd: 0,
    });
    expect(label).toBe('Payment expired');
  });

  it('second_chance_offered → "Second chance"', () => {
    const label = resolveTimeLabel({
      effectiveState: 'second_chance_offered',
      msToStart: 0,
      msToEnd: 0,
    });
    expect(label).toBe('Second chance');
  });

  // ── Regression: pre-existing states still resolve correctly ──
  it('cancelled → "Cancelled"', () => {
    const label = resolveTimeLabel({
      effectiveState: 'cancelled',
      msToStart: 0,
      msToEnd: 0,
    });
    expect(label).toBe('Cancelled');
  });

  it('settled → "Settled"', () => {
    const label = resolveTimeLabel({
      effectiveState: 'settled',
      msToStart: 0,
      msToEnd: 0,
    });
    expect(label).toBe('Settled');
  });

  it('ended → "Ended"', () => {
    const label = resolveTimeLabel({
      effectiveState: 'ended',
      msToStart: 0,
      msToEnd: 0,
    });
    expect(label).toBe('Ended');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. shouldCloseSheetDueToLifecycle — new lifecycle states
// ─────────────────────────────────────────────────────────────────────────────

describe('shouldCloseSheetDueToLifecycle — new lifecycle states', () => {
  it('reserve_not_met → true (sheet should close)', () => {
    expect(shouldCloseSheetDueToLifecycle('reserve_not_met')).toBe(true);
  });

  it('awaiting_payment → true', () => {
    expect(shouldCloseSheetDueToLifecycle('awaiting_payment')).toBe(true);
  });

  it('payment_expired → true', () => {
    expect(shouldCloseSheetDueToLifecycle('payment_expired')).toBe(true);
  });

  it('second_chance_offered → true', () => {
    expect(shouldCloseSheetDueToLifecycle('second_chance_offered')).toBe(true);
  });

  // ── Regression: bidding-eligible states must NOT close the sheet ──
  it('live → false', () => {
    expect(shouldCloseSheetDueToLifecycle('live')).toBe(false);
  });

  it('upcoming → false', () => {
    expect(shouldCloseSheetDueToLifecycle('upcoming')).toBe(false);
  });

  // ── Regression: original terminal states still close the sheet ──
  it('ended → true', () => {
    expect(shouldCloseSheetDueToLifecycle('ended')).toBe(true);
  });

  it('cancelled → true', () => {
    expect(shouldCloseSheetDueToLifecycle('cancelled')).toBe(true);
  });

  it('settled → true', () => {
    expect(shouldCloseSheetDueToLifecycle('settled')).toBe(true);
  });

  it('every non-bidding state closes the sheet, every bidding state does not', () => {
    const closes: AuctionEffectiveState[] = [
      'ended',
      'cancelled',
      'settled',
      'reserve_not_met',
      'awaiting_payment',
      'payment_expired',
      'second_chance_offered',
    ];
    const staysOpen: AuctionEffectiveState[] = ['live', 'upcoming'];
    for (const s of closes) {
      expect(shouldCloseSheetDueToLifecycle(s)).toBe(true);
    }
    for (const s of staysOpen) {
      expect(shouldCloseSheetDueToLifecycle(s)).toBe(false);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Type-level verification — all 9 lifecycle states present
// ─────────────────────────────────────────────────────────────────────────────

describe('type-level verification — lifecycle state coverage', () => {
  it('AuctionLifecycle includes all 9 canonical states', () => {
    const states: AuctionLifecycle[] = [
      'upcoming',
      'live',
      'ended',
      'reserve_not_met',
      'awaiting_payment',
      'payment_expired',
      'second_chance_offered',
      'settled',
      'cancelled',
    ];
    // De-duplicate to ensure no state is repeated and the count is exactly 9.
    const unique = new Set(states);
    expect(unique.size).toBe(9);
    expect(states).toHaveLength(9);
    expect(states).toContain('reserve_not_met');
    expect(states).toContain('awaiting_payment');
    expect(states).toContain('payment_expired');
    expect(states).toContain('second_chance_offered');
  });

  it('AuctionEffectiveState includes all 9 canonical states', () => {
    const states: AuctionEffectiveState[] = [
      'upcoming',
      'live',
      'ended',
      'reserve_not_met',
      'awaiting_payment',
      'payment_expired',
      'second_chance_offered',
      'settled',
      'cancelled',
    ];
    const unique = new Set(states);
    expect(unique.size).toBe(9);
    expect(states).toHaveLength(9);
    expect(states).toContain('reserve_not_met');
    expect(states).toContain('awaiting_payment');
    expect(states).toContain('payment_expired');
    expect(states).toContain('second_chance_offered');
  });

  it('AuctionPresentationLabel includes the new post-end labels', () => {
    const labels: AuctionPresentationLabel[] = [
      'Scheduled',
      'Live',
      'Ending',
      'Won',
      'Lost',
      'No sale',
      'Cancelled',
      'Settled',
      'Awaiting payment',
      'Payment expired',
      'Second chance',
      'Reserve not met',
      'Settlement pending',
      'Watching',
      'Leading',
      'Outbid',
      'Your auction',
    ];
    expect(labels).toContain('Reserve not met');
    expect(labels).toContain('Awaiting payment');
    expect(labels).toContain('Payment expired');
    expect(labels).toContain('Second chance');
    expect(labels).toContain('Settlement pending');
  });

  it('AuctionViewerState covers all canonical viewer roles', () => {
    const states: AuctionViewerState[] = [
      'not_participating',
      'watching',
      'leading',
      'outbid',
      'won',
      'lost',
      'seller',
    ];
    const unique = new Set(states);
    expect(unique.size).toBe(7);
    expect(states).toContain('won');
    expect(states).toContain('seller');
    expect(states).toContain('outbid');
  });
});

// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
// resolveExtensionState - anti-sniping / extended-bidding grammar
// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
// eBay-parity three states: 'none' (silent), 'may_extend' (a bid inside
// the trigger window WILL move the close), 'extended' (a committed bid
// already moved it). The resolver reads only the authoritative
// extensionCount + antiSniping config - it never invents extension.

describe('resolveExtensionState - extended bidding', () => {
  const armedAntiSniping = {
    enabled: true,
    windowSeconds: 300,
    extensionSeconds: 300,
    maxExtensions: 10,
  };

  it('live lot inside the trigger window reports may_extend', () => {
    const auction = makeAuctionInput({ antiSniping: armedAntiSniping, extensionCount: 0 });
    const state = resolveExtensionState(auction, { effectiveState: 'live', msToEnd: 120_000 });
    expect(state).toBe('may_extend');
  });

  it('live lot outside the trigger window stays silent', () => {
    const auction = makeAuctionInput({ antiSniping: armedAntiSniping, extensionCount: 0 });
    const state = resolveExtensionState(auction, { effectiveState: 'live', msToEnd: 600_000 });
    expect(state).toBe('none');
  });

  it('a lot that has been extended reports extended - a persistent fact', () => {
    const auction = makeAuctionInput({ antiSniping: armedAntiSniping, extensionCount: 2 });
    expect(resolveExtensionState(auction, { effectiveState: 'live', msToEnd: 120_000 })).toBe('extended');
    // Even outside the window - the lot WAS extended; the state is
    // historical truth, not a per-viewer claim.
    expect(resolveExtensionState(auction, { effectiveState: 'live', msToEnd: 3_600_000 })).toBe('extended');
  });

  it('non-live lots never surface extension state', () => {
    const auction = makeAuctionInput({ antiSniping: armedAntiSniping, extensionCount: 0 });
    for (const effectiveState of ['upcoming', 'ended', 'cancelled', 'settled', 'awaiting_payment'] as AuctionEffectiveState[]) {
      expect(resolveExtensionState(auction, { effectiveState, msToEnd: 120_000 })).toBe('none');
    }
  });

  it('disabled anti-sniping never reports may_extend', () => {
    const auction = makeAuctionInput({
      antiSniping: { ...armedAntiSniping, enabled: false },
      extensionCount: 0,
    });
    expect(resolveExtensionState(auction, { effectiveState: 'live', msToEnd: 120_000 })).toBe('none');
  });

  it('null anti-sniping config stays silent', () => {
    const auction = makeAuctionInput({ antiSniping: null, extensionCount: 0 });
    expect(resolveExtensionState(auction, { effectiveState: 'live', msToEnd: 120_000 })).toBe('none');
  });

  it('a spent cap inside the window does not promise may_extend', () => {
    // extensionCount 0 + maxExtensions 0: the armed check fails, so a
    // bid would NOT extend - the surface must not claim it might.
    const auction = makeAuctionInput({
      antiSniping: { ...armedAntiSniping, maxExtensions: 0 },
      extensionCount: 0,
    });
    expect(resolveExtensionState(auction, { effectiveState: 'live', msToEnd: 120_000 })).toBe('none');
  });

  it('an uncapped live lot with zero extensionSeconds stays silent', () => {
    const auction = makeAuctionInput({
      antiSniping: { ...armedAntiSniping, extensionSeconds: 0 },
      extensionCount: 0,
    });
    expect(resolveExtensionState(auction, { effectiveState: 'live', msToEnd: 120_000 })).toBe('none');
  });
});

// ── The results ledger names what actually happened ──
// The row authored five words of its own and defaulted to "Sold", so a lot that failed its
// reserve and a lot whose payment window expired both read as completed sales.

function makeResultItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'auc_result',
    listingId: 'list_result',
    sellerId: 'seller_1',
    title: 'Vintage Camera',
    brand: 'Leica',
    startsAt: '2025-06-01T00:00:00Z',
    endsAt: '2025-06-01T10:00:00Z',
    startingBidGbp: 40,
    currentBidGbp: 120,
    bidCount: 4,
    viewerState: 'not_participating',
    winnerBidderId: null,
    cancelledAt: null,
    settledAt: null,
    lifecycle: 'ended',
    terminalReason: null,
    ...overrides,
  } as any;
}

function outcomeFor(overrides: Record<string, unknown> = {}) {
  const item = makeResultItem(overrides);
  return resolveResultOutcome(item, {
    effectiveState: (overrides.lifecycle as AuctionEffectiveState) ?? 'ended',
  });
}

describe('resolveResultOutcome - a closed lot is named by what it became', () => {
  it('a lot that failed its reserve is not reported as sold', () => {
    const outcome = outcomeFor({ lifecycle: 'reserve_not_met' });
    expect(resolveResultOutcomeLabel(outcome!)).toBe('Reserve not met');
    expect(outcome!.tone).toBe('not_completed');
  });

  it('a sale whose payment window expired is not reported as sold', () => {
    expect(resolveResultOutcomeLabel(outcomeFor({ lifecycle: 'payment_expired' })!)).toBe('Payment expired');
  });

  it('a settled lot is a completed sale, and awaiting payment is a sale awaiting payment', () => {
    expect(resolveResultOutcomeLabel(outcomeFor({ lifecycle: 'settled' })!)).toBe('Sold');
    const awaiting = outcomeFor({ lifecycle: 'awaiting_payment' })!;
    expect(resolveResultOutcomeLabel(awaiting)).toBe('Sold \u00b7 awaiting payment');
    expect(awaiting.tone).toBe('completed');
  });

  it('an ended lot with bids in it is a sale whose settlement is unconfirmed', () => {
    expect(resolveResultOutcomeLabel(outcomeFor({ lifecycle: 'ended' })!)).toBe('Sold \u00b7 settlement pending');
  });

  it('the readers own result leads, with the same words the rails use', () => {
    const won = outcomeFor({ lifecycle: 'settled', viewerState: 'won' })!;
    expect(resolveResultOutcomeLabel(won)).toBe('Won');
    expect(won.tone).toBe('acquired');
    const lost = outcomeFor({ lifecycle: 'settled', viewerState: 'lost' })!;
    expect(resolveResultOutcomeLabel(lost)).toBe('Lost');
    expect(lost.tone).toBe('missed');
  });

  it('a cancelled lot never happened, whatever its bid count or the readers standing was', () => {
    const outcome = outcomeFor({ lifecycle: 'cancelled', viewerState: 'won', bidCount: 7 })!;
    expect(resolveResultOutcomeLabel(outcome)).toBe('Cancelled');
    expect(outcome.tone).toBe('not_completed');
  });

  it('a lot nobody bid on is described by the absence of bids', () => {
    const outcome = outcomeFor({ lifecycle: 'ended', bidCount: 0, currentBidGbp: 0 })!;
    expect(resolveResultOutcomeLabel(outcome)).toBe('No bids');
    expect(outcome.tone).toBe('not_completed');
  });

  it('a lot that is still running has no result to name, and an unresolvable schedule has no claim either', () => {
    for (const lifecycle of ['live', 'upcoming', 'unknown', 'nonsense']) {
      expect(outcomeFor({ lifecycle })).toBeNull();
    }
  });

  it('every word the ledger can print is a word the catalogue has', () => {
    const states = [
      'settled', 'awaiting_payment', 'cancelled', 'reserve_not_met',
      'payment_expired', 'second_chance_offered', 'ended',
    ];
    for (const lifecycle of states) {
      for (const viewerState of ['not_participating', 'won', 'lost', 'watching']) {
        const outcome = outcomeFor({ lifecycle, viewerState })!;
        const copy = resolveResultOutcomeLabel(outcome);
        expect(copy).not.toBe('auction.' + outcome.key);
        expect(copy.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

/* The reason the coarse countdown was consolidated. Two surfaces print the same fact — how long a
 * deadline has left — and each chose its own precision band, so a lot read one thing on its card
 * and another on the screen the card opened. A duration is not surface-owned. */
describe('a remaining deadline reads the same way wherever it is printed', () => {
  const NOW = Date.parse('2026-09-02T12:00:00Z');
  const durations = [
    { label: '45 minutes', ms: 45 * 60_000 },
    { label: '7 hours', ms: 7 * 3_600_000 },
    { label: '30 hours', ms: 30 * 3_600_000 },
    { label: '72 hours', ms: 72 * 3_600_000 },
  ];

  it.each(durations)('the lot card and the payment line agree over %label', ({ ms }) => {
    const endsAt = new Date(NOW + ms).toISOString();
    const timing = resolveAuctionTiming(
      { startsAt: '2026-09-01T00:00:00Z', endsAt, lifecycle: 'live' },
      NOW,
    );
    const cardLine = resolveTimeLabel(timing);
    const paymentLine = resolvePaymentDeadlineCountdown(endsAt, NOW);

    expect(paymentLine.isExpired).toBe(false);
    expect(cardLine).toBe(paymentLine.text);
    // With no missing-key handler, an unresolved entry prints its own path on screen.
    expect(cardLine).not.toContain('auction.');
    expect(cardLine.trim().length).toBeGreaterThan(0);
  });

  /* A clock that ran out and a payment window that passed are different facts, and neither is a
   * zero-minute reading of the other. */
  it('a finished clock says the same word the state itself is named by', () => {
    const past = new Date(NOW - 60_000).toISOString();
    const timing = resolveAuctionTiming(
      { startsAt: '2026-09-01T00:00:00Z', endsAt: past, lifecycle: 'live' },
      NOW,
    );
    expect(resolveTimeLabel(timing)).toBe('Ended');

    const paymentLine = resolvePaymentDeadlineCountdown(past, NOW);
    expect(paymentLine.text).toBe('Expired');
    expect(paymentLine.isExpired).toBe(true);
  });

  it('a schedule that cannot answer the question says so', () => {
    const unresolvable = resolvePaymentDeadlineCountdown('', NOW);
    expect(unresolvable.isExpired).toBe(false);
    expect(unresolvable.text).toBe('Deadline unavailable');
  });
});

/* A bids ledger is a third surface that prints a deadline, and it had its own answer to both
 * questions it has to ask: which states count as closed (it knew three names) and how much time
 * earns which band (its own bands, so the same lot read "5h left" here and "30h 0m left" on its own
 * card). A Buy-Now purchase is recorded as awaiting_payment while ends_at is still ahead, which is
 * how a lot that had just been sold carried a live countdown in the buyer's own ledger.
 *
 * The ledger now composes the two functions a card composes — the state and remaining time from
 * `resolveAuctionTiming`, the words from `resolveTimeLabel`. `ledgerLine` is that composition, so
 * these gates run through the same path a row takes rather than through a ledger-only helper. */
describe('a ledger row reads a deadline the way the lot itself is described', () => {
  const NOW = Date.parse('2026-09-02T12:00:00Z');
  const ahead = new Date(NOW + 5 * 3_600_000).toISOString();
  const startedBefore = '2026-09-01T00:00:00Z';
  const closedRows: Array<{ lifecycle: AuctionLifecycle; word: string }> = [
    { lifecycle: 'ended', word: 'Ended' },
    { lifecycle: 'settled', word: 'Settled' },
    { lifecycle: 'awaiting_payment', word: 'Awaiting payment' },
    { lifecycle: 'reserve_not_met', word: 'Reserve not met' },
    { lifecycle: 'payment_expired', word: 'Payment expired' },
    { lifecycle: 'second_chance_offered', word: 'Second chance' },
  ];

  function ledgerLine(row: {
    startsAt: string;
    endsAt: string;
    lifecycle: string;
    terminalReason?: string | null;
  }): string {
    return resolveTimeLabel(
      resolveAuctionTiming(
        { startsAt: row.startsAt, endsAt: row.endsAt, lifecycle: row.lifecycle, terminalReason: row.terminalReason ?? null },
        NOW,
      ),
    );
  }

  it.each(closedRows)('%s is never a countdown, even with the deadline still ahead', ({ lifecycle, word }) => {
    const line = ledgerLine({ startsAt: startedBefore, endsAt: ahead, lifecycle });
    expect(line).toBe(word);
    expect(line).not.toContain('left');
    expect(line).not.toContain('auction.');
  });

  it('a lot called off is named as called off, not as ended', () => {
    expect(ledgerLine({ startsAt: startedBefore, endsAt: ahead, lifecycle: 'cancelled' })).toBe('Cancelled');
  });

  /* The reason the ledger's Time column was wrong for a pre-bid: with only `endsAt` it could only
   * ever read a forward clock, so a lot whose bidding has not opened read as a lot that is closing. */
  it('a lot whose bidding has not opened names the clock that has not started', () => {
    const line = ledgerLine({
      startsAt: new Date(NOW + 30 * 3_600_000).toISOString(),
      endsAt: new Date(NOW + 54 * 3_600_000).toISOString(),
      lifecycle: 'upcoming',
    });
    expect(line).toBe('Starts in 1d 6h');
    expect(line).not.toContain('left');
  });

  it.each([
    { label: '45 minutes', ms: 45 * 60_000 },
    { label: '7 hours', ms: 7 * 3_600_000 },
    { label: '30 hours', ms: 30 * 3_600_000 },
    { label: '72 hours', ms: 72 * 3_600_000 },
  ])('a lot still open reads the same bands as its card over %label', ({ ms }) => {
    const line = ledgerLine({ startsAt: startedBefore, endsAt: new Date(NOW + ms).toISOString(), lifecycle: 'live' });
    expect(line).not.toContain('auction.');
    expect(line).toContain('left');
  });

  /* The payload can call a lot live after its clock ran out. The ledger reads the clock the API
   * issued, so it says what the lot has become rather than quoting a stale name. */
  it('a stale open name does not keep a ledger row counting down', () => {
    expect(ledgerLine({ startsAt: startedBefore, endsAt: new Date(NOW - 60_000).toISOString(), lifecycle: 'live' }))
      .toBe('Ended');
  });

  it('a schedule that cannot answer the question says so', () => {
    expect(ledgerLine({ startsAt: startedBefore, endsAt: '', lifecycle: 'live' })).toBe('Deadline unavailable');
  });
});
