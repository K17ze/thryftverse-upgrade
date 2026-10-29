import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { registerCoOwnRoutes } from '../routes/coOwn.js';

/**
 * Watchlist pagination — GET /co-own/watchlist mirrors the catalogue's
 * paging contract: an opaque base64 offset cursor, a bounded page size, and
 * server-side search/sort applied before the page boundary. These tests
 * capture the SQL the route emits the same way the catalogue pagination
 * tests do.
 */

type RouteHandler = (request: any, reply: any) => Promise<any>;

function createRouteHarness() {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    post(path: string, handler: RouteHandler) {
      handlers.set(`POST ${path}`, handler);
    },
    get(path: string, handler: RouteHandler) {
      handlers.set(`GET ${path}`, handler);
    },
    patch(path: string, handler: RouteHandler) {
      handlers.set(`PATCH ${path}`, handler);
    },
    put(path: string, handler: RouteHandler) {
      handlers.set(`PUT ${path}`, handler);
    },
    delete(path: string, handler: RouteHandler) {
      handlers.set(`DELETE ${path}`, handler);
    },
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  return { app, handlers };
}

function createReply() {
  return {
    statusCode: 200,
    code(statusCode: number) {
      this.statusCode = statusCode;
      return this;
    },
    send(payload: unknown) {
      return payload;
    },
  };
}

function register(handlersDb: Pool) {
  const { app, handlers } = createRouteHarness();
  registerCoOwnRoutes({
    app,
    db: handlersDb,
    resolveAuthenticatedUserId: () => 'user_1',
    ensureUserExists: async () => {},
    createApiError: (code: string, message: string) =>
      Object.assign(new Error(message), { code }),
    getApiError: () => null,
    createRuntimeId: (prefix: string) => `${prefix}_test`,
    toJsonString: (value: unknown) => JSON.stringify(value),
    roundTo: (value: number, decimals: number) => {
      const factor = 10 ** decimals;
      return Math.round(value * factor) / factor;
    },
    parseQueryBoolean: () => false,
    appendComplianceAuditSafe: async () => {},
    queueUserNotification: async () => 'notif_1',
    getOnezeMintBurnHaltState: async () => ({ halted: false }),
    ledgerTablesAvailable: async () => false,
    ensureLedgerAccount: async () => 1,
    appendLedgerEntry: async () => {},
  });
  return handlers;
}

type CapturedCall = { sql: string; params: unknown[] | undefined };

/** Recording db/client double: each call is matched by SQL prefix/fragment. */
function buildRecordingDb(matchers: Array<{ match: RegExp; rows: Record<string, unknown>[] }>) {
  const calls: CapturedCall[] = [];
  const run = async (sql: string, params?: unknown[]) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    calls.push({ sql: normalized, params });
    for (const m of matchers) {
      if (m.match.test(normalized)) {
        return { rows: m.rows, rowCount: m.rows.length };
      }
    }
    if (normalized.startsWith('UPDATE') || normalized.startsWith('INSERT')) {
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };
  const client = {
    query: run,
    release() {},
  } as unknown as PoolClient;
  const db = {
    query: run,
    async connect() {
      return client;
    },
  } as unknown as Pool;
  return { db, calls };
}

/** A watchlist row shaped like the coown_watchlist ⋈ coOwn_assets
 * projection the route maps through toCoOwnAssetListItem. */
function watchlistRow(id: string): Record<string, unknown> {
  return {
    id,
    listing_id: `listing-${id}`,
    issuer_id: 'issuer_1',
    title: `Asset ${id}`,
    image_url: null,
    total_units: 100,
    available_units: 50,
    unit_price_gbp: 10,
    unit_price_stable: 10,
    settlement_mode: 'ONEZE',
    issuer_jurisdiction: 'UK',
    market_move_pct_24h: null,
    holders: 3,
    volume_24h_gbp: 0,
    best_bid_gbp: null,
    best_ask_gbp: null,
    bid_depth_units: 0,
    ask_depth_units: 0,
    is_open: true,
    created_at: '2026-10-01T00:00:00.000Z',
    updated_at: '2026-10-01T00:00:00.000Z',
    listing_tier: 'listed',
    has_exit: false,
    last_trade_price_gbp: null,
    category: 'Watches',
    issuer_username: 'issuer',
    issuer_display_name: 'Issuer',
    issuer_avatar: null,
    issuer_location: null,
    issuer_verification_tier: null,
  };
}

const watchlistQuery = (calls: CapturedCall[]) =>
  calls.find((call) => call.sql.includes('FROM coown_watchlist w'))!;

test('exact category and lifecycle criteria apply before catalogue pagination', async () => {
  const { db, calls } = buildRecordingDb([]);
  const handlers = register(db);
  await handlers.get('GET /co-own/assets')!({ query: { category: 'Watches', segment: 'trading', sort: 'movers', limit: 2 } }, createReply());
  const query = calls.find(call => call.sql.includes('FROM coOwn_assets sa'))!;
  assert.ok(query.sql.includes('LOWER(l.category) = LOWER($1)'));
  assert.ok(query.sql.includes('sa.available_units = 0'));
  assert.ok(query.sql.indexOf('LOWER(l.category)') < query.sql.lastIndexOf('LIMIT'));
  assert.ok(query.sql.includes('ORDER BY ABS(sa.market_move_pct_24h) DESC NULLS LAST'));
  assert.deepEqual(query.params, ['Watches', 3, 0]);
});

test('watchlist category remains exact and combines with escaped search', async () => {
  const { db, calls } = buildRecordingDb([]);
  const handlers = register(db);
  await handlers.get('GET /co-own/watchlist')!({ query: { category: 'Watches', search: '50%_watch' } }, createReply());
  const query = watchlistQuery(calls);
  assert.ok(query.sql.includes('LOWER(l.category) = LOWER($2)'));
  assert.deepEqual(query.params, ['user_1', 'Watches', '%50\\%\\_watch%', 51, 0]);
});

test('watchlist defaults to the watched ordering and reports nextCursor null under the limit', async () => {
  const rows = [watchlistRow('a1'), watchlistRow('a2')];
  const { db, calls } = buildRecordingDb([{ match: /FROM coown_watchlist/, rows }]);
  const handlers = register(db);
  const response = await handlers.get('GET /co-own/watchlist')!({ query: {} }, createReply());
  const query = watchlistQuery(calls);
  assert.ok(query.sql.includes('ORDER BY w.created_at DESC, w.asset_id DESC LIMIT'));
  // Default limit is 50; the probe fetches limit+1 with offset 0.
  assert.deepEqual(query.params, ['user_1', 51, 0]);
  assert.equal(response.ok, true);
  assert.equal(response.nextCursor, null);
  assert.equal(response.items.length, 2);
});

test('watchlist second page applies the decoded offset and emits the next opaque cursor', async () => {
  // limit 2 + the extra probe row = hasMore.
  const rows = [watchlistRow('a3'), watchlistRow('a4'), watchlistRow('a5')];
  const { db, calls } = buildRecordingDb([{ match: /FROM coown_watchlist/, rows }]);
  const handlers = register(db);
  const cursor = Buffer.from('2').toString('base64');
  const response = await handlers.get('GET /co-own/watchlist')!({ query: { limit: 2, cursor } }, createReply());
  const query = watchlistQuery(calls);
  assert.deepEqual(query.params, ['user_1', 3, 2]);
  assert.equal(response.items.length, 2);
  assert.equal(response.nextCursor, Buffer.from('4').toString('base64'));
});

test('watchlist treats an invalid cursor as the first page', async () => {
  for (const cursor of ['%%%', Buffer.from('abc').toString('base64'), Buffer.from('999999').toString('base64')]) {
    const { db, calls } = buildRecordingDb([]);
    const handlers = register(db);
    const response = await handlers.get('GET /co-own/watchlist')!({ query: { limit: 10, cursor } }, createReply());
    const query = watchlistQuery(calls);
    assert.deepEqual(query.params, ['user_1', 11, 0]);
    assert.equal(response.nextCursor, null);
  }
});

test('watchlist search escapes ILIKE wildcards and applies the four-field predicate', async () => {
  const { db, calls } = buildRecordingDb([]);
  const handlers = register(db);
  await handlers.get('GET /co-own/watchlist')!({ query: { limit: 20, search: '50%_watch' } }, createReply());
  const query = watchlistQuery(calls);
  const where = query.sql.slice(query.sql.indexOf('WHERE'));
  assert.ok(where.includes('sa.title ILIKE $2'));
  assert.ok(where.includes('sa.issuer_jurisdiction ILIKE $2'));
  assert.ok(where.includes('u.username ILIKE $2'));
  assert.ok(where.includes('l.category ILIKE $2'));
  assert.deepEqual(query.params, ['user_1', '%50\\%\\_watch%', 21, 0]);
});

test('watchlist market sorts reuse the catalogue order clauses before the page boundary', async () => {
  const expectations: Record<string, string> = {
    price_asc: 'ORDER BY sa.unit_price_gbp ASC, sa.id ASC',
    price_desc: 'ORDER BY sa.unit_price_gbp DESC, sa.id ASC',
    movers: 'ORDER BY ABS(sa.market_move_pct_24h) DESC NULLS LAST, sa.id DESC',
    newest: 'ORDER BY sa.created_at DESC, sa.id DESC',
    volume: 'ORDER BY sa.volume_24h_gbp DESC, sa.created_at DESC, sa.id DESC',
  };
  for (const [sort, clause] of Object.entries(expectations)) {
    const { db, calls } = buildRecordingDb([]);
    const handlers = register(db);
    await handlers.get('GET /co-own/watchlist')!({ query: { sort, limit: 20 } }, createReply());
    const query = watchlistQuery(calls);
    assert.ok(query.sql.includes(`${clause} LIMIT`), `${sort} → ${clause}`);
    assert.ok(query.sql.indexOf(clause) > query.sql.indexOf('WHERE'), 'ordering follows the predicate');
  }
});

test('watchlist rejects unrecognised ordering before querying the database', async () => {
  const { db, calls } = buildRecordingDb([]);
  const handlers = register(db);
  await assert.rejects(() =>
    handlers.get('GET /co-own/watchlist')!({ query: { sort: 'untrusted SQL' } }, createReply()));
  assert.equal(calls.length, 0);
});
