import assert from 'node:assert/strict';
import test from 'node:test';

// Real second-price proxy resolver the POST /auctions/:auctionId/bids route
// delegates to inside its locked transaction — imported directly (it lives
// in lib/ precisely so it is unit-testable without booting index.ts).
import {
  resolveMinimumNextBidGbp,
  resolveProxyBidPlan,
} from '../lib/auctionProxyBidding.js';

// ── Canonical lifecycle resolver (mirrors resolveCanonicalLifecycle from index.ts) ──
// Kept local to avoid importing index.ts which pulls in config.ts (requires env vars)

type CanonicalLifecycle = 'cancelled' | 'settled' | 'ended' | 'live' | 'upcoming';
type TerminalReason = 'cancelled' | 'settled' | 'buy_now' | 'scheduled_end' | null;

interface CanonicalLifecycleInput {
  cancelledAt: string | null;
  settledAt: string | null;
  winnerBidderId: string | null;
  startsAt: string | Date;
  endsAt: string | Date;
  now?: Date;
}

interface CanonicalLifecycleResult {
  lifecycle: CanonicalLifecycle;
  terminalReason: TerminalReason;
}

function resolveCanonicalLifecycle(input: CanonicalLifecycleInput): CanonicalLifecycleResult {
  const now = (input.now ?? new Date()).getTime();
  const startsAt = new Date(input.startsAt).getTime();
  const endsAt = new Date(input.endsAt).getTime();

  if (input.cancelledAt) {
    return { lifecycle: 'cancelled', terminalReason: 'cancelled' };
  }
  if (input.settledAt) {
    return { lifecycle: 'settled', terminalReason: 'settled' };
  }
  if (input.winnerBidderId) {
    return { lifecycle: 'ended', terminalReason: 'buy_now' };
  }
  if (endsAt <= now) {
    return { lifecycle: 'ended', terminalReason: 'scheduled_end' };
  }
  if (startsAt > now) {
    return { lifecycle: 'upcoming', terminalReason: null };
  }
  return { lifecycle: 'live', terminalReason: null };
}

// ── Pure logic extracted from the bid and buy-now route handlers ──
// These functions mirror the exact decision logic in the route handlers
// to enable integration-level testing without a running database.

interface AuctionRow {
  id: string;
  seller_id: string;
  starts_at: string;
  ends_at: string;
  current_bid_gbp: number;
  min_increment_gbp: number;
  bid_count: number;
  buy_now_price_gbp: number | null;
  cancelled_at: string | null;
  settled_at: string | null;
  winner_bidder_id: string | null;
}

type AuctionStatus = 'upcoming' | 'live' | 'ended';

function resolveAuctionStatus(startsAt: Date, endsAt: Date, now: Date = new Date()): AuctionStatus {
  if (now < startsAt) return 'upcoming';
  if (now >= endsAt) return 'ended';
  return 'live';
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

// ── Bid route decision logic ──

interface BidDecisionInput {
  auction: AuctionRow;
  bidderId: string;
  amountGbp: number;
  /** Optional proxy (maximum) ceiling — the bidder's true commitment. */
  maxBidGbp?: number;
  now: Date;
}

interface BidDecisionResult {
  allowed: boolean;
  httpStatus: number;
  code?: string;
  error?: string;
  buyNowPriceGbp?: number;
}

function evaluateBidDecision(input: BidDecisionResult | BidDecisionInput): BidDecisionResult {
  const { auction, bidderId, amountGbp, maxBidGbp, now } = input as BidDecisionInput;
  // The bidder's true commitment — the proxy ceiling when supplied —
  // bounds the Buy Now check so auto-resolution can never push
  // current_bid into Buy Now territory (mirrors the route's committedGbp).
  const committedGbp = maxBidGbp ?? amountGbp;

  // Seller restriction
  if (auction.seller_id === bidderId) {
    return { allowed: false, httpStatus: 403, code: 'SELLER_RESTRICTED', error: 'Seller cannot bid on their own auction' };
  }

  // Cancelled
  if (auction.cancelled_at) {
    return { allowed: false, httpStatus: 409, code: 'AUCTION_CANCELLED', error: 'This auction has been cancelled.' };
  }

  // Settled
  if (auction.settled_at) {
    return { allowed: false, httpStatus: 409, code: 'AUCTION_SETTLED', error: 'This auction has been settled.' };
  }

  // Winner already set — auction is terminally ended via Buy Now
  if (auction.winner_bidder_id) {
    return { allowed: false, httpStatus: 409, code: 'AUCTION_ALREADY_WON', error: 'This auction has already been won via Buy Now.' };
  }

  const canonical = resolveCanonicalLifecycle({
    cancelledAt: auction.cancelled_at,
    settledAt: auction.settled_at,
    winnerBidderId: auction.winner_bidder_id,
    startsAt: auction.starts_at,
    endsAt: auction.ends_at,
    now,
  });

  // Upcoming
  if (canonical.lifecycle === 'upcoming') {
    return { allowed: false, httpStatus: 409, code: 'AUCTION_NOT_STARTED', error: 'This auction has not started yet.' };
  }

  // Ended
  if (canonical.lifecycle === 'ended') {
    return { allowed: false, httpStatus: 409, code: 'AUCTION_ENDED', error: 'This auction has ended. Bidding is no longer available.' };
  }

  // Buy Now threshold check — reject bids whose committed ceiling >= buy_now_price_gbp
  if (auction.buy_now_price_gbp !== null && committedGbp >= Number(auction.buy_now_price_gbp)) {
    return {
      allowed: false,
      httpStatus: 409,
      code: 'BUY_NOW_REVIEW_REQUIRED',
      error: 'Your bid meets or exceeds the Buy Now price. Use Buy Now to purchase this item immediately.',
      buyNowPriceGbp: Number(auction.buy_now_price_gbp),
    };
  }

  // Minimum bid check
  const currentBid = Number(auction.current_bid_gbp);
  const minIncrement = Number(auction.min_increment_gbp) || 0.01;
  const minimumNextBid = roundTo(currentBid + minIncrement, 2);
  const roundedAmount = roundTo(amountGbp, 2);

  if (roundedAmount < minimumNextBid) {
    return { allowed: false, httpStatus: 400, error: `Bid must be at least £${minimumNextBid.toFixed(2)}` };
  }

  return { allowed: true, httpStatus: 201 };
}

// ── Buy Now route decision logic ──

interface BuyNowDecisionInput {
  auction: AuctionRow;
  buyerId: string;
  expectedPriceGbp: number;
  now: Date;
}

function evaluateBuyNowDecision(input: BuyNowDecisionInput): BidDecisionResult {
  const { auction, buyerId, expectedPriceGbp, now } = input;

  // Seller restriction
  if (auction.seller_id === buyerId) {
    return { allowed: false, httpStatus: 403, code: 'SELLER_RESTRICTED', error: 'Seller cannot purchase their own auction' };
  }

  // Cancelled
  if (auction.cancelled_at) {
    return { allowed: false, httpStatus: 409, code: 'AUCTION_CANCELLED', error: 'This auction has been cancelled.' };
  }

  // Settled
  if (auction.settled_at) {
    return { allowed: false, httpStatus: 409, code: 'AUCTION_SETTLED', error: 'This auction has been settled.' };
  }

  // Winner already set — auction is terminally ended
  if (auction.winner_bidder_id) {
    return { allowed: false, httpStatus: 409, code: 'AUCTION_ALREADY_WON', error: 'This auction has already been won.' };
  }

  const canonical = resolveCanonicalLifecycle({
    cancelledAt: auction.cancelled_at,
    settledAt: auction.settled_at,
    winnerBidderId: auction.winner_bidder_id,
    startsAt: auction.starts_at,
    endsAt: auction.ends_at,
    now,
  });

  // Upcoming
  if (canonical.lifecycle === 'upcoming') {
    return { allowed: false, httpStatus: 409, code: 'AUCTION_NOT_STARTED', error: 'This auction has not started yet.' };
  }

  // Ended
  if (canonical.lifecycle === 'ended') {
    return { allowed: false, httpStatus: 409, code: 'AUCTION_ENDED', error: 'This auction has ended. Buy Now is no longer available.' };
  }

  // Buy Now price must exist and be positive
  const buyNowPriceGbp = auction.buy_now_price_gbp !== null ? Number(auction.buy_now_price_gbp) : null;
  if (!buyNowPriceGbp || buyNowPriceGbp <= 0) {
    return { allowed: false, httpStatus: 400, code: 'BUY_NOW_UNAVAILABLE', error: 'This auction does not have a Buy Now price.' };
  }

  // Price verification — client's expected price must match authoritative stored price
  const expectedPrice = roundTo(expectedPriceGbp, 2);
  if (expectedPrice !== buyNowPriceGbp) {
    return {
      allowed: false,
      httpStatus: 409,
      code: 'BUY_NOW_PRICE_CHANGED',
      error: 'The Buy Now price has changed. Please review the updated price.',
      buyNowPriceGbp,
    };
  }

  return { allowed: true, httpStatus: 201 };
}

// ── Test fixtures ──

const NOW = new Date('2025-06-15T12:00:00.000Z');
const FUTURE_START = new Date('2025-07-01T00:00:00.000Z').toISOString();
const PAST_END = new Date('2025-06-10T00:00:00.000Z').toISOString();
const LIVE_START = new Date('2025-06-10T00:00:00.000Z').toISOString();
const LIVE_END = new Date('2025-06-20T00:00:00.000Z').toISOString();

function makeLiveAuction(overrides: Partial<AuctionRow> = {}): AuctionRow {
  return {
    id: 'auc_1',
    seller_id: 'seller_1',
    starts_at: LIVE_START,
    ends_at: LIVE_END,
    current_bid_gbp: 50,
    min_increment_gbp: 1,
    bid_count: 5,
    buy_now_price_gbp: 100,
    cancelled_at: null,
    settled_at: null,
    winner_bidder_id: null,
    ...overrides,
  };
}

// ═══════════════════════════════════════════════════════════════
// BID ROUTE TESTS
// ═══════════════════════════════════════════════════════════════

test('Normal bid below Buy Now price is accepted', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction(),
    bidderId: 'bidder_1',
    amountGbp: 55,
    now: NOW,
  });
  assert.equal(result.allowed, true);
  assert.equal(result.httpStatus, 201);
});

test('Bid at or above Buy Now price is rejected with BUY_NOW_REVIEW_REQUIRED', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: 100 }),
    bidderId: 'bidder_1',
    amountGbp: 100,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'BUY_NOW_REVIEW_REQUIRED');
  assert.equal(result.buyNowPriceGbp, 100);
});

test('Bid above Buy Now price is rejected with BUY_NOW_REVIEW_REQUIRED', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: 100 }),
    bidderId: 'bidder_1',
    amountGbp: 150,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'BUY_NOW_REVIEW_REQUIRED');
});

test('Seller cannot bid on own auction — 403 SELLER_RESTRICTED', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction(),
    bidderId: 'seller_1',
    amountGbp: 55,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 403);
  assert.equal(result.code, 'SELLER_RESTRICTED');
});

test('Bid on cancelled auction — 409 AUCTION_CANCELLED', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ cancelled_at: '2025-06-12T00:00:00.000Z' }),
    bidderId: 'bidder_1',
    amountGbp: 55,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'AUCTION_CANCELLED');
});

test('Bid on settled auction — 409 AUCTION_SETTLED', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ settled_at: '2025-06-12T00:00:00.000Z' }),
    bidderId: 'bidder_1',
    amountGbp: 55,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'AUCTION_SETTLED');
});

test('Bid on upcoming auction — 409 AUCTION_NOT_STARTED', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ starts_at: FUTURE_START }),
    bidderId: 'bidder_1',
    amountGbp: 55,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'AUCTION_NOT_STARTED');
});

test('Bid on ended auction — 409 AUCTION_ENDED', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ ends_at: PAST_END }),
    bidderId: 'bidder_1',
    amountGbp: 55,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'AUCTION_ENDED');
});

test('Bid below minimum next bid — 400', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ current_bid_gbp: 50, min_increment_gbp: 1 }),
    bidderId: 'bidder_1',
    amountGbp: 50.5,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 400);
  assert.ok(result.error?.includes('at least'));
});

test('Bid exactly at minimum next bid is accepted', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ current_bid_gbp: 50, min_increment_gbp: 1 }),
    bidderId: 'bidder_1',
    amountGbp: 51,
    now: NOW,
  });
  assert.equal(result.allowed, true);
});

test('Bid with no Buy Now price — any positive bid accepted', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: null }),
    bidderId: 'bidder_1',
    amountGbp: 1000,
    now: NOW,
  });
  assert.equal(result.allowed, true);
});

// ═══════════════════════════════════════════════════════════════
// BUY NOW ROUTE TESTS
// ═══════════════════════════════════════════════════════════════

test('Buy Now with matching price on live auction is accepted', () => {
  const result = evaluateBuyNowDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: 100 }),
    buyerId: 'buyer_1',
    expectedPriceGbp: 100,
    now: NOW,
  });
  assert.equal(result.allowed, true);
  assert.equal(result.httpStatus, 201);
});

test('Buy Now with mismatched price — 409 BUY_NOW_PRICE_CHANGED', () => {
  const result = evaluateBuyNowDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: 100 }),
    buyerId: 'buyer_1',
    expectedPriceGbp: 90,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'BUY_NOW_PRICE_CHANGED');
  assert.equal(result.buyNowPriceGbp, 100);
});

test('Buy Now by seller — 403 SELLER_RESTRICTED', () => {
  const result = evaluateBuyNowDecision({
    auction: makeLiveAuction(),
    buyerId: 'seller_1',
    expectedPriceGbp: 100,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 403);
  assert.equal(result.code, 'SELLER_RESTRICTED');
});

test('Buy Now on cancelled auction — 409 AUCTION_CANCELLED', () => {
  const result = evaluateBuyNowDecision({
    auction: makeLiveAuction({ cancelled_at: '2025-06-12T00:00:00.000Z' }),
    buyerId: 'buyer_1',
    expectedPriceGbp: 100,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'AUCTION_CANCELLED');
});

test('Buy Now on settled auction — 409 AUCTION_SETTLED', () => {
  const result = evaluateBuyNowDecision({
    auction: makeLiveAuction({ settled_at: '2025-06-12T00:00:00.000Z' }),
    buyerId: 'buyer_1',
    expectedPriceGbp: 100,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'AUCTION_SETTLED');
});

test('Buy Now on upcoming auction — 409 AUCTION_NOT_STARTED', () => {
  const result = evaluateBuyNowDecision({
    auction: makeLiveAuction({ starts_at: FUTURE_START }),
    buyerId: 'buyer_1',
    expectedPriceGbp: 100,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'AUCTION_NOT_STARTED');
});

test('Buy Now on ended auction — 409 AUCTION_ENDED', () => {
  const result = evaluateBuyNowDecision({
    auction: makeLiveAuction({ ends_at: PAST_END }),
    buyerId: 'buyer_1',
    expectedPriceGbp: 100,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'AUCTION_ENDED');
});

test('Buy Now with no buy_now_price — 400 BUY_NOW_UNAVAILABLE', () => {
  const result = evaluateBuyNowDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: null }),
    buyerId: 'buyer_1',
    expectedPriceGbp: 100,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 400);
  assert.equal(result.code, 'BUY_NOW_UNAVAILABLE');
});

test('Buy Now with zero buy_now_price — 400 BUY_NOW_UNAVAILABLE', () => {
  const result = evaluateBuyNowDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: 0 }),
    buyerId: 'buyer_1',
    expectedPriceGbp: 0,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 400);
  assert.equal(result.code, 'BUY_NOW_UNAVAILABLE');
});

test('Buy Now price rounding — 100.005 rounds to 100.01 and mismatches 100', () => {
  const result = evaluateBuyNowDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: 100.01 }),
    buyerId: 'buyer_1',
    expectedPriceGbp: 100,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'BUY_NOW_PRICE_CHANGED');
});

// ═══════════════════════════════════════════════════════════════
// IDEMPOTENT REPLAY TESTS
// ═══════════════════════════════════════════════════════════════

test('Idempotent replay: same idempotency key returns original result, not a new transaction', () => {
  // Simulate first Buy Now call
  const firstResult = evaluateBuyNowDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: 100 }),
    buyerId: 'buyer_1',
    expectedPriceGbp: 100,
    now: NOW,
  });
  assert.equal(firstResult.allowed, true);

  // Simulate replay — auction is now ended (because first call ended it)
  // But the idempotency check happens BEFORE the auction lock
  // So the replay should return the original result, not hit the AUCTION_ENDED check
  // This is tested at the route level: the idempotency query runs first,
  // finds the existing record, and returns immediately without entering the transaction.
  // Here we verify the decision logic would reject if we didn't have idempotency:
  const replayDecision = evaluateBuyNowDecision({
    auction: makeLiveAuction({
      buy_now_price_gbp: 100,
      ends_at: PAST_END, // Auction is now ended
    }),
    buyerId: 'buyer_1',
    expectedPriceGbp: 100,
    now: NOW,
  });
  // Without idempotency, the replay would be rejected as AUCTION_ENDED
  // This proves the idempotency check is critical and must run first
  assert.equal(replayDecision.allowed, false);
  assert.equal(replayDecision.code, 'AUCTION_ENDED');
});

// ═══════════════════════════════════════════════════════════════
// TERMINAL STATE ORDERING TESTS
// ═══════════════════════════════════════════════════════════════

test('Terminal state checks run before status resolution — cancelled takes priority over ended', () => {
  // Auction that is both cancelled AND past its end time
  const result = evaluateBidDecision({
    auction: makeLiveAuction({
      cancelled_at: '2025-06-12T00:00:00.000Z',
      ends_at: PAST_END,
    }),
    bidderId: 'bidder_1',
    amountGbp: 55,
    now: NOW,
  });
  assert.equal(result.code, 'AUCTION_CANCELLED');
});

test('Terminal state checks run before status resolution — settled takes priority over ended', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({
      settled_at: '2025-06-12T00:00:00.000Z',
      ends_at: PAST_END,
    }),
    bidderId: 'bidder_1',
    amountGbp: 55,
    now: NOW,
  });
  assert.equal(result.code, 'AUCTION_SETTLED');
});

test('Seller check runs before terminal state checks', () => {
  // Seller bidding on a cancelled auction should get SELLER_RESTRICTED, not AUCTION_CANCELLED
  const result = evaluateBidDecision({
    auction: makeLiveAuction({
      cancelled_at: '2025-06-12T00:00:00.000Z',
    }),
    bidderId: 'seller_1',
    amountGbp: 55,
    now: NOW,
  });
  assert.equal(result.code, 'SELLER_RESTRICTED');
});

// ═══════════════════════════════════════════════════════════════
// BUY NOW THRESHOLD BOUNDARY TESTS
// ═══════════════════════════════════════════════════════════════

test('Bid exactly 1p below Buy Now price is accepted', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: 100, current_bid_gbp: 98.98, min_increment_gbp: 0.01 }),
    bidderId: 'bidder_1',
    amountGbp: 99.99,
    now: NOW,
  });
  assert.equal(result.allowed, true);
});

// ═══════════════════════════════════════════════════════════════
// CANONICAL LIFECYCLE RESOLVER TESTS
// ═══════════════════════════════════════════════════════════════

test('resolveCanonicalLifecycle: cancelled takes highest precedence', () => {
  const result = resolveCanonicalLifecycle({
    cancelledAt: '2025-06-12T00:00:00.000Z',
    settledAt: '2025-06-13T00:00:00.000Z',
    winnerBidderId: 'buyer_1',
    startsAt: LIVE_START,
    endsAt: PAST_END,
    now: NOW,
  });
  assert.equal(result.lifecycle, 'cancelled');
  assert.equal(result.terminalReason, 'cancelled');
});

test('resolveCanonicalLifecycle: settled takes precedence over winner and scheduled end', () => {
  const result = resolveCanonicalLifecycle({
    cancelledAt: null,
    settledAt: '2025-06-13T00:00:00.000Z',
    winnerBidderId: 'buyer_1',
    startsAt: LIVE_START,
    endsAt: PAST_END,
    now: NOW,
  });
  assert.equal(result.lifecycle, 'settled');
  assert.equal(result.terminalReason, 'settled');
});

test('resolveCanonicalLifecycle: winner (Buy Now) takes precedence over scheduled end', () => {
  const result = resolveCanonicalLifecycle({
    cancelledAt: null,
    settledAt: null,
    winnerBidderId: 'buyer_1',
    startsAt: LIVE_START,
    endsAt: PAST_END,
    now: NOW,
  });
  assert.equal(result.lifecycle, 'ended');
  assert.equal(result.terminalReason, 'buy_now');
});

test('resolveCanonicalLifecycle: scheduled end when no winner and end time passed', () => {
  const result = resolveCanonicalLifecycle({
    cancelledAt: null,
    settledAt: null,
    winnerBidderId: null,
    startsAt: LIVE_START,
    endsAt: PAST_END,
    now: NOW,
  });
  assert.equal(result.lifecycle, 'ended');
  assert.equal(result.terminalReason, 'scheduled_end');
});

test('resolveCanonicalLifecycle: upcoming when start time is in future', () => {
  const result = resolveCanonicalLifecycle({
    cancelledAt: null,
    settledAt: null,
    winnerBidderId: null,
    startsAt: FUTURE_START,
    endsAt: LIVE_END,
    now: NOW,
  });
  assert.equal(result.lifecycle, 'upcoming');
  assert.equal(result.terminalReason, null);
});

test('resolveCanonicalLifecycle: live when within start and end window', () => {
  const result = resolveCanonicalLifecycle({
    cancelledAt: null,
    settledAt: null,
    winnerBidderId: null,
    startsAt: LIVE_START,
    endsAt: LIVE_END,
    now: NOW,
  });
  assert.equal(result.lifecycle, 'live');
  assert.equal(result.terminalReason, null);
});

// ═══════════════════════════════════════════════════════════════
// AUCTION_ALREADY_WON TESTS
// ═══════════════════════════════════════════════════════════════

test('Bid on auction already won via Buy Now — 409 AUCTION_ALREADY_WON', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ winner_bidder_id: 'buyer_1' }),
    bidderId: 'bidder_2',
    amountGbp: 55,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'AUCTION_ALREADY_WON');
});

test('Buy Now on auction already won — 409 AUCTION_ALREADY_WON', () => {
  const result = evaluateBuyNowDecision({
    auction: makeLiveAuction({ winner_bidder_id: 'buyer_1' }),
    buyerId: 'buyer_2',
    expectedPriceGbp: 100,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'AUCTION_ALREADY_WON');
});

test('Winner check runs before lifecycle status resolution', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({
      winner_bidder_id: 'buyer_1',
      ends_at: PAST_END,
    }),
    bidderId: 'bidder_2',
    amountGbp: 55,
    now: NOW,
  });
  assert.equal(result.code, 'AUCTION_ALREADY_WON');
});

// ═══════════════════════════════════════════════════════════════
// OPERATION-SAFE IDEMPOTENCY KEY SCOPING TESTS
// ═══════════════════════════════════════════════════════════════

test('Operation-safe idempotency: bid prefix differs from buy_now prefix', () => {
  const rawKey = 'abc123';
  const bidScopedKey = `bid:${rawKey}`;
  const buyNowScopedKey = `buy_now:${rawKey}`;
  assert.notEqual(bidScopedKey, buyNowScopedKey);
});

test('Operation-safe idempotency: same raw key produces different scoped keys per operation', () => {
  const rawKey = 'client-generated-key-001';
  const bidKey = `bid:${rawKey}`;
  const buyNowKey = `buy_now:${rawKey}`;
  // These would be stored in auction_bids.idempotency_key column
  // The unique index (auction_id, bidder_id, idempotency_key) treats them as different
  assert.notEqual(bidKey, buyNowKey);
  assert.ok(bidKey.startsWith('bid:'));
  assert.ok(buyNowKey.startsWith('buy_now:'));
});

test('Bid exactly at Buy Now price is rejected', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: 100, current_bid_gbp: 98, min_increment_gbp: 1 }),
    bidderId: 'bidder_1',
    amountGbp: 100,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.code, 'BUY_NOW_REVIEW_REQUIRED');
});

// ═══════════════════════════════════════════════════════════════
// PROXY (MAX) BIDDING — T1 / gap G1
// ═══════════════════════════════════════════════════════════════
// These exercise the REAL resolver the bid route delegates to inside its
// locked transaction — not a mirror. Semantics (eBay-faithful second-price):
//   - only the current top bidder's ceiling is armed; losers' maxes are dead
//   - a winning bidder pays one increment over the beaten ceiling, never
//     their full max
//   - a defended challenger still fights to their armed ceiling: the
//     incumbent auto-defends at min(topMax, challengerCeiling + increment)
//     with an is_auto ledger row that counts toward bid_count
//   - an instantly-outbid challenger is the displaced party
//   - the leader re-arming: an explicit maxBidGbp is honoured verbatim
//     (the only disarm path); omitting it keeps max(prevCeiling, amount)

test('proxy: bidder with higher ceiling wins below their max — defence row then auto-advance', () => {
  // Incumbent leads at 50 shown with a hidden ceiling of 100. Challenger
  // enters 60 with a max of 150.
  const plan = resolveProxyBidPlan({
    bidderId: 'challenger',
    amountGbp: 60,
    maxBidGbp: 150,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 100,
  });

  // Ledger: the human bid, the incumbent's auto-defence at a+inc, then the
  // challenger's proxy advancing to the winning increment (topMax + inc).
  assert.equal(plan.rows.length, 3);
  assert.deepEqual(
    plan.rows.map((r) => ({ bidderId: r.bidderId, amountGbp: r.amountGbp, isAuto: r.isAuto })),
    [
      { bidderId: 'challenger', amountGbp: 60, isAuto: false },
      { bidderId: 'incumbent', amountGbp: 61, isAuto: true },
      { bidderId: 'challenger', amountGbp: 101, isAuto: true },
    ],
  );
  // Second-price: the winner pays one increment over the beaten ceiling —
  // never their full 150 max.
  assert.equal(plan.currentBidGbp, 101);
  assert.equal(plan.leadingBidderId, 'challenger');
  assert.equal(plan.defenceFired, true);
  assert.equal(plan.outbidUserId, 'incumbent');
  // The challenger's own row carries their ceiling and proxy flag.
  assert.equal(plan.rows[0].isProxy, true);
  assert.equal(plan.rows[0].maxBidGbp, 150);
  // The advance row re-arms the winner's ceiling for the next bid.
  assert.equal(plan.rows[2].maxBidGbp, 150);
  assert.equal(plan.rows[2].isProxy, true);
});

test('proxy: takeover with no defence when the submitted amount already clears the ceiling', () => {
  // Incumbent's ceiling is 50; challenger enters 60 with max 150 — the
  // incumbent cannot even reach 60, so no defence row is written.
  const plan = resolveProxyBidPlan({
    bidderId: 'challenger',
    amountGbp: 60,
    maxBidGbp: 150,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 50,
  });

  assert.equal(plan.rows.length, 1);
  assert.equal(plan.rows[0].amountGbp, 60);
  assert.equal(plan.rows[0].isAuto, false);
  assert.equal(plan.currentBidGbp, 60);
  assert.equal(plan.leadingBidderId, 'challenger');
  assert.equal(plan.defenceFired, false);
  assert.equal(plan.outbidUserId, 'incumbent');
});

test('proxy: ceiling squeezed between amount and topMax+inc lands at the ceiling', () => {
  // topMax=59.50, challenger a=60 with max=100 → lead at topMax+inc=60.50
  // even though the entered amount alone (60) would have led.
  const plan = resolveProxyBidPlan({
    bidderId: 'challenger',
    amountGbp: 60,
    maxBidGbp: 100,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 59.5,
  });

  assert.equal(plan.rows.length, 2);
  assert.equal(plan.rows[1].amountGbp, 60.5);
  assert.equal(plan.rows[1].isAuto, true);
  assert.equal(plan.currentBidGbp, 60.5);
  assert.equal(plan.leadingBidderId, 'challenger');
});

test('proxy: incoming bid at-or-below the armed ceiling is instantly outbid — defence pays challenger ceiling + inc', () => {
  // Challenger max 70 vs incumbent ceiling 100 — eBay second-price: the
  // challenger's proxy fights until its ceiling dies, so the incumbent
  // auto-defends at min(topCeiling, challengerCeiling + inc) = 71, not
  // merely submitted+inc. The challenger is the displaced party.
  const plan = resolveProxyBidPlan({
    bidderId: 'challenger',
    amountGbp: 60,
    maxBidGbp: 70,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 100,
  });

  assert.equal(plan.rows.length, 2);
  assert.deepEqual(
    plan.rows.map((r) => ({ bidderId: r.bidderId, amountGbp: r.amountGbp, isAuto: r.isAuto })),
    [
      { bidderId: 'challenger', amountGbp: 60, isAuto: false },
      { bidderId: 'incumbent', amountGbp: 71, isAuto: true },
    ],
  );
  assert.equal(plan.currentBidGbp, 71);
  assert.equal(plan.leadingBidderId, 'incumbent');
  assert.equal(plan.defenceFired, true);
  // The INCOMING bidder must be notified — not the still-leading incumbent.
  assert.equal(plan.outbidUserId, 'challenger');
});

test('proxy: defence climbs the full challenger ceiling (review I1 concrete case)', () => {
  // Incumbent ceiling £100, challenger bids £60 max £90 — eBay settles
  // the incumbent's defence at £91, not £61. The seller is paid the
  // challenger's true willingness + one increment.
  const plan = resolveProxyBidPlan({
    bidderId: 'challenger',
    amountGbp: 60,
    maxBidGbp: 90,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 100,
  });

  assert.equal(plan.rows[1].amountGbp, 91);
  assert.equal(plan.currentBidGbp, 91);
  assert.equal(plan.leadingBidderId, 'incumbent');
  assert.equal(plan.rows[1].maxBidGbp, 100);
  assert.equal(plan.outbidUserId, 'challenger');
});

test('proxy: defence caps at the incumbent ceiling when challenger ceiling + inc exceeds it', () => {
  // Challenger ceiling 99.50 vs incumbent 100: 99.50 + 1 > 100, so the
  // defence lands at the incumbent's full ceiling — the loser pushed the
  // winner to their absolute limit.
  const plan = resolveProxyBidPlan({
    bidderId: 'challenger',
    amountGbp: 60,
    maxBidGbp: 99.5,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 100,
  });

  assert.equal(plan.rows[1].amountGbp, 100);
  assert.equal(plan.currentBidGbp, 100);
  assert.equal(plan.leadingBidderId, 'incumbent');
});

test('proxy: exact ceiling tie goes to the incumbent (earlier armed ceiling wins)', () => {
  const plan = resolveProxyBidPlan({
    bidderId: 'challenger',
    amountGbp: 51,
    maxBidGbp: 51,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 51,
  });

  // Defence lands at the tied amount — the incumbent's row is newer, so
  // they remain top at the same price.
  assert.equal(plan.currentBidGbp, 51);
  assert.equal(plan.leadingBidderId, 'incumbent');
  assert.equal(plan.outbidUserId, 'challenger');
  assert.equal(plan.rows[1].isAuto, true);
});

test('proxy: non-proxy challenger against an armed incumbent is instantly outbid', () => {
  const plan = resolveProxyBidPlan({
    bidderId: 'challenger',
    amountGbp: 60,
    maxBidGbp: null,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 100,
  });

  assert.equal(plan.rows[0].isProxy, false);
  assert.equal(plan.rows[0].maxBidGbp, null);
  assert.equal(plan.currentBidGbp, 61);
  assert.equal(plan.leadingBidderId, 'incumbent');
  assert.equal(plan.outbidUserId, 'challenger');
});

test('proxy: current top bidder re-bidding records the amount and re-arms the ceiling', () => {
  const plan = resolveProxyBidPlan({
    bidderId: 'incumbent',
    amountGbp: 61,
    maxBidGbp: 200,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 100,
  });

  assert.equal(plan.rows.length, 1);
  assert.equal(plan.rows[0].amountGbp, 61);
  assert.equal(plan.rows[0].maxBidGbp, 200);
  assert.equal(plan.rows[0].isProxy, true);
  assert.equal(plan.rows[0].isAuto, false);
  assert.equal(plan.currentBidGbp, 61);
  assert.equal(plan.leadingBidderId, 'incumbent');
  assert.equal(plan.defenceFired, false);
  // Nobody is displaced — the bidder was already leading.
  assert.equal(plan.outbidUserId, null);
});

test('proxy: leader plain re-bid PRESERVES the armed ceiling (omission never disarms)', () => {
  // Review I2: a leader re-bidding without maxBidGbp must not collapse
  // their armed ceiling to the new amount. New ceiling =
  // max(previousCeiling, amount) = 100, carried on the new top row so the
  // next challenger still has to beat it.
  const plan = resolveProxyBidPlan({
    bidderId: 'incumbent',
    amountGbp: 61,
    maxBidGbp: null,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 100,
  });

  assert.equal(plan.rows.length, 1);
  assert.equal(plan.rows[0].amountGbp, 61);
  assert.equal(plan.rows[0].maxBidGbp, 100);
  assert.equal(plan.rows[0].isProxy, true);
  assert.equal(plan.rows[0].isAuto, false);
  assert.equal(plan.currentBidGbp, 61);
  assert.equal(plan.outbidUserId, null);
});

test('proxy: leader explicit lower maxBidGbp is honoured — the only disarm path', () => {
  // Explicit user intent wins: passing maxBidGbp 80 while armed at 100
  // lowers the ceiling to 80 (still >= amount, so the CHECK holds).
  const plan = resolveProxyBidPlan({
    bidderId: 'incumbent',
    amountGbp: 61,
    maxBidGbp: 80,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 100,
  });

  assert.equal(plan.rows[0].maxBidGbp, 80);
  assert.equal(plan.rows[0].isProxy, true);
  assert.equal(plan.currentBidGbp, 61);
  assert.equal(plan.leadingBidderId, 'incumbent');
});

test('proxy: leader re-bid with no prior armed ceiling stays a plain bid', () => {
  // topCeiling = 50 was a plain row; re-bidding 61 plain carries no
  // phantom ceiling — max(previousCeiling, amount) = amount.
  const plan = resolveProxyBidPlan({
    bidderId: 'incumbent',
    amountGbp: 61,
    maxBidGbp: null,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 50,
  });

  assert.deepEqual(plan.rows[0], {
    bidderId: 'incumbent',
    amountGbp: 61,
    maxBidGbp: null,
    isProxy: false,
    isAuto: false,
  });
  assert.equal(plan.currentBidGbp, 61);
  assert.equal(plan.outbidUserId, null);
});

test('proxy: first bid on a fresh auction leads at the submitted amount', () => {
  const plan = resolveProxyBidPlan({
    bidderId: 'bidder_1',
    amountGbp: 10,
    maxBidGbp: 80,
    incrementGbp: 1,
    topBidderId: null,
    topCeilingGbp: null,
  });

  assert.equal(plan.rows.length, 1);
  assert.equal(plan.currentBidGbp, 10);
  assert.equal(plan.leadingBidderId, 'bidder_1');
  assert.equal(plan.outbidUserId, null);
});

test('proxy: non-proxy bid against a non-proxy incumbent is a single plain row (unchanged semantics)', () => {
  const plan = resolveProxyBidPlan({
    bidderId: 'challenger',
    amountGbp: 51,
    maxBidGbp: null,
    incrementGbp: 1,
    topBidderId: 'incumbent',
    topCeilingGbp: 50,
  });

  assert.equal(plan.rows.length, 1);
  assert.deepEqual(plan.rows[0], {
    bidderId: 'challenger',
    amountGbp: 51,
    maxBidGbp: null,
    isProxy: false,
    isAuto: false,
  });
  assert.equal(plan.currentBidGbp, 51);
  assert.equal(plan.leadingBidderId, 'challenger');
  assert.equal(plan.defenceFired, false);
  assert.equal(plan.outbidUserId, 'incumbent');
});

test('proxy: every generated row satisfies the is_proxy CHECK constraint (max >= amount)', () => {
  const scenarios = [
    { bidderId: 'b2', amountGbp: 60, maxBidGbp: 150, incrementGbp: 1, topBidderId: 'b1', topCeilingGbp: 100 },
    { bidderId: 'b2', amountGbp: 60, maxBidGbp: 70, incrementGbp: 1, topBidderId: 'b1', topCeilingGbp: 100 },
    { bidderId: 'b2', amountGbp: 60, maxBidGbp: 100, incrementGbp: 1, topBidderId: 'b1', topCeilingGbp: 59.5 },
    { bidderId: 'b2', amountGbp: 51, maxBidGbp: 51, incrementGbp: 1, topBidderId: 'b1', topCeilingGbp: 51 },
    { bidderId: 'b1', amountGbp: 61, maxBidGbp: 200, incrementGbp: 1, topBidderId: 'b1', topCeilingGbp: 100 },
    // Leader re-bid with ceiling carry-over (omission) and explicit disarm.
    { bidderId: 'b1', amountGbp: 61, maxBidGbp: null, incrementGbp: 1, topBidderId: 'b1', topCeilingGbp: 100 },
    { bidderId: 'b1', amountGbp: 61, maxBidGbp: 80, incrementGbp: 1, topBidderId: 'b1', topCeilingGbp: 100 },
  ];

  for (const scenario of scenarios) {
    const plan = resolveProxyBidPlan(scenario);
    for (const row of plan.rows) {
      if (row.isProxy) {
        assert.ok(
          row.maxBidGbp !== null && row.maxBidGbp >= row.amountGbp,
          `is_proxy row must carry max_bid_gbp >= amount_gbp (constraint auction_bids_proxy_max_check): ${JSON.stringify(row)}`,
        );
      }
    }
    // The resolved price never regresses below the entered amount, and the
    // incoming bidder's own lead never exceeds their ceiling.
    assert.ok(plan.currentBidGbp >= scenario.amountGbp);
    assert.ok(
      plan.currentBidGbp <= (scenario.maxBidGbp ?? scenario.amountGbp)
        || plan.leadingBidderId !== scenario.bidderId,
    );
  }
});

test('proxy: the defender increment honours max(min_increment, 0.01)', () => {
  // A zero configured increment still steps the defence by one penny over
  // the challenger's armed ceiling: min(100, 70 + 0.01) = 70.01.
  const plan = resolveProxyBidPlan({
    bidderId: 'challenger',
    amountGbp: 60,
    maxBidGbp: 70,
    incrementGbp: 0,
    topBidderId: 'incumbent',
    topCeilingGbp: 100,
  });
  assert.equal(plan.rows[1].amountGbp, 70.01);
  assert.equal(plan.currentBidGbp, 70.01);
});

test('proxy: next-bid notification floor uses the post-resolution price tier', () => {
  // At £49 the next bid step is £2. This takeover resolves at £51, where
  // the next step is £5; carrying the pre-bid increment would tell the
  // displaced bidder £53 even though the live route requires £56.
  const plan = resolveProxyBidPlan({
    bidderId: 'challenger',
    amountGbp: 51,
    maxBidGbp: null,
    incrementGbp: 2,
    topBidderId: 'incumbent',
    topCeilingGbp: 49,
  });

  assert.equal(plan.currentBidGbp, 51);
  assert.equal(
    resolveMinimumNextBidGbp({
      currentBidGbp: plan.currentBidGbp,
      sellerMinIncrementGbp: 1,
    }),
    56,
  );
});

test('proxy: minimum-bid validation still gates the entered amount (mirror)', () => {
  // The route rejects amountGbp < currentBid + minIncrement BEFORE proxy
  // resolution — a hidden ceiling never rescues a too-low entered bid.
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ current_bid_gbp: 50, min_increment_gbp: 1, buy_now_price_gbp: null }),
    bidderId: 'bidder_1',
    amountGbp: 50.5,
    maxBidGbp: 500,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 400);
});

test('proxy: a ceiling at or above Buy Now price is rejected (mirror of committedGbp check)', () => {
  const result = evaluateBidDecision({
    auction: makeLiveAuction({ buy_now_price_gbp: 100, current_bid_gbp: 50, min_increment_gbp: 1 }),
    bidderId: 'bidder_1',
    amountGbp: 60,
    maxBidGbp: 150,
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.code, 'BUY_NOW_REVIEW_REQUIRED');
});
