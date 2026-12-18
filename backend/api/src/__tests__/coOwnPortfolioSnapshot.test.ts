/**
 * Co-Own portfolio valuation snapshot + history endpoint coverage.
 *
 * The holder surface's time-series answer rests on two halves that must
 * never disagree:
 *
 *   1. The snapshot worker writes one row per user per day by calling
 *      getPortfolioProjection — the SAME projection the positions list
 *      renders. This test asserts the written row equals the projection's
 *      own totals for the same state, so a chart point can never drift
 *      from the positions it summarises.
 *
 *   2. The history endpoint returns the real rows with an honest
 *      first-snapshot anchor: null marked values stay null (unknown,
 *      never £0), an empty series anchors at null, and the read is
 *      scoped to the authenticated participant.
 *
 * Honesty invariants under test:
 *   - a day where every position is unpriced writes marked NULL — the
 *     projection's unpriced contract lifted to the day, never a £0 that
 *     claims the portfolio is worthless;
 *   - a failed projection read writes NO row (an honest gap), not a
 *     degraded figure;
 *   - only holders are swept (units_owned > 0).
 *
 * Harnesses: the recording-db dialect of moneyIntegrityFixes.test.ts
 * (stubbed db.query + redis.get against the real projection module) and
 * the route-harness dialect of coOwnAlertLifecycle.test.ts.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { db } = await import('../db/pool.js');
const { redis, closeRedis } = await import('../lib/redis.js');
const { getPortfolioProjection } = await import(
  '../lib/coOwnPortfolioProjection.js'
);
const { captureCoOwnPortfolioSnapshots } = await import(
  '../workers/handlers/coOwnPortfolioSnapshotHandler.js'
);
const { registerCoOwnRoutes } = await import('../routes/coOwn.js');
const { createApiError } = await import('../lib/workerHelpers.js');

// The redis singleton dials on construction; nothing here needs a live
// connection (get is stubbed below), so swallow reconnect noise and let
// the runner's --test-force-exit reap any lingering handle.
redis.on('error', () => {});
redis.disconnect();

test.after(async () => {
  delete (db as unknown as Record<string, unknown>).query;
  delete (redis as unknown as Record<string, unknown>).get;
  try {
    await closeRedis();
  } finally {
    await db.end().catch(() => undefined);
  }
});

// ─── Recording-db harness ───────────────────────────────────────────────────

type CapturedQuery = { sql: string; params: unknown[] | undefined };
const capturedQueries: CapturedQuery[] = [];

/** Staged projection rows (the PROJECTION_SQL result shape). */
let stagedProjectionRows: Record<string, unknown>[] = [];
/** Staged snapshot rows for the history SELECT. */
let stagedSnapshotRows: Array<{
  user_id: string;
  snapshot_date: string;
  marked_gbp_minor: number | null;
  cost_basis_gbp_minor: number;
  priced_positions: number;
  position_count: number;
}> = [];
/** Staged holder ids returned by the sweep's user query. */
let stagedHolderIds: string[] = [];
/** When true, the projection's aggregate query throws (failed read). */
let failProjectionQuery = false;
/** The upsert params the worker issued, in order. */
let upsertParams: unknown[][] = [];

(db as unknown as Record<string, unknown>).query = async (
  sql: string,
  params?: unknown[],
) => {
  const normalized = sql.replace(/\s+/g, ' ').trim();
  capturedQueries.push({ sql: normalized, params });

  if (normalized.includes('FROM coown_distributions')) {
    return { rows: [], rowCount: 0 };
  }
  if (normalized.startsWith('SELECT DISTINCT user_id FROM coown_holdings')) {
    const rows = stagedHolderIds.map((user_id) => ({ user_id }));
    return { rows, rowCount: rows.length };
  }
  if (normalized.startsWith('INSERT INTO coown_portfolio_valuation_snapshots')) {
    upsertParams.push(params ?? []);
    return { rows: [], rowCount: 1 };
  }
  if (normalized.includes('FROM coown_portfolio_valuation_snapshots')) {
    const userId = String(params?.[0]);
    const rows = stagedSnapshotRows
      .filter((row) => row.user_id === userId)
      .map((row) => ({
        snapshot_date: row.snapshot_date,
        marked_gbp_minor: row.marked_gbp_minor,
        cost_basis_gbp_minor: row.cost_basis_gbp_minor,
        priced_positions: row.priced_positions,
        position_count: row.position_count,
      }));
    return { rows, rowCount: rows.length };
  }
  if (normalized.includes('FROM user_holdings')) {
    if (failProjectionQuery) {
      throw new Error('projection_unavailable');
    }
    return { rows: stagedProjectionRows, rowCount: stagedProjectionRows.length };
  }

  throw new Error(`Unexpected query in test double: ${normalized.slice(0, 140)}`);
};

// Halt flag off — the projection reads it through the same stubbed redis.
(redis as unknown as Record<string, unknown>).get = async () => null;

function projectionRow(overrides: Record<string, unknown>) {
  return {
    asset_id: 'asset_1',
    title: 'Snapshot Asset',
    image_url: null,
    total_units: '10',
    reserved_units: '0',
    last_trade_price_gbp: null,
    last_trade_at: null,
    offering_price_gbp: '25',
    reference_price_gbp: null,
    reference_price_at: null,
    is_open: true,
    available_units: '0',
    best_bid_gbp: null,
    best_ask_gbp: null,
    bid_depth_units: '0',
    ask_depth_units: '0',
    has_exit: false,
    avg_entry_price_gbp: '25',
    realized_pnl_gbp: '0',
    lockup_end_date: null,
    ...overrides,
  };
}

function resetHarness() {
  capturedQueries.length = 0;
  stagedProjectionRows = [];
  stagedSnapshotRows = [];
  stagedHolderIds = [];
  failProjectionQuery = false;
  upsertParams = [];
}

function lastUpsert(): unknown[] {
  assert.ok(upsertParams.length > 0, 'the worker must write a snapshot row');
  return upsertParams[upsertParams.length - 1];
}

// ─── Snapshot worker ────────────────────────────────────────────────────────

test('worker: the snapshot row equals the projection totals for the same state', async () => {
  resetHarness();
  stagedHolderIds = ['user_1'];
  // One priced position (last trade 12.50 × 10 units = 125.00 GBP marked)
  // and one unpriced position (allocated, never traded — markBasis none).
  stagedProjectionRows = [
    projectionRow({
      asset_id: 'asset_priced',
      last_trade_price_gbp: '12.50',
      last_trade_at: '2026-12-17T09:00:00.000Z',
      avg_entry_price_gbp: '10',
    }),
    projectionRow({
      asset_id: 'asset_unpriced',
      offering_price_gbp: '30',
      is_open: false,
      available_units: '0',
      avg_entry_price_gbp: '30',
    }),
  ];

  // The projection's own totals for this state — computed through the
  // same module the worker calls, so "equals the projection" is measured,
  // not assumed.
  const projection = await getPortfolioProjection('user_1');
  assert.equal(projection.partial, false, projection.error);
  const pricedMarkedGbp = projection.holdings
    .filter((h) => !h.unpriced)
    .reduce((sum, h) => sum + (h.marketValueGbp ?? 0), 0);
  const totalCostBasisGbp = projection.holdings.reduce(
    (sum, h) => sum + h.costBasisGbp,
    0,
  );

  const captured = await captureCoOwnPortfolioSnapshots('manual');
  assert.equal(captured, 1);
  assert.equal(upsertParams.length, 1);

  const [userId, snapshotDate, markedMinor, costMinor, priced, positionCount] =
    lastUpsert() as [string, string, number | null, number, number, number];
  assert.equal(userId, 'user_1');
  // The capture date is a UTC calendar day (YYYY-MM-DD).
  assert.match(snapshotDate, /^\d{4}-\d{2}-\d{2}$/);
  // Marked minor equals the projection's priced-mark sum, rounded once.
  assert.equal(markedMinor, Math.round(pricedMarkedGbp * 100));
  assert.equal(markedMinor, 12500);
  assert.equal(costMinor, Math.round(totalCostBasisGbp * 100));
  // Priced/unpriced split is recorded so the client can qualify the day.
  assert.equal(priced, 1);
  assert.equal(positionCount, 2);
});

test('worker: a day where every position is unpriced writes NULL marked, never 0', async () => {
  resetHarness();
  stagedHolderIds = ['user_1'];
  stagedProjectionRows = [
    projectionRow({
      // Allocated, never traded, no appraisal → markBasis 'none'.
      is_open: false,
      available_units: '0',
      offering_price_gbp: '30',
      avg_entry_price_gbp: '30',
    }),
  ];

  const captured = await captureCoOwnPortfolioSnapshots('scheduled');
  assert.equal(captured, 1);

  const [, , markedMinor, costMinor, priced, positionCount] = lastUpsert() as [
    string, string, number | null, number, number, number,
  ];
  // Unknown valuation stays NULL — writing 0 would claim the portfolio is
  // worthless, the exact lie the projection's unpriced flag refuses.
  assert.equal(markedMinor, null);
  // Cost basis needs no mark and is still recorded (10 units × £30).
  assert.equal(costMinor, 30000);
  assert.equal(priced, 0);
  assert.equal(positionCount, 1);
});

test('worker: an empty portfolio at capture is a truthful zero, not NULL', async () => {
  resetHarness();
  stagedHolderIds = ['user_1'];
  // The holder was swept but sold everything before the projection ran.
  stagedProjectionRows = [];

  const captured = await captureCoOwnPortfolioSnapshots('scheduled');
  assert.equal(captured, 1);

  const [, , markedMinor, costMinor, priced, positionCount] = lastUpsert() as [
    string, string, number | null, number, number, number,
  ];
  assert.equal(markedMinor, 0);
  assert.equal(costMinor, 0);
  assert.equal(priced, 0);
  assert.equal(positionCount, 0);
});

test('worker: a failed projection read writes no row — an honest gap', async () => {
  resetHarness();
  stagedHolderIds = ['user_1'];
  stagedProjectionRows = [projectionRow({})];
  failProjectionQuery = true;

  const captured = await captureCoOwnPortfolioSnapshots('scheduled');
  // No row for the day: the series renders this day as an absent point,
  // never a degraded figure dressed as a valuation.
  assert.equal(captured, 0);
  assert.equal(upsertParams.length, 0);
});

test('worker: the sweep covers holders only (units_owned > 0)', async () => {
  resetHarness();
  // Only holders are returned by the staged user query — the sweep's SQL
  // filters units_owned > 0, so a user who exited is never swept.
  stagedHolderIds = ['user_1', 'user_2'];
  stagedProjectionRows = [projectionRow({})];

  const captured = await captureCoOwnPortfolioSnapshots('scheduled');
  assert.equal(captured, 2);
  assert.equal(upsertParams.length, 2);

  const usersQuery = capturedQueries.find((c) =>
    c.sql.startsWith('SELECT DISTINCT user_id FROM coown_holdings'),
  );
  assert.ok(usersQuery, 'the sweep must select its user set');
  assert.match(usersQuery.sql, /units_owned > 0/);
});

// ─── History endpoint ───────────────────────────────────────────────────────

type RouteHandler = (request: unknown, reply: unknown) => Promise<unknown>;

function createRouteHarness() {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, a: unknown, b?: unknown) {
      handlers.set(`GET ${path}`, (b ?? a) as RouteHandler);
    },
    post(path: string, a: unknown, b?: unknown) {
      handlers.set(`POST ${path}`, (b ?? a) as RouteHandler);
    },
    patch(path: string, a: unknown, b?: unknown) {
      handlers.set(`PATCH ${path}`, (b ?? a) as RouteHandler);
    },
    put(path: string, a: unknown, b?: unknown) {
      handlers.set(`PUT ${path}`, (b ?? a) as RouteHandler);
    },
    delete(path: string, a: unknown, b?: unknown) {
      handlers.set(`DELETE ${path}`, (b ?? a) as RouteHandler);
    },
    log: { error() {} },
  } as unknown as FastifyInstance;
  return { app, handlers };
}

interface SentReply {
  statusCode: number;
  body: unknown;
}

function createReply() {
  const reply: SentReply & { code(status: number): unknown; send(body: unknown): unknown } = {
    statusCode: 200,
    body: undefined,
    code(status) {
      this.statusCode = status;
      return this;
    },
    send(body) {
      this.body = body;
      return this;
    },
  };
  return reply;
}

function registerRoutes() {
  const { app, handlers } = createRouteHarness();
  registerCoOwnRoutes({
    app,
    db: db as never,
    resolveAuthenticatedUserId: (request) =>
      (request as { authUser?: { userId: string } }).authUser?.userId ?? 'user_1',
    ensureUserExists: async () => {},
    createApiError: createApiError as never,
    getApiError: (error: unknown) =>
      error instanceof Error && 'code' in error
        ? (error as { code: string; message: string } as never)
        : null,
    createRuntimeId: (prefix: string) => `${prefix}_test`,
    toJsonString: (v: unknown) => JSON.stringify(v ?? {}),
    roundTo: (v: number, d: number) => {
      const f = 10 ** d;
      return Math.round(v * f) / f;
    },
    parseQueryBoolean: (v: unknown, fallback?: boolean) =>
      v == null ? (fallback ?? false) : v === true || v === 'true',
    appendComplianceAuditSafe: async () => {},
    queueUserNotification: async () => null,
    getOnezeMintBurnHaltState: async () => ({ halted: false }),
    ledgerTablesAvailable: async () => true,
    ensureLedgerAccount: async () => 1,
    appendLedgerEntry: async () => {},
  });
  return handlers;
}

test('history: unauthenticated callers are rejected before any read', async () => {
  resetHarness();
  const handler = registerRoutes().get('GET /co-own/portfolio/history');
  assert.ok(handler, 'history handler not registered');

  const reply = createReply();
  await handler({ authUser: undefined, query: {} }, reply);

  assert.equal(reply.statusCode, 401);
  assert.equal(
    capturedQueries.some((c) => c.sql.includes('coown_portfolio_valuation_snapshots')),
    false,
    'an unauthenticated request must not reach the database',
  );
});

test('history: an empty series anchors at null — no fabricated first date', async () => {
  resetHarness();
  const handler = registerRoutes().get('GET /co-own/portfolio/history');
  assert.ok(handler);

  const reply = createReply();
  await handler({ authUser: { userId: 'user_1' }, query: {} }, reply);

  assert.equal(reply.statusCode, 200);
  assert.deepEqual(reply.body, {
    ok: true,
    points: [],
    firstSnapshotDate: null,
    lastSnapshotDate: null,
  });
});

test('history: real rows map minor→major and keep null marks null, anchored honestly', async () => {
  resetHarness();
  stagedSnapshotRows = [
    {
      user_id: 'user_1',
      snapshot_date: '2026-12-15',
      // A day held-but-unpriced: NULL stays NULL on the wire — unknown,
      // never £0.
      marked_gbp_minor: null,
      cost_basis_gbp_minor: 3000,
      priced_positions: 0,
      position_count: 1,
    },
    {
      user_id: 'user_1',
      snapshot_date: '2026-12-16',
      marked_gbp_minor: 12500,
      cost_basis_gbp_minor: 10000,
      priced_positions: 1,
      position_count: 1,
    },
    {
      // Another participant's row — must never leak into this reader's
      // series (participant-gated read).
      user_id: 'user_2',
      snapshot_date: '2026-12-16',
      marked_gbp_minor: 99999,
      cost_basis_gbp_minor: 99999,
      priced_positions: 1,
      position_count: 1,
    },
  ];

  const handler = registerRoutes().get('GET /co-own/portfolio/history');
  assert.ok(handler);

  const reply = createReply();
  await handler({ authUser: { userId: 'user_1' }, query: {} }, reply);

  assert.equal(reply.statusCode, 200);
  const body = reply.body as {
    ok: boolean;
    points: Array<{
      date: string;
      markedGbp: number | null;
      costBasisGbp: number;
      pricedPositions: number;
      positionCount: number;
    }>;
    firstSnapshotDate: string | null;
    lastSnapshotDate: string | null;
  };
  assert.equal(body.ok, true);
  // Oldest first; only this participant's rows.
  assert.equal(body.points.length, 2);
  assert.equal(body.points[0].date, '2026-12-15');
  assert.equal(body.points[0].markedGbp, null);
  assert.equal(body.points[0].costBasisGbp, 30);
  assert.equal(body.points[1].date, '2026-12-16');
  assert.equal(body.points[1].markedGbp, 125);
  assert.equal(body.points[1].costBasisGbp, 100);
  // The honest anchor is the earliest snapshot that actually exists.
  assert.equal(body.firstSnapshotDate, '2026-12-15');
  assert.equal(body.lastSnapshotDate, '2026-12-16');

  // The read is scoped to the authenticated participant.
  const read = capturedQueries.find((c) =>
    c.sql.includes('FROM coown_portfolio_valuation_snapshots'),
  );
  assert.ok(read);
  assert.deepEqual(read.params, ['user_1']);
});
