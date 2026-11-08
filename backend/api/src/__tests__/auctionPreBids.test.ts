import assert from 'node:assert/strict';
import test from 'node:test';

// W27-A — scheduled-auction pre-bids. These cover the real lib
// (lib/auctionPreBids.ts): the pure fold planner, the place/cancel
// guard chains the routes delegate to, and the transactional fold
// executor driven over a stubbed Queryable.

import {
  planPreBidFold,
  preBidOpeningFloorGbp,
  evaluatePreBidPlacement,
  evaluatePreBidCancellation,
  foldDueAuctionPreBids,
  type PreBidRecord,
} from '../lib/auctionPreBids.js';

// ── Canonical lifecycle resolver (mirrors resolveCanonicalLifecycle from index.ts) ──
// Kept local to avoid importing index.ts which pulls in config.ts (requires env vars)

function resolveCanonicalLifecycle(input: {
  cancelledAt: string | null;
  settledAt: string | null;
  winnerBidderId: string | null;
  startsAt: string | Date;
  endsAt: string | Date;
  now?: Date;
}): { lifecycle: 'cancelled' | 'settled' | 'ended' | 'live' | 'upcoming' } {
  const now = (input.now ?? new Date()).getTime();
  const startsAt = new Date(input.startsAt).getTime();
  const endsAt = new Date(input.endsAt).getTime();

  if (input.cancelledAt) return { lifecycle: 'cancelled' };
  if (input.settledAt) return { lifecycle: 'settled' };
  if (input.winnerBidderId) return { lifecycle: 'ended' };
  if (endsAt <= now) return { lifecycle: 'ended' };
  if (startsAt > now) return { lifecycle: 'upcoming' };
  return { lifecycle: 'live' };
}

function preBid(partial: Partial<PreBidRecord> & { id: number; bidderId: string; amountGbp: number }): PreBidRecord {
  return {
    maxBidGbp: null,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, partial.id)).toISOString(),
    ...partial,
  };
}

// ── Opening floor ────────────────────────────────────────────────────

test('preBidOpeningFloorGbp: opening price plus the resolved increment', () => {
  assert.equal(preBidOpeningFloorGbp(10, 1), 12);
  assert.equal(preBidOpeningFloorGbp(10, 0), 12);
  assert.equal(preBidOpeningFloorGbp(0, 0.01), 2);
  assert.equal(preBidOpeningFloorGbp(49, 1), 51);
  assert.equal(preBidOpeningFloorGbp(50, 1), 55);
  assert.equal(preBidOpeningFloorGbp(10, 25), 35);
});

// ── Fold planner ─────────────────────────────────────────────────────

test('planPreBidFold: a lone pre-bid leads at its committed amount', () => {
  const plan = planPreBidFold(
    [preBid({ id: 1, bidderId: 'alice', amountGbp: 50 })],
    1,
  );
  assert.equal(plan.rows.length, 1);
  assert.equal(plan.rows[0].bidderId, 'alice');
  assert.equal(plan.rows[0].amountGbp, 50);
  assert.equal(plan.rows[0].isPreBidRow, true);
  assert.equal(plan.currentBidGbp, 50);
  assert.equal(plan.leadingBidderId, 'alice');
});

test('planPreBidFold: a lower later commitment cannot reduce the standing price', () => {
  // A committed 100; B committed 50 later. Folding in time order: A
  // leads and pays one increment over B's ceiling — second price.
  const plan = planPreBidFold(
    [
      preBid({ id: 1, bidderId: 'alice', amountGbp: 100 }),
      preBid({ id: 2, bidderId: 'bob', amountGbp: 50 }),
    ],
    1,
  );
  assert.equal(plan.leadingBidderId, 'alice');
  assert.equal(plan.currentBidGbp, 100);
  // B's honest losing row lands in the ledger, then A's auto defence.
  assert.deepEqual(
    plan.rows.map((r) => [r.bidderId, r.amountGbp, r.isAuto, r.preBidId]),
    [
      ['alice', 100, false, 1],
      ['bob', 50, false, 2],
      ['alice', 55, true, 2],
    ],
  );
});

test('planPreBidFold: equal commitments — the EARLIER pre-bid wins the tie', () => {
  const plan = planPreBidFold(
    [
      preBid({ id: 1, bidderId: 'alice', amountGbp: 100 }),
      preBid({ id: 2, bidderId: 'bob', amountGbp: 100 }),
    ],
    1,
  );
  assert.equal(plan.leadingBidderId, 'alice');
  assert.equal(plan.currentBidGbp, 100);
});

test('planPreBidFold: a higher FLAT commitment takes over at its posted amount', () => {
  // Live-engine contract: amount is the posted bid, not a hidden max — a
  // flat £150 vs a £100 incumbent lands at £150 (same as a live £150
  // bid). Second-price protection comes from arming a ceiling, below.
  const plan = planPreBidFold(
    [
      preBid({ id: 1, bidderId: 'alice', amountGbp: 100 }),
      preBid({ id: 2, bidderId: 'bob', amountGbp: 150 }),
    ],
    1,
  );
  assert.equal(plan.leadingBidderId, 'bob');
  assert.equal(plan.currentBidGbp, 150);
});

test('planPreBidFold: each challenge resolves the tier from the current standing price', () => {
  const plan = planPreBidFold(
    [
      preBid({ id: 1, bidderId: 'alice', amountGbp: 49 }),
      preBid({ id: 2, bidderId: 'bob', amountGbp: 50, maxBidGbp: 200 }),
      preBid({ id: 3, bidderId: 'carol', amountGbp: 52, maxBidGbp: 500 }),
      preBid({ id: 4, bidderId: 'dave', amountGbp: 206, maxBidGbp: 1_000 }),
      preBid({ id: 5, bidderId: 'erin', amountGbp: 511, maxBidGbp: 3_000 }),
    ],
    0.01,
  );

  // The fold moves across the £50, £200, and £500 tiers. The winning
  // advances are 51 (+2), 205 (+5), 510 (+10), then 1,025 (+25).
  assert.deepEqual(
    plan.rows.filter((row) => row.isAuto).map((row) => row.amountGbp),
    [51, 57, 205, 216, 510, 536, 1_025],
  );
  assert.equal(plan.currentBidGbp, 1_025);
  assert.equal(plan.leadingBidderId, 'erin');

  // The plan's final leader and price must match the ledger query's ordering.
  const topLedgerRow = plan.rows.reduce((top, row) =>
    row.amountGbp >= top.amountGbp ? row : top,
  );
  assert.equal(plan.leadingBidderId, topLedgerRow.bidderId);
  assert.equal(plan.currentBidGbp, topLedgerRow.amountGbp);
});

test('planPreBidFold: an armed ceiling takes over at one increment over the beaten ceiling', () => {
  // Bob commits £51 with a £150 max — his proxy pays only what it takes
  // to beat Alice's £100 ceiling: £101. This is the absentee-bid path
  // buyers actually want (pay the minimum winning price, never the max).
  const plan = planPreBidFold(
    [
      preBid({ id: 1, bidderId: 'alice', amountGbp: 100 }),
      preBid({ id: 2, bidderId: 'bob', amountGbp: 51, maxBidGbp: 150 }),
    ],
    1,
  );
  assert.equal(plan.leadingBidderId, 'bob');
  assert.equal(plan.currentBidGbp, 105); // min(150, 100 + 5)
  assert.deepEqual(
    plan.rows.map((r) => [r.bidderId, r.amountGbp, r.isAuto]),
    [
      ['alice', 100, false],
      ['bob', 51, false],
      ['alice', 56, true], // Alice's ceiling defends past Bob's posted amount
      ['bob', 105, true], // Bob's proxy advances to the winning increment
    ],
  );
});

test('planPreBidFold: armed ceilings fight — defence then advance', () => {
  // A committed 60 with a 200 ceiling; B committed 80 flat.
  const plan = planPreBidFold(
    [
      preBid({ id: 1, bidderId: 'alice', amountGbp: 60, maxBidGbp: 200 }),
      preBid({ id: 2, bidderId: 'bob', amountGbp: 80 }),
    ],
    1,
  );
  assert.equal(plan.leadingBidderId, 'alice');
  assert.equal(plan.currentBidGbp, 85); // min(200, 80 + 5)
  assert.deepEqual(
    plan.rows.map((r) => [r.bidderId, r.amountGbp, r.isAuto]),
    [
      ['alice', 60, false],
      ['bob', 80, false],
      ['alice', 85, true],
    ],
  );
});

test('planPreBidFold: three-way stack preserves the highest standing price', () => {
  const plan = planPreBidFold(
    [
      preBid({ id: 1, bidderId: 'alice', amountGbp: 100 }),
      preBid({ id: 2, bidderId: 'bob', amountGbp: 50 }),
      preBid({ id: 3, bidderId: 'carol', amountGbp: 80 }),
    ],
    1,
  );
  assert.equal(plan.leadingBidderId, 'alice');
  assert.equal(plan.currentBidGbp, 100);
});

test('planPreBidFold: bidder row keeps the commitment instant; auto rows take NOW', () => {
  const created = new Date(Date.UTC(2026, 0, 10)).toISOString();
  const plan = planPreBidFold(
    [
      preBid({ id: 1, bidderId: 'alice', amountGbp: 100, createdAt: created }),
      preBid({ id: 2, bidderId: 'bob', amountGbp: 50 }),
    ],
    1,
  );
  assert.equal(plan.rows[0].createdAt, created);
  assert.equal(plan.rows[1].createdAt, new Date(Date.UTC(2026, 0, 1, 0, 0, 2)).toISOString());
  // Auto defence row — no stamped commitment instant (NOW at insert).
  assert.equal(plan.rows[2].createdAt, '');
});

// ── Placement guard chain ────────────────────────────────────────────

const UPCOMING = {
  lifecycle: 'upcoming',
  sellerId: 'seller-1',
  bidderId: 'bidder-1',
  amountGbp: 50,
  maxBidGbp: null,
  startingBidGbp: 10,
  minIncrementGbp: 1,
  buyNowPriceGbp: null,
};

test('evaluatePreBidPlacement: seller is rejected', () => {
  const d = evaluatePreBidPlacement({ ...UPCOMING, bidderId: 'seller-1' });
  assert.equal(d.ok, false);
  if (!d.ok) assert.equal(d.code, 'SELLER_RESTRICTED');
});

test('evaluatePreBidPlacement: only scheduled lots accept pre-bids', () => {
  for (const lifecycle of ['live', 'ended', 'cancelled', 'settled']) {
    const d = evaluatePreBidPlacement({ ...UPCOMING, lifecycle });
    assert.equal(d.ok, false, lifecycle);
    if (!d.ok) assert.equal(d.status, 409, lifecycle);
  }
});

test('evaluatePreBidPlacement: rejects non-finite money before floor comparisons', () => {
  for (const amountGbp of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const decision = evaluatePreBidPlacement({ ...UPCOMING, amountGbp });
    assert.equal(decision.ok, false);
    if (!decision.ok) {
      assert.equal(decision.status, 400);
      assert.equal(decision.code, 'PREBID_INVALID_AMOUNT');
    }
  }
});

test('evaluatePreBidPlacement: rejects a non-finite proxy ceiling', () => {
  const decision = evaluatePreBidPlacement({ ...UPCOMING, maxBidGbp: Number.NaN });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.status, 400);
    assert.equal(decision.code, 'PREBID_INVALID_AMOUNT');
  }
});

test('evaluatePreBidPlacement: commitment must clear the opening floor', () => {
  const d = evaluatePreBidPlacement({ ...UPCOMING, amountGbp: 10.5 });
  assert.equal(d.ok, false);
  if (!d.ok) {
    assert.equal(d.code, 'PREBID_BELOW_MINIMUM');
    assert.equal(d.minimumPreBidGbp, 12);
    assert.match(d.error, /minimum increment 2\.00 GBP/);
  }
  const at = evaluatePreBidPlacement({ ...UPCOMING, amountGbp: 12 });
  assert.equal(at.ok, true);
});

test('evaluatePreBidPlacement: ceiling at/above buy-now defers to the buy-now path', () => {
  const d = evaluatePreBidPlacement({ ...UPCOMING, amountGbp: 50, maxBidGbp: 200, buyNowPriceGbp: 150 });
  assert.equal(d.ok, false);
  if (!d.ok) assert.equal(d.code, 'BUY_NOW_REVIEW_REQUIRED');
  const under = evaluatePreBidPlacement({ ...UPCOMING, amountGbp: 50, maxBidGbp: 140, buyNowPriceGbp: 150 });
  assert.equal(under.ok, true);
});

// ── Cancellation guard chain ─────────────────────────────────────────

test('evaluatePreBidCancellation: pending pre-bid cancels while scheduled', () => {
  const d = evaluatePreBidCancellation({ lifecycle: 'upcoming', hasPreBid: true, hasFoldedPreBid: false });
  assert.equal(d.ok, true);
});

test('evaluatePreBidCancellation: a live lot hands withdrawal to the retraction route', () => {
  const d = evaluatePreBidCancellation({ lifecycle: 'live', hasPreBid: true, hasFoldedPreBid: false });
  assert.equal(d.ok, false);
  if (!d.ok) assert.equal(d.code, 'AUCTION_NOT_SCHEDULED');
});

test('evaluatePreBidCancellation: a folded pre-bid points at bid retraction', () => {
  const d = evaluatePreBidCancellation({ lifecycle: 'live', hasPreBid: false, hasFoldedPreBid: true });
  assert.equal(d.ok, false);
  if (!d.ok) assert.equal(d.code, 'PREBID_FOLDED');
});

test('evaluatePreBidCancellation: nothing to cancel', () => {
  const d = evaluatePreBidCancellation({ lifecycle: 'upcoming', hasPreBid: false, hasFoldedPreBid: false });
  assert.equal(d.ok, false);
  if (!d.ok) assert.equal(d.code, 'PREBID_NOT_FOUND');
});

// ── Fold executor (stubbed Queryable) ────────────────────────────────

type Row = Record<string, unknown>;

/** Minimal pg-client stub for foldDueAuctionPreBids: serves the pending
 *  SELECT, records every inserted ledger row, and answers the two
 *  UPDATEs. Asserts run over `inserted` afterwards. */
function stubFoldClient(pending: PreBidRecord[]) {
  const inserted: Row[] = [];
  const marked: { ids: number[]; bidIds: (number | null)[] } = { ids: [], bidIds: [] };
  let seq = 0;
  const client = {
    async query<T = any>(text: string, values?: unknown[]): Promise<{ rows: T[]; rowCount: number }> {
      if (text.includes('FROM auction_prebids') && text.includes('FOR UPDATE')) {
        return {
          rows: pending.map((p) => ({
            id: p.id,
            bidder_id: p.bidderId,
            amount_gbp: p.amountGbp,
            max_bid_gbp: p.maxBidGbp,
            created_at: p.createdAt,
          })) as T[],
          rowCount: pending.length,
        };
      }
      if (text.includes('INSERT INTO auction_bids')) {
        const id = ++seq;
        const v = values as unknown[];
        inserted.push({
          id,
          auction_id: v[0],
          bidder_id: v[1],
          amount_gbp: v[2],
          max_bid_gbp: v[3],
          is_proxy: v[4],
          is_auto: v[5],
          created_at: v[6],
        });
        return { rows: [{ id }] as T[], rowCount: 1 };
      }
      if (text.includes('UPDATE auction_prebids')) {
        marked.ids = values![0] as number[];
        marked.bidIds = values![1] as (number | null)[];
        return { rows: [] as T[], rowCount: pending.length };
      }
      if (text.includes('UPDATE auctions')) {
        return { rows: [{ bid_count: (values![2] as number) }] as T[], rowCount: 1 };
      }
      throw new Error(`unexpected query: ${text.slice(0, 60)}`);
    },
  };
  return { client, inserted, marked };
}

test('foldDueAuctionPreBids: nothing pending folds nothing', async () => {
  const { client, inserted } = stubFoldClient([]);
  const out = await foldDueAuctionPreBids(client, { auctionId: 'a1', sellerMinIncrementGbp: 1 });
  assert.equal(out.foldedPreBids, 0);
  assert.equal(inserted.length, 0);
});

test('foldDueAuctionPreBids: folds in commitment order and marks folded_bid_id', async () => {
  const preBids = [
    preBid({ id: 7, bidderId: 'alice', amountGbp: 100 }),
    preBid({ id: 9, bidderId: 'bob', amountGbp: 50 }),
  ];
  const { client, inserted, marked } = stubFoldClient(preBids);
  const out = await foldDueAuctionPreBids(client, { auctionId: 'a1', sellerMinIncrementGbp: 1 });

  // Ledger: alice's bid, bob's bid, alice's auto defence at 55. The lower
  // defense row does not pull the already-standing price down from 100.
  assert.equal(inserted.length, 3);
  assert.deepEqual(
    inserted.map((r) => [r.bidder_id, r.amount_gbp, r.is_auto]),
    [['alice', 100, false], ['bob', 50, false], ['alice', 55, true]],
  );
  // The bidder's own row keeps the pre-bid's created_at; auto rows go NOW().
  assert.equal(inserted[0].created_at, preBids[0].createdAt);
  assert.equal(inserted[1].created_at, preBids[1].createdAt);
  assert.equal(inserted[2].created_at, null);
  // folded_bid_id anchors each pre-bid to its own first ledger row.
  assert.deepEqual(marked.ids, [7, 9]);
  assert.deepEqual(marked.bidIds, [inserted[0].id, inserted[1].id]);
  assert.equal(out.foldedPreBids, 2);
  assert.equal(out.rowsWritten, 3);
  assert.equal(out.currentBidGbp, 100);
  assert.equal(out.leadingBidderId, 'alice');
});
