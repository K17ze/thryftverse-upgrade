import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerSellerHubRoutes } from '../routes/sellerHub.js';

/**
 * GET /seller/momentum — the Depop listing-screen momentum grammar
 * (itemsListed / itemsListedToday / listingsPosted, OBSERVED ViewState
 * fields in the 2.415 class inventory).
 *
 * Pins: the 401 gate, the single non-deleted aggregate scoped to the CALLER
 * own listings, "today" as the DATABASE's calendar day (CURRENT_DATE in the
 * SQL — never the process clock, the checkout-hold lesson), and the integer
 * projection including the missing-row fallback.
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
    log: { error() {} },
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
  };
}

function buildMomentumDb(result: { listed_today: string; listings_posted: string } | null) {
  const statements: string[] = [];
  const db = {
    async query(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      if (normalized.includes('COUNT(*) FILTER (WHERE created_at::date = CURRENT_DATE)')) {
        return result ? { rowCount: 1, rows: [result] } : { rowCount: 0, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
    async connect() {
      throw new Error('momentum is a read — it must not open a transaction');
    },
  } as unknown as Pool;
  return { db, statements };
}

const AUTH_REQUEST = { authUser: { userId: 'seller_1' }, id: 'req_1' };

test('momentum requires authentication', async () => {
  const { app, handlers } = createRouteHarness();
  const { db } = buildMomentumDb(null);
  registerSellerHubRoutes({ app, readDb: db, db });
  const handler = handlers.get('GET /seller/momentum');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler({ authUser: undefined, id: 'req_1' }, reply);
  assert.equal(reply.statusCode, 401);
  assert.equal(result.ok, false);
});

test('momentum returns the caller counts from one non-deleted aggregate', async () => {
  const { app, handlers } = createRouteHarness();
  const { db, statements } = buildMomentumDb({ listed_today: '3', listings_posted: '38' });
  registerSellerHubRoutes({ app, readDb: db, db });
  const handler = handlers.get('GET /seller/momentum');
  assert.ok(handler);
  const result = await handler(AUTH_REQUEST, createReply());
  assert.deepEqual(result, { ok: true, momentum: { listedToday: 3, listingsPosted: 38 } });
  const aggregate = statements.find((s) => s.includes('FROM listings'));
  assert.ok(aggregate);
  // Scoped to the caller's own non-deleted listings — deleted rows are not
  // part of the seller's posting history.
  assert.match(aggregate!, /seller_id = \$1 AND status != 'deleted'/);
  // "Today" is the DATABASE's calendar day — CURRENT_DATE in the SQL, never
  // the process clock (a host clock ahead of the database must not stamp rows
  // into a day they are not in).
  assert.match(aggregate!, /created_at::date = CURRENT_DATE/);
});

test('momentum projects zeros when the aggregate row is missing', async () => {
  const { app, handlers } = createRouteHarness();
  const { db } = buildMomentumDb(null);
  registerSellerHubRoutes({ app, readDb: db, db });
  const handler = handlers.get('GET /seller/momentum');
  assert.ok(handler);
  const result = await handler(AUTH_REQUEST, createReply());
  assert.deepEqual(result, { ok: true, momentum: { listedToday: 0, listingsPosted: 0 } });
});