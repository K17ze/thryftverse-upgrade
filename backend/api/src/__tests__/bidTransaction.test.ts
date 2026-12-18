// Bid transaction correctness — tests for the in-stream bid endpoint and
// viewer-count membership logic registered by `registerStreamingRoutes`.
//
// The bid route handler is inline in `registerStreamingRoutes` and drives a
// pg transaction (`BEGIN` → `SELECT ... FOR UPDATE` → `INSERT` → `UPDATE
// ... GREATEST` → `COMMIT`) with `client.release()` in a `finally` block.
// These tests exercise that flow against a mock Fastify app and a mock pg
// pool/client, verifying the concurrency-correctness contract:
//   - `GREATEST(current_price, $2)` prevents price regression under reorder
//   - `SELECT ... FOR UPDATE` serializes concurrent bids
//   - `clientBidId` provides idempotent inserts
//   - `BID_TOO_LOW` rejects bids at or below the locked price
//   - serialization conflicts (SQLSTATE 40001/40P01) surface as BID_CONFLICT
//   - viewer count is mutated only via the leave route for known members
//
// Uses `node:test` (no vitest dependency) per the codebase test runner.

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// `registerStreamingRoutes` transitively imports `lib/realtime.js`, whose
// `publishRealtimeEvent` is fire-and-forget in the bid route but still
// initialises a shared Redis client (`getRedisClient`) that retries forever
// and keeps the process alive. `node:test` has no `vi.mock`, so we register
// an ESM `load` hook (before the dynamic import below) that substitutes a
// no-op `publishRealtimeEvent` for `lib/realtime`. This isolates the bid
// transaction logic from the realtime/Redis transport without touching the
// route code under test.
const loaderSource = [
  'export async function load(url, context, nextLoad) {',
  "  if (url.includes('/lib/realtime')) {",
  '    return {',
  '      format: "module",',
  "      source: 'export async function publishRealtimeEvent() { return 0; }' +",
  "        'export async function publishChatRealtimeEvent() { return 0; }',",
  '      shortCircuit: true,',
  '    };',
  '  }',
  '  return nextLoad(url, context);',
  '}',
].join('\n');
const loaderUrl =
  'data:text/javascript;base64,' +
  Buffer.from(loaderSource).toString('base64');
register(loaderUrl, import.meta.url);

const { registerStreamingRoutes } = await import('../routes/streaming.js');

// ── Types ────────────────────────────────────────────────────────────────────

interface CapturedRequest {
  body: unknown;
  params: Record<string, string>;
  authUser?: { userId?: string; role?: string };
}

interface MockReply {
  code: (c: number) => MockReply;
  _sentCode: number;
}

type RouteHandler = (
  request: CapturedRequest,
  reply: MockReply,
) => Promise<unknown> | unknown;

interface QueryCall {
  sql: string;
  args: unknown[];
}

interface PoolClient {
  query: (sql: string, args?: unknown[]) => Promise<{ rows: unknown[] }>;
  release: () => void;
}

interface MockDb {
  query: (sql: string, args?: unknown[]) => Promise<{ rows: unknown[] }>;
  connect: () => Promise<PoolClient>;
  queryCalls: QueryCall[];
}

// ── Mock Fastify app ─────────────────────────────────────────────────────────
// Captures handlers by route path. Supports both the 2-arg
// `app.post(path, handler)` and 3-arg `app.post(path, opts, handler)` forms.

function createMockApp() {
  const handlers = new Map<string, RouteHandler>();
  // `registerStreamingRoutes` registers post/get/put routes; only the ones we
  // assert on are actually invoked. All capture the last argument as the
  // handler, supporting both 2-arg and 3-arg (opts) registration forms.
  const capture = (path: string, optsOrHandler: unknown, maybeHandler?: RouteHandler) => {
    const handler = maybeHandler ?? (optsOrHandler as RouteHandler);
    handlers.set(path, handler);
  };
  const app = {
    post: (path: string, optsOrHandler: unknown, maybeHandler?: RouteHandler) =>
      capture(path, optsOrHandler, maybeHandler),
    get: (path: string, optsOrHandler: unknown, maybeHandler?: RouteHandler) =>
      capture(path, optsOrHandler, maybeHandler),
    put: (path: string, optsOrHandler: unknown, maybeHandler?: RouteHandler) =>
      capture(path, optsOrHandler, maybeHandler),
    delete: (path: string, optsOrHandler: unknown, maybeHandler?: RouteHandler) =>
      capture(path, optsOrHandler, maybeHandler),
    patch: (path: string, optsOrHandler: unknown, maybeHandler?: RouteHandler) =>
      capture(path, optsOrHandler, maybeHandler),
  };
  return {
    app: app as unknown as Parameters<typeof registerStreamingRoutes>[0]['app'],
    handlers,
  };
}

function createMockReply(): MockReply {
  const reply: MockReply = { _sentCode: 200, code: () => reply };
  reply.code = (c: number) => {
    reply._sentCode = c;
    return reply;
  };
  return reply;
}

function makeRequest(
  params: Record<string, string>,
  body: unknown,
  authUser?: { userId?: string; role?: string },
): CapturedRequest {
  return { params, body, authUser };
}

async function invoke(
  handlers: Map<string, RouteHandler>,
  path: string,
  params: Record<string, string>,
  body: unknown,
  authUser?: { userId?: string; role?: string },
): Promise<{ result: unknown; reply: MockReply }> {
  const handler = handlers.get(path);
  assert.ok(handler, `route ${path} was not registered`);
  const reply = createMockReply();
  const result = await handler(makeRequest(params, body, authUser), reply);
  return { result, reply };
}

// ── Mock pg Pool / PoolClient ────────────────────────────────────────────────

const LOT_ROW = (overrides: Partial<Record<string, unknown>> = {}) => ({
  session_id: 'sess-1',
  listing_id: 'listing-1',
  lot_number: 1,
  current_price: '50',
  bid_count: 0,
  updated_at: new Date().toISOString(),
  // Joined listings.status the bid path re-checks — the listing must stay
  // biddable ('active'/'paused') for a bid to land.
  listing_status: 'active',
  ...overrides,
});

const LIVE_LOT_ROW = (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: 'lot_sess-1',
  session_id: 'sess-1',
  listing_id: 'listing-1',
  lot_number: 1,
  position: 0,
  status: 'open',
  currency: 'GBP',
  start_price_minor: 0,
  reserve_price_minor: null,
  min_increment_minor: 100,
  high_bid_id: null,
  high_bid_minor: 5000,
  high_bidder_id: null,
  winner_id: null,
  order_id: null,
  version: 1,
  opens_at: null,
  closes_at: null,
  closed_at: null,
  extension_count: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  // Joined listings.status the bid path re-checks — the listing must stay
  // biddable ('active'/'paused') for a bid to land.
  listing_status: 'active',
  ...overrides,
});

const SESSION_ROW = (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: 'sess-1',
  title: 'Live auction',
  host_user_id: 'host-1',
  status: 'live',
  room_url: 'ws://localhost:7880',
  recording_url: null,
  recording_enabled: false,
  max_viewers: 100,
  viewer_count: 5,
  metadata: {},
  created_at: new Date().toISOString(),
  started_at: null,
  ended_at: null,
  ...overrides,
});

/**
 * Build a mock PoolClient whose `query` responses are driven by a list of
 * per-step handlers keyed off the SQL text. The `clientQueries` array records
 * every call in order so tests can assert transaction flow.
 */
function createMockClient(options: {
  begin?: () => Promise<void>;
  selectForUpdate?: (sessionId: string) => Promise<{ rows: unknown[] }>;
  insertBid?: (args: unknown[]) => Promise<{ rows: unknown[] }>;
  updateLotPrice?: (args: unknown[]) => Promise<{ rows: unknown[] }>;
  updatePrice?: (args: unknown[]) => Promise<{ rows: unknown[] }>;
  commit?: () => Promise<void>;
  rollback?: () => Promise<void>;
}): {
  client: PoolClient;
  clientQueries: QueryCall[];
  releaseCalls: number;
} {
  const clientQueries: QueryCall[] = [];
  let releaseCalls = 0;

  const client: PoolClient = {
    query: async (sql: string, args: unknown[] = []) => {
      clientQueries.push({ sql, args });
      if (sql === 'BEGIN') {
        if (options.begin) await options.begin();
        return { rows: [] };
      }
      if (sql === 'COMMIT') {
        if (options.commit) await options.commit();
        return { rows: [] };
      }
      if (sql === 'ROLLBACK') {
        if (options.rollback) await options.rollback();
        return { rows: [] };
      }
      if (sql.includes('FOR UPDATE') && sql.includes('live_lots')) {
        return options.selectForUpdate
          ? options.selectForUpdate(String(args[0]))
          : { rows: [LIVE_LOT_ROW()] };
      }
      if (sql.includes('FOR UPDATE')) {
        return options.selectForUpdate
          ? options.selectForUpdate(String(args[0]))
          : { rows: [LOT_ROW()] };
      }
      if (sql.includes('INSERT INTO live_shopping_bids')) {
        return options.insertBid ? options.insertBid(args) : { rows: [] };
      }
      if (sql.includes('UPDATE live_lots') && sql.includes('GREATEST')) {
        return options.updateLotPrice ? options.updateLotPrice(args) : { rows: [LIVE_LOT_ROW()] };
      }
      if (sql.includes('UPDATE live_lots')) {
        return { rows: [] };
      }
      if (sql.includes('UPDATE live_shopping_current_lots')) {
        return options.updatePrice ? options.updatePrice(args) : { rows: [LOT_ROW()] };
      }
      return { rows: [] };
    },
    release: () => {
      releaseCalls++;
    },
  };

  return {
    client,
    clientQueries,
    // Getter so tests read the live count after the handler runs, rather
    // than a primitive snapshot taken at mock-creation time.
    get releaseCalls() {
      return releaseCalls;
    },
  };
}

/**
 * Build a mock Pool. `db.query` serves `fetchSessionRow` / `fetchCurrentLotRow`
 * (SELECTs against `live_shopping_sessions` / `live_shopping_current_lots`).
 * `db.connect` returns the provided mock client.
 */
function createMockDb(
  client: PoolClient,
  sessionRow: Record<string, unknown> | null = SESSION_ROW(),
  lotRow: Record<string, unknown> | null = LOT_ROW(),
  // Pool-side replay lookup: `SELECT ... FROM live_shopping_bids WHERE
  // bidder_id = $1 AND client_bid_id = $2` runs on the pool BEFORE the bid
  // transaction (and again after a 23505 race).
  findBid?: (args: unknown[]) => Promise<{ rows: unknown[] }>,
): MockDb {
  const queryCalls: QueryCall[] = [];
  const db: MockDb = {
    query: async (sql: string, args: unknown[] = []) => {
      queryCalls.push({ sql, args });
      if (sql.includes('live_shopping_bids')) {
        return findBid ? findBid(args) : { rows: [] };
      }
      if (sql.includes('live_shopping_sessions')) {
        return { rows: sessionRow ? [sessionRow] : [] };
      }
      if (sql.includes('live_shopping_current_lots')) {
        return { rows: lotRow ? [lotRow] : [] };
      }
      return { rows: [] };
    },
    connect: async () => client,
    queryCalls,
  };
  return db;
}

// ── Shared deps ──────────────────────────────────────────────────────────────

function createDeps(db: MockDb): Parameters<typeof registerStreamingRoutes>[0] {
  return {
    app: undefined as unknown as Parameters<typeof registerStreamingRoutes>[0]['app'],
    db: db as unknown as Parameters<typeof registerStreamingRoutes>[0]['db'],
    createApiError: ((code: string, message: string) =>
      Object.assign(new Error(message), { code })) as Parameters<
      typeof registerStreamingRoutes
    >[0]['createApiError'],
    resolveAuthenticatedUserId: ((request: CapturedRequest) =>
      request.authUser?.userId ?? 'user-1') as Parameters<
      typeof registerStreamingRoutes
    >[0]['resolveAuthenticatedUserId'],
  };
}

// ── Test setup ───────────────────────────────────────────────────────────────
// `registerStreamingRoutes` is invoked once per test with a fresh mock app/db
// so query-call assertions are isolated.

function setup(options: {
  sessionRow?: Record<string, unknown> | null;
  lotRow?: Record<string, unknown> | null;
  clientOptions?: Parameters<typeof createMockClient>[0];
}) {
  const { app, handlers } = createMockApp();
  const clientState = createMockClient(options.clientOptions ?? {});
  const db = createMockDb(
    clientState.client,
    options.sessionRow ?? SESSION_ROW(),
    options.lotRow ?? LOT_ROW(),
  );
  const deps = createDeps(db);
  deps.app = app;
  registerStreamingRoutes(deps);
  return {
    handlers,
    db,
    client: clientState.client,
    clientQueries: clientState.clientQueries,
    // Live counter (function reference) so tests read the value AFTER the
    // handler has run, not a primitive snapshot captured at setup time.
    releaseCount: () => clientState.releaseCalls,
  };
}

beforeEach(() => {
  // `publishRealtimeEvent` is fire-and-forget (`void`) in the bid route and
  // degrades gracefully without Redis, so no module mock is required. The
  // module-level `activeViewersBySession` map persists across tests, but each
  // test uses distinct session/user identifiers where membership matters.
});

// ── 1. GREATEST prevents price regression ────────────────────────────────────

describe('GREATEST prevents price regression', () => {
  it('keeps the higher price when a lower bid is applied after a higher one', async () => {
    // Simulate two concurrent bids that both read the same baseline price
    // (£50) before either UPDATE commits — i.e. the window `FOR UPDATE`
    // closes in production, but which the `GREATEST(current_price, $2)`
    // clause defends against as belt-and-suspenders. The mock `selectForUpdate`
    // always returns the fixed baseline so both bids pass the
    // `amount > lockedPrice` check and reach the UPDATE. The `updatePrice`
    // mock applies `Math.max(current, amount)` to mirror the SQL
    // `GREATEST(current_price, $2)` semantics against shared row state.
    const baseline = LOT_ROW({ current_price: '50', bid_count: 0 });
    const sharedRow = { ...baseline };

    const clientState = createMockClient({
      selectForUpdate: async () => ({ rows: [{ ...baseline }] }),
      updatePrice: async (args) => {
        const amount = Number(args[1]);
        const current = Number(sharedRow.current_price);
        const next = Math.max(current, amount); // mirrors GREATEST
        sharedRow.current_price = String(next);
        sharedRow.bid_count = Number(sharedRow.bid_count) + 1;
        return { rows: [{ ...sharedRow }] };
      },
    });

    const db = createMockDb(clientState.client);
    const { app, handlers } = createMockApp();
    const deps = createDeps(db);
    deps.app = app;
    registerStreamingRoutes(deps);

    // Bid £60 — price rises from £50 to £60.
    const r1 = await invoke(handlers, '/streaming/sessions/:sessionId/bids', { sessionId: 'sess-1' }, { amount: 60 });
    assert.equal(r1.reply._sentCode, 201);
    assert.equal((r1.result as { lot: { currentPrice: number } }).lot.currentPrice, 60);

    // Bid £55 — concurrent read saw £50 so it passes the check, but the
    // GREATEST UPDATE must NOT regress the row back to £55.
    const r2 = await invoke(handlers, '/streaming/sessions/:sessionId/bids', { sessionId: 'sess-1' }, { amount: 55 });
    assert.equal(r2.reply._sentCode, 201);
    assert.equal((r2.result as { lot: { currentPrice: number } }).lot.currentPrice, 60);

    // The shared row state (what the DB would hold) is £60, not £55.
    assert.equal(Number(sharedRow.current_price), 60);

    // The UPDATE SQL must use GREATEST(current_price, $2), not a plain
    // assignment that would overwrite with the lower amount.
    const updateCalls = clientState.clientQueries.filter((c) =>
      c.sql.includes('UPDATE live_shopping_current_lots'),
    );
    assert.equal(updateCalls.length, 2);
    assert.ok(
      updateCalls.every((c) => c.sql.includes('GREATEST(current_price, $2)')),
      'UPDATE must use GREATEST(current_price, $2)',
    );

    // Both transactions released their clients.
    assert.equal(clientState.releaseCalls, 2);
  });
});

// ── 2. FOR UPDATE serializes concurrent bids ─────────────────────────────────

describe('FOR UPDATE serializes concurrent bids', () => {
  it('issues BEGIN, then SELECT ... FOR UPDATE, then UPDATE, then COMMIT, and releases in finally', async () => {
    const { handlers, clientQueries, releaseCount } = setup({
      clientOptions: {
        selectForUpdate: async () => ({ rows: [LOT_ROW({ current_price: '50' })] }),
        updatePrice: async (args) => ({
          rows: [LOT_ROW({ current_price: String(args[1]), bid_count: 1 })],
        }),
      },
    });

    await invoke(handlers, '/streaming/sessions/:sessionId/bids', { sessionId: 'sess-1' }, { amount: 60 });

    // BEGIN must be the first client query.
    assert.equal(clientQueries[0].sql, 'BEGIN');

    // SELECT ... FOR UPDATE must be the first query after BEGIN.
    assert.ok(
      clientQueries[1].sql.includes('FOR UPDATE'),
      'second query must be the locking SELECT',
    );
    assert.ok(
      clientQueries[1].sql.includes('live_lots'),
      'lock must be on live_lots',
    );

    // COMMIT must come after the UPDATE.
    const updateIdx = clientQueries.findIndex((c) =>
      c.sql.includes('UPDATE live_shopping_current_lots'),
    );
    const commitIdx = clientQueries.findIndex((c) => c.sql === 'COMMIT');
    assert.ok(updateIdx > -1, 'UPDATE must be issued');
    assert.ok(commitIdx > -1, 'COMMIT must be issued');
    assert.ok(commitIdx > updateIdx, 'COMMIT must follow the UPDATE');

    // client.release() must be called exactly once (finally block).
    assert.equal(releaseCount(), 1);
  });
});

// ── 3. clientBidId idempotency ───────────────────────────────────────────────
// Dedupe is keyed on `client_bid_id` scoped to `bidder_id` (the partial
// unique index from migration 186) and resolved on the pool BEFORE the bid
// transaction opens — a retried bid replays its durable row regardless of
// current lot/session state, and one bidder's key can never replay or
// collide with another bidder's bid.

describe('clientBidId idempotency', () => {
  /** Durable store keyed `${bidder_id}:${client_bid_id}` — the index scope. */
  function makeBidStore() {
    const bidsByKey = new Map<string, Record<string, unknown>>();
    const recordInsert = (args: unknown[]) => {
      // INSERT args: id, session_id, listing_id, lot_number, bidder_id,
      // amount, lot_id, client_bid_id
      bidsByKey.set(`${args[4]}:${args[7]}`, {
        id: args[0],
        session_id: args[1],
        listing_id: args[2],
        lot_number: args[3],
        lot_id: args[6],
        bidder_id: args[4],
        amount: String(args[5]),
        created_at: new Date().toISOString(),
      });
    };
    const findBid = async (args: unknown[]) => {
      const row = bidsByKey.get(`${args[0]}:${args[1]}`);
      return { rows: row ? [row] : [] };
    };
    return { bidsByKey, recordInsert, findBid };
  }

  it('inserts on first call and replays the durable row on duplicate clientBidId', async () => {
    const store = makeBidStore();
    const lotRow = LOT_ROW({ current_price: '60', bid_count: 1 });

    const { client, clientQueries } = createMockClient({
      selectForUpdate: async () => ({
        rows: [LIVE_LOT_ROW({ high_bid_minor: 5000, min_increment_minor: 100 })],
      }),
      insertBid: async (args) => {
        store.recordInsert(args);
        return { rows: [] };
      },
      updatePrice: async (args) => ({
        rows: [LOT_ROW({ current_price: String(args[1]), bid_count: 1 })],
      }),
    });
    const db = createMockDb(client, SESSION_ROW(), lotRow, store.findBid);
    const { app, handlers } = createMockApp();
    const deps = createDeps(db);
    deps.app = app;
    registerStreamingRoutes(deps);

    const clientBidId = '11111111-1111-1111-1111-111111111111';

    // First call: INSERT succeeds, returns 201.
    const r1 = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/bids',
      { sessionId: 'sess-1' },
      { amount: 60, clientBidId },
    );
    assert.equal(r1.reply._sentCode, 201);
    assert.equal((r1.result as { ok: boolean }).ok, true);
    const firstBidId = (r1.result as { bid: { id: string } }).bid.id;

    const insertCalls = clientQueries.filter((c) =>
      c.sql.includes('INSERT INTO live_shopping_bids'),
    );
    assert.equal(insertCalls.length, 1, 'first call must INSERT exactly once');
    // client_bid_id is the dedupe surface — it must be persisted, and the
    // row id must be server-generated (not the client key).
    assert.equal(insertCalls[0].args[7], clientBidId, 'INSERT must write client_bid_id');
    assert.notEqual(firstBidId, clientBidId, 'bid id must not be the client key');

    // Second call: durable row found → idempotent success, no INSERT.
    const r2 = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/bids',
      { sessionId: 'sess-1' },
      { amount: 60, clientBidId },
    );
    const body2 = r2.result as {
      ok: boolean;
      success: boolean;
      idempotent: boolean;
      bid: { id: string };
    };
    assert.equal(body2.ok, true);
    assert.equal(body2.success, true);
    assert.equal(body2.idempotent, true);
    assert.equal(body2.bid.id, firstBidId, 'replay must return the original bid');

    assert.equal(
      clientQueries.filter((c) => c.sql.includes('INSERT INTO live_shopping_bids')).length,
      1,
      'duplicate clientBidId must not INSERT again',
    );
    // The replay resolves before the transaction — exactly one BEGIN total.
    assert.equal(
      clientQueries.filter((c) => c.sql === 'BEGIN').length,
      1,
      'replay must not open a second transaction',
    );
  });

  it('replays an accepted bid even when the lot has since closed', async () => {
    // The legit retry landing post-close must see idempotent success, not
    // NO_CURRENT_LOT — the durable row wins over the lot-state gate.
    const clientBidId = '22222222-2222-2222-2222-222222222222';
    const store = makeBidStore();
    store.bidsByKey.set(`user-1:${clientBidId}`, {
      id: 'bid-original',
      session_id: 'sess-1',
      listing_id: 'listing-1',
      lot_number: 1,
      lot_id: 'lot_sess-1',
      bidder_id: 'user-1',
      amount: '60',
      created_at: new Date().toISOString(),
    });

    // No open lot exists anymore — the transaction would fail NO_CURRENT_LOT.
    const { client, clientQueries } = createMockClient({
      selectForUpdate: async () => ({ rows: [] }),
    });
    const db = createMockDb(client, SESSION_ROW(), null, store.findBid);
    const { app, handlers } = createMockApp();
    const deps = createDeps(db);
    deps.app = app;
    registerStreamingRoutes(deps);

    const { result } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/bids',
      { sessionId: 'sess-1' },
      { amount: 60, clientBidId },
    );
    const body = result as { ok: boolean; idempotent: boolean; bid: { id: string } };
    assert.equal(body.ok, true);
    assert.equal(body.idempotent, true);
    assert.equal(body.bid.id, 'bid-original');
    assert.equal(
      clientQueries.length,
      0,
      'replay must resolve before BEGIN — the lot-state gate is never reached',
    );
  });

  it('does not replay another bidder\'s clientBidId — a separate bid is inserted', async () => {
    // Dedupe is scoped to (bidder_id, client_bid_id): bidder-b reusing
    // bidder-a's key must place their own bid, not receive bidder-a's success.
    const clientBidId = '33333333-3333-3333-3333-333333333333';
    const store = makeBidStore();
    store.bidsByKey.set(`bidder-a:${clientBidId}`, {
      id: 'bid-of-a',
      session_id: 'sess-1',
      listing_id: 'listing-1',
      lot_number: 1,
      lot_id: 'lot_sess-1',
      bidder_id: 'bidder-a',
      amount: '55',
      created_at: new Date().toISOString(),
    });

    const { client, clientQueries } = createMockClient({
      selectForUpdate: async () => ({
        rows: [LIVE_LOT_ROW({ high_bid_minor: 5000, min_increment_minor: 100 })],
      }),
      insertBid: async (args) => {
        store.recordInsert(args);
        return { rows: [] };
      },
      updatePrice: async (args) => ({
        rows: [LOT_ROW({ current_price: String(args[1]), bid_count: 2 })],
      }),
    });
    const db = createMockDb(client, SESSION_ROW(), LOT_ROW(), store.findBid);
    const { app, handlers } = createMockApp();
    const deps = createDeps(db);
    deps.app = app;
    registerStreamingRoutes(deps);

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/bids',
      { sessionId: 'sess-1' },
      { amount: 60, clientBidId },
      { userId: 'bidder-b' },
    );
    assert.equal(reply._sentCode, 201);
    assert.equal(
      (result as { idempotent?: boolean }).idempotent,
      undefined,
      'a foreign clientBidId must not be reported as a replay',
    );
    const inserts = clientQueries.filter((c) =>
      c.sql.includes('INSERT INTO live_shopping_bids'),
    );
    assert.equal(inserts.length, 1, 'bidder-b gets their own bid row');
    assert.equal(inserts[0].args[4], 'bidder-b');
    assert.equal(inserts[0].args[7], clientBidId);
  });

  it('resolves the durable row when a concurrent retry wins the INSERT race', async () => {
    // Pre-check missed (the other request had not committed yet); the INSERT
    // then hits the partial unique index (23505). Roll back and replay the
    // committed row instead of surfacing a raw constraint error.
    const clientBidId = '44444444-4444-4444-4444-444444444444';
    const committedRow = {
      id: 'bid-race-winner',
      session_id: 'sess-1',
      listing_id: 'listing-1',
      lot_number: 1,
      lot_id: 'lot_sess-1',
      bidder_id: 'user-1',
      amount: '60',
      created_at: new Date().toISOString(),
    };
    let committed = false;

    const { client, clientQueries } = createMockClient({
      selectForUpdate: async () => ({ rows: [LIVE_LOT_ROW()] }),
      insertBid: async () => {
        committed = true;
        throw Object.assign(new Error('duplicate key value'), { code: '23505' });
      },
    });
    const db = createMockDb(client, SESSION_ROW(), LOT_ROW(), async (args) =>
      committed && args[0] === 'user-1' && args[1] === clientBidId
        ? { rows: [committedRow] }
        : { rows: [] },
    );
    const { app, handlers } = createMockApp();
    const deps = createDeps(db);
    deps.app = app;
    registerStreamingRoutes(deps);

    const { result } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/bids',
      { sessionId: 'sess-1' },
      { amount: 60, clientBidId },
    );
    const body = result as { ok: boolean; idempotent: boolean; bid: { id: string } };
    assert.equal(body.ok, true);
    assert.equal(body.idempotent, true);
    assert.equal(body.bid.id, 'bid-race-winner');
    assert.ok(
      clientQueries.some((c) => c.sql === 'ROLLBACK'),
      'the aborted transaction must roll back before the client is released',
    );
  });
});

// ── 4. BID_TOO_LOW rejection ─────────────────────────────────────────────────

describe('BID_TOO_LOW rejection', () => {
  it('rejects a bid at or below the locked price with 422 and ROLLBACK', async () => {
    const { handlers, clientQueries, releaseCount } = setup({
      lotRow: LOT_ROW({ current_price: '50' }),
      clientOptions: {
        selectForUpdate: async () => ({ rows: [LIVE_LOT_ROW({ high_bid_minor: 5000, min_increment_minor: 100 })] }),
      },
    });

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/bids',
      { sessionId: 'sess-1' },
      { amount: 45 },
    );

    assert.equal(reply._sentCode, 422);
    const body = result as { ok: boolean; code: string; currentPrice: number };
    assert.equal(body.ok, false);
    assert.equal(body.code, 'BID_TOO_LOW');
    assert.equal(body.currentPrice, 50);

    // ROLLBACK must be issued before returning.
    const rollbackIdx = clientQueries.findIndex((c) => c.sql === 'ROLLBACK');
    assert.ok(rollbackIdx > -1, 'BID_TOO_LOW must ROLLBACK');

    // No INSERT or UPDATE should have run.
    assert.ok(
      !clientQueries.some((c) => c.sql.includes('INSERT INTO live_shopping_bids')),
      'must not INSERT on a too-low bid',
    );
    assert.ok(
      !clientQueries.some((c) => c.sql.includes('UPDATE live_shopping_current_lots')),
      'must not UPDATE price on a too-low bid',
    );

    // Client still released in finally.
    assert.equal(releaseCount(), 1);
  });
});

// ── 5. Serialization conflict returns BID_CONFLICT ───────────────────────────

describe('serialization conflict returns BID_CONFLICT', () => {
  it('maps a COMMIT failure with SQLSTATE 40001 to 409 BID_CONFLICT', async () => {
    const conflictError = Object.assign(new Error('could not serialize access'), {
      code: '40001',
    });

    const { handlers, releaseCount } = setup({
      clientOptions: {
        selectForUpdate: async () => ({ rows: [LOT_ROW({ current_price: '50' })] }),
        updatePrice: async (args) => ({
          rows: [LOT_ROW({ current_price: String(args[1]), bid_count: 1 })],
        }),
        commit: async () => {
          throw conflictError;
        },
      },
    });

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/bids',
      { sessionId: 'sess-1' },
      { amount: 60 },
    );

    assert.equal(reply._sentCode, 409);
    const body = result as { ok: boolean; error: string; code: string };
    assert.equal(body.ok, false);
    assert.equal(body.error, 'BID_CONFLICT');
    assert.equal(body.code, 'BID_CONFLICT');

    // The client must still be released despite the thrown COMMIT.
    assert.equal(releaseCount(), 1);
  });

  it('maps a deadlock SQLSTATE 40P01 to 409 BID_CONFLICT', async () => {
    const deadlockError = Object.assign(new Error('deadlock detected'), {
      code: '40P01',
    });

    const { handlers, releaseCount } = setup({
      clientOptions: {
        selectForUpdate: async () => ({ rows: [LOT_ROW({ current_price: '50' })] }),
        updatePrice: async (args) => ({
          rows: [LOT_ROW({ current_price: String(args[1]), bid_count: 1 })],
        }),
        commit: async () => {
          throw deadlockError;
        },
      },
    });

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/bids',
      { sessionId: 'sess-1' },
      { amount: 60 },
    );

    assert.equal(reply._sentCode, 409);
    assert.equal((result as { code: string }).code, 'BID_CONFLICT');
    assert.equal(releaseCount(), 1);
  });
});

// ── 6. Viewer count not incremented on token issuance ────────────────────────

describe('viewer count not incremented on token issuance', () => {
  it('does not UPDATE viewer_count and tracks membership in-memory', async () => {
    // Use a unique session/user so the module-level activeViewersBySession map
    // is not polluted by other tests.
    const sessionId = 'sess-token-6';
    const userId = 'viewer-6';
    const sessionRow = SESSION_ROW({
      id: sessionId,
      host_user_id: 'host-6',
      status: 'live',
      viewer_count: 7,
    });

    const { client } = createMockClient({});
    const db = createMockDb(client, sessionRow, null);
    const { app, handlers } = createMockApp();
    const deps = createDeps(db);
    deps.app = app;
    registerStreamingRoutes(deps);

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:roomId/token',
      { roomId: sessionId },
      { role: 'viewer' },
      { userId, role: 'viewer' },
    );

    assert.equal(reply._sentCode, 200);
    assert.equal((result as { ok: boolean }).ok, true);

    // No query against the primary pool may increment viewer_count.
    const viewerIncrementCalls = db.queryCalls.filter((c) =>
      c.sql.includes('viewer_count = viewer_count + 1'),
    );
    assert.equal(
      viewerIncrementCalls.length,
      0,
      'token issuance must not increment viewer_count in DB',
    );

    // Membership is recorded in-memory: a subsequent leave for this user must
    // proceed to the decrement UPDATE (proving the user was added to the set).
    const leaveResult = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/leave',
      { sessionId },
      {},
      { userId, role: 'viewer' },
    );
    const leaveBody = leaveResult.result as { ok: boolean };
    assert.equal(leaveBody.ok, true);

    const decrementCalls = db.queryCalls.filter((c) =>
      c.sql.includes('viewer_count = GREATEST(0, viewer_count - 1)'),
    );
    assert.equal(
      decrementCalls.length,
      1,
      'leave after token issuance must decrement viewer_count (proves set membership)',
    );
  });
});

// ── 7. Leave route requires membership ───────────────────────────────────────

describe('leave route requires membership', () => {
  it('does not decrement viewer_count for a user not in activeViewersBySession', async () => {
    const sessionId = 'sess-leave-7';
    const userId = 'lonely-viewer-7';
    const sessionRow = SESSION_ROW({
      id: sessionId,
      host_user_id: 'host-7',
      status: 'live',
      viewer_count: 3,
    });

    const { client } = createMockClient({});
    const db = createMockDb(client, sessionRow, null);
    const { app, handlers } = createMockApp();
    const deps = createDeps(db);
    deps.app = app;
    registerStreamingRoutes(deps);

    // The user never obtained a token, so they are not in the in-memory set.
    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/leave',
      { sessionId },
      {},
      { userId, role: 'viewer' },
    );

    assert.equal(reply._sentCode, 200);
    const body = result as { ok: boolean; viewerCount: number };
    assert.equal(body.ok, true);
    assert.equal(body.viewerCount, 3, 'must return the unchanged viewer_count');

    const decrementCalls = db.queryCalls.filter((c) =>
      c.sql.includes('viewer_count = GREATEST(0, viewer_count - 1)'),
    );
    assert.equal(
      decrementCalls.length,
      0,
      'leave for a non-member must not decrement viewer_count',
    );
  });

  it('does not decrement viewer_count for the host', async () => {
    const sessionId = 'sess-leave-host';
    const hostUserId = 'host-7b';
    const sessionRow = SESSION_ROW({
      id: sessionId,
      host_user_id: hostUserId,
      status: 'live',
      viewer_count: 4,
    });

    const { client } = createMockClient({});
    const db = createMockDb(client, sessionRow, null);
    const { app, handlers } = createMockApp();
    const deps = createDeps(db);
    deps.app = app;
    registerStreamingRoutes(deps);

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/leave',
      { sessionId },
      {},
      { userId: hostUserId, role: 'host' },
    );

    assert.equal(reply._sentCode, 200);
    assert.equal((result as { viewerCount: number }).viewerCount, 4);

    const decrementCalls = db.queryCalls.filter((c) =>
      c.sql.includes('viewer_count = GREATEST(0, viewer_count - 1)'),
    );
    assert.equal(decrementCalls.length, 0, 'host leave must not decrement');
  });
});

// ── 6. Mid-transaction re-pin cannot poison the new projection row ───────────
//
// The bid transaction's locking SELECT takes `FOR UPDATE OF l` — it locks
// the live_lots row, NOT the projection — and the pin route
// (PUT /streaming/sessions/:sessionId/current-lot) commits without ever
// touching live_lots. A host re-pin can therefore land between the bid's
// locked-lot SELECT and its projection UPDATE. The projection UPDATE must
// bind the locked lot's listing_id (mirroring the buy-now guard in
// liveLotEngine.ts, "Harmless no-op when the pin has already moved on")
// so a stale bid no-ops instead of stamping the outgoing lot's price,
// bid count and high bidder onto the freshly pinned lot's row — phantom
// state every cold projection reader (GET /current-lot, resnapshots,
// entitled re-reads, same-lot re-pins) would render.
//
// The fake below emulates real DB WHERE semantics against shared row
// state: the projection UPDATE applies only when the session matches AND,
// when the statement carries a listing_id predicate, the bound listing
// equals the row's listing_id. Against an un-predicated projection write
// this test fails — the phantom state lands on the shared row.

describe('Mid-transaction re-pin cannot poison the projection row', () => {
  it('guards the projection UPDATE with the locked lot listing and no-ops after a re-pin', async () => {
    // The locked lot the bid targets — listing-1, what the bidder saw.
    const lockedLot = LIVE_LOT_ROW({
      id: 'lot-1',
      listing_id: 'listing-1',
      lot_number: 1,
      start_price_minor: 0,
      high_bid_minor: 0,
      high_bidder_id: null,
      min_increment_minor: 100,
      buy_now_price_minor: null,
      closes_at: null,
      seller_id: 'seller-1',
      listing_status: 'active',
    });

    // Shared DB row: the host's re-pin has committed mid-transaction, so
    // the session's projection now points at listing-2 with fresh state.
    const projectionRow: {
      session_id: string;
      listing_id: string;
      lot_number: number;
      current_price: string;
      bid_count: number;
      status: string;
      high_bidder_id: string | null;
      winner_id: string | null;
      updated_at: string;
    } = {
      session_id: 'sess-1',
      listing_id: 'listing-2',
      lot_number: 2,
      current_price: '0',
      bid_count: 0,
      status: 'open',
      high_bidder_id: null,
      winner_id: null,
      updated_at: new Date().toISOString(),
    };
    const ledgerInserts: Record<string, unknown>[] = [];
    let released = 0;

    const clientQueries: QueryCall[] = [];
    const client: PoolClient = {
      query: async (sql: string, args: unknown[] = []) => {
        clientQueries.push({ sql, args });
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return { rows: [] };
        }
        if (sql.includes('FOR UPDATE') && sql.includes('live_lots')) {
          return { rows: [{ ...lockedLot, due_now: false }] };
        }
        if (sql.includes('INSERT INTO live_shopping_bids')) {
          ledgerInserts.push({
            id: args[0],
            session_id: args[1],
            listing_id: args[2],
            lot_number: args[3],
            bidder_id: args[4],
            amount: String(args[5]),
            lot_id: args[6],
          });
          return { rows: [] };
        }
        if (sql.includes('FROM live_shopping_bids')) {
          // Armed-ceiling read — no prior bids on lot-1.
          return { rows: [] };
        }
        if (sql.includes('UPDATE live_lots')) {
          return { rows: [] };
        }
        if (sql.includes('UPDATE live_shopping_current_lots')) {
          // Emulates the real DB's WHERE against the shared row.
          const sessionMatches = String(args[0]) === projectionRow.session_id;
          const listingPredicate = sql.match(/listing_id\s*=\s*\$(\d+)/);
          const listingMatches =
            listingPredicate === null ||
            args[Number(listingPredicate[1]) - 1] === projectionRow.listing_id;
          if (!sessionMatches || !listingMatches) {
            return { rows: [] };
          }
          projectionRow.current_price = String(
            Math.max(Number(projectionRow.current_price), Number(args[1])),
          );
          projectionRow.bid_count =
            Number(projectionRow.bid_count) + Number(args[2]);
          projectionRow.high_bidder_id = args[3] == null
            ? null
            : String(args[3]);
          return { rows: [{ ...projectionRow }] };
        }
        if (sql.includes('FROM live_shopping_current_lots')) {
          // In-transaction projection read — READ COMMITTED: the
          // committed re-pin is visible to it.
          return { rows: [{ ...projectionRow }] };
        }
        return { rows: [] };
      },
      release: () => {
        released++;
      },
    };

    const db: MockDb = {
      queryCalls: [],
      query: async (sql: string) => {
        if (sql.includes('live_shopping_sessions')) return { rows: [SESSION_ROW()] };
        if (sql.includes('live_shopping_bids')) return { rows: [] };
        if (sql.includes('FROM users')) return { rows: [] };
        return { rows: [] };
      },
      connect: async () => client,
    };

    const { app, handlers } = createMockApp();
    const deps = createDeps(db);
    deps.app = app;
    registerStreamingRoutes(deps);

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/bids',
      { sessionId: 'sess-1' },
      { amount: 60 },
    );

    // The bid is legitimately accepted against the locked lot — the
    // ledger is the truth and money is never mis-settled either way.
    assert.equal(reply._sentCode, 201);
    const body = result as {
      ok: boolean;
      isHighBidder: boolean;
      bid: { id: string; listingId: string };
      lot: {
        listingId: string;
        currentPrice: number;
        bidCount: number;
        highBidderId: string | null;
      };
    };
    assert.equal(body.ok, true);

    // Contract: the projection UPDATE binds the locked lot's listing_id
    // in its WHERE clause, and the bound value is that lot's listing —
    // resolved from the statement's own placeholder, not a fixed index.
    const projUpdate = clientQueries.find((c) =>
      c.sql.includes('UPDATE live_shopping_current_lots'),
    );
    assert.ok(projUpdate, 'projection UPDATE must be issued');
    assert.match(
      projUpdate.sql,
      /WHERE[\s\S]*\blisting_id\s*=\s*\$\d+/,
      'projection UPDATE must carry a listing_id predicate (re-pin safety)',
    );
    const boundIndex = Number(
      projUpdate.sql.match(/listing_id\s*=\s*\$(\d+)/)![1],
    );
    assert.equal(
      projUpdate.args[boundIndex - 1],
      'listing-1',
      'the predicate must bind the LOCKED lot listing, not the pinned one',
    );

    // The bid is durably recorded against the lot it was placed on.
    assert.equal(ledgerInserts.length, 1);
    assert.equal(ledgerInserts[0].lot_id, 'lot-1');
    assert.equal(ledgerInserts[0].listing_id, 'listing-1');

    // The phantom guard: the shared projection row keeps the new pin's
    // truth — no outgoing-lot price, count or leader lands on it. (Fails
    // against the pre-fix session-only WHERE, which applied the write.)
    assert.equal(projectionRow.listing_id, 'listing-2');
    assert.equal(Number(projectionRow.current_price), 0);
    assert.equal(projectionRow.bid_count, 0);
    assert.equal(projectionRow.high_bidder_id, null);

    // The response is honest about both facts: the bid belongs to
    // listing-1 (its ledger row), while the session's current lot is the
    // new pin — with no phantom price or leader on it.
    assert.equal(body.bid.listingId, 'listing-1');
    assert.equal(body.isHighBidder, true, 'the caller leads the lot they bid on');
    assert.equal(body.lot.listingId, 'listing-2');
    assert.equal(body.lot.currentPrice, 0);
    assert.equal(body.lot.bidCount, 0);
    assert.equal(body.lot.highBidderId, null);

    // The transaction committed and the client was released.
    assert.ok(
      clientQueries.some((c) => c.sql === 'COMMIT'),
      'the accepted bid must commit',
    );
    assert.equal(released, 1);
  });
});
