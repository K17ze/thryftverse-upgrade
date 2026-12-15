/**
 * The detail hook's commit grammar — what a thrown error may and may not
 * claim, on the three mutations whose post-end / seller surfaces never poll.
 *
 * `pollIntervalMs` is 0 outside live/upcoming states, and the seller's
 * remove-bid commit rides a realtime topic, not a poll: for these handlers a
 * lost response is the only failure mode that matters, because a request
 * that COMMITTED and lost its reply must never read "failed" on a screen
 * that will not refresh again. The grammar these tests pin:
 *
 *  - cancelAuctionBid: the route's codes read back INSIDE the sheet
 *    (AUCTION_NOT_LIVE), BID_ALREADY_RETRACTED is the route's retracted_at
 *    gate answering a retry — "already removed", never a fresh success —
 *    and an uncoded failure re-reads the detail before anything is claimed:
 *    success only when the authoritative row shows withdrawn (§11
 *    unknown-outcome is not success);
 *  - the `auction.bid.retracted` topic repaints the standing price and
 *    count WITHOUT waiting on a refetch — the seller who committed sees
 *    their own withdrawal land through the echo;
 *  - accept-highest-bid derives its copy from the lot's lifecycle after a
 *    re-read (reserve_not_met → awaiting_payment IS the committed accept),
 *    and decline-second-chance derives it from the offer chain having
 *    advanced past the viewer.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const harness = vi.hoisted(() => {
  const stableId = () => 'stable-key';
  return {
    show: vi.fn(),
    currentUser: { id: 'user-1' } as { id: string } | null,
    events: {} as Record<string, { topic: string; seq: number; payload: unknown } | undefined>,
    // Stable identities: the hook keys fetchDetail on these — a fresh
    // object per render would re-run the mount fetch every render.
    clock: {
      secondClock: 0,
      minuteClock: 1_733_100_000_000,
      resync: vi.fn(),
      needsResync: false,
      resyncFailed: false,
      markResyncFailed: vi.fn(),
      clearResyncFailed: vi.fn(),
    },
    t: ((key: string) => key) as unknown,
    stableId,
  };
});

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: harness.show }),
}));
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: harness.t, language: 'en' }),
}));
vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: false }),
}));
vi.mock('../hooks/useSignupWall', () => ({
  useSignupWall: () => ({ requireAuth: () => true }),
}));
vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: { currentUser: { id: string } | null }) => unknown) =>
    selector({ currentUser: harness.currentUser }),
}));
vi.mock('../lib/pushPermission', () => ({
  requestPushPermissionWithSoftAsk: vi.fn(() => Promise.resolve()),
}));
vi.mock('../platform/realtime', () => ({
  useRealtimeEvent: (_topic: string, type: string) => harness.events[type] ?? null,
}));
vi.mock('../hooks/useServerClock', () => ({
  useBucketedServerClock: () => harness.clock,
}));
vi.mock('../utils/auctionDetailLogic', () => ({
  // The lot's own lifecycle field IS the effective state here — the tests
  // drive it through the fixture, not through a clock.
  resolveEffectiveState: (auction: { lifecycle?: string } | null) => auction?.lifecycle ?? 'upcoming',
  detectLifecycleTransition: () => false,
}));
vi.mock('../utils/createStableId', () => ({
  createStableId: () => harness.stableId(),
}));
vi.mock('../services/checkoutPaymentIntent', () => ({
  waitForPaymentIntentSettlement: vi.fn(),
}));
vi.mock('../services/paymentSheetFlow', () => ({
  fetchPaymentIntentSheetConfig: vi.fn(),
  presentStripePaymentSheet: vi.fn(),
}));
vi.mock('../lib/apiClient', () => ({
  parseApiError: (err: unknown, fallback: string) => {
    const record = err as { message?: string; code?: string | null; status?: number } | null;
    return {
      message: record?.message || fallback,
      code: record?.code ?? null,
      status: record?.status,
    };
  },
}));

vi.mock('../services/marketApi', () => {
  // The hook tests `err instanceof RetractBidError` — the test and the hook
  // must share one class object, so the mock owns it.
  class RetractBidError extends Error {
    code: string | null;
    status?: number;
    constructor(message: string, code: string | null, status?: number) {
      super(message);
      this.name = 'RetractBidError';
      this.code = code;
      this.status = status;
    }
  }
  return {
    RetractBidError,
    getAuctionDetail: vi.fn(),
    placeAuctionBid: vi.fn(),
    placeAuctionPreBid: vi.fn(),
    cancelAuctionPreBid: vi.fn(),
    buyAuctionNow: vi.fn(),
    cancelAuction: vi.fn(),
    payAuction: vi.fn(),
    acceptHighestBid: vi.fn(),
    endAuctionEarly: vi.fn(),
    acceptSecondChance: vi.fn(),
    declineSecondChance: vi.fn(),
    addToWatchlist: vi.fn(),
    removeFromWatchlist: vi.fn(),
    listAuctions: vi.fn(),
    retractAuctionBid: vi.fn(),
    cancelAuctionBid: vi.fn(),
    fetchAuctionPaymentStatus: vi.fn(),
  };
});

import {
  getAuctionDetail,
  cancelAuctionBid,
  acceptHighestBid,
  declineSecondChance,
  listAuctions,
  RetractBidError,
} from '../services/marketApi';
import { useAuctionDetail } from '../hooks/useAuctionDetail';
import type { AuctionBidActivity } from '../services/marketApi';

const getDetail = getAuctionDetail as unknown as Mock<() => Promise<Record<string, unknown>>>;
const cancelBid = cancelAuctionBid as unknown as Mock<(a: string, b: number, n?: string) => Promise<unknown>>;
const acceptHighest = acceptHighestBid as unknown as Mock<() => Promise<unknown>>;
const declineSC = declineSecondChance as unknown as Mock<() => Promise<unknown>>;
const listAuctionsMock = listAuctions as unknown as Mock<() => Promise<unknown>>;

/** The bidder row the seller's sheet targets. */
const targetRow: AuctionBidActivity = {
  id: 11,
  bidderId: 'bidder-7',
  bidderUsername: 'j***n',
  amountGbp: 120,
  createdAt: '2026-12-01T11:58:00.000Z',
  isAuto: false,
  isViewer: false,
  retractedAt: null,
  retractedReason: null,
};

function detailFixture(overrides: Record<string, unknown> = {}) {
  return {
    serverNow: '2026-12-01T12:00:00.000Z',
    auction: {
      id: 'auc-1',
      lifecycle: 'live',
      status: 'live',
      title: 'Lot',
      currentBidGbp: 120,
      bidCount: 3,
      minimumNextBidGbp: 125,
      startsAt: '2026-11-30T00:00:00.000Z',
      endsAt: '2026-12-02T00:00:00.000Z',
      viewerState: 'seller',
      category: 'fashion',
      seller: { id: 'user-1', username: 'seller', displayName: null, avatarUrl: null },
      ...overrides,
    },
    bidActivity: [targetRow],
  };
}

/** The same lot after the seller's removal committed — the standing price
 *  re-resolved and the targeted row withdrawn on the TOP-level ledger the
 *  hook reads (not nested on the auction). */
function detailFixtureAfterRemoval() {
  const base = detailFixture();
  return {
    ...base,
    auction: {
      ...(base.auction as Record<string, unknown>),
      currentBidGbp: 60,
      bidCount: 2,
      minimumNextBidGbp: 61,
    },
    bidActivity: [
      { ...targetRow, retractedAt: '2026-12-01T11:59:30.000Z', retractedReason: 'seller_cancelled' },
    ],
  };
}

let renderer!: TestRenderer.ReactTestRenderer;
let latest!: ReturnType<typeof useAuctionDetail>;

function Probe() {
  latest = useAuctionDetail('auc-1');
  return null;
}

async function mount(fixture = detailFixture()) {
  getDetail.mockReset();
  getDetail.mockResolvedValue(fixture);
  listAuctionsMock.mockResolvedValue({ items: [] });
  await act(async () => {
    renderer = TestRenderer.create(<Probe />);
  });
  // Let the mount fetch's setState settle.
  await act(async () => {
    await Promise.resolve();
  });
  return latest;
}

/** Re-render the probe so a harness event reaches the realtime mocks. */
async function rerender() {
  await act(async () => {
    renderer.update(<Probe />);
  });
}

beforeEach(() => {
  harness.show.mockClear();
  harness.events = {};
  harness.currentUser = { id: 'user-1' };
});

afterEach(() => {
  act(() => renderer?.unmount());
});

describe('confirmRemoveBid — the seller commit grammar', () => {
  it('commits with the note and reports the removal only after the wire accepted', async () => {
    cancelBid.mockResolvedValue({ ok: true, auction: null });
    await mount();

    await act(async () => { latest.requestRemoveBid(targetRow); });
    expect(latest.removeBidTarget?.id).toBe(11);

    await act(async () => { await latest.confirmRemoveBid('Sold elsewhere'); });
    expect(cancelBid).toHaveBeenCalledWith('auc-1', 11, 'Sold elsewhere');
    expect(harness.show).toHaveBeenCalledWith('auction.removeBid.removed', 'success');
    expect(latest.removeBidTarget).toBeNull();
  });

  it('reads BID_ALREADY_RETRACTED as the route gate answering a retry — "already removed", never a fresh success', async () => {
    // The first attempt committed and the response was lost; the retry hits
    // the retracted_at gate. The seller is told the row is gone — the
    // seller's own action is not re-claimed.
    cancelBid.mockRejectedValue(new RetractBidError('already retracted', 'BID_ALREADY_RETRACTED', 409));
    await mount();

    await act(async () => { latest.requestRemoveBid(targetRow); });
    await act(async () => { await latest.confirmRemoveBid(); });

    expect(harness.show.mock.calls.map(([message, level]) => [message, level])).toEqual([
      ['auction.removeBid.alreadyRemoved', 'info'],
    ]);
    expect(latest.removeBidTarget).toBeNull();
    expect(latest.removeBidError).toBeNull();
  });

  it('keeps AUCTION_NOT_LIVE inside the sheet — the seller is still deciding there', async () => {
    cancelBid.mockRejectedValue(new RetractBidError('not live', 'AUCTION_NOT_LIVE', 409));
    await mount();

    await act(async () => { latest.requestRemoveBid(targetRow); });
    await act(async () => { await latest.confirmRemoveBid(); });

    // No toast: the error reads back where the decision lives.
    expect(harness.show).not.toHaveBeenCalled();
    expect(latest.removeBidError).toBe('auction.removeBid.errorNotLive');
    expect(latest.removeBidTarget?.id).toBe(11);
  });

  it('an uncoded failure re-reads the detail before claiming anything — a withdrawn row is the proof', async () => {
    // Unknown outcome: the request may have committed before the connection
    // dropped. The authoritative re-read decides — queued AFTER the mount
    // read consumed the default, so the next call is the re-read.
    cancelBid.mockRejectedValue(new Error('network dropped'));
    await mount(detailFixture());
    getDetail.mockResolvedValueOnce(detailFixtureAfterRemoval());

    await act(async () => { latest.requestRemoveBid(targetRow); });
    await act(async () => { await latest.confirmRemoveBid(); });

    expect(harness.show).toHaveBeenCalledWith('auction.removeBid.removed', 'success');
    expect(latest.removeBidTarget).toBeNull();
  });

  it('an uncoded failure with the row still live reads the server message back and leaves the retry safe', async () => {
    cancelBid.mockRejectedValue(new Error('network dropped'));
    // The re-read shows the row untouched — nothing committed.
    await mount(detailFixture());

    await act(async () => { latest.requestRemoveBid(targetRow); });
    await act(async () => { await latest.confirmRemoveBid(); });

    expect(harness.show).not.toHaveBeenCalled();
    expect(latest.removeBidError).toBe('network dropped');
    expect(latest.removeBidTarget?.id).toBe(11);
  });
});

describe('the auction.bid.retracted repaint', () => {
  it('patches the standing price and count from the echo without waiting on a refetch', async () => {
    await mount(detailFixture());
    expect(latest.auction?.currentBidGbp).toBe(120);

    // From here on, no detail read can answer — the repaint below must not
    // need one.
    getDetail.mockReturnValue(new Promise(() => undefined));

    harness.events['auction.bid.retracted'] = {
      topic: 'auction:auc-1',
      seq: 7,
      payload: { auctionId: 'auc-1', bidCount: 2, currentBidGbp: 60, minimumNextBidGbp: 61 },
    };
    await rerender();

    expect(latest.auction?.currentBidGbp).toBe(60);
    expect(latest.auction?.bidCount).toBe(2);
    expect(latest.auction?.minimumNextBidGbp).toBe(61);
  });
});

describe('post-end handlers derive their copy from the re-read', () => {
  it('accept-highest-bid: a lost response over a committed accept reads as success from the lifecycle', async () => {
    acceptHighest.mockRejectedValue(new Error('network dropped'));
    await mount(detailFixture({ lifecycle: 'reserve_not_met', status: 'reserve_not_met' }));
    // The re-read after the lost response shows the lot bound.
    getDetail.mockResolvedValueOnce(
      detailFixture({ lifecycle: 'awaiting_payment', status: 'awaiting_payment' }),
    );

    await act(async () => { await latest.handleAcceptHighestBid(); });

    expect(harness.show).toHaveBeenCalledWith('auction.detail.highestBidAccepted', 'success');
  });

  it('accept-highest-bid: a refused accept still reads as failure', async () => {
    acceptHighest.mockRejectedValue(new Error('Auction is not in reserve-not-met state'));
    // The re-read still shows reserve_not_met — the accept did not commit.
    await mount(detailFixture({ lifecycle: 'reserve_not_met', status: 'reserve_not_met' }));

    await act(async () => { await latest.handleAcceptHighestBid(); });

    expect(harness.show).toHaveBeenCalledWith('Auction is not in reserve-not-met state', 'error');
  });

  it('decline-second-chance: the chain advancing past the viewer is the committed decline', async () => {
    declineSC.mockRejectedValue(new Error('network dropped'));
    await mount(detailFixture({
      lifecycle: 'ended',
      status: 'payment_expired',
      // The wire's recipient flag — and the raw id, which the wire serves
      // to the named recipient.
      secondChanceOfferedTo: 'user-1',
      viewerIsSecondChanceRecipient: true,
    }));
    // The re-read after the lost response shows the offer moved on.
    getDetail.mockResolvedValueOnce(detailFixture({
      lifecycle: 'ended',
      status: 'payment_expired',
      secondChanceOfferedTo: 'next-bidder',
      viewerIsSecondChanceRecipient: false,
    }));

    await act(async () => { await latest.handleDeclineSecondChance(); });

    expect(harness.show).toHaveBeenCalledWith('auction.detail.secondChanceDeclined', 'info');
  });

  it('decline-second-chance: an offer still naming the viewer is a failure, and the retry stays safe', async () => {
    declineSC.mockRejectedValue(new Error('network dropped'));
    // The re-read still names the viewer as recipient — nothing moved.
    await mount(detailFixture({
      lifecycle: 'ended',
      status: 'payment_expired',
      secondChanceOfferedTo: 'user-1',
      viewerIsSecondChanceRecipient: true,
    }));

    await act(async () => { await latest.handleDeclineSecondChance(); });

    expect(harness.show).toHaveBeenCalledWith('network dropped', 'error');
  });
});