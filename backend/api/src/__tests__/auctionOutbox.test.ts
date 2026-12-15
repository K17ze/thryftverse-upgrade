/**
 * T2 / R3 regression coverage — auction sweep + second-chance outbox.
 *
 * Invariants under test (each fails on the pre-fix behavior):
 *
 *   R3-a — the multi-pass sweep stages winner/seller notifications and
 *     realtime events as `auction_outbox` rows on the SAME transaction
 *     client. Inject a failure in a later pass → ROLLBACK → no
 *     notification and no realtime event escapes, and no outbox row
 *     commits.
 *
 *   R3-b — after COMMIT the drain delivers each staged row exactly once
 *     (deduplication_key collapses producer replays; a second drain is a
 *     no-op).
 *
 *   R3-c — a delivery failure leaves the row 'pending' for redelivery;
 *     the retry delivers once and completes (consumers tolerate
 *     redelivery via the notification idempotency key).
 *
 *   R3-d — advanceSecondChanceOffer (shared by sweep passes 2/3 and the
 *     POST /second-chance/decline route) stages offer/relist emissions on
 *     the caller's client; a route rollback retracts them.
 *
 * The transport boundaries (workerRuntime.queueUserNotification,
 * realtime.publishRealtimeEvent) are stubbed via module-loader hooks so
 * the test captures exactly what the drain dispatches — the real zod
 * validation, claim/complete/fail SQL, dedup keys and notification copy
 * all run for real.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';

// Stub the delivery boundaries before the dynamic imports so calls land
// on global sinks (workerRuntime also pulls redis/queues — the stub keeps
// this test hermetic).
const loaderSource = [
  'export async function load(url, context, nextLoad) {',
  "  if (url.includes('/lib/workerRuntime')) {",
  '    return {',
  '      format: "module",',
  "      source: 'globalThis.__notifSink = globalThis.__notifSink ?? []; globalThis.__notifFailures = globalThis.__notifFailures ?? 0; export async function queueUserNotification(input) { if (globalThis.__notifFailures > 0) { globalThis.__notifFailures -= 1; throw new Error(\"notification pipeline unavailable\"); } globalThis.__notifSink.push(input); return \"notif_test\"; }',",
  '      shortCircuit: true,',
  '    };',
  '  }',
  "  if (url.includes('/lib/realtime')) {",
  '    return {',
  '      format: "module",',
  "      source: 'globalThis.__rtSink = globalThis.__rtSink ?? []; export async function publishRealtimeEvent(input) { globalThis.__rtSink.push(input); return 1; }',",
  '      shortCircuit: true,',
  '    };',
  '  }',
  '  return nextLoad(url, context);',
  '}',
].join('\n');
const loaderUrl =
  'data:text/javascript;base64,' + Buffer.from(loaderSource).toString('base64');
register(loaderUrl, import.meta.url);

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { sweepExpiredAuctions, advanceSecondChanceOffer } = await import(
  '../workers/handlers/auctionSweepHandler.js'
);
const {
  processAuctionOutboxBatch,
  drainAuctionOutboxAfterCommit,
} = await import('../workers/handlers/auctionOutboxDrainHandler.js');
const { appendAuctionOutboxEvent } = await import('../lib/auctionOutbox.js');
const { db } = await import('../db/pool.js');

type QueuedNotification = {
  userId: string;
  title: string;
  body: string;
  eventType?: string;
  idempotencyKey?: string;
  payload?: Record<string, unknown>;
  route?: Record<string, unknown>;
};

type PublishedEvent = {
  topic: string;
  type: string;
  payload: Record<string, unknown>;
};

function notifSink(): QueuedNotification[] {
  const g = globalThis as { __notifSink?: QueuedNotification[] };
  g.__notifSink = g.__notifSink ?? [];
  return g.__notifSink;
}

function rtSink(): PublishedEvent[] {
  const g = globalThis as { __rtSink?: PublishedEvent[] };
  g.__rtSink = g.__rtSink ?? [];
  return g.__rtSink;
}

function resetSinks() {
  notifSink().length = 0;
  rtSink().length = 0;
  (globalThis as { __notifFailures?: number }).__notifFailures = 0;
}

// ─── Fake transactional pool ─────────────────────────────────────────────
// Models just enough Postgres for the sweep + drain: writes inside a tx
// are staged and only become visible on COMMIT; ROLLBACK discards them.
// That visibility boundary is exactly what the fix is about — if any emit
// bypasses `client` (global pool, redis), it lands on the sinks above and
// the rollback test catches it.

interface OutboxRow {
  id: string;
  aggregate_type: string;
  aggregate_id: string;
  event_type: string;
  event_version: number;
  payload: Record<string, unknown>;
  actor_id: string | null;
  correlation_id: string | null;
  causation_id: string | null;
  idempotency_key: string | null;
  deduplication_key: string;
  status: string;
  attempts: number;
  last_error: string | null;
  locked_at_ms: number | null;
}

interface FakeOpts {
  /** Pass 1 rows: auctions whose ends_at passed. */
  expiring?: Array<{
    id: string;
    listing_id: string;
    seller_id: string;
    title: string;
    reserve_price_gbp: string | null;
  }>;
  /** Pass 1 top-bid lookup per auction id (null = no bids). */
  topBids?: Record<
    string,
    { id: number; bidder_id: string; amount_gbp: string; auction_sequence: number } | null
  >;
  /** Pass 1 distinct-bidder list per auction id (reserve-not-met fan-out). */
  bidders?: Record<string, string[]>;
  /** Pass 2 rows: awaiting_payment auctions past deadline. */
  overdue?: Array<{
    id: string;
    listing_id: string;
    seller_id: string;
    title: string;
    winner_bidder_id: string;
    winner_bid_id: number;
  }>;
  /** Pass 3 rows: unanswered second-chance offers past deadline. */
  expiredOffers?: Array<{
    id: string;
    listing_id: string;
    seller_id: string;
    title: string;
    second_chance_offered_to: string;
  }>;
  /** advanceSecondChanceOffer next-bidder lookup per auction id. */
  nextBidders?: Record<
    string,
    { id: number; bidder_id: string; amount_gbp: string } | null
  >;
  declinedIds?: Record<string, string[]>;
  /** Pass 4 rows: lots whose starts_at passed inside the lookback. */
  goingLive?: Array<{
    id: string;
    listing_id: string;
    seller_id: string;
    title: string;
    starts_at: string;
  }>;
  /** Pass 5 rows: live lots ending inside the reminder window. */
  endingSoon?: Array<{
    id: string;
    listing_id: string;
    seller_id: string;
    title: string;
    ends_at: string;
    tier: 'day' | 'hour';
  }>;
  /** Stakeholder union (watchers ∪ bidders ∪ prebidders − seller)
   *  per auction id for passes 4/5. */
  stakeholders?: Record<string, string[]>;
  /** Failure injection — return true to throw for that statement. */
  failOn?: (sql: string, values: unknown[] | undefined) => boolean;
}

function createFakeDb(opts: FakeOpts = {}) {
  const committed: OutboxRow[] = [];
  const staged: OutboxRow[] = [];
  const committedWrites: Array<{ sql: string; values: unknown[] | undefined }> = [];
  const stagedWrites: Array<{ sql: string; values: unknown[] | undefined }> = [];
  const txLog: string[] = [];
  let inTx = false;

  const allVisible = () => [...committed, ...staged];

  async function query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number }> {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (opts.failOn?.(sql, values)) {
      throw new Error(`injected failure: ${sql.slice(0, 80)}`);
    }

    // The sweep asks the database for its own instant before it writes a payment
    // or second-chance deadline (readDatabaseNow, lib/auctionClock.ts). The
    // double answers that the way Postgres does.
    if (sql.startsWith('SELECT NOW()::timestamptz')) {
      return { rows: [{ now: new Date() }] as unknown as T[], rowCount: 1 };
    }

    if (sql === 'BEGIN') {
      inTx = true;
      staged.length = 0;
      stagedWrites.length = 0;
      txLog.push('BEGIN');
      return { rows: [], rowCount: 0 };
    }
    if (sql === 'COMMIT') {
      inTx = false;
      committed.push(...staged);
      staged.length = 0;
      committedWrites.push(...stagedWrites);
      stagedWrites.length = 0;
      txLog.push('COMMIT');
      return { rows: [], rowCount: 0 };
    }
    if (sql === 'ROLLBACK') {
      inTx = false;
      staged.length = 0;
      stagedWrites.length = 0;
      txLog.push('ROLLBACK');
      return { rows: [], rowCount: 0 };
    }

    // appendAuctionOutboxEvent — INSERT ... ON CONFLICT dedup collapse.
    if (sql.startsWith('INSERT INTO auction_outbox')) {
      const dedupKey = String(values![10]);
      const existing = allVisible().find((r) => r.deduplication_key === dedupKey);
      if (existing) {
        return { rows: [{ id: existing.id }] as T[], rowCount: 1 };
      }
      const row: OutboxRow = {
        id: String(values![0]),
        aggregate_type: String(values![1]),
        aggregate_id: String(values![2]),
        event_type: String(values![3]),
        event_version: Number(values![4]),
        payload: JSON.parse(String(values![5])),
        actor_id: (values![6] as string | null) ?? null,
        correlation_id: (values![7] as string | null) ?? null,
        causation_id: (values![8] as string | null) ?? null,
        idempotency_key: (values![9] as string | null) ?? null,
        deduplication_key: dedupKey,
        status: 'pending',
        attempts: 0,
        last_error: null,
        locked_at_ms: null,
      };
      (inTx ? staged : committed).push(row);
      return { rows: [{ id: row.id }] as T[], rowCount: 1 };
    }

    // claimAuctionOutboxBatch stale-claim reaper (lease honoured).
    if (
      sql.startsWith('UPDATE auction_outbox') &&
      sql.includes('processing lease expired')
    ) {
      const leaseMs = Number(values![0]);
      for (const row of committed) {
        if (
          row.status === 'processing' &&
          row.locked_at_ms !== null &&
          Date.now() - row.locked_at_ms > leaseMs
        ) {
          row.status = row.attempts >= 10 ? 'dead' : 'pending';
          row.locked_at_ms = null;
        }
      }
      return { rows: [], rowCount: 0 };
    }

    // claimAuctionOutboxBatch — CTE claim.
    if (sql.startsWith('WITH claimable AS')) {
      const limit = Number(values![0]);
      const claimable = committed
        .filter((r) => r.status === 'pending')
        .slice(0, limit);
      for (const row of claimable) {
        row.status = 'processing';
        row.attempts += 1;
        row.locked_at_ms = Date.now();
      }
      return {
        rows: claimable.map((r) => ({
          id: r.id,
          aggregate_type: r.aggregate_type,
          aggregate_id: r.aggregate_id,
          event_type: r.event_type,
          event_version: r.event_version,
          payload: r.payload,
          actor_id: r.actor_id,
          correlation_id: r.correlation_id,
          causation_id: r.causation_id,
          idempotency_key: r.idempotency_key,
          deduplication_key: r.deduplication_key,
          attempts: r.attempts,
        })) as T[],
        rowCount: claimable.length,
      };
    }

    // completeAuctionOutboxEvent.
    if (sql.startsWith('UPDATE auction_outbox') && sql.includes("status = 'completed'")) {
      const row = committed.find((r) => r.id === values![0]);
      if (row) {
        row.status = 'completed';
        row.locked_at_ms = null;
      }
      return { rows: [], rowCount: row ? 1 : 0 };
    }

    // failAuctionOutboxEvent (bounded backoff → pending, or dead at 10).
    if (sql.startsWith('UPDATE auction_outbox') && sql.includes('last_error = $2')) {
      const row = committed.find((r) => r.id === values![0]);
      if (row) {
        row.status = row.attempts >= 10 ? 'dead' : 'pending';
        row.last_error = String(values![1]);
        row.locked_at_ms = null;
      }
      return { rows: [], rowCount: row ? 1 : 0 };
    }

    // ── Sweep pass selects ──
    // Pass 4/5 must be matched BEFORE the generic pass-0/pass-1 patterns:
    // their WHERE clauses contain the same `starts_at <= NOW()` /
    // `ends_at <= NOW()` substrings and would otherwise be swallowed.
    if (sql.includes("interval '30 minutes'")) {
      return { rows: (opts.goingLive ?? []) as T[], rowCount: (opts.goingLive ?? []).length };
    }
    if (sql.includes("interval '24 hours'")) {
      return { rows: (opts.endingSoon ?? []) as T[], rowCount: (opts.endingSoon ?? []).length };
    }
    if (sql.includes('FROM auctions a') && sql.includes('a.starts_at <= NOW()')) {
      return { rows: [] as T[], rowCount: 0 }; // pass 0: no due pre-bids
    }
    if (sql.includes('FROM auctions a') && sql.includes('a.ends_at <= NOW()')) {
      return { rows: (opts.expiring ?? []) as T[], rowCount: (opts.expiring ?? []).length };
    }
    if (sql.includes('FROM auctions a') && sql.includes("a.status = 'awaiting_payment'")) {
      return { rows: (opts.overdue ?? []) as T[], rowCount: (opts.overdue ?? []).length };
    }
    if (sql.includes('FROM auctions a') && sql.includes("a.status = 'payment_expired'")) {
      return {
        rows: (opts.expiredOffers ?? []) as T[],
        rowCount: (opts.expiredOffers ?? []).length,
      };
    }

    // advanceSecondChanceOffer state read.
    if (
      sql.startsWith('SELECT second_chance_declined_ids FROM auctions')
    ) {
      const ids = opts.declinedIds?.[String(values![0])] ?? [];
      return { rows: [{ second_chance_declined_ids: ids }] as T[], rowCount: 1 };
    }

    // Stakeholder union for passes 4/5 — watchers ∪ live bidders ∪
    // pending prebidders, minus the seller (values[1]).
    if (sql.includes('auction_watchlist') && sql.includes('UNION')) {
      const ids = opts.stakeholders?.[String(values![0])] ?? [];
      return { rows: ids.map((u) => ({ user_id: u })) as T[], rowCount: ids.length };
    }

    // Bidder fan-out — reserve-not-met notifies ALL bidders; the G-04
    // losing-bidder fan-out adds `bidder_id <> $2` and must exclude the
    // winner the same way the real query does.
    if (sql.includes('SELECT DISTINCT bidder_id FROM auction_bids')) {
      let ids = opts.bidders?.[String(values![0])] ?? [];
      if (sql.includes('bidder_id <>')) {
        const excluded = String(values![1]);
        ids = ids.filter((b) => b !== excluded);
      }
      return { rows: ids.map((b) => ({ bidder_id: b })) as T[], rowCount: ids.length };
    }

    // Top-bid read (pass 1) vs next-eligible-bidder read (advance).
    if (sql.includes('FROM auction_bids') && sql.includes('ORDER BY amount_gbp DESC, id DESC')) {
      const auctionId = String(values![0]);
      if (sql.includes('NOT (bidder_id = ANY')) {
        const excluded = (values![1] as string[]) ?? [];
        const candidate = opts.nextBidders?.[auctionId] ?? null;
        const row = candidate && !excluded.includes(candidate.bidder_id) ? candidate : null;
        return { rows: row ? [row] as T[] : ([] as T[]), rowCount: row ? 1 : 0 };
      }
      const top = opts.topBids?.[auctionId] ?? null;
      return { rows: top ? [top] as T[] : ([] as T[]), rowCount: top ? 1 : 0 };
    }

    // Mutation writes — staged so ROLLBACK provably discards them.
    if (sql.startsWith('UPDATE auctions') || sql.startsWith('UPDATE listings')) {
      stagedWrites.push({ sql, values });
      return { rows: [], rowCount: 1 };
    }

    throw new Error(`Unexpected query in test double: ${sql.slice(0, 140)}`);
  }

  const client = { query, release() {} };
  return {
    query,
    connect: async () => client,
    client,
    committed,
    staged,
    committedWrites,
    txLog,
  };
}

function patchPool(fake: { query: unknown; connect: unknown }) {
  const target = db as unknown as { query: unknown; connect: unknown };
  const original = { query: target.query, connect: target.connect };
  target.query = fake.query;
  target.connect = fake.connect;
  return () => {
    target.query = original.query;
    target.connect = original.connect;
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────

test('R3-a: a failing later sweep pass rolls back staged winner notifications — nothing escapes', async () => {
  resetSinks();
  const fake = createFakeDb({
    expiring: [{
      id: 'auc_1',
      listing_id: 'lst_1',
      seller_id: 'seller_1',
      title: 'Vintage Rolex',
      reserve_price_gbp: null,
    }],
    topBids: {
      auc_1: { id: 101, bidder_id: 'buyer_1', amount_gbp: '50.00', auction_sequence: 7 },
    },
    // Pass 2's overdue-payment scan dies → whole transaction rolls back.
    failOn: (sql) =>
      sql.includes('FROM auctions a') && sql.includes("a.status = 'awaiting_payment'"),
  });
  const restore = patchPool(fake);
  try {
    await assert.rejects(() => sweepExpiredAuctions('manual'), /injected failure/);

    assert.deepEqual(fake.txLog, ['BEGIN', 'ROLLBACK']);
    // No phantom winner: no notification, no realtime event, and not even
    // a committed outbox row survives.
    assert.equal(notifSink().length, 0, 'winner notification escaped the rollback');
    assert.equal(rtSink().length, 0, 'realtime event escaped the rollback');
    assert.equal(fake.committed.length, 0, 'outbox row committed despite rollback');
    assert.equal(
      fake.committedWrites.filter((w) => w.sql.includes("'awaiting_payment'")).length,
      0,
      'winner UPDATE committed despite rollback',
    );
  } finally {
    restore();
  }
});

test('R3-b: committed sweep settles → post-commit drain delivers each row once', async () => {
  resetSinks();
  const fake = createFakeDb({
    expiring: [{
      id: 'auc_2',
      listing_id: 'lst_2',
      seller_id: 'seller_2',
      title: 'Jordan 1s',
      reserve_price_gbp: null,
    }],
    topBids: {
      auc_2: { id: 202, bidder_id: 'buyer_2', amount_gbp: '120.00', auction_sequence: 3 },
    },
  });
  const restore = patchPool(fake);
  try {
    const processed = await sweepExpiredAuctions('manual');
    assert.equal(processed, 1);
    assert.deepEqual(fake.txLog, ['BEGIN', 'COMMIT', 'BEGIN', 'COMMIT']);

    // Post-commit drain ran inside the sweep: all staged rows completed.
    assert.ok(fake.committed.length >= 3, 'expected staged outbox rows');
    assert.ok(fake.committed.every((r) => r.status === 'completed'));

    const winnerNotice = notifSink().find((n) => n.eventType === 'auction_won');
    assert.ok(winnerNotice, 'winner notification missing');
    assert.equal(winnerNotice!.userId, 'buyer_2');
    assert.equal(winnerNotice!.idempotencyKey, 'auction-won-auc_2-buyer_2');

    const sellerNotice = notifSink().find(
      (n) => n.eventType === 'auction_sold_awaiting_payment',
    );
    assert.ok(sellerNotice, 'seller notification missing');
    assert.equal(sellerNotice!.userId, 'seller_2');
    assert.equal(sellerNotice!.idempotencyKey, 'auction-awaiting-payment-seller-auc_2');

    const rt = rtSink().find((e) => e.type === 'auction.awaiting_payment');
    assert.ok(rt, 'realtime awaiting_payment missing');
    assert.equal(rt!.topic, 'auction:auc_2');
    // Identity-free public payload — the winner learns of the win through
    // the private notification above, not through the public topic.
    assert.equal(
      rt!.payload.winnerBidderId,
      undefined,
      'public awaiting_payment broadcast must not carry the winner identity',
    );

    // A second drain is a no-op — deliveries do not repeat.
    const drained = await processAuctionOutboxBatch();
    assert.equal(drained, 0);
    assert.equal(notifSink().length, 2);
    assert.equal(rtSink().length, 1);
  } finally {
    restore();
  }
});

test('R3-b2: reserve_not_met fans out seller + bidder notifications through the outbox', async () => {
  resetSinks();
  const fake = createFakeDb({
    expiring: [{
      id: 'auc_3',
      listing_id: 'lst_3',
      seller_id: 'seller_3',
      title: 'Comic #1',
      reserve_price_gbp: '200.00',
    }],
    topBids: {
      auc_3: { id: 303, bidder_id: 'buyer_3', amount_gbp: '90.00', auction_sequence: 1 },
    },
    bidders: { auc_3: ['buyer_3', 'buyer_4'] },
  });
  const restore = patchPool(fake);
  try {
    const processed = await sweepExpiredAuctions('interval');
    assert.equal(processed, 1);

    const rt = rtSink().find((e) => e.type === 'auction.reserve_not_met');
    assert.ok(rt);
    assert.equal(rt!.payload.reserveGbp, 200);

    const sellerNotice = notifSink().find(
      (n) => n.idempotencyKey === 'auction-reserve-not-met-seller-auc_3',
    );
    assert.ok(sellerNotice, 'seller reserve_not_met notification missing');
    const bidderNotices = notifSink().filter(
      (n) => n.idempotencyKey?.startsWith('auction-reserve-not-met-bidder-auc_3-'),
    );
    assert.equal(bidderNotices.length, 2, 'each bidder must be notified once');
    assert.ok(fake.committed.every((r) => r.status === 'completed'));
  } finally {
    restore();
  }
});

test('G-04: a sold auction notifies every losing bidder once — never the winner', async () => {
  resetSinks();
  const fake = createFakeDb({
    expiring: [{
      id: 'auc_sold',
      listing_id: 'lst_sold',
      seller_id: 'seller_sold',
      title: 'Sold Lot',
      // Reserve met — the 120 top bid clears the 50 floor, so the lot
      // goes awaiting_payment and the loser fan-out runs.
      reserve_price_gbp: '50.00',
    }],
    topBids: {
      auc_sold: { id: 401, bidder_id: 'winner_1', amount_gbp: '120.00', auction_sequence: 2 },
    },
    bidders: { auc_sold: ['winner_1', 'loser_1', 'loser_2'] },
  });
  const restore = patchPool(fake);
  try {
    await sweepExpiredAuctions('manual');

    const lost = notifSink().filter((n) => n.eventType === 'auction_lost');
    assert.equal(lost.length, 2, 'each non-winning bidder notified exactly once');
    assert.ok(
      lost.every((n) => n.userId !== 'winner_1'),
      'the winner must not receive a losing-bidder notice',
    );
    assert.ok(
      lost.some((n) => n.idempotencyKey === 'auction-lost-auc_sold-loser_1'),
    );
    assert.ok(
      lost.some((n) => n.idempotencyKey === 'auction-lost-auc_sold-loser_2'),
    );
    // The winner still gets the win notice — the two audiences are disjoint.
    assert.ok(notifSink().some((n) => n.eventType === 'auction_won' && n.userId === 'winner_1'));
    assert.ok(fake.committed.every((r) => r.status === 'completed'));
  } finally {
    restore();
  }
});

test('G-03/G-05: ending-soon sweep notifies watchers, bidders and prebidders — seller excluded', async () => {
  resetSinks();
  const fake = createFakeDb({
    endingSoon: [{
      id: 'auc_end',
      listing_id: 'lst_end',
      seller_id: 'seller_end',
      title: 'Closing Lot',
      ends_at: '2025-01-01T23:00:00.000Z',
      tier: 'hour',
    }],
    stakeholders: { auc_end: ['watcher_1', 'bidder_1', 'prebidder_1'] },
  });
  const restore = patchPool(fake);
  try {
    await sweepExpiredAuctions('interval');

    const soon = notifSink().filter((n) => n.eventType === 'auction_ending_soon');
    assert.equal(soon.length, 3, 'every stakeholder gets one reminder');
    assert.deepEqual(
      soon.map((n) => n.userId).sort(),
      ['bidder_1', 'prebidder_1', 'watcher_1'],
    );
    assert.ok(
      soon.every((n) => n.idempotencyKey?.endsWith('-hour')),
      'dedup key carries the tier so day/hour never collide',
    );
    assert.ok(
      !soon.some((n) => n.userId === 'seller_end'),
      'the seller is not a stakeholder',
    );
    assert.ok(fake.committed.every((r) => r.status === 'completed'));
  } finally {
    restore();
  }
});

test('G-03: going-live sweep publishes realtime on both topics and notifies stakeholders', async () => {
  resetSinks();
  const fake = createFakeDb({
    goingLive: [{
      id: 'auc_live',
      listing_id: 'lst_live',
      seller_id: 'seller_live',
      title: 'Live Lot',
      starts_at: '2025-01-01T10:00:00.000Z',
    }],
    stakeholders: { auc_live: ['watcher_9'] },
  });
  const restore = patchPool(fake);
  try {
    await sweepExpiredAuctions('interval');

    const rt = rtSink().filter((e) => e.type === 'auction.going_live');
    assert.equal(rt.length, 2, 'per-auction topic + market topic');
    assert.deepEqual(
      rt.map((e) => e.topic).sort(),
      ['auction:auc_live', 'auctions.market'],
    );

    const started = notifSink().filter((n) => n.eventType === 'auction_started');
    assert.equal(started.length, 1);
    assert.equal(started[0]!.userId, 'watcher_9');
    assert.equal(started[0]!.idempotencyKey, 'auction-started-auc_live-watcher_9');
    assert.ok(fake.committed.every((r) => r.status === 'completed'));
  } finally {
    restore();
  }
});

test('R3-c: delivery failure returns the row to pending; retry delivers once and completes', async () => {
  resetSinks();
  const fake = createFakeDb({});
  const restore = patchPool(fake);
  try {
    // Stage a row directly (producer side already covered above).
    const client = fake.client;
    await client.query('BEGIN');
    await appendAuctionOutboxEvent(client, {
      aggregateId: 'auc_4',
      eventType: 'auction_won',
      deduplicationKey: 'nt:auction-won-auc_4-buyer_4',
      delivery: {
        delivery: 'notification',
        notification: {
          userId: 'buyer_4',
          title: 'You won the auction',
          body: 'You won X.',
          eventType: 'auction_won',
          payload: { auctionId: 'auc_4', event: 'auction_won' },
          route: { screen: 'AuctionDetail', params: { auctionId: 'auc_4' } },
          idempotencyKey: 'auction-won-auc_4-buyer_4',
        },
      },
    });
    await client.query('COMMIT');
    assert.equal(fake.committed.length, 1);

    // First drain: notification pipeline is down → row fails back to
    // 'pending' with an incremented attempt counter (bounded backoff).
    (globalThis as { __notifFailures?: number }).__notifFailures = 1;
    const first = await processAuctionOutboxBatch();
    assert.equal(first, 1);
    assert.equal(notifSink().length, 0);
    assert.equal(fake.committed[0].status, 'pending');
    assert.equal(fake.committed[0].attempts, 1);
    assert.match(fake.committed[0].last_error ?? '', /notification pipeline unavailable/);

    // Retry delivers exactly once and completes.
    const second = await processAuctionOutboxBatch();
    assert.equal(second, 1);
    assert.equal(fake.committed[0].status, 'completed');
    assert.equal(notifSink().length, 1);
    assert.equal(notifSink()[0].idempotencyKey, 'auction-won-auc_4-buyer_4');
  } finally {
    restore();
  }
});

test('R3-b3: producer replay on the same deduplication key collapses to one row', async () => {
  resetSinks();
  const fake = createFakeDb({});
  const restore = patchPool(fake);
  try {
    const client = fake.client;
    await client.query('BEGIN');
    const event = {
      aggregateId: 'auc_5',
      eventType: 'auction_won',
      deduplicationKey: 'nt:auction-won-auc_5-buyer_5',
      delivery: {
        delivery: 'notification' as const,
        notification: {
          userId: 'buyer_5',
          title: 'You won the auction',
          body: 'You won Y.',
          eventType: 'auction_won',
          idempotencyKey: 'auction-won-auc_5-buyer_5',
        },
      },
    };
    const firstId = await appendAuctionOutboxEvent(client, event);
    const secondId = await appendAuctionOutboxEvent(client, event);
    await client.query('COMMIT');

    assert.equal(secondId, firstId, 'deduped replay must return the original row id');
    assert.equal(fake.committed.length, 1, 'producer replay duplicated the row');

    await processAuctionOutboxBatch();
    assert.equal(notifSink().length, 1, 'deduped row must deliver exactly once');
  } finally {
    restore();
  }
});

test('R3-d: advanceSecondChanceOffer stages offer emissions on the tx client; drain delivers them', async () => {
  resetSinks();
  const fake = createFakeDb({
    declinedIds: { auc_9: ['winner_flaked'] },
    nextBidders: {
      auc_9: { id: 55, bidder_id: 'bidder_2', amount_gbp: '40.00' },
    },
  });
  const restore = patchPool(fake);
  try {
    const client = fake.client;
    await client.query('BEGIN');
    const advance = await advanceSecondChanceOffer({
      client,
      auction: {
        id: 'auc_9',
        listing_id: 'lst_9',
        seller_id: 'seller_9',
        title: 'Eames Chair',
      },
      excludeBidderId: 'winner_flaked',
      reason: 'second_chance_declined',
      actorId: 'winner_flaked',
    });
    assert.equal(advance.outcome, 'offered');
    assert.equal(advance.offeredToBidderId, 'bidder_2');

    // Still inside the tx — nothing delivered yet.
    assert.equal(notifSink().length, 0, 'notification escaped pre-commit');
    assert.equal(rtSink().length, 0, 'realtime event escaped pre-commit');

    await client.query('COMMIT');
    await drainAuctionOutboxAfterCommit('test');

    const offerNotice = notifSink().find(
      (n) => n.idempotencyKey === 'auction-sc-offer-auc_9-bidder_2',
    );
    assert.ok(offerNotice, 'second-chance offer notification missing');
    assert.equal(offerNotice!.userId, 'bidder_2');
    assert.equal(offerNotice!.eventType, 'auction_won');

    const sellerNotice = notifSink().find(
      (n) => n.idempotencyKey === 'auction-sc-offer-seller-auc_9-bidder_2',
    );
    assert.ok(sellerNotice, 'seller advance notification missing');
    assert.equal(sellerNotice!.userId, 'seller_9');

    const rt = rtSink().find((e) => e.type === 'auction.second_chance_offered');
    assert.ok(rt, 'second_chance_offered realtime missing');
    assert.equal(rt!.topic, 'auction:auc_9');
    // Identity-free public payload — the recipient is named by the private
    // notification above, never on the public topic.
    assert.equal(
      rt!.payload.secondChanceBidderId,
      undefined,
      'public second_chance_offered broadcast must not carry the recipient identity',
    );
    assert.ok(fake.committed.every((r) => r.status === 'completed'));
  } finally {
    restore();
  }
});

test('R3-d2: advance relist path stages payment_expired emit + seller relist notification', async () => {
  resetSinks();
  const fake = createFakeDb({
    declinedIds: { auc_10: ['winner_flaked'] },
    nextBidders: { auc_10: null },
  });
  const restore = patchPool(fake);
  try {
    const client = fake.client;
    await client.query('BEGIN');
    const advance = await advanceSecondChanceOffer({
      client,
      auction: {
        id: 'auc_10',
        listing_id: 'lst_10',
        seller_id: 'seller_10',
        title: 'Oak Table',
      },
      excludeBidderId: 'winner_flaked',
      reason: 'payment_deadline_expired',
    });
    await client.query('COMMIT');
    assert.equal(advance.outcome, 'relisted');

    await drainAuctionOutboxAfterCommit('test');
    const relistNotice = notifSink().find(
      (n) => n.idempotencyKey === 'auction-sc-relist-auc_10',
    );
    assert.ok(relistNotice, 'relist notification missing');
    assert.equal(relistNotice!.userId, 'seller_10');
    assert.match(relistNotice!.title, /Payment expired — item relisted/);
    const rt = rtSink().find((e) => e.type === 'auction.payment_expired');
    assert.ok(rt, 'payment_expired realtime missing');
  } finally {
    restore();
  }
});

test('R3-d3: a rollback after advance retracts every staged emission', async () => {
  resetSinks();
  const fake = createFakeDb({
    declinedIds: { auc_11: [] },
    nextBidders: {
      auc_11: { id: 77, bidder_id: 'bidder_3', amount_gbp: '25.00' },
    },
  });
  const restore = patchPool(fake);
  try {
    const client = fake.client;
    await client.query('BEGIN');
    await advanceSecondChanceOffer({
      client,
      auction: {
        id: 'auc_11',
        listing_id: 'lst_11',
        seller_id: 'seller_11',
        title: 'Film Camera',
      },
      excludeBidderId: 'winner_flaked',
      reason: 'second_chance_declined',
    });
    // Route-level guard failure after the advance → the whole tx dies.
    await client.query('ROLLBACK');
    await drainAuctionOutboxAfterCommit('test');

    assert.equal(fake.committed.length, 0);
    assert.equal(notifSink().length, 0);
    assert.equal(rtSink().length, 0);
  } finally {
    restore();
  }
});
