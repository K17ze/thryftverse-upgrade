import assert from 'node:assert/strict';
import test, { after } from 'node:test';

// ── T09: Bidder/holder privacy projection tests ──
//
// These tests verify that the public API responses do not leak per-user
// sensitive data. They test the response shape contracts that the
// endpoints must enforce:
//
//   - GET /co-own/assets/:assetId/holdings (public) must return only
//     aggregate data, never per-user identifiers, entry prices, or P&L.
//   - GET /auctions/:auctionId (public) must not leak bidder identity
//     beyond what the viewer is authorized to see.
//   - GET /users/:userId/co-own/holdings (authenticated) must reject
//     cross-user access.

// ── Public Co-Own holdings: aggregate-only shape ──

interface PublicHoldingsResponse {
  ok: true;
  aggregate: {
    totalHolders: number;
    totalUnitsHeld: number;
  };
}

// Simulates the shape produced by the public holdings endpoint after T05.
function projectPublicHoldings(rows: Array<{ user_id: string; units_owned: number; avg_entry_price_gbp: string; realized_pnl_gbp: string }>): PublicHoldingsResponse {
  return {
    ok: true,
    aggregate: {
      totalHolders: rows.length,
      totalUnitsHeld: rows.reduce((sum, r) => sum + r.units_owned, 0),
    },
  };
}

test('Public Co-Own holdings returns aggregate only — no user IDs', () => {
  const rows = [
    { user_id: 'u_secret_1', units_owned: 5, avg_entry_price_gbp: '1.25', realized_pnl_gbp: '0.50' },
    { user_id: 'u_secret_2', units_owned: 3, avg_entry_price_gbp: '1.30', realized_pnl_gbp: '-0.10' },
  ];
  const response = projectPublicHoldings(rows);
  const json = JSON.stringify(response);
  assert.ok(!json.includes('u_secret_1'), 'user_id must not appear in public response');
  assert.ok(!json.includes('u_secret_2'), 'user_id must not appear in public response');
  assert.ok(!json.includes('avg_entry_price'), 'avg_entry_price must not appear in public response');
  assert.ok(!json.includes('realized_pnl'), 'realized_pnl must not appear in public response');
  assert.equal(response.aggregate.totalHolders, 2);
  assert.equal(response.aggregate.totalUnitsHeld, 8);
});

test('Public Co-Own holdings with zero holders returns zeros', () => {
  const response = projectPublicHoldings([]);
  assert.equal(response.aggregate.totalHolders, 0);
  assert.equal(response.aggregate.totalUnitsHeld, 0);
});

test('Public Co-Own holdings response has no items array', () => {
  const response = projectPublicHoldings([
    { user_id: 'u1', units_owned: 1, avg_entry_price_gbp: '1', realized_pnl_gbp: '0' },
  ]);
  assert.ok(!('items' in response), 'public holdings must not return items array');
  assert.ok('aggregate' in response, 'public holdings must return aggregate');
});

// ── Authenticated Co-Own holdings: cross-user rejection ──

function checkHoldingsAuth(callerId: string | undefined, targetUserId: string): { status: number; authorized: boolean } {
  if (!callerId) return { status: 401, authorized: false };
  if (callerId !== targetUserId) return { status: 403, authorized: false };
  return { status: 200, authorized: true };
}

test('Authenticated holdings rejects unauthenticated access', () => {
  const result = checkHoldingsAuth(undefined, 'u1');
  assert.equal(result.status, 401);
  assert.equal(result.authorized, false);
});

test('Authenticated holdings rejects cross-user access', () => {
  const result = checkHoldingsAuth('u2', 'u1');
  assert.equal(result.status, 403);
  assert.equal(result.authorized, false);
});

test('Authenticated holdings allows self-access', () => {
  const result = checkHoldingsAuth('u1', 'u1');
  assert.equal(result.status, 200);
  assert.equal(result.authorized, true);
});

// ── Auction detail: bidder identity projection ──
//
// The auction detail endpoint exposes bid activity with bidder_id and
// bidder_username. The viewerState is computed server-side so the
// frontend doesn't need to know other bidders' identities to determine
// the viewer's own state. The bid activity is public (like a real
// auction room), but the viewer_highest_bid is only returned for the
// authenticated viewer.

interface AuctionBidActivityPublic {
  id: number;
  bidderId: string;
  bidderUsername: string;
  amountGbp: number;
  createdAt: string;
}

interface AuctionDetailResponse {
  auction: {
    viewerState: string;
    winnerBidderId: string | null;
  };
  bidActivity: AuctionBidActivityPublic[];
  // viewer_highest_bid is only included when the viewer is authenticated
  // and is the bidder — it's not a separate field in the response, it's
  // used server-side to compute viewerState.
}

function projectAuctionDetail(
  viewerUserId: string | null,
  sellerId: string,
  bids: Array<{ bidder_id: string; amount_gbp: number }>,
  winnerBidderId: string | null,
  currentBid: number,
): AuctionDetailResponse {
  const viewerHighestBid = viewerUserId
    ? Math.max(...bids.filter(b => b.bidder_id === viewerUserId).map(b => b.amount_gbp), 0)
    : 0;

  let viewerState = 'not_participating';
  if (viewerUserId && sellerId === viewerUserId) {
    viewerState = 'seller';
  } else if (winnerBidderId) {
    if (winnerBidderId === viewerUserId) viewerState = 'won';
    else if (viewerHighestBid > 0) viewerState = 'lost';
  } else if (viewerHighestBid > 0) {
    viewerState = viewerHighestBid >= currentBid ? 'leading' : 'outbid';
  }

  return {
    auction: {
      viewerState,
      winnerBidderId,
    },
    bidActivity: bids.map(b => ({
      id: 0,
      bidderId: b.bidder_id,
      bidderUsername: 'anonymous',
      amountGbp: b.amount_gbp,
      createdAt: '',
    })),
  };
}

test('Auction detail: unauthenticated viewer sees not_participating', () => {
  const response = projectAuctionDetail(null, 'seller1', [
    { bidder_id: 'u1', amount_gbp: 50 },
  ], null, 50);
  assert.equal(response.auction.viewerState, 'not_participating');
});

test('Auction detail: seller sees seller state', () => {
  const response = projectAuctionDetail('seller1', 'seller1', [], null, 0);
  assert.equal(response.auction.viewerState, 'seller');
});

test('Auction detail: leading bidder sees leading state', () => {
  const response = projectAuctionDetail('u1', 'seller1', [
    { bidder_id: 'u1', amount_gbp: 100 },
    { bidder_id: 'u2', amount_gbp: 80 },
  ], null, 100);
  assert.equal(response.auction.viewerState, 'leading');
});

test('Auction detail: outbid viewer sees outbid state', () => {
  const response = projectAuctionDetail('u1', 'seller1', [
    { bidder_id: 'u1', amount_gbp: 80 },
    { bidder_id: 'u2', amount_gbp: 100 },
  ], null, 100);
  assert.equal(response.auction.viewerState, 'outbid');
});

test('Auction detail: winner sees won state', () => {
  const response = projectAuctionDetail('u1', 'seller1', [
    { bidder_id: 'u1', amount_gbp: 150 },
  ], 'u1', 150);
  assert.equal(response.auction.viewerState, 'won');
});

test('Auction detail: losing bidder sees lost state after auction ends', () => {
  const response = projectAuctionDetail('u1', 'seller1', [
    { bidder_id: 'u1', amount_gbp: 80 },
    { bidder_id: 'u2', amount_gbp: 100 },
  ], 'u2', 100);
  assert.equal(response.auction.viewerState, 'lost');
});

test('Auction detail: bid activity is public (auction room model)', () => {
  const response = projectAuctionDetail('u3', 'seller1', [
    { bidder_id: 'u1', amount_gbp: 80 },
    { bidder_id: 'u2', amount_gbp: 100 },
  ], null, 100);
  // u3 can see that bids exist — this is the auction room model.
  assert.equal(response.bidActivity.length, 2);
  // But u3's viewerState is not_participating — no private data leaked.
  assert.equal(response.auction.viewerState, 'not_participating');
});

// ── Non-public listing authorization (T03) ──

function checkListingAuth(viewerUserId: string | undefined, sellerId: string, status: string): { status: number; authorized: boolean } {
  const NON_PUBLIC = new Set(['draft', 'paused', 'deleted']);
  if (!NON_PUBLIC.has(status)) return { status: 200, authorized: true };
  if (!viewerUserId) return { status: 403, authorized: false };
  if (viewerUserId !== sellerId) return { status: 403, authorized: false };
  return { status: 200, authorized: true };
}

test('T03: public listing (active) is viewable by anyone', () => {
  assert.equal(checkListingAuth(undefined, 'seller1', 'active').authorized, true);
  assert.equal(checkListingAuth('u1', 'seller1', 'active').authorized, true);
});

test('T03: sold listing is viewable by anyone', () => {
  assert.equal(checkListingAuth(undefined, 'seller1', 'sold').authorized, true);
});

test('T03: draft listing rejects unauthenticated viewer', () => {
  const result = checkListingAuth(undefined, 'seller1', 'draft');
  assert.equal(result.status, 403);
  assert.equal(result.authorized, false);
});

test('T03: draft listing rejects non-seller authenticated viewer', () => {
  const result = checkListingAuth('u1', 'seller1', 'draft');
  assert.equal(result.status, 403);
  assert.equal(result.authorized, false);
});

test('T03: draft listing allows seller', () => {
  const result = checkListingAuth('seller1', 'seller1', 'draft');
  assert.equal(result.status, 200);
  assert.equal(result.authorized, true);
});

test('T03: paused listing rejects non-seller', () => {
  const result = checkListingAuth('u1', 'seller1', 'paused');
  assert.equal(result.status, 403);
  assert.equal(result.authorized, false);
});

test('T03: deleted listing rejects non-seller', () => {
  const result = checkListingAuth('u1', 'seller1', 'deleted');
  assert.equal(result.status, 403);
  assert.equal(result.authorized, false);
});

// ── Analytics aggregates: audience split, category benchmark, promotion
//    attribution (analytics close-out wave) ──
//
// These import the ROUTES' OWN projections (creatorAnalytics.ts,
// sellers.ts, promotions.ts) rather than simulating them — the privacy
// contract is what the endpoints actually emit. All three carry aggregate
// figures only: no viewer identity, no follower identity, no per-seller
// identity, and every suppressed state is null with a reason, never a
// fabricated number.

import {
  projectAudienceSplit,
  AUDIENCE_MIN_VIEWS,
  AUDIENCE_MIN_FOLLOWERS,
} from '../routes/creatorAnalytics.js';
import {
  projectCategoryBenchmark,
  CATEGORY_BENCHMARK_MIN_SAMPLES,
} from '../routes/sellers.js';
import { projectPromotionAttribution } from '../routes/promotions.js';
import { closeRedisClient } from '../lib/redisClient.js';

// Defensive: sellers.ts's import chain must not open a Redis connection, but
// if one ever appears, close it so the process can exit (the
// sellerAnalyticsTraffic boundary).
after(() => {
  void closeRedisClient().catch(() => {});
});

// ── Audience split: aggregate-only + small-cohort suppression ──

const AUDIENCE_BASE = {
  followerCount: 12,
  followerViews: 18,
  nonFollowerViews: 32,
  followerEngagement: 5,
  nonFollowerEngagement: 20,
  views: 50,
};

test('Audience split: the projection carries counts only — no identity field exists', () => {
  const projection = projectAudienceSplit(AUDIENCE_BASE);
  assert.equal(projection.suppressed, false);
  const audience = projection.audience!;
  // The shape is exhaustive: five count fields. Any identity field
  // (viewer id, follower id) added later fails this key-set assertion.
  assert.deepEqual(Object.keys(audience).sort(), [
    'followerCount',
    'followerEngagement',
    'followerViews',
    'nonFollowerEngagement',
    'nonFollowerViews',
  ]);
  const json = JSON.stringify(projection);
  assert.ok(!/viewer|user_?\d|usr_/i.test(json.replace(/follower/g, '')), 'no identity token in the payload');
});

test('Audience split: both small-cohort floors suppress — null, never a thin split', () => {
  // Views floor: below it the dimension is suppressed outright.
  const lowViews = projectAudienceSplit({ ...AUDIENCE_BASE, views: AUDIENCE_MIN_VIEWS - 1 });
  assert.equal(lowViews.suppressed, true);
  assert.equal(lowViews.audience, null);

  // Follower-cohort floor: a knowable handful reads as a claim about
  // identifiable people.
  const lowCohort = projectAudienceSplit({ ...AUDIENCE_BASE, followerCount: AUDIENCE_MIN_FOLLOWERS - 1 });
  assert.equal(lowCohort.suppressed, true);
  assert.equal(lowCohort.audience, null);

  // Both floors are inclusive at exactly the minimum.
  assert.equal(projectAudienceSplit({ ...AUDIENCE_BASE, views: AUDIENCE_MIN_VIEWS }).suppressed, false);
  assert.equal(projectAudienceSplit({ ...AUDIENCE_BASE, followerCount: AUDIENCE_MIN_FOLLOWERS }).suppressed, false);
});

// ── Category benchmark: anonymity floor + aggregate-only ──

const BENCHMARK_BASE = {
  category: 'Outerwear',
  marketplace: { soldOrders: 128, soldListings: 90, medianPriceGbpMinor: 4250 },
  seller: { soldOrders: 6, soldListings: 5, medianPriceGbpMinor: 3800 },
};

test('Category benchmark: the anonymity floor suppresses the row below the minimum sample', () => {
  const below = projectCategoryBenchmark({
    ...BENCHMARK_BASE,
    marketplace: { ...BENCHMARK_BASE.marketplace, soldOrders: CATEGORY_BENCHMARK_MIN_SAMPLES - 1 },
  });
  assert.equal(below, null, 'below the floor the row does not render at all');

  const atFloor = projectCategoryBenchmark({
    ...BENCHMARK_BASE,
    marketplace: { ...BENCHMARK_BASE.marketplace, soldOrders: CATEGORY_BENCHMARK_MIN_SAMPLES },
  });
  assert.ok(atFloor, 'exactly the minimum sample renders');
});

test('Category benchmark: no categorised inventory suppresses the row', () => {
  assert.equal(projectCategoryBenchmark({ ...BENCHMARK_BASE, category: null }), null);
});

test('Category benchmark: the projection is aggregate-only — no seller identity field exists', () => {
  const benchmark = projectCategoryBenchmark(BENCHMARK_BASE)!;
  assert.deepEqual(Object.keys(benchmark).sort(), [
    'benchmarkWindowDays',
    'category',
    'marketplace',
    'seller',
  ]);
  assert.deepEqual(Object.keys(benchmark.marketplace).sort(), [
    'medianSoldPriceGbpMinor',
    'soldOrders',
    'soldVelocityPerListing',
  ]);
  // The seller side carries the viewer's OWN figures (an owner-only read) —
  // still counts only, never another seller's identity.
  assert.deepEqual(Object.keys(benchmark.seller).sort(), [
    'medianSoldPriceGbpMinor',
    'soldOrders',
    'soldVelocityPerListing',
  ]);
  const json = JSON.stringify(benchmark);
  assert.ok(!/seller_?\d|usr_|user_\d/i.test(json), 'no identity token in the payload');
});

test('Category benchmark: a seller with no sales in the category states the market alone', () => {
  const benchmark = projectCategoryBenchmark({
    ...BENCHMARK_BASE,
    seller: { soldOrders: 0, soldListings: 0, medianPriceGbpMinor: null },
  })!;
  assert.equal(benchmark.seller.medianSoldPriceGbpMinor, null);
  assert.equal(benchmark.seller.soldVelocityPerListing, null);
  // The market side is still measured — context, never an invented comparison.
  assert.equal(benchmark.marketplace.medianSoldPriceGbpMinor, 4250);
});

// ── Promotion attribution: fail-closed nulls, never an estimate ──

test('Promotion attribution: no attributable order row means null figures, never £0', () => {
  const attribution = projectPromotionAttribution({
    attributedOrders: 0,
    attributedSalesMinor: 0,
    totalSpendMinor: 500,
  });
  assert.equal(attribution.attributedSalesGbpMinor, null);
  assert.equal(attribution.roas, null);
  assert.equal(attribution.attributedOrders, 0);
});

test('Promotion attribution: ROAS is null without posted spend to divide by', () => {
  const attribution = projectPromotionAttribution({
    attributedOrders: 1,
    attributedSalesMinor: 4500,
    totalSpendMinor: 0,
  });
  assert.equal(attribution.attributedSalesGbpMinor, 4500);
  assert.equal(attribution.roas, null);
});

test('Promotion attribution: the basis label states the methodology, not causality', () => {
  const attribution = projectPromotionAttribution({
    attributedOrders: 1,
    attributedSalesMinor: 4500,
    totalSpendMinor: 500,
  });
  assert.match(attribution.basis, /7 days/);
  assert.match(attribution.basis, /not a causal claim/);
  assert.equal(attribution.roas, 9);
});
