// Live-lot server timing — tests for the open deadline, the auto-close sweep
// and the bounded anti-snipe extension in the in-stream bid endpoint.
//
// Coverage:
//   - POST /lots/:lotId/open stamps closes_at from durationSeconds
//   - sweepDueLiveLots closes due lots through the shared closeLiveLot path
//     (sold above reserve / passed otherwise) and skips non-due rows by SQL
//   - closeLiveLot refuses non-open lots (LOT_NOT_CLOSABLE)
//   - bid inside the 30s window extends closes_at by 30s and writes
//     lot.extension to live_lot_events
//   - bid outside the window does not extend
//   - extension cap (5) blocks further extensions
//   - bid at/after closes_at is rejected (LOT_BIDDING_CLOSED) even though the
//     lot row still reads 'open' — the deadline is authoritative
//   - auto_close re-verifies closes_at under the lock (LOT_NOT_DUE) so a
//     pre-deadline anti-snipe extension is never truncated by the sweep
//   - a failing lot is isolated — the sweep reports it and keeps going
//   - re-opening a passed lot resets high bid / winner / extension state
//   - settlement charges the winning bid (high_bid_minor), not the list price
//   - the lot seller cannot bid on their own lot (SELLER_RESTRICTED)
//   - the first bid must clear start_price (BID_TOO_LOW floor)
//
// Uses `node:test` with mock Fastify/pg per the codebase test runner
// (mirrors bidTransaction.test.ts).

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Substitute no-op modules for the realtime transport (Redis) and the order
// chat-card emitter (db pool + message encryption) before the dynamic import
// so the lot engine can be exercised without infrastructure. The realtime
// stub CAPTURES events (the privacy locks below assert on the shared-topic
// payloads); the chat-card emitter stays a no-op.
const loaderSource = [
  'export async function load(url, context, nextLoad) {',
  "  if (url.includes('/lib/realtime')) {",
  '    return {',
  '      format: "module",',
  "      source: 'globalThis.__capturedRealtime = globalThis.__capturedRealtime || []; export async function publishRealtimeEvent(e) { globalThis.__capturedRealtime.push(e); return 0; }',",
  '      shortCircuit: true,',
  '    };',
  '  }',
  "  if (url.includes('/lib/orderChatCards')) {",
  '    return {',
  '      format: "module",',
  "      source: 'export async function emitOrderCommerceCard() { return null; }',",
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

const {
  registerLiveLotEngineRoutes,
  closeLiveLot,
  sweepDueLiveLots,
  LIVE_LOT_ANTI_SNIPE_WINDOW_MS,
  LIVE_LOT_ANTI_SNIPE_EXTENSION_SECONDS,
  LIVE_LOT_ANTI_SNIPE_MAX_EXTENSIONS,
} = await import('../routes/liveLotEngine.js');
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

// ── Row factories ────────────────────────────────────────────────────────────

const SESSION_ROW = (overrides: Record<string, unknown> = {}) => ({
  id: 'sess-1',
  title: 'Live auction',
  host_user_id: 'host-1',
  status: 'live',
  ...overrides,
});

const LIVE_LOT_ROW = (overrides: Record<string, unknown> = {}) => ({
  id: 'lot-1',
  session_id: 'sess-1',
  listing_id: 'listing-1',
  lot_number: 1,
  position: 0,
  status: 'open',
  currency: 'GBP',
  start_price_minor: '0',
  reserve_price_minor: null,
  min_increment_minor: '100',
  high_bid_id: null,
  high_bid_minor: '5000',
  high_bidder_id: 'bidder-1',
  winner_id: null,
  order_id: null,
  version: 1,
  opens_at: new Date().toISOString(),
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

const CURRENT_LOT_ROW = (overrides: Record<string, unknown> = {}) => ({
  session_id: 'sess-1',
  listing_id: 'listing-1',
  lot_number: 1,
  current_price: '50',
  bid_count: 0,
  high_bidder_id: null,
  updated_at: new Date().toISOString(),
  lot_closes_at: null,
  lot_extension_count: 0,
  ...overrides,
});

// ── Mock Fastify app ─────────────────────────────────────────────────────────

function createMockApp() {
  const handlers = new Map<string, RouteHandler>();
  const capture = (path: string, optsOrHandler: unknown, maybeHandler?: RouteHandler) => {
    handlers.set(path, maybeHandler ?? (optsOrHandler as RouteHandler));
  };
  const app = {
    post: (p: string, o: unknown, h?: RouteHandler) => capture(p, o, h),
    get: (p: string, o: unknown, h?: RouteHandler) => capture(p, o, h),
    put: (p: string, o: unknown, h?: RouteHandler) => capture(p, o, h),
    delete: (p: string, o: unknown, h?: RouteHandler) => capture(p, o, h),
    patch: (p: string, o: unknown, h?: RouteHandler) => capture(p, o, h),
  };
  return { app, handlers };
}

function createMockReply(): MockReply {
  const reply: MockReply = { _sentCode: 200, code: () => reply };
  reply.code = (c: number) => {
    reply._sentCode = c;
    return reply;
  };
  return reply;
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
  const result = await handler({ params, body, authUser }, reply);
  return { result, reply };
}

const createApiError = (code: string, message: string) =>
  Object.assign(new Error(message), { code });
const resolveUser = (request: CapturedRequest) =>
  request.authUser?.userId ?? 'user-1';

// ── Captured realtime events (the lib/realtime stub above) ──────────────────

type CapturedEvent = {
  topic: string;
  type: string;
  payload: Record<string, unknown>;
};

const capturedEvents = (): CapturedEvent[] =>
  (globalThis as { __capturedRealtime?: CapturedEvent[] }).__capturedRealtime ?? [];

const resetCapturedEvents = () => {
  (globalThis as { __capturedRealtime?: CapturedEvent[] }).__capturedRealtime = [];
};

const eventsFor = (sessionId: string, type: string): CapturedEvent[] =>
  capturedEvents().filter(
    (e) => e.type === type && e.topic === `live.session:${sessionId}`,
  );

// ── Engine-route client mock ─────────────────────────────────────────────────
// Routes the per-transaction queries the engine issues (BEGIN, FOR UPDATE
// lock on live_lots, UPDATE ... RETURNING *, live_lot_events INSERT, COMMIT).

function createEngineClient(lotRows: Record<string, unknown>[]) {
  const queries: QueryCall[] = [];
  const lotById = new Map(lotRows.map((r) => [String(r.id), r]));
  const closed: Record<string, unknown>[] = [];
  const client: PoolClient = {
    query: async (sql: string, args: unknown[] = []) => {
      queries.push({ sql, args });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('FROM live_lots') && sql.includes('FOR UPDATE')) {
        const row = lotById.get(String(args[0]));
        if (!row) return { rows: [] };
        // Mirror the `(closes_at IS NOT NULL AND closes_at <= NOW()) AS
        // due_now` column the closeLiveLot lock select computes on the DB
        // clock.
        const closesAt = row.closes_at ? Date.parse(String(row.closes_at)) : null;
        return {
          rows: [{ ...row, due_now: closesAt !== null && closesAt <= Date.now() }],
        };
      }
      // closeLiveLot's transition sets status from a bound parameter
      // (`SET status = $2`); the re-open transition sets the 'open' literal
      // plus the bid-state resets — `winner_id` alone no longer
      // discriminates because re-open clears it too.
      if (sql.includes('UPDATE live_lots') && sql.includes('SET status = $2')) {
        const row = lotById.get(String(args[0]))!;
        const updated = {
          ...row,
          status: String(args[1]),
          winner_id: (args[2] as string | null) ?? null,
          closed_at: new Date().toISOString(),
          version: Number(row.version) + 1,
        };
        lotById.set(String(args[0]), updated);
        closed.push(updated);
        return { rows: [updated] };
      }
      if (sql.includes('UPDATE live_lots') && sql.includes('opens_at')) {
        const row = lotById.get(String(args[0]))!;
        const updated = {
          ...row,
          status: 'open',
          opens_at: new Date().toISOString(),
          closes_at: args[1] ?? null,
          // Re-open resets every trace of the previous bidding round.
          high_bid_id: null,
          high_bid_minor: '0',
          high_bidder_id: null,
          winner_id: null,
          order_id: null,
          closed_at: null,
          extension_count: 0,
          version: Number(row.version) + 1,
        };
        lotById.set(String(args[0]), updated);
        return { rows: [updated] };
      }
      if (sql.includes('UPDATE live_lots')) {
        return { rows: [] };
      }
      // The open route re-verifies the lot's listing is still
      // auction-eligible before opening a bidding window; the schedule
      // route locks the same row for the immutable snapshot (postage
      // fields ride along from migration 359) and checks the host owns
      // it — the row carries the host's id, as the real query always
      // returns seller_id.
      if (sql.includes('FROM listings')) {
        return {
          rows: [{
            id: 'listing-1',
            seller_id: 'host-1',
            status: 'active',
            shipping_payer: 'seller',
            shipping_method: 'tracked',
            postage_free_shipping: false,
          }],
        };
      }
      if (sql.includes('INSERT INTO live_lots')) {
        // Reflect RETURNING * on the schedule insert — the args bind
        // (id, session, listing, lot_number, position, currency, start,
        // reserve, buy_now, min_increment).
        return {
          rows: [LIVE_LOT_ROW({
            id: String(args[0]),
            status: 'scheduled',
            opens_at: null,
            high_bid_minor: '0',
            high_bidder_id: null,
            lot_number: Number(args[3]),
            position: Number(args[4]),
          })],
        };
      }
      if (sql.includes('INSERT INTO live_lot_snapshots')) {
        return { rows: [] };
      }
      return { rows: [] };
    },
    release: () => {},
  };
  return { client, queries, closed, lotById };
}

function createEngineDb(client: PoolClient, opts: {
  dueLotIds?: { id: string; session_id: string }[];
  sessionRow?: Record<string, unknown> | null;
  /** Rows served to the GET /lots list + single-lot reads. */
  lotRows?: Record<string, unknown>[];
  snapshotRows?: Record<string, unknown>[];
  /** Joined ledger rows served to the bid-history / highBid reads (the
   *  test supplies the users-joined username column directly). */
  reservationRows?: Record<string, unknown>[];
  /** Served to the lot-list checkout-hold read, keyed by order id — including the
   *  `reservation_expired` judgement the statement computes on the DB clock. */
  bidRows?: Record<string, unknown>[];
} = {}) {
  const queries: QueryCall[] = [];
  const db = {
    query: async (sql: string, args: unknown[] = []) => {
      queries.push({ sql, args });
      // The open-lot path asks the database for its own instant before it
      // builds or validates a deadline (readDatabaseNow, lib/auctionClock.ts).
      // The fake answers that the way Postgres does.
      if (sql.includes('SELECT NOW()::timestamptz AS now')) {
        return { rows: [{ now: new Date() }] };
      }
      if (sql.includes('FROM live_lots') && sql.includes("closes_at <= NOW()")) {
        return { rows: opts.dueLotIds ?? [] };
      }
      if (sql.includes('live_shopping_sessions')) {
        return { rows: opts.sessionRow === null ? [] : [opts.sessionRow ?? SESSION_ROW()] };
      }
      if (sql.includes('live_lot_snapshots')) {
        return { rows: opts.snapshotRows ?? [] };
      }
      if (sql.includes('FROM live_shopping_bids')) {
        return { rows: opts.bidRows ?? [] };
      }
      if (sql.includes('FROM listing_checkout_reservations')) {
        return { rows: opts.reservationRows ?? [] };
      }
      if (sql.includes('FROM live_lots')) {
        return { rows: opts.lotRows ?? [] };
      }
      return { rows: [] };
    },
    connect: async () => client,
  };
  return { db, queries };
}

// ── Streaming bid-route mock ─────────────────────────────────────────────────

function createBidClient(opts: {
  lot: Record<string, unknown>;
  extensionRow?: Record<string, unknown> | null;
  currentLot?: Record<string, unknown>;
  /** The incumbent's top accepted ledger row the armed-ceiling read
   *  returns (migration 358) — null means the lot has no prior bids. */
  topBidRow?: Record<string, unknown> | null;
}) {
  const queries: QueryCall[] = [];
  const client: PoolClient = {
    query: async (sql: string, args: unknown[] = []) => {
      queries.push({ sql, args });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('FROM live_lots') && sql.includes('FOR UPDATE')) {
        // Mirror the `(l.closes_at IS NOT NULL AND l.closes_at <= NOW()) AS
        // due_now` column the pinned-lot lock computes on the DB clock, so a
        // lot whose deadline has passed is due here the way the database says
        // it is - the post-deadline bid assertions below stay real.
        const closesAt = opts.lot.closes_at ? Date.parse(String(opts.lot.closes_at)) : null;
        return {
          rows: [{ ...opts.lot, due_now: closesAt !== null && closesAt <= Date.now() }],
        };
      }
      if (sql.includes('FROM live_shopping_current_lots')) {
        return { rows: opts.currentLot ? [opts.currentLot] : [CURRENT_LOT_ROW()] };
      }
      // Armed-ceiling read (migration 358): the top accepted ledger row.
      if (sql.includes('FROM live_shopping_bids') && sql.includes('max_bid_gbp')) {
        return { rows: opts.topBidRow ? [opts.topBidRow] : [] };
      }
      if (sql.includes('SELECT id FROM live_shopping_bids')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO live_shopping_bids')) {
        return { rows: [] };
      }
      if (sql.includes('UPDATE live_lots') && sql.includes('make_interval')) {
        return { rows: opts.extensionRow ? [opts.extensionRow] : [] };
      }
      if (sql.includes('UPDATE live_lots')) {
        return { rows: [] };
      }
      if (sql.includes('UPDATE live_shopping_current_lots')) {
        return { rows: [CURRENT_LOT_ROW({ current_price: String(args[1]), bid_count: 1 })] };
      }
      return { rows: [] };
    },
    release: () => {},
  };
  return { client, queries };
}

function setupBidRoute(client: PoolClient, opts: {
  /** Durable row the clientBidId replay lookup returns. */
  priorBidRow?: Record<string, unknown>;
  /** Joined users rows for the masked-handle lookups — keyed by id. */
  userRows?: { id: string; username: string | null }[];
  /** Captures queueUserNotification calls (live_outbid fan-out). */
  notifications?: Record<string, unknown>[];
} = {}) {
  const { app, handlers } = createMockApp();
  const db = {
    query: async (sql: string, args: unknown[] = []) => {
      if (sql.includes('live_shopping_sessions')) return { rows: [SESSION_ROW()] };
      if (sql.includes('FROM live_shopping_bids')) {
        return { rows: opts.priorBidRow ? [opts.priorBidRow] : [] };
      }
      if (sql.includes('live_shopping_current_lots')) return { rows: [CURRENT_LOT_ROW()] };
      // Masked-handle reads: ANY($1) covers the post-commit placer+leader
      // lookup; `WHERE id = $1` is the clientBidId replay lookup.
      if (sql.includes('FROM users')) {
        const all = opts.userRows ?? [];
        if (sql.includes('ANY($1')) {
          const ids = (args[0] as string[]) ?? [];
          return { rows: all.filter((u) => ids.includes(u.id)) };
        }
        return { rows: all.filter((u) => u.id === args[0]) };
      }
      return { rows: [] };
    },
    connect: async () => client,
  };
  registerStreamingRoutes({
    app: app as never,
    db: db as never,
    createApiError: createApiError as never,
    resolveAuthenticatedUserId: resolveUser as never,
    queueUserNotification: (async (input: Record<string, unknown>) => {
      opts.notifications?.push(input);
      return `evt_${opts.notifications?.length ?? 0}`;
    }) as never,
  });
  return { handlers };
}

// ── 1. Open stamps closes_at ─────────────────────────────────────────────────

describe('open lot deadline', () => {
  it('sets closes_at = now + durationSeconds and returns it in the lot DTO', async () => {
    const scheduled = LIVE_LOT_ROW({ status: 'scheduled', opens_at: null });
    const engine = createEngineClient([scheduled]);
    const { db } = createEngineDb(engine.client);
    const { app, handlers } = createMockApp();
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 0) as never,
    });

    const before = Date.now();
    const { result } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/lots/:lotId/open',
      { sessionId: 'sess-1', lotId: 'lot-1' },
      { durationSeconds: 60 },
      { userId: 'host-1' },
    );
    const lot = (result as { lot: { closesAt: string; status: string } }).lot;
    assert.equal(lot.status, 'open');
    assert.ok(lot.closesAt, 'open must stamp closes_at');
    const closes = Date.parse(lot.closesAt);
    assert.ok(closes > before + 55_000 && closes <= before + 61_000,
      'closes_at should be ~60s out');

    // The UPDATE carried the computed deadline as a parameter.
    const update = engine.queries.find((q) => q.sql.includes('UPDATE live_lots'));
    assert.ok(update && update.args[1] instanceof Date, 'closes_at param must be a Date');
  });

  it('leaves closes_at NULL when neither closesAt nor durationSeconds is sent', async () => {
    const scheduled = LIVE_LOT_ROW({ status: 'scheduled', opens_at: null });
    const engine = createEngineClient([scheduled]);
    const { db } = createEngineDb(engine.client);
    const { app, handlers } = createMockApp();
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 0) as never,
    });

    const { result } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/lots/:lotId/open',
      { sessionId: 'sess-1', lotId: 'lot-1' },
      {},
      { userId: 'host-1' },
    );
    const lot = (result as { lot: { closesAt: string | null } }).lot;
    assert.equal(lot.closesAt, null, 'host-manual lots keep closes_at NULL');
  });
});

// ── 2. Shared close path ─────────────────────────────────────────────────────

describe('closeLiveLot', () => {
  it('closes an open lot as sold when high bid meets reserve', async () => {
    const lot = LIVE_LOT_ROW({
      reserve_price_minor: '4000',
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
    });
    const engine = createEngineClient([lot]);
    const { db } = createEngineDb(engine.client);

    const result = await closeLiveLot(db as never, {
      sessionId: 'sess-1',
      lotId: 'lot-1',
      actorId: 'host-1',
      reason: 'host',
    });
    assert.equal(result.closed, true);
    if (result.closed) {
      assert.equal(result.outcome, 'sold');
      assert.equal(result.winnerId, 'bidder-1');
    }
    const eventTypes = engine.queries
      .filter((q) => q.sql.includes('INSERT INTO live_lot_events'))
      .map((q) => String(q.args[3]));
    assert.deepEqual(eventTypes, ['lot.closed', 'lot.sold']);
  });

  it('closes as passed when bids exist but reserve is not met', async () => {
    const lot = LIVE_LOT_ROW({
      reserve_price_minor: '9000',
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
    });
    const engine = createEngineClient([lot]);
    const { db } = createEngineDb(engine.client);

    const result = await closeLiveLot(db as never, {
      sessionId: 'sess-1',
      lotId: 'lot-1',
      actorId: 'host-1',
      reason: 'host',
    });
    assert.equal(result.closed, true);
    if (result.closed) {
      assert.equal(result.outcome, 'passed');
      assert.equal(result.winnerId, null);
    }
  });

  it('refuses to close a terminal lot', async () => {
    const lot = LIVE_LOT_ROW({ status: 'sold' });
    const engine = createEngineClient([lot]);
    const { db } = createEngineDb(engine.client);

    const result = await closeLiveLot(db as never, {
      sessionId: 'sess-1',
      lotId: 'lot-1',
      actorId: null,
      reason: 'auto_close',
    });
    assert.equal(result.closed, false);
    if (!result.closed) {
      assert.equal(result.code, 'LOT_NOT_CLOSABLE');
      assert.equal(result.status, 'sold');
    }
    const statusUpdates = engine.queries.filter(
      (q) => q.sql.includes('UPDATE live_lots') && q.sql.includes('SET status'),
    );
    assert.equal(statusUpdates.length, 0, 'terminal lot must not be updated');
  });

  it('auto_close aborts when the locked row is no longer due (LOT_NOT_DUE)', async () => {
    // The due-scan saw closes_at <= NOW(), but a pre-deadline bid applied an
    // anti-snipe extension before the lock — the locked row now carries a
    // future deadline. The close must be abandoned, not truncate it.
    const lot = LIVE_LOT_ROW({
      closes_at: new Date(Date.now() + 30_000).toISOString(),
    });
    const engine = createEngineClient([lot]);
    const { db } = createEngineDb(engine.client);

    const result = await closeLiveLot(db as never, {
      sessionId: 'sess-1',
      lotId: 'lot-1',
      actorId: null,
      reason: 'auto_close',
    });
    assert.equal(result.closed, false);
    if (!result.closed) {
      assert.equal(result.code, 'LOT_NOT_DUE');
    }
    assert.ok(
      engine.queries.some((q) => q.sql === 'ROLLBACK'),
      'not-due close must roll back',
    );
    assert.equal(
      engine.queries.filter(
        (q) => q.sql.includes('UPDATE live_lots') && q.sql.includes('SET status'),
      ).length,
      0,
      'a not-due lot must not be transitioned',
    );
  });

  it('auto_close still closes a lot whose locked deadline has passed', async () => {
    const lot = LIVE_LOT_ROW({
      closes_at: new Date(Date.now() - 1_000).toISOString(),
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
    });
    const engine = createEngineClient([lot]);
    const { db } = createEngineDb(engine.client);

    const result = await closeLiveLot(db as never, {
      sessionId: 'sess-1',
      lotId: 'lot-1',
      actorId: null,
      reason: 'auto_close',
    });
    assert.equal(result.closed, true);
    if (result.closed) assert.equal(result.outcome, 'sold');
  });

  it('host close bypasses the deadline re-verify (manual close anytime)', async () => {
    const lot = LIVE_LOT_ROW({
      closes_at: new Date(Date.now() + 300_000).toISOString(),
    });
    const engine = createEngineClient([lot]);
    const { db } = createEngineDb(engine.client);

    const result = await closeLiveLot(db as never, {
      sessionId: 'sess-1',
      lotId: 'lot-1',
      actorId: 'host-1',
      reason: 'host',
    });
    assert.equal(result.closed, true, 'host must be able to close early');
  });
});

// ── 3. Auto-close sweep ──────────────────────────────────────────────────────

describe('sweepDueLiveLots', () => {
  it('closes each due lot through the shared close path and reports outcomes', async () => {
    const pastDeadline = new Date(Date.now() - 1_000).toISOString();
    const dueA = LIVE_LOT_ROW({
      id: 'lot-a',
      closes_at: pastDeadline,
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
      reserve_price_minor: '4000',
    });
    const dueB = LIVE_LOT_ROW({
      id: 'lot-b',
      closes_at: pastDeadline,
      high_bid_minor: '0',
      high_bidder_id: null,
    });
    const engine = createEngineClient([dueA, dueB]);
    const { db, queries } = createEngineDb(engine.client, {
      dueLotIds: [
        { id: 'lot-a', session_id: 'sess-1' },
        { id: 'lot-b', session_id: 'sess-1' },
      ],
    });

    const { closedLots } = await sweepDueLiveLots(db as never);
    assert.equal(closedLots.length, 2);
    assert.equal(closedLots[0].status, 'sold');
    assert.equal(closedLots[0].winnerId, 'bidder-1');
    assert.equal(closedLots[1].status, 'passed');
    assert.equal(closedLots[1].winnerId, null);

    // The due-scan itself filters closable statuses AND closes_at <= NOW() —
    // non-due and already-terminal rows never reach the close path.
    const scan = queries.find((q) => q.sql.includes('FROM live_lots'));
    assert.ok(scan);
    assert.ok(scan!.sql.includes("'open'"), 'scan covers open lots');
    assert.ok(scan!.sql.includes('closes_at <= NOW()'));
    assert.ok(scan!.sql.includes('closes_at IS NOT NULL'));
  });

  it('skips a due-scanned lot a racing closer already closed', async () => {
    // Scan reports the lot due, but the FOR UPDATE lock reveals it is
    // already 'sold' — closeLiveLot reports not-closed and the sweep moves on.
    const raced = LIVE_LOT_ROW({ id: 'lot-raced', status: 'sold' });
    const engine = createEngineClient([raced]);
    const { db } = createEngineDb(engine.client, {
      dueLotIds: [{ id: 'lot-raced', session_id: 'sess-1' }],
    });

    const { closedLots } = await sweepDueLiveLots(db as never);
    assert.equal(closedLots.length, 0);
  });

  it('skips a due-scanned lot whose deadline was extended before the lock', async () => {
    // The anti-snipe window: a bid committed pre-deadline pushed closes_at
    // out between the autocommit due-scan and the FOR UPDATE lock. The
    // close path must re-verify the deadline on the locked row and leave
    // the lot open rather than truncating the legitimate extension.
    const extended = LIVE_LOT_ROW({
      id: 'lot-ext',
      closes_at: new Date(Date.now() + 30_000).toISOString(),
    });
    const engine = createEngineClient([extended]);
    const { db } = createEngineDb(engine.client, {
      dueLotIds: [{ id: 'lot-ext', session_id: 'sess-1' }],
    });

    const { closedLots, failedLots } = await sweepDueLiveLots(db as never);
    assert.equal(closedLots.length, 0, 'extended lot must not be closed');
    assert.equal(failedLots.length, 0, 'a not-due skip is not a failure');
    assert.equal(
      engine.queries.filter(
        (q) => q.sql.includes('UPDATE live_lots') && q.sql.includes('SET status'),
      ).length,
      0,
      'no status transition may run for a not-due lot',
    );
  });

  it('isolates a failing lot so the rest of the sweep still closes', async () => {
    const pastDeadline = new Date(Date.now() - 1_000).toISOString();
    const good = LIVE_LOT_ROW({
      id: 'lot-good',
      closes_at: pastDeadline,
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
    });
    const engine = createEngineClient([good]);
    // Force the lock select to throw for the bad lot — the sweep must record
    // the failure and keep going instead of aborting the whole pass.
    const baseQuery = engine.client.query;
    engine.client.query = async (sql: string, args: unknown[] = []) => {
      if (
        sql.includes('FROM live_lots')
        && sql.includes('FOR UPDATE')
        && String(args[0]) === 'lot-bad'
      ) {
        throw new Error('lock timeout');
      }
      return baseQuery(sql, args);
    };
    const { db } = createEngineDb(engine.client, {
      dueLotIds: [
        { id: 'lot-bad', session_id: 'sess-1' },
        { id: 'lot-good', session_id: 'sess-1' },
      ],
    });

    const { closedLots, failedLots } = await sweepDueLiveLots(db as never);
    assert.equal(closedLots.length, 1);
    assert.equal(closedLots[0].lotId, 'lot-good');
    assert.equal(failedLots.length, 1);
    assert.equal(failedLots[0].lotId, 'lot-bad');
  });
});

// ── 4. Anti-snipe extension in the bid route ─────────────────────────────────

describe('anti-snipe extension', () => {
  const bidPath = '/streaming/sessions/:sessionId/bids';
  const bidParams = { sessionId: 'sess-1' };

  it('extends closes_at and writes lot.extension when the bid lands inside the window', async () => {
    const closesAt = new Date(Date.now() + LIVE_LOT_ANTI_SNIPE_WINDOW_MS - 5_000);
    const extendedClosesAt = new Date(closesAt.getTime() + LIVE_LOT_ANTI_SNIPE_EXTENSION_SECONDS * 1000);
    const lot = LIVE_LOT_ROW({ closes_at: closesAt.toISOString(), extension_count: 0 });
    const bidClient = createBidClient({
      lot,
      extensionRow: {
        closes_at: extendedClosesAt.toISOString(),
        extension_count: 1,
        version: 3,
      },
    });
    const { handlers } = setupBidRoute(bidClient.client);

    const { result, reply } = await invoke(handlers, bidPath, bidParams, { amount: 60 });
    assert.equal(reply._sentCode, 201);

    const extensionUpdate = bidClient.queries.find(
      (q) => q.sql.includes('make_interval'),
    );
    assert.ok(extensionUpdate, 'extension UPDATE must run inside the window');
    assert.ok(
      extensionUpdate!.sql.includes('closes_at = closes_at'),
      'extension must grow from the prior deadline, not reset from NOW()',
    );
    assert.equal(extensionUpdate!.args[1], LIVE_LOT_ANTI_SNIPE_EXTENSION_SECONDS);

    // The route writes 'lot.extension' as a SQL literal; the params are
    // (id, lot_id, session_id, version, actor_id, payload).
    const eventInserts = bidClient.queries.filter(
      (q) => q.sql.includes('INSERT INTO live_lot_events'),
    );
    assert.equal(eventInserts.length, 1);
    assert.ok(eventInserts[0].sql.includes("'lot.extension'"));
    const eventPayload = JSON.parse(String(eventInserts[0].args[5])) as {
      closesAt: string;
      extensionCount: number;
      trigger: string;
    };
    assert.equal(eventPayload.trigger, 'anti_snipe_bid');
    assert.equal(eventPayload.extensionCount, 1);

    const lotState = (result as { lot: { closesAt: string; extensionCount: number } }).lot;
    assert.equal(lotState.closesAt, extendedClosesAt.toISOString());
    assert.equal(lotState.extensionCount, 1);
  });

  it('does not extend when the bid lands outside the window', async () => {
    const closesAt = new Date(Date.now() + LIVE_LOT_ANTI_SNIPE_WINDOW_MS + 60_000);
    const lot = LIVE_LOT_ROW({ closes_at: closesAt.toISOString(), extension_count: 0 });
    const bidClient = createBidClient({ lot });
    const { handlers } = setupBidRoute(bidClient.client);

    const { result, reply } = await invoke(handlers, bidPath, bidParams, { amount: 60 });
    assert.equal(reply._sentCode, 201);
    assert.equal(
      bidClient.queries.filter((q) => q.sql.includes('make_interval')).length,
      0,
      'no extension outside the window',
    );
    const lotState = (result as { lot: { closesAt: string; extensionCount: number } }).lot;
    assert.equal(lotState.closesAt, closesAt.toISOString());
    assert.equal(lotState.extensionCount, 0);
  });

  it('does not extend past the max-extensions cap', async () => {
    const closesAt = new Date(Date.now() + 10_000);
    const lot = LIVE_LOT_ROW({
      closes_at: closesAt.toISOString(),
      extension_count: LIVE_LOT_ANTI_SNIPE_MAX_EXTENSIONS,
    });
    const bidClient = createBidClient({ lot });
    const { handlers } = setupBidRoute(bidClient.client);

    const { result, reply } = await invoke(handlers, bidPath, bidParams, { amount: 60 });
    assert.equal(reply._sentCode, 201);
    assert.equal(
      bidClient.queries.filter((q) => q.sql.includes('make_interval')).length,
      0,
      'cap reached — no further extension',
    );
    const lotState = (result as { lot: { extensionCount: number } }).lot;
    assert.equal(lotState.extensionCount, LIVE_LOT_ANTI_SNIPE_MAX_EXTENSIONS);
  });

  it('rejects a bid at/after closes_at even while the row still reads open', async () => {
    const lot = LIVE_LOT_ROW({
      closes_at: new Date(Date.now() - 1_000).toISOString(),
    });
    const bidClient = createBidClient({ lot });
    const { handlers } = setupBidRoute(bidClient.client);

    const { result, reply } = await invoke(handlers, bidPath, bidParams, { amount: 60 });
    assert.equal(reply._sentCode, 409);
    assert.equal((result as { code: string }).code, 'LOT_BIDDING_CLOSED');
    assert.equal(
      bidClient.queries.filter((q) => q.sql.includes('INSERT INTO live_shopping_bids')).length,
      0,
      'a post-deadline bid must never be recorded',
    );
    assert.equal(
      bidClient.queries.filter((q) => q.sql.includes('make_interval')).length,
      0,
      'a post-deadline bid must never extend',
    );
  });
});

// ── 5. Re-open resets stale bid state ───────────────────────────────────────

describe('lot re-open', () => {
  const openPath = '/streaming/sessions/:sessionId/lots/:lotId/open';

  function setupEngine(client: PoolClient) {
    const { db } = createEngineDb(client);
    const { app, handlers } = createMockApp();
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 0) as never,
    });
    return handlers;
  }

  it('resets high bid, bidder, winner, order and extension state on re-open', async () => {
    const passed = LIVE_LOT_ROW({
      status: 'passed',
      high_bid_minor: '5000',
      high_bid_id: 'bid-old',
      high_bidder_id: 'bidder-1',
      extension_count: 3,
      closed_at: new Date(Date.now() - 60_000).toISOString(),
    });
    const engine = createEngineClient([passed]);
    const handlers = setupEngine(engine.client);

    const { result, reply } = await invoke(
      handlers,
      openPath,
      { sessionId: 'sess-1', lotId: 'lot-1' },
      { durationSeconds: 60 },
      { userId: 'host-1' },
    );
    assert.equal(reply._sentCode, 200);
    const lot = (result as { lot: Record<string, unknown> }).lot;
    assert.equal(lot.status, 'open');
    assert.equal(lot.highBidMinor, 0, 'stale high bid must be cleared');
    assert.equal(lot.highBidId, null);
    assert.equal(lot.highBidderId, null);
    assert.equal(lot.winnerId, null);
    assert.equal(lot.orderId, null);
    assert.equal(lot.closedAt, null);
    assert.equal(lot.extensionCount, 0, 'extension budget must reset');

    const update = engine.queries.find(
      (q) => q.sql.includes('UPDATE live_lots') && q.sql.includes('opens_at'),
    );
    assert.ok(update);
    for (const clause of [
      'high_bid_id = NULL',
      'high_bid_minor = 0',
      'high_bidder_id = NULL',
      'winner_id = NULL',
      'closed_at = NULL',
      'extension_count = 0',
    ]) {
      assert.ok(update!.sql.includes(clause), `re-open UPDATE must include ${clause}`);
    }
  });

  it('rejects re-open for a status outside the allow-list', async () => {
    // 'closed' is not a valid live_lots status (CHECK constraint) — any
    // non-scheduled/non-passed row must fail LOT_NOT_OPENABLE.
    const engine = createEngineClient([LIVE_LOT_ROW({ status: 'sold' })]);
    const handlers = setupEngine(engine.client);

    const { result, reply } = await invoke(
      handlers,
      openPath,
      { sessionId: 'sess-1', lotId: 'lot-1' },
      {},
      { userId: 'host-1' },
    );
    assert.equal(reply._sentCode, 409);
    assert.equal((result as { code: string }).code, 'LOT_NOT_OPENABLE');
  });
});

// ── 6. Settlement charges the winning bid ──────────────────────────────────

describe('lot settlement pricing', () => {
  const settlePath = '/streaming/sessions/:sessionId/lots/:lotId/settle';

  function createSettleClient(opts: {
    lot: Record<string, unknown>;
    listing?: Record<string, unknown> | null;
  }) {
    const queries: QueryCall[] = [];
    let orderInsertArgs: unknown[] | null = null;
    const client: PoolClient = {
      query: async (sql: string, args: unknown[] = []) => {
        queries.push({ sql, args });
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return { rows: [] };
        }
        if (sql.includes('FROM live_lots') && sql.includes('FOR UPDATE')) {
          return { rows: [opts.lot] };
        }
        if (sql.includes('FROM listings')) {
          return {
            rows: opts.listing === null
              ? []
              : [opts.listing ?? {
                  id: 'listing-1',
                  seller_id: 'seller-1',
                  price_gbp: 999, // list price — must NOT be what is charged
                  status: 'active',
                }],
          };
        }
// A settlement now asks the database for its own instant before it writes an
// order or a reservation deadline (readDatabaseNow, lib/auctionClock.ts), so the
// settle fake answers that the way Postgres does — a clock it cannot read is an
// AUCTION_CLOCK_UNAVAILABLE, not a value this service may invent.
        if (sql.includes('SELECT NOW()::timestamptz AS now')) {
          return { rows: [{ now: new Date() }] };
        }
        // The idempotent-replay read (LOT_ORDER_WITH_HOLD_SQL) — the existing
        // order plus its hold, resolved for an entitled caller's retry.
        if (sql.includes('FROM orders o')) {
          return {
            rows: [{
              id: 'ord-existing',
              buyer_id: String(opts.lot.winner_id ?? 'bidder-1'),
              seller_id: 'seller-1',
              listing_id: 'listing-1',
              subtotal_gbp: 72,
              buyer_protection_fee_gbp: 5,
              postage_fee_gbp: 0,
              total_gbp: 77,
              status: 'created',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              reservation_id: null,
              reservation_status: null,
              reservation_expires_at: null,
              reservation_expired: null,
            }],
          };
        }
        if (sql.includes('INSERT INTO orders')) {
          orderInsertArgs = args;
          return {
            rows: [{
              id: args[0],
              buyer_id: args[1],
              seller_id: args[2],
              listing_id: args[3],
              subtotal_gbp: args[4],
              buyer_protection_fee_gbp: args[5],
              postage_fee_gbp: args[6],
              total_gbp: args[7],
              status: 'created',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }],
          };
        }
        if (sql.includes('UPDATE live_lots')) {
          return {
            rows: [{
              ...opts.lot,
              order_id: args[1],
              version: Number(opts.lot.version) + 1,
            }],
          };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    return {
      client,
      queries,
      get orderInsertArgs() {
        return orderInsertArgs;
      },
    };
  }

  function setupSettle(client: PoolClient, platformCharge: (s: number) => number) {
    const { db } = createEngineDb(client);
    const { app, handlers } = createMockApp();
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: platformCharge as never,
    });
    return handlers;
  }

  it('charges the winning bid (high_bid_minor), not the listing list price', async () => {
    const soldLot = LIVE_LOT_ROW({
      status: 'sold',
      winner_id: 'bidder-1',
      high_bid_minor: '7200', // £72 winning bid vs £999 list price
      high_bidder_id: 'bidder-1',
      closed_at: new Date().toISOString(),
    });
    const settle = createSettleClient({ lot: soldLot });
    const handlers = setupSettle(settle.client, () => 5);

    const { result, reply } = await invoke(
      handlers,
      settlePath,
      { sessionId: 'sess-1', lotId: 'lot-1' },
      {},
      { userId: 'host-1' },
    );
    assert.equal(reply._sentCode, 201);

    // Order INSERT args: [id, buyer, seller, listing, subtotal, fee, postage, total, ...]
    const args = settle.orderInsertArgs!;
    assert.ok(args, 'order INSERT must run');
    assert.equal(args[4], 72, 'subtotal must be the winning bid in GBP');
    assert.equal(args[5], 5, 'platform charge computed on the bid amount');
    assert.equal(args[7], 77, 'total = bid subtotal + charge');

    const order = (result as { order: { subtotalGbp: number; totalGbp: number } }).order;
    assert.equal(order.subtotalGbp, 72);
    assert.equal(order.totalGbp, 77);
  });

  it('refuses to settle a sold lot with no winning bid amount', async () => {
    const brokenLot = LIVE_LOT_ROW({
      status: 'sold',
      winner_id: 'bidder-1',
      high_bid_minor: '0',
      high_bidder_id: 'bidder-1',
    });
    const settle = createSettleClient({ lot: brokenLot });
    const handlers = setupSettle(settle.client, () => 5);

    const { result, reply } = await invoke(
      handlers,
      settlePath,
      { sessionId: 'sess-1', lotId: 'lot-1' },
      {},
      { userId: 'host-1' },
    );
    assert.equal(reply._sentCode, 409);
    assert.equal((result as { code: string }).code, 'LOT_NO_WINNING_BID');
    assert.equal(settle.orderInsertArgs, null, 'no £0 order may be created');
  });

  // ── Settlement identity privacy ───────────────────────────────────────────
  //
  // The session topic is public: the settlement frames carry the facts
  // (order reference, hold deadline, amounts) and no winner/buyer identity.
  // The identity rides the entitled reads — the caller's own response and
  // the current-lot projection.

  it('settles with the identity off the shared topic and on the entitled response', async () => {
    const soldLot = LIVE_LOT_ROW({
      status: 'sold',
      winner_id: 'bidder-1',
      high_bid_minor: '7200',
      high_bidder_id: 'bidder-1',
      closed_at: new Date().toISOString(),
    });
    const settle = createSettleClient({ lot: soldLot });
    const handlers = setupSettle(settle.client, () => 5);
    resetCapturedEvents();

    const { result, reply } = await invoke(
      handlers,
      settlePath,
      { sessionId: 'sess-1', lotId: 'lot-1' },
      {},
      { userId: 'host-1' },
    );
    assert.equal(reply._sentCode, 201);

    // The response IS the entitled per-user read — the host (or winner)
    // keeps every id the response needs to run the sale.
    const body = result as {
      lot: { winnerId: string; highBidderId: string };
      order: { buyerId: string; sellerId: string };
    };
    assert.equal(body.lot.winnerId, 'bidder-1');
    assert.equal(body.order.buyerId, 'bidder-1');

    // The shared frames: facts, no identity.
    const settlement = eventsFor('sess-1', 'lot.settlement_started');
    assert.equal(settlement.length, 1);
    assert.equal(settlement[0].payload.winnerId, undefined);
    assert.equal(
      (settlement[0].payload.lot as Record<string, unknown>).winnerId,
      undefined,
      'the shared settlement frame must not carry the winner id',
    );
    assert.ok(settlement[0].payload.orderId, 'the settlement frame keeps its order reference');

    const orderCreated = eventsFor('sess-1', 'lot.order_created');
    assert.equal(orderCreated.length, 1);
    const orderDto = orderCreated[0].payload.order as Record<string, unknown>;
    assert.equal(orderDto.buyerId, undefined, 'the shared order frame must not carry the buyer id');
    assert.equal(orderDto.sellerId, undefined, 'the shared order frame must not carry the seller id');
    assert.equal(orderDto.status, 'created', 'the order fact stays');
    assert.ok(orderCreated[0].payload.reservationId);
    assert.ok(orderCreated[0].payload.expiresAt);
  });

  it('refuses a third party probing settle on a settled lot — the replay no longer reads out the winner', async () => {
    const soldLot = LIVE_LOT_ROW({
      status: 'sold',
      winner_id: 'bidder-1',
      high_bid_minor: '7200',
      high_bidder_id: 'bidder-1',
      order_id: 'ord-existing',
      closed_at: new Date().toISOString(),
    });
    const settle = createSettleClient({ lot: soldLot });
    const handlers = setupSettle(settle.client, () => 5);

    const { result, reply } = await invoke(
      handlers,
      settlePath,
      { sessionId: 'sess-1', lotId: 'lot-1' },
      {},
      { userId: 'viewer-9' },
    );
    assert.equal(reply._sentCode, 403);
    assert.equal((result as { code: string }).code, 'FORBIDDEN');
    assert.equal(
      settle.orderInsertArgs,
      null,
      'a refused probe must not create or re-read an order',
    );
  });

  it('the winner\'s own replay still resolves their existing order', async () => {
    const soldLot = LIVE_LOT_ROW({
      status: 'sold',
      winner_id: 'bidder-1',
      high_bid_minor: '7200',
      high_bidder_id: 'bidder-1',
      order_id: 'ord-existing',
      closed_at: new Date().toISOString(),
    });
    const settle = createSettleClient({ lot: soldLot });
    const handlers = setupSettle(settle.client, () => 5);

    const { result, reply } = await invoke(
      handlers,
      settlePath,
      { sessionId: 'sess-1', lotId: 'lot-1' },
      {},
      { userId: 'bidder-1' },
    );
    // The replay branch resolves without a 201 — the fresh settlement is
    // the only path that creates.
    assert.equal(reply._sentCode, 200);
    const body = result as { ok: boolean; idempotent: boolean; order: { id: string; buyerId: string } };
    assert.equal(body.ok, true);
    assert.equal(body.idempotent, true);
    assert.equal(body.order.id, 'ord-existing');
    assert.equal(body.order.buyerId, 'bidder-1');
    assert.equal(settle.orderInsertArgs, null, 'a replay must not create a second order');
  });
});

// ── 6b. Lot lifecycle identity privacy ──────────────────────────────────────
//
// The live.session topic is public to every subscriber — an id on a lot
// lifecycle event is an enumeration channel, the rule streaming.ts's bid
// broadcast states in code. The shared frames carry the lot's facts (status,
// amount, order reference) and no winner/leader identity; the identity rides
// the entitled reads: the host's close response, the lot reads (host / winner
// / leader), and the buyer's own settle/buy-now response.

describe('lot lifecycle identity privacy', () => {
  it('closeLiveLot sold: shared frames carry no winner identity, facts stay', async () => {
    const lot = LIVE_LOT_ROW({
      reserve_price_minor: '4000',
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
    });
    const engine = createEngineClient([lot]);
    const { db } = createEngineDb(engine.client);
    resetCapturedEvents();

    const result = await closeLiveLot(db as never, {
      sessionId: 'sess-1',
      lotId: 'lot-1',
      actorId: 'host-1',
      reason: 'host',
    });
    assert.equal(result.closed, true);
    // The server-side result keeps the winner — the close route's entitled
    // response reads it from here.
    if (result.closed) {
      assert.equal(result.outcome, 'sold');
      assert.equal(result.winnerId, 'bidder-1');
    }

    const closed = eventsFor('sess-1', 'lot.closed');
    assert.equal(closed.length, 1);
    assert.equal(closed[0].payload.winnerId, undefined);
    assert.equal(closed[0].payload.outcome, 'sold');
    assert.equal(closed[0].payload.highBidMinor, 5000);
    const closedLot = closed[0].payload.lot as Record<string, unknown>;
    assert.equal(closedLot.winnerId, undefined, 'the shared close frame must not carry the winner id');
    assert.equal(closedLot.highBidderId, undefined, 'the shared close frame must not carry the high bidder id');
    assert.equal(closedLot.status, 'sold', 'the sale fact stays');

    const sold = eventsFor('sess-1', 'lot.sold');
    assert.equal(sold.length, 1);
    assert.equal(sold[0].payload.winnerId, undefined);
    assert.equal(sold[0].payload.highBidMinor, 5000);
    assert.equal(
      (sold[0].payload.lot as Record<string, unknown>).winnerId,
      undefined,
    );
  });

  it('closeLiveLot passed: the shared frame carries no high-bidder identity', async () => {
    const lot = LIVE_LOT_ROW({
      reserve_price_minor: '9000',
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
    });
    const engine = createEngineClient([lot]);
    const { db } = createEngineDb(engine.client);
    resetCapturedEvents();

    const result = await closeLiveLot(db as never, {
      sessionId: 'sess-1',
      lotId: 'lot-1',
      actorId: 'host-1',
      reason: 'host',
    });
    assert.equal(result.closed, true);
    if (result.closed) {
      assert.equal(result.outcome, 'passed');
    }

    const passed = eventsFor('sess-1', 'lot.passed');
    assert.equal(passed.length, 1);
    assert.equal(passed[0].payload.reason, 'reserve_not_met');
    const passedLot = passed[0].payload.lot as Record<string, unknown>;
    assert.equal(
      passedLot.highBidderId,
      undefined,
      'a reserve-not-met pass keeps the top bidder on the row — the shared frame must not carry them',
    );
    assert.equal(passedLot.winnerId, undefined);
  });

  it('the host close route response keeps the entitled winner id', async () => {
    const lot = LIVE_LOT_ROW({
      reserve_price_minor: '4000',
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
    });
    const engine = createEngineClient([lot]);
    const { db } = createEngineDb(engine.client);
    const { app, handlers } = createMockApp();
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 5) as never,
    });

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/lots/:lotId/close',
      { sessionId: 'sess-1', lotId: 'lot-1' },
      {},
      { userId: 'host-1' },
    );
    assert.equal(reply._sentCode, 200);
    const body = result as { ok: boolean; outcome: string; winnerId: string | null };
    assert.equal(body.ok, true);
    assert.equal(body.outcome, 'sold');
    assert.equal(body.winnerId, 'bidder-1', 'the host who runs the sale is entitled to the winner');
  });

  const soldLotRow = () =>
    LIVE_LOT_ROW({
      status: 'sold',
      winner_id: 'bidder-1',
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
      order_id: 'ord-1',
      closed_at: new Date().toISOString(),
    });

  function setupLotReads(lot: Record<string, unknown>) {
    const engine = createEngineClient([lot]);
    const { db } = createEngineDb(engine.client, {
      sessionRow: SESSION_ROW(),
      lotRows: [lot],
      bidRows: [{
        id: 'bid-1',
        bidder_id: 'bidder-1',
        amount: '5000',
        max_bid_gbp: null,
        is_proxy: false,
        is_auto: false,
        created_at: new Date().toISOString(),
        username: 'bidder_one',
      }],
    });
    const { app, handlers } = createMockApp();
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 5) as never,
    });
    return handlers;
  }

  it('the lot-list read serves the raw winner id to the host and the winner only', async () => {
    const handlers = setupLotReads(soldLotRow());
    const listPath = '/streaming/sessions/:sessionId/lots';

    const asHost = await invoke(handlers, listPath, { sessionId: 'sess-1' }, {}, { userId: 'host-1' });
    const hostLots = (asHost.result as { lots: Array<Record<string, unknown>> }).lots;
    assert.equal(hostLots.length, 1);
    assert.equal(hostLots[0].winnerId, 'bidder-1', 'the host runs the sale — entitled');
    assert.equal(hostLots[0].highBidderId, null, 'the leader id is a self-read, never a host read');
    assert.equal(hostLots[0].orderId, 'ord-1');

    const asWinner = await invoke(handlers, listPath, { sessionId: 'sess-1' }, {}, { userId: 'bidder-1' });
    const winnerLots = (asWinner.result as { lots: Array<Record<string, unknown>> }).lots;
    assert.equal(winnerLots[0].winnerId, 'bidder-1', 'the winner reads their own id');
    assert.equal(winnerLots[0].highBidderId, 'bidder-1', 'the winner is the standing leader on a sold lot');

    const asStranger = await invoke(handlers, listPath, { sessionId: 'sess-1' }, {}, { userId: 'viewer-9' });
    const strangerLots = (asStranger.result as { lots: Array<Record<string, unknown>> }).lots;
    assert.equal(strangerLots[0].winnerId, null, 'a third party must not enumerate the winner');
    assert.equal(strangerLots[0].highBidderId, null);
    assert.equal(strangerLots[0].status, 'sold', 'the lot facts stay public');
    assert.equal(strangerLots[0].highBidMinor, 5000);
  });

  it('the single-lot read serves the raw ids to the host, the winner and the leader', async () => {
    const handlers = setupLotReads(soldLotRow());
    const lotPath = '/streaming/sessions/:sessionId/lots/:lotId';

    const asHost = await invoke(handlers, lotPath, { sessionId: 'sess-1', lotId: 'lot-1' }, {}, { userId: 'host-1' });
    const hostResult = asHost.result as { lot: Record<string, unknown>; highBid: Record<string, unknown> };
    assert.equal(hostResult.lot.winnerId, 'bidder-1', 'the host runs the sale — entitled');
    assert.equal(hostResult.lot.highBidderId, null, 'the leader id is a self-read, never a host read');
    assert.equal(hostResult.highBid.bidderId, null);
    assert.equal(hostResult.highBid.bidderHandleMasked, 'b***e', 'the masked handle is the host\'s leader identity');

    const asLeader = await invoke(handlers, lotPath, { sessionId: 'sess-1', lotId: 'lot-1' }, {}, { userId: 'bidder-1' });
    const leaderResult = asLeader.result as { lot: Record<string, unknown>; highBid: Record<string, unknown> };
    assert.equal(leaderResult.lot.winnerId, 'bidder-1');
    assert.equal(leaderResult.lot.highBidderId, 'bidder-1');
    assert.equal(leaderResult.highBid.bidderId, 'bidder-1', 'the isHighBidder self-check reads the leader\'s own id');

    const asStranger = await invoke(handlers, lotPath, { sessionId: 'sess-1', lotId: 'lot-1' }, {}, { userId: 'viewer-9' });
    const strangerResult = asStranger.result as { lot: Record<string, unknown>; highBid: Record<string, unknown> };
    assert.equal(strangerResult.lot.winnerId, null);
    assert.equal(strangerResult.lot.highBidderId, null);
    assert.equal(strangerResult.highBid.bidderId, null, 'the masked handle is the only leader identity a stranger gets');
    assert.equal(strangerResult.highBid.bidderHandleMasked, 'b***e');
  });
});

// ── 7. Bid integrity: self-bid block + start-price floor ───────────────────

describe('bid integrity guards', () => {
  const bidPath = '/streaming/sessions/:sessionId/bids';
  const bidParams = { sessionId: 'sess-1' };

  it('rejects a bid from the lot seller (SELLER_RESTRICTED)', async () => {
    // resolveUser defaults to 'user-1' — make the lot seller that user.
    const lot = LIVE_LOT_ROW({ seller_id: 'user-1' });
    const bidClient = createBidClient({ lot });
    const { handlers } = setupBidRoute(bidClient.client);

    const { result, reply } = await invoke(handlers, bidPath, bidParams, { amount: 60 });
    assert.equal(reply._sentCode, 403);
    assert.equal((result as { code: string }).code, 'SELLER_RESTRICTED');
    assert.equal(
      bidClient.queries.filter((q) => q.sql.includes('INSERT INTO live_shopping_bids')).length,
      0,
      'a self-bid must never be recorded',
    );
    assert.ok(bidClient.queries.some((q) => q.sql === 'ROLLBACK'));
  });

  it('rejects a first bid below start_price (BID_TOO_LOW)', async () => {
    const lot = LIVE_LOT_ROW({
      start_price_minor: '6000', // £60 start
      high_bid_minor: '0',
      high_bidder_id: null,
      min_increment_minor: '100',
    });
    const bidClient = createBidClient({ lot });
    const { handlers } = setupBidRoute(bidClient.client);

    const { result, reply } = await invoke(handlers, bidPath, bidParams, { amount: 50 });
    assert.equal(reply._sentCode, 422);
    assert.equal((result as { code: string }).code, 'BID_TOO_LOW');
    assert.equal(
      bidClient.queries.filter((q) => q.sql.includes('INSERT INTO live_shopping_bids')).length,
      0,
    );
  });

  it('accepts a first bid exactly at start_price', async () => {
    const lot = LIVE_LOT_ROW({
      start_price_minor: '6000',
      high_bid_minor: '0',
      high_bidder_id: null,
      min_increment_minor: '100',
    });
    const bidClient = createBidClient({ lot });
    const { handlers } = setupBidRoute(bidClient.client);

    const { reply } = await invoke(handlers, bidPath, bidParams, { amount: 60 });
    assert.equal(reply._sentCode, 201, 'bid at the start-price floor must be accepted');
  });
});

// ── 8. Proxy (max-bid) ceiling — migration 358 ─────────────────────────────
//
// The live bid path reuses the auction second-price resolver
// (lib/auctionProxyBidding.resolveProxyBidPlan): the incoming bid lands at
// its submitted amount, then armed ceilings fire — the incumbent
// auto-defends and/or the challenger auto-advances to the winning
// increment. Only the leader's max is armed.

describe('proxy max-bid ceiling', () => {
  const bidPath = '/streaming/sessions/:sessionId/bids';
  const bidParams = { sessionId: 'sess-1' };

  const bidInserts = (queries: QueryCall[]) =>
    queries.filter((q) => q.sql.includes('INSERT INTO live_shopping_bids'));

  it('rejects a ceiling below the submitted amount at schema validation', async () => {
    const bidClient = createBidClient({ lot: LIVE_LOT_ROW() });
    const { handlers } = setupBidRoute(bidClient.client);

    await assert.rejects(
      invoke(handlers, bidPath, bidParams, { amount: 60, ceiling: 50 }),
      /ceiling must be greater than or equal to amount/,
    );
    assert.equal(bidInserts(bidClient.queries).length, 0);
  });

  it('arms the ceiling on a first bid and keeps leadership', async () => {
    // No prior bids — the challenger leads at their submitted amount with
    // the ceiling armed on their ledger row for later challengers.
    const lot = LIVE_LOT_ROW({
      high_bid_minor: '0',
      high_bidder_id: null,
      high_bid_id: null,
    });
    const bidClient = createBidClient({ lot, topBidRow: null });
    const { handlers } = setupBidRoute(bidClient.client);

    const { result, reply } = await invoke(
      handlers, bidPath, bidParams, { amount: 60, ceiling: 100 },
    );
    assert.equal(reply._sentCode, 201);
    const body = result as {
      maxBidActive: boolean;
      isHighBidder: boolean;
      bid: { maxBid: number | null; isProxy: boolean };
    };
    assert.equal(body.isHighBidder, true);
    assert.equal(body.maxBidActive, true);
    assert.equal(body.bid.isProxy, true);
    assert.equal(body.bid.maxBid, 100);

    const inserts = bidInserts(bidClient.queries);
    assert.equal(inserts.length, 1, 'no prior bids → a single ledger row');
    // Args: (id, session, listing, lot_number, bidder, amount, lot,
    //        client_bid_id, max_bid_gbp, is_proxy, is_auto)
    assert.equal(inserts[0].args[8], 100, 'the armed ceiling persists as max_bid_gbp');
    assert.equal(inserts[0].args[9], true);
    assert.equal(inserts[0].args[10], false, 'a human bid is never an auto row');
  });

  it('defends to the second price when the challenger ceiling wins (takeover)', async () => {
    // Incumbent bidder-1 leads at £50 with an armed £60 ceiling. The
    // challenger bids £55 with a £70 ceiling: the ledger records the £55
    // bid, the incumbent's £56 auto-defence, then the challenger's £61
    // auto-advance — never the full £70 max.
    const lot = LIVE_LOT_ROW({
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
      min_increment_minor: '100',
    });
    const bidClient = createBidClient({
      lot,
      topBidRow: { bidder_id: 'bidder-1', amount: '50.00', max_bid_gbp: '60.00' },
    });
    const { handlers } = setupBidRoute(bidClient.client);

    const { result, reply } = await invoke(
      handlers, bidPath, bidParams, { amount: 55, ceiling: 70 },
    );
    assert.equal(reply._sentCode, 201);

    const inserts = bidInserts(bidClient.queries);
    assert.equal(inserts.length, 3);
    assert.equal(inserts[0].args[4], 'user-1');
    assert.equal(inserts[0].args[5], 55);
    assert.equal(inserts[0].args[10], false);
    assert.equal(inserts[1].args[4], 'bidder-1');
    assert.equal(inserts[1].args[5], 56, 'defence = min(ceiling 60, bid 55 + inc 1)');
    assert.equal(inserts[1].args[10], true, 'defence is server-generated');
    assert.equal(inserts[2].args[4], 'user-1');
    assert.equal(inserts[2].args[5], 61, 'second price = beaten ceiling 60 + inc 1');
    assert.equal(inserts[2].args[10], true);

    // live_lots carries the resolved leader + second price; high_bid_id
    // anchors the challenger's auto-advance row.
    const lotUpdate = bidClient.queries.find(
      (q) => q.sql.includes('UPDATE live_lots') && q.sql.includes('high_bid_minor'),
    );
    assert.ok(lotUpdate);
    assert.equal(lotUpdate!.args[1], 6100);
    assert.equal(lotUpdate!.args[2], 'user-1');
    assert.equal(lotUpdate!.args[3], inserts[2].args[0]);

    // The projection counts every resolved ledger row, not just the tap.
    const projUpdate = bidClient.queries.find(
      (q) => q.sql.includes('UPDATE live_shopping_current_lots'),
    );
    assert.equal(projUpdate!.args[2], 3);
    assert.equal(projUpdate!.args[3], 'user-1');

    const body = result as { isHighBidder: boolean; maxBidActive: boolean };
    assert.equal(body.isHighBidder, true);
    assert.equal(body.maxBidActive, true, 'winner keeps their armed ceiling');
  });

  it('instantly outbids a challenger whose ceiling loses', async () => {
    // Same £50 lead, but the incumbent's armed ceiling is £80 — the
    // challenger's £60 max dies: the incumbent auto-defends to £61 and
    // keeps the lot. eBay's instant "you were outbid" beat.
    const lot = LIVE_LOT_ROW({
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
      min_increment_minor: '100',
    });
    const bidClient = createBidClient({
      lot,
      topBidRow: { bidder_id: 'bidder-1', amount: '50.00', max_bid_gbp: '80.00' },
    });
    const { handlers } = setupBidRoute(bidClient.client);

    const { result, reply } = await invoke(
      handlers, bidPath, bidParams, { amount: 55, ceiling: 60 },
    );
    assert.equal(reply._sentCode, 201);

    const inserts = bidInserts(bidClient.queries);
    assert.equal(inserts.length, 2);
    assert.equal(inserts[1].args[4], 'bidder-1');
    assert.equal(inserts[1].args[5], 61, 'defence = min(incumbent 80, dead ceiling 60 + inc 1)');

    const lotUpdate = bidClient.queries.find(
      (q) => q.sql.includes('UPDATE live_lots') && q.sql.includes('high_bid_minor'),
    );
    assert.equal(lotUpdate!.args[1], 6100);
    assert.equal(lotUpdate!.args[2], 'bidder-1', 'the incumbent keeps the lead');
    assert.equal(lotUpdate!.args[3], inserts[1].args[0], 'high_bid anchors the defence row');

    const body = result as { isHighBidder: boolean; maxBidActive: boolean };
    assert.equal(body.isHighBidder, false, 'the challenger was instantly outbid');
    assert.equal(
      body.maxBidActive,
      false,
      'a displaced ceiling is dead — maxBidActive must not claim it is armed',
    );
  });

  it('re-arms (never collapses) the leader ceiling on a same-bidder re-bid', async () => {
    // The leader bids again with a higher ceiling — the resolver honours
    // the new max verbatim on their row; nobody is displaced.
    const lot = LIVE_LOT_ROW({
      high_bid_minor: '5000',
      high_bidder_id: 'user-1',
      min_increment_minor: '100',
    });
    const bidClient = createBidClient({
      lot,
      topBidRow: { bidder_id: 'user-1', amount: '50.00', max_bid_gbp: '70.00' },
    });
    const { handlers } = setupBidRoute(bidClient.client);

    const { result, reply } = await invoke(
      handlers, bidPath, bidParams, { amount: 60, ceiling: 90 },
    );
    assert.equal(reply._sentCode, 201);
    const inserts = bidInserts(bidClient.queries);
    assert.equal(inserts.length, 1, 'same-bidder re-bid writes one row');
    assert.equal(inserts[0].args[8], 90, 'the new ceiling is honoured verbatim');
    const body = result as { isHighBidder: boolean; bid: { maxBid: number } };
    assert.equal(body.isHighBidder, true);
    assert.equal(body.bid.maxBid, 90);
  });

  it('bounds the committed ceiling below the lot buy-now price', async () => {
    // Same rule the auctions engine enforces: a bid whose commitment meets
    // the fixed price must take the dedicated buy-now path — auto-
    // resolution can never push the standing price past it.
    const lot = LIVE_LOT_ROW({
      buy_now_price_minor: '10000',
      high_bid_minor: '0',
      high_bidder_id: null,
      min_increment_minor: '100',
    });
    const bidClient = createBidClient({ lot });
    const { handlers } = setupBidRoute(bidClient.client);

    const { result, reply } = await invoke(
      handlers, bidPath, bidParams, { amount: 60, ceiling: 120 },
    );
    assert.equal(reply._sentCode, 409);
    assert.equal((result as { code: string }).code, 'BUY_NOW_REVIEW_REQUIRED');
    assert.equal(bidInserts(bidClient.queries).length, 0);
  });

  it('replays a ceiling bid with its armed contract fields intact', async () => {
    // Idempotent replay must echo the durable row's ceiling — a retried
    // max-bid must not read back as a plain bid.
    const bidClient = createBidClient({ lot: LIVE_LOT_ROW() });
    const { handlers } = setupBidRoute(bidClient.client, {
      priorBidRow: {
        id: 'bid-1',
        session_id: 'sess-1',
        listing_id: 'listing-1',
        lot_number: 1,
        lot_id: 'lot-1',
        bidder_id: 'user-1',
        amount: '55.00',
        max_bid_gbp: '70.00',
        is_proxy: true,
        created_at: new Date().toISOString(),
      },
    });

    const { result, reply } = await invoke(handlers, bidPath, bidParams, {
      amount: 55,
      clientBidId: '11111111-2222-4333-8444-555555555555',
    });
    assert.equal(reply._sentCode, 200);
    const body = result as {
      idempotent: boolean;
      bid: { maxBid: number | null; isProxy: boolean };
    };
    assert.equal(body.idempotent, true);
    assert.equal(body.bid.isProxy, true);
    assert.equal(body.bid.maxBid, 70);
    assert.equal(
      bidClient.queries.filter((q) => q.sql.includes('INSERT INTO live_shopping_bids')).length,
      0,
      'a replay must never insert',
    );
  });
});

// ── 9. Lot postage estimate — migration 359 ────────────────────────────────

// ── 8b. The checkout hold each settled lot owns ────────────────────────────

describe('lot-list checkout holds', () => {
  const lotsPath = '/streaming/sessions/:sessionId/lots';
  const params = { sessionId: 'sess-1' };

  type LotWithHold = {
    orderId: string | null;
    reservationStatus?: string | null;
    reservationExpiresAt?: string | null;
    reservationExpired?: boolean | null;
  };

  const registerLots = (db: unknown) => {
    const { app, handlers } = createMockApp();
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 0) as never,
    });
    return handlers;
  };

  const settledLot = LIVE_LOT_ROW({
    status: 'sold',
    winner_id: 'bidder-1',
    order_id: 'order-9',
    high_bid_minor: '6000',
  });

  const run = async (reservationRows: Record<string, unknown>[] | undefined) => {
    const engine = createEngineClient([]);
    const { db, queries } = createEngineDb(engine.client, {
      lotRows: [settledLot],
      snapshotRows: [],
      reservationRows,
    });
    const handlers = registerLots(db);
    const { result } = await invoke(handlers, lotsPath, params, undefined);
    return {
      lot: (result as { lots: LotWithHold[] }).lots[0],
      queries,
    };
  };

  it('carries the hold the database judged for a lot whose order owns a reservation', async () => {
    const { lot, queries } = await run([{
      order_id: 'order-9',
      reservation_status: 'active',
      reservation_expires_at: '2026-10-25T12:30:00.000Z',
      reservation_expired: false,
    }]);

    assert.equal(lot.orderId, 'order-9');
    assert.equal(lot.reservationStatus, 'active');
    assert.equal(lot.reservationExpiresAt, '2026-10-25T12:30:00.000Z');
    assert.equal(lot.reservationExpired, false, 'the server answer is passed through unchanged');

    const holdRead = queries.find((q) => q.sql.includes('FROM listing_checkout_reservations'));
    assert.ok(holdRead, 'the lot-list read must ask the reservation table');
    assert.ok(
      holdRead!.sql.includes('r.order_id = ANY($1::text[])'),
      'the hold is keyed on the lot order link, not on a listing guess',
    );
    assert.ok(
      holdRead!.sql.includes("(r.status = 'active' AND r.expires_at <= NOW())"),
      'whether the window has closed is judged by the database, never by a Node clock',
    );
  });

  it('states no hold facts for a lot whose order owns no reservation row', async () => {
    const { lot } = await run([]);

    assert.equal(lot.orderId, 'order-9');
    // Absence, not a null the client would have to interpret: nothing was found,
    // so nothing is said, and the host's panel renders no window.
    assert.equal('reservationStatus' in lot, false);
    assert.equal('reservationExpiresAt' in lot, false);
    assert.equal('reservationExpired' in lot, false);
  });

  it('does not forward a reservation status the schema does not admit', async () => {
    const { lot } = await run([{
      order_id: 'order-9',
      reservation_status: 'pending',
      reservation_expires_at: '2026-10-25T12:30:00.000Z',
      reservation_expired: null,
    }]);

    assert.equal(
      lot.reservationStatus,
      null,
      'listing_checkout_reservations.status admits active/converted/expired/cancelled only',
    );
    assert.equal(lot.reservationExpired, null, 'an unanswered judgement is not turned into a boolean');
  });
});

describe('lot postage estimate', () => {
  const lotsPath = '/streaming/sessions/:sessionId/lots';
  const params = { sessionId: 'sess-1' };

  const SNAPSHOT_ROW = (overrides: Record<string, unknown> = {}) => ({
    lot_id: 'lot-1',
    listing_id: 'listing-1',
    seller_id: 'seller-1',
    title: 'Y2K bag',
    description: null,
    condition: 'good',
    category: 'bags',
    brand: null,
    size: null,
    price_gbp: '40.00',
    image_url: 'https://cdn/bag.png',
    images: null,
    captured_at: new Date().toISOString(),
    ...overrides,
  });

  it('projects postageGbp 0 when the snapshot says the seller covers postage', async () => {
    const engine = createEngineClient([]);
    const { db } = createEngineDb(engine.client, {
      lotRows: [LIVE_LOT_ROW({ status: 'scheduled' })],
      snapshotRows: [SNAPSHOT_ROW({
        shipping_payer: 'seller',
        shipping_method: 'tracked',
        postage_free_shipping: false,
      })],
    });
    const { app, handlers } = createMockApp();
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 0) as never,
    });

    const { result } = await invoke(handlers, lotsPath, params, undefined);
    const lot = (result as {
      lots: { snapshot: { postageGbp: number | null; postagePayer: string; shippingMethod: string } }[];
    }).lots[0];
    assert.equal(lot.snapshot.postagePayer, 'seller');
    assert.equal(lot.snapshot.shippingMethod, 'tracked');
    assert.equal(lot.snapshot.postageGbp, 0, 'seller-covered postage is free for the buyer');
  });

  it('projects postageGbp 0 when the seller free-shipping switch was captured', async () => {
    const engine = createEngineClient([]);
    const { db } = createEngineDb(engine.client, {
      lotRows: [LIVE_LOT_ROW({ status: 'scheduled' })],
      snapshotRows: [SNAPSHOT_ROW({
        shipping_payer: 'buyer',
        shipping_method: 'standard',
        postage_free_shipping: true,
      })],
    });
    const { app, handlers } = createMockApp();
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 0) as never,
    });

    const { result } = await invoke(handlers, lotsPath, params, undefined);
    const lot = (result as {
      lots: { snapshot: { postageGbp: number | null } }[];
    }).lots[0];
    assert.equal(lot.snapshot.postageGbp, 0);
  });

  it('emits NULL postageGbp for buyer-pays postage — never a fabricated figure', async () => {
    // Buyer-pays postage is address-quoted at checkout; the lot emits the
    // payer and NULL rather than an invented price.
    const engine = createEngineClient([]);
    const { db } = createEngineDb(engine.client, {
      lotRows: [LIVE_LOT_ROW({ status: 'scheduled' })],
      snapshotRows: [SNAPSHOT_ROW({
        shipping_payer: 'buyer',
        shipping_method: 'standard',
        postage_free_shipping: false,
      })],
    });
    const { app, handlers } = createMockApp();
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 0) as never,
    });

    const { result } = await invoke(handlers, lotsPath, params, undefined);
    const lot = (result as {
      lots: { snapshot: { postageGbp: number | null; postagePayer: string } }[];
    }).lots[0];
    assert.equal(lot.snapshot.postagePayer, 'buyer');
    assert.equal(lot.snapshot.postageGbp, null);
  });

  it('freezes the postage posture into the snapshot at schedule time', async () => {
    // The schedule route's snapshot INSERT must bind the listing's
    // shipping_payer/shipping_method plus the seller's free-shipping
    // switch — the immutable snapshot is what the dock reads all round.
    // Method-keyed harness: POST /lots shares the GET path in the
    // plain-key mock (last registration wins).
    const handlers = new Map<string, RouteHandler>();
    const capture = (method: string) => (
      path: string,
      optsOrHandler: unknown,
      maybeHandler?: RouteHandler,
    ) => {
      handlers.set(
        `${method} ${path}`,
        maybeHandler ?? (optsOrHandler as RouteHandler),
      );
    };
    const app = {
      post: capture('POST'),
      get: capture('GET'),
      put: capture('PUT'),
      patch: capture('PATCH'),
      delete: capture('DELETE'),
    };
    const engine = createEngineClient([]);
    const { db } = createEngineDb(engine.client);
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 0) as never,
    });

    const handler = handlers.get('POST /streaming/sessions/:sessionId/lots');
    assert.ok(handler, 'schedule route registered');
    const reply = createMockReply();
    const result = await handler!(
      { params, body: { listingId: 'listing-1', lotNumber: 1 }, authUser: { userId: 'host-1' } },
      reply,
    );
    assert.equal(reply._sentCode, 201);
    assert.equal((result as { ok: boolean }).ok, true);

    const snapshotInsert = engine.queries.find(
      (q) => q.sql.includes('INSERT INTO live_lot_snapshots'),
    );
    assert.ok(snapshotInsert, 'the snapshot insert must run');
    for (const col of ['shipping_payer', 'shipping_method', 'postage_free_shipping']) {
      assert.ok(
        snapshotInsert!.sql.includes(col),
        `snapshot insert must persist ${col}`,
      );
    }
    // Args: (lot, listing, seller, title, desc, condition, category, brand,
    //        size, price, image, images, shipping_payer, method, free)
    assert.equal(snapshotInsert!.args[12], 'seller');
    assert.equal(snapshotInsert!.args[13], 'tracked');
    assert.equal(snapshotInsert!.args[14], false);
  });
});

// ── 9b. Mid-stream schedule — the queue slot (item 6) ────────────────────
//
// The seller's lot panel now schedules a listing into a LIVE session
// (the schedule route's host check is the gate — no session-status gate).
// The mid-stream add takes the append queue slot: the engine stores the
// position the client bound, so existing lots keep the lot_numbers the
// current-lot pointer and in-flight bids carry. The lot-list read orders by
// `position ASC, lot_number ASC`.

describe('mid-stream schedule — the queue slot', () => {
  it('persists the position the client sent — the append slot, never a renumber', async () => {
    // Method-keyed harness: POST /lots shares the GET path in the plain-key
    // mock (last registration wins) — same pattern as the postage test.
    const handlers = new Map<string, RouteHandler>();
    const capture = (method: string) => (
      path: string,
      optsOrHandler: unknown,
      maybeHandler?: RouteHandler,
    ) => {
      handlers.set(
        `${method} ${path}`,
        maybeHandler ?? (optsOrHandler as RouteHandler),
      );
    };
    const app = {
      post: capture('POST'),
      get: capture('GET'),
      put: capture('PUT'),
      patch: capture('PATCH'),
      delete: capture('DELETE'),
    };
    const engine = createEngineClient([]);
    const { db } = createEngineDb(engine.client);
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 0) as never,
    });

    const handler = handlers.get('POST /streaming/sessions/:sessionId/lots');
    assert.ok(handler, 'schedule route registered');
    const reply = createMockReply();
    // A mid-stream add into the live session (SESSION_ROW is status 'live'):
    // lot 4 of a session already holding lots 1–3, append slot 3.
    const result = await handler!(
      {
        params: { sessionId: 'sess-1' },
        body: { listingId: 'listing-9', lotNumber: 4, position: 3, startPriceMinor: 4000 },
        authUser: { userId: 'host-1' },
      },
      reply,
    );
    assert.equal(reply._sentCode, 201);
    assert.equal((result as { ok: boolean }).ok, true);

    const lotInsert = engine.queries.find((q) => q.sql.includes('INSERT INTO live_lots'));
    assert.ok(lotInsert, 'the lot insert must run');
    // Args: (id, session, listing, lot_number, position, currency, start,
    //        reserve, buy_now, min_increment)
    assert.equal(lotInsert!.args[3], 4, 'the lot_number binds as sent');
    assert.equal(lotInsert!.args[4], 3, "the client's queue slot binds — the engine applies no renumbering");
    assert.equal(lotInsert!.args[6], 4000, 'the opening price binds');
  });
});

// ── 10. Masked bidder handle (wave-38 residual) ─────────────────────────
//
// Live bid surfaces rendered "· bidder a3f2…" because the wire carried the
// raw user id. The wire now carries an eBay-grammar masked handle derived
// server-side from users.username: first letter + *** + last letter, or
// 'u***' when the bidder has no username row.

describe('masked bidder handle', () => {
  const bidPath = '/streaming/sessions/:sessionId/bids';
  const bidParams = { sessionId: 'sess-1' };

  it('emits bidderHandleMasked on the bid response and the lot aggregate', async () => {
    // Challenger 'user-1' (username 'thryftuser') outbids incumbent
    // 'bidder-1' (username 'collector_sam') — the response masks the placer,
    // the lot aggregate masks the resolved leader.
    const lot = LIVE_LOT_ROW({
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
      min_increment_minor: '100',
    });
    const bidClient = createBidClient({
      lot,
      topBidRow: { bidder_id: 'bidder-1', amount: '50.00', max_bid_gbp: null },
    });
    const { handlers } = setupBidRoute(bidClient.client, {
      userRows: [
        { id: 'user-1', username: 'thryftuser' },
        { id: 'bidder-1', username: 'collector_sam' },
      ],
    });

    const { result, reply } = await invoke(handlers, bidPath, bidParams, { amount: 60 });
    assert.equal(reply._sentCode, 201);
    const body = result as {
      bid: { bidderId: string; bidderHandleMasked: string };
      lot: { highBidderId: string | null; bidderHandleMasked: string | null };
    };
    assert.equal(body.bid.bidderId, 'user-1', 'bidderId stays for isHighBidder checks');
    assert.equal(body.bid.bidderHandleMasked, 't***r', 'placer handle is masked eBay-style');
    assert.equal(body.lot.bidderHandleMasked, 't***r', 'leader mask rides the lot aggregate');
    assert.notEqual(
      JSON.stringify(body.bid.bidderHandleMasked),
      JSON.stringify('user-1'),
      'the mask must never pass the raw id through',
    );
  });

  it('masks the incumbent leader — not the placer — when a defence holds', async () => {
    // The incumbent's £80 ceiling instantly outbids the challenger's £60:
    // the aggregate's masked handle is the *leader's*, whose bid the dock
    // actually renders.
    const lot = LIVE_LOT_ROW({
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
      min_increment_minor: '100',
    });
    const bidClient = createBidClient({
      lot,
      topBidRow: { bidder_id: 'bidder-1', amount: '50.00', max_bid_gbp: '80.00' },
    });
    const { handlers } = setupBidRoute(bidClient.client, {
      userRows: [
        { id: 'user-1', username: 'thryftuser' },
        { id: 'bidder-1', username: 'collector_sam' },
      ],
    });

    const { result, reply } = await invoke(handlers, bidPath, bidParams, { amount: 55, ceiling: 60 });
    assert.equal(reply._sentCode, 201);
    const body = result as {
      bid: { bidderHandleMasked: string };
      lot: { highBidderId: string | null; bidderHandleMasked: string | null };
    };
    assert.equal(body.bid.bidderHandleMasked, 't***r', 'the placed bid masks the placer');
    assert.equal(body.lot.bidderHandleMasked, 'c***m', 'the lot mask follows the resolved leader');
  });

  it('degrades to u*** when the bidder has no username row', async () => {
    const bidClient = createBidClient({ lot: LIVE_LOT_ROW() });
    const { handlers } = setupBidRoute(bidClient.client, { userRows: [] });

    const { result, reply } = await invoke(handlers, bidPath, bidParams, { amount: 60 });
    assert.equal(reply._sentCode, 201);
    const body = result as { bid: { bidderHandleMasked: string } };
    assert.equal(body.bid.bidderHandleMasked, 'u***', 'missing username masks as u*** — never the raw id');
  });

  it('projects bidderHandleMasked on GET /current-lot via the users join', async () => {
    // fetchCurrentLotRow joins users on the projection's high_bidder_id —
    // the joined username masks the running leader for every reader.
    const { app, handlers } = createMockApp();
    const db = {
      query: async (sql: string, args: unknown[] = []) => {
        if (sql.includes('live_shopping_current_lots')) {
          assert.ok(
            sql.includes('JOIN users'),
            'the current-lot read must join users for the high bidder',
          );
          return {
            rows: [CURRENT_LOT_ROW({
              high_bidder_id: 'bidder-1',
              high_bidder_username: 'collector_sam',
            })],
          };
        }
        void args;
        return { rows: [] };
      },
      connect: async () => { throw new Error('not needed'); },
    };
    registerStreamingRoutes({
      app: app as never,
      db: db as never,
      createApiError: createApiError as never,
      resolveAuthenticatedUserId: resolveUser as never,
    });

    const { result } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/current-lot',
      { sessionId: 'sess-1' },
      undefined,
    );
    const lot = (result as { lot: { bidderHandleMasked: string | null; highBidderId: string | null } }).lot;
    // Privacy projection update (raw-id wire closure): this pin used to
    // assert `lot.highBidderId === 'bidder-1'` — the raw leader id rode the
    // public current-lot read for every reader. The read is now an
    // entitlement projection: a reader who is not the leader gets null and
    // the masked handle carries the identity. The leader's OWN entitled
    // response keeping their own id is covered by
    // streamingPrivacyProjection.test.ts.
    assert.equal(lot.highBidderId, null, 'a non-leader reader gets no raw leader id');
    assert.equal(lot.bidderHandleMasked, 'c***m');
  });
});

// ── 11. live_outbid notification (wave-38 residual) ──────────────────────
//
// live.bid.placed already carried outbidUserId; the wire-up queues the
// auctions-grammar "you've been outbid" notification — the previous leader
// on a takeover, the incoming bidder on an instant outbid — with a deep
// link back to the live room.

describe('live_outbid notification', () => {
  const bidPath = '/streaming/sessions/:sessionId/bids';
  const bidParams = { sessionId: 'sess-1' };

  it('notifies the displaced leader on a takeover', async () => {
    const notifications: Record<string, unknown>[] = [];
    const lot = LIVE_LOT_ROW({
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
      min_increment_minor: '100',
      lot_title: 'Y2K shoulder bag',
    });
    const bidClient = createBidClient({
      lot,
      topBidRow: { bidder_id: 'bidder-1', amount: '50.00', max_bid_gbp: null },
    });
    const { handlers } = setupBidRoute(bidClient.client, { notifications });

    const { reply } = await invoke(handlers, bidPath, bidParams, { amount: 60 });
    assert.equal(reply._sentCode, 201);

    assert.equal(notifications.length, 1, 'the displaced leader gets exactly one push');
    const note = notifications[0];
    assert.equal(note.userId, 'bidder-1');
    assert.equal(note.eventType, 'live_outbid');
    assert.equal(note.title, "You've been outbid");
    assert.match(String(note.body), /60\.00 GBP/);
    assert.match(String(note.body), /Y2K shoulder bag/, 'item context rides the body');
    // Bidder-identity family rule: the recipient is a third party to the new
    // leader, so the notification carries NO actor identity — the body says
    // "Someone outbid you" and the row must not name the outbidder beside
    // it (the auctions engine's auction_outbid follows the same rule;
    // bidderIdentityPrivacy.test.ts locks the rule across the family).
    assert.equal(
      note.actorUserId,
      undefined,
      'the displaced bidder must not receive the outbidder\'s actor id',
    );
    const payload = note.payload as Record<string, unknown>;
    assert.equal(payload.event, 'live_outbid');
    assert.equal(payload.sessionId, 'sess-1');
    assert.equal(payload.lotId, 'lot-1');
    assert.equal(payload.newBidAmountGbp, 60);
    assert.equal(payload.minimumNextBidGbp, 61, 'next bid prefills resolved price + increment');
    assert.equal(
      payload.bidderId,
      undefined,
      'the outbid payload carries no bidder identity for a third-party reader',
    );
    const route = note.route as { screen: string; params: Record<string, unknown> };
    assert.equal(route.screen, 'LiveStreamViewer', 'deep link returns to the live room');
    assert.equal(route.params.sessionId, 'sess-1');
    assert.match(String(note.idempotencyKey), /^live_outbid:/);
  });

  it('notifies the incoming bidder when the armed ceiling instantly outbids them', async () => {
    // Same beat as the auctions engine: outbidUserId IS the caller here —
    // eBay's instant "you were outbid" applies to them too.
    const notifications: Record<string, unknown>[] = [];
    const lot = LIVE_LOT_ROW({
      high_bid_minor: '5000',
      high_bidder_id: 'bidder-1',
      min_increment_minor: '100',
    });
    const bidClient = createBidClient({
      lot,
      topBidRow: { bidder_id: 'bidder-1', amount: '50.00', max_bid_gbp: '80.00' },
    });
    const { handlers } = setupBidRoute(bidClient.client, { notifications });

    const { reply } = await invoke(handlers, bidPath, bidParams, { amount: 55, ceiling: 60 });
    assert.equal(reply._sentCode, 201);
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].userId, 'user-1', 'the instantly-outbid caller is told');
    assert.equal(notifications[0].eventType, 'live_outbid');
  });

  it('sends nothing when nobody was displaced', async () => {
    const notifications: Record<string, unknown>[] = [];
    const lot = LIVE_LOT_ROW({
      high_bid_minor: '0',
      high_bidder_id: null,
      high_bid_id: null,
    });
    const bidClient = createBidClient({ lot, topBidRow: null });
    const { handlers } = setupBidRoute(bidClient.client, { notifications });

    const { reply } = await invoke(handlers, bidPath, bidParams, { amount: 60 });
    assert.equal(reply._sentCode, 201);
    assert.equal(notifications.length, 0, 'a first bid displaces nobody');
  });
});

// ── 12. Per-lot bid history (wave-38 residual) ───────────────────────────
//
// GET /streaming/sessions/:sessionId/lots/:lotId/bids — the masked public
// ledger: amount, masked handle, createdAt, isAuto/isProxy. Armed ceilings
// (max_bid_gbp) never surface — they are the bidder's private commitment.

describe('lot bid history', () => {
  const historyPath = '/streaming/sessions/:sessionId/lots/:lotId/bids';
  const historyParams = { sessionId: 'sess-1', lotId: 'lot-1' };

  function setupHistory(opts: {
    lotRows?: Record<string, unknown>[];
    bidRows?: Record<string, unknown>[];
    sessionRow?: Record<string, unknown> | null;
  }) {
    const engine = createEngineClient([]);
    const { db } = createEngineDb(engine.client, opts);
    const { app, handlers } = createMockApp();
    registerLiveLotEngineRoutes({
      app: app as never,
      db: db as never,
      resolveAuthenticatedUserId: resolveUser as never,
      createApiError: createApiError as never,
      calculateCommercePlatformChargeGbp: (() => 0) as never,
    });
    return handlers;
  }

  it('returns masked history — handles, isAuto labels, no ceilings or raw ids', async () => {
    const handlers = setupHistory({
      lotRows: [{ id: 'lot-1' }],
      bidRows: [
        // Newest first — the route ORDER BYs created_at DESC; the mock
        // returns the already-joined username column.
        { id: 'bid-3', amount: '61.00', is_auto: true, is_proxy: true, created_at: '2026-10-08T12:00:02Z', username: 'thryftuser' },
        { id: 'bid-2', amount: '56.00', is_auto: true, is_proxy: true, created_at: '2026-10-08T12:00:01Z', username: 'collector_sam' },
        { id: 'bid-1', amount: '55.00', is_auto: false, is_proxy: true, created_at: '2026-10-08T12:00:00Z', username: 'thryftuser' },
      ],
    });

    const { result, reply } = await invoke(handlers, historyPath, historyParams, undefined);
    assert.equal(reply._sentCode, 200);
    const bids = (result as {
      bids: {
        id: string; amount: number; bidderHandleMasked: string;
        isAuto: boolean; isProxy: boolean; createdAt: string;
      }[];
    }).bids;
    assert.equal(bids.length, 3);
    assert.equal(bids[0].amount, 61);
    assert.equal(bids[0].isAuto, true, 'proxy advance is honestly labelled auto');
    assert.equal(bids[1].bidderHandleMasked, 'c***m');
    assert.equal(bids[2].bidderHandleMasked, 't***r');
    assert.equal(bids[2].isAuto, false, 'the human bid is not labelled auto');
    for (const bid of bids) {
      const raw = JSON.stringify(bid);
      assert.ok(!raw.includes('bidder-1') && !raw.includes('user-1'),
        'no raw user id on the wire');
      assert.ok(!('maxBid' in bid) && !('max_bid_gbp' in bid),
        'armed ceilings never surface in public history');
    }
  });

  it('scopes the read to the session — a foreign lot is NOT_FOUND', async () => {
    const handlers = setupHistory({
      lotRows: [], // lot-1 belongs to another session — the scoped SELECT misses
      bidRows: [{ id: 'bid-1', amount: '55.00', is_auto: false, is_proxy: false, created_at: 'x', username: 'a' }],
    });
    await assert.rejects(
      invoke(handlers, historyPath, historyParams, undefined),
      (err: unknown) => (err as { code?: string }).code === 'LOT_NOT_FOUND',
    );
  });

  it('projects bidderHandleMasked on the single-lot highBid read', async () => {
    const handlers = setupHistory({
      lotRows: [LIVE_LOT_ROW({ status: 'open' })],
      bidRows: [{
        id: 'bid-9', bidder_id: 'bidder-1', amount: '72.00',
        max_bid_gbp: '90.00', is_proxy: true, is_auto: false,
        created_at: '2026-10-08T12:00:00Z', username: 'collector_sam',
      }],
    });

    // Invoked as the standing leader — the raw id rides bidderId only for
    // the leader themself (the isHighBidder self-check); every other reader
    // gets the masked handle.
    const { result } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/lots/:lotId',
      historyParams,
      undefined,
      { userId: 'bidder-1' },
    );
    const highBid = (result as {
      highBid: { bidderId: string | null; bidderHandleMasked: string; maxBid: number | null };
    }).highBid;
    assert.equal(highBid.bidderId, 'bidder-1');
    assert.equal(highBid.bidderHandleMasked, 'c***m');
    assert.equal(highBid.maxBid, 90, 'the owner-facing ceiling projection is unchanged');
  });
});
