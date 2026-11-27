import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerSupportReviewRoutes } from '../routes/supportReviews.js';

/**
 * photoUrls / evidenceMediaUrls previously accepted arbitrary external URLs
 * into surfaces rendered publicly (review_media on seller profiles) and in
 * support tickets. Both are now gated on the requester's own
 * upload_finalizations (public_url or the linked media_asset canonical_url).
 * These tests pin the gate: external URLs → 422 MEDIA_NOT_OWNED, owned URLs
 * pass through.
 */

type RouteHandler = (request: any, reply: any) => Promise<any>;

function createRouteHarness() {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    post(path: string, handler: RouteHandler) { handlers.set(`POST ${path}`, handler); },
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    patch(path: string, handler: RouteHandler) { handlers.set(`PATCH ${path}`, handler); },
    put(path: string, handler: RouteHandler) { handlers.set(`PUT ${path}`, handler); },
    delete(path: string, handler: RouteHandler) { handlers.set(`DELETE ${path}`, handler); },
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  return { app, handlers };
}

function createReply() {
  return {
    statusCode: 200,
    code(statusCode: number) { this.statusCode = statusCode; return this; },
    send(payload: unknown) { return payload; },
  };
}

/**
 * Fake pool answering review reads and the upload_finalizations provenance
 * join. Transaction-backed route writes are supplied by `connect()` below.
 * `ownedUrls` simulates the caller's own uploads.
 */
function createFakePool(opts: { ownedUrls?: string[]; orderExists?: boolean; orderStatus?: string }) {
  const owned = new Set(opts.ownedUrls ?? []);
  const pool = {
    async query(sql: string, params?: unknown[]) {
      const text = sql.replace(/\s+/g, ' ').trim();
      if (text.startsWith('SELECT id FROM orders WHERE')) {
        if (opts.orderExists === false) return { rows: [], rowCount: 0 };
        return { rows: [{ id: 'order_1234' }], rowCount: 1 };
      }
      if (text.startsWith('SELECT buyer_id, seller_id, status FROM orders')) {
        if (opts.orderExists === false) return { rows: [], rowCount: 0 };
        return {
          rows: [{ buyer_id: 'user_1', seller_id: 'seller_1', status: opts.orderStatus ?? 'delivered' }],
          rowCount: 1,
        };
      }
      if (text.startsWith('SELECT id, is_auto FROM order_reviews')) {
        return { rows: [], rowCount: 0 };
      }
      if (text.startsWith('SELECT uf.public_url, ma.canonical_url')) {
        const submitted = (params?.[1] as string[]) ?? [];
        const rows = submitted
          .filter((u) => owned.has(u))
          .map((u) => ({ public_url: u, canonical_url: null }));
        return { rows, rowCount: rows.length };
      }
      if (text.startsWith('SELECT id FROM support_tickets')) {
        return { rows: [], rowCount: 0 };
      }
      if (text.startsWith('SELECT buyer_id, seller_id FROM orders')) {
        return { rows: [{ buyer_id: 'user_1', seller_id: 'seller_1' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    // Return a canonical ticket row for the support create route. Review tests
    // use the same client stub but only assert that provenance validation passed.
    async connect() {
      return {
        async query(sql: string, params?: unknown[]) {
          const text = sql.replace(/\s+/g, ' ').trim();
          if (text.startsWith('SELECT id, buyer_id, seller_id FROM orders')) {
            return { rows: [{ id: 'order_1234', buyer_id: 'user_1', seller_id: 'seller_1' }], rowCount: 1 };
          }
          if (text.startsWith('INSERT INTO support_tickets')) {
            return {
              rows: [{
                id: params?.[0], order_id: params?.[2], topic_id: params?.[3],
                topic_label: params?.[4], details: params?.[5], status: 'open',
                evidence_media_urls: params?.[6],
                created_at: '2026-01-01T12:00:00.000Z', updated_at: '2026-01-01T12:00:00.000Z',
              }],
              rowCount: 1,
            };
          }
          return { rows: [], rowCount: 0 };
        },
        release() {},
      };
    },
  } as unknown as Pool;
  return pool;
}

function register(db: Pool) {
  const { app, handlers } = createRouteHarness();
  registerSupportReviewRoutes({
    app,
    db,
    createApiError: (code: string, message: string) => Object.assign(new Error(message), { code }),
    queueUserNotification: async () => null,
  });
  return handlers;
}

const authed = (body?: unknown, headers: Record<string, string> = {}) => ({
  authUser: { userId: 'user_1' },
  body,
  params: {},
  query: {},
  headers,
});

function createTicketReplayPool(options: { existingOpen?: Record<string, unknown> } = {}) {
  const rows = new Map<string, Record<string, unknown>>();
  const statements: string[] = [];
  const insertedParams: unknown[][] = [];
  const notifications: Record<string, unknown>[] = [];
  const db = {
    async query(sql: string, params?: unknown[]) {
      const text = sql.replace(/\s+/g, ' ').trim();
      if (text.startsWith('SELECT uf.public_url, ma.canonical_url')) {
        const urls = (params?.[1] as string[]) ?? [];
        return { rows: urls.map((url) => ({ public_url: url, canonical_url: null })), rowCount: urls.length };
      }
      return { rows: [], rowCount: 0 };
    },
    async connect() {
      return {
        async query(sql: string, params?: unknown[]) {
          const text = sql.replace(/\s+/g, ' ').trim();
          statements.push(text);
          if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') return { rows: [], rowCount: 0 };
          if (text.startsWith('SELECT id, buyer_id, seller_id FROM orders')) {
            return { rows: [{ id: 'order_1234', buyer_id: 'user_1', seller_id: 'seller_1' }], rowCount: 1 };
          }
          if (text.startsWith('SELECT id, order_id, topic_id, topic_label, details, status')) {
            const row = rows.get(String(params?.[0]));
            return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
          }
          if (text.startsWith('SELECT id FROM support_tickets')) {
            const existing = options.existingOpen;
            return { rows: existing ? [existing] : [], rowCount: existing ? 1 : 0 };
          }
          if (text.startsWith('INSERT INTO support_tickets')) {
            insertedParams.push(params ?? []);
            const row = {
              id: params?.[0], order_id: params?.[2], topic_id: params?.[3],
              topic_label: params?.[4], details: params?.[5], status: 'open',
              evidence_media_urls: params?.[6],
              created_at: '2026-01-01T12:00:00.000Z', updated_at: '2026-01-01T12:01:00.000Z',
            };
            rows.set(String(row.id), row);
            return { rows: [row], rowCount: 1 };
          }
          return { rows: [], rowCount: 0 };
        },
        release() {},
      };
    },
  } as unknown as Pool;
  return { db, rows, statements, insertedParams, notifications };
}

function registerTicketPool(pool: ReturnType<typeof createTicketReplayPool>) {
  const { app, handlers } = createRouteHarness();
  registerSupportReviewRoutes({
    app,
    db: pool.db,
    createApiError: (code: string, message: string) => Object.assign(new Error(message), { code }),
    queueUserNotification: async (input) => { pool.notifications.push(input); return null; },
  });
  return handlers;
}

const supportTicketPayload = {
  orderId: 'order_1234',
  topicId: 'item_not_as_described',
  topicLabel: 'Item not as described',
  details: 'The item arrived damaged.',
  evidenceMediaUrls: [],
};

const reviewParams = (orderId: string) => ({
  authUser: { userId: 'user_1' },
  params: { orderId },
  body: undefined as unknown,
  query: {},
  headers: {},
});

test('review POST rejects external photo URLs with MEDIA_NOT_OWNED', async () => {
  const handlers = register(createFakePool({ ownedUrls: [] }));
  const req = reviewParams('order_1234');
  req.body = { rating: 5, photoUrls: ['https://evil.example.com/x.jpg'] };
  const reply = createReply();
  const res = await handlers.get('POST /orders/:orderId/review')!(req, reply);
  assert.equal(reply.statusCode, 422);
  assert.equal(res.code, 'MEDIA_NOT_OWNED');
});

test('review POST accepts URLs owned by the requester', async () => {
  const handlers = register(createFakePool({ ownedUrls: ['https://cdn.app/u1/photo.jpg'] }));
  const req = reviewParams('order_1234');
  req.body = { rating: 5, photoUrls: ['https://cdn.app/u1/photo.jpg'] };
  const reply = createReply();
  const res = await handlers.get('POST /orders/:orderId/review')!(req, reply);
  // The gate passed — the request proceeded into the transaction stub.
  assert.notEqual(reply.statusCode, 422);
  assert.notEqual(res.code, 'MEDIA_NOT_OWNED');
});

test('review POST with no photos skips the gate entirely', async () => {
  const handlers = register(createFakePool({}));
  const req = reviewParams('order_1234');
  req.body = { rating: 4, comment: 'Great' };
  const reply = createReply();
  const res = await handlers.get('POST /orders/:orderId/review')!(req, reply);
  assert.notEqual(reply.statusCode, 422);
  assert.notEqual(res.code, 'MEDIA_NOT_OWNED');
});

test('support ticket POST rejects external evidence URLs', async () => {
  const handlers = register(createFakePool({ ownedUrls: [] }));
  const req = authed({
    orderId: 'order_1234',
    topicId: 'item_not_as_described',
    topicLabel: 'Item not as described',
    details: 'The item arrived damaged.',
    evidenceMediaUrls: ['https://evil.example.com/fake.jpg'],
  });
  const reply = createReply();
  const res = await handlers.get('POST /support/tickets')!(req, reply);
  assert.equal(reply.statusCode, 422);
  assert.equal(res.code, 'MEDIA_NOT_OWNED');
});

test('support ticket POST accepts owned evidence URLs', async () => {
  const handlers = register(createFakePool({ ownedUrls: ['https://cdn.app/u1/evidence.jpg'] }));
  const req = authed({
    orderId: 'order_1234',
    topicId: 'item_not_as_described',
    topicLabel: 'Item not as described',
    details: 'The item arrived damaged.',
    evidenceMediaUrls: ['https://cdn.app/u1/evidence.jpg'],
  });
  const reply = createReply();
  const res = await handlers.get('POST /support/tickets')!(req, reply);
  assert.equal(res.ok, true);
});

test('support ticket create locks the authorized order and returns the persisted canonical row', async () => {
  const pool = createTicketReplayPool();
  const handlers = registerTicketPool(pool);
  const reply = createReply();
  const res = await handlers.get('POST /support/tickets')!(authed(supportTicketPayload), reply);

  assert.equal(reply.statusCode, 201);
  assert.equal(res.ticket.createdAt, '2026-01-01T12:00:00.000Z');
  assert.equal(res.ticket.updatedAt, '2026-01-01T12:01:00.000Z');
  assert.match(pool.statements[1], /WHERE id = \$1 AND \(buyer_id = \$2 OR seller_id = \$2\).*FOR UPDATE/);
  assert.ok(pool.statements.includes('COMMIT'));
  assert.match(pool.statements.find((sql) => sql.startsWith('INSERT INTO support_tickets'))!, /RETURNING id, order_id/);
  assert.equal(pool.notifications.length, 1);
  assert.deepEqual(pool.notifications[0].route, { screen: 'OrderDetail', params: { orderId: 'order_1234' } });
  assert.deepEqual(pool.notifications[0].payload, { orderId: 'order_1234', topicLabel: 'Item not as described' });
});

test('keyed support ticket retry replays the exact owner-scoped canonical row', async () => {
  const pool = createTicketReplayPool();
  const handlers = registerTicketPool(pool);
  const key = '550e8400-e29b-41d4-a716-446655440000';
  const firstReply = createReply();
  const first = await handlers.get('POST /support/tickets')!(authed(supportTicketPayload, { 'idempotency-key': key }), firstReply);
  const replayReply = createReply();
  const replay = await handlers.get('POST /support/tickets')!(authed(supportTicketPayload, { 'idempotency-key': key }), replayReply);

  assert.equal(firstReply.statusCode, 201);
  assert.equal(replayReply.statusCode, 200);
  assert.deepEqual(replay.ticket, first.ticket);
  assert.equal(pool.insertedParams.length, 1);
  assert.equal(pool.notifications.length, 1);
});

test('support ticket idempotency key cannot be reused with a different request', async () => {
  const pool = createTicketReplayPool();
  const handlers = registerTicketPool(pool);
  const key = '550e8400-e29b-41d4-a716-446655440000';
  await handlers.get('POST /support/tickets')!(authed(supportTicketPayload, { 'idempotency-key': key }), createReply());
  const reply = createReply();
  const res = await handlers.get('POST /support/tickets')!(authed({ ...supportTicketPayload, details: 'Changed details.' }, { 'idempotency-key': key }), reply);

  assert.equal(reply.statusCode, 409);
  assert.equal(res.code, 'IDEMPOTENCY_KEY_REUSED');
  assert.equal(pool.insertedParams.length, 1);
});

test('open support ticket conflict returns only that owner-visible ticket id', async () => {
  const pool = createTicketReplayPool({ existingOpen: { id: 'ticket_existing' } });
  const handlers = registerTicketPool(pool);
  const reply = createReply();
  const res = await handlers.get('POST /support/tickets')!(authed(supportTicketPayload), reply);

  assert.equal(reply.statusCode, 409);
  assert.equal(res.code, 'RESOLUTION_ALREADY_OPEN');
  assert.equal(res.ticketId, 'ticket_existing');
  assert.ok(pool.statements.includes('ROLLBACK'));
  assert.equal(pool.insertedParams.length, 0);
});

test('invalid support ticket idempotency key is rejected before persistence', async () => {
  const pool = createTicketReplayPool();
  const handlers = registerTicketPool(pool);
  const reply = createReply();
  const res = await handlers.get('POST /support/tickets')!(authed(supportTicketPayload, { 'idempotency-key': 'short' }), reply);

  assert.equal(reply.statusCode, 400);
  assert.equal(res.code, 'INVALID_IDEMPOTENCY_KEY');
  assert.equal(pool.statements.length, 0);
});

test('support ticket status PATCH returns the canonical owner-scoped ticket', async () => {
  const returnedTicket = {
    id: 'ticket_123',
    order_id: 'order_1234',
    topic_id: 'delivery',
    topic_label: 'Delivery',
    details: 'The parcel is late.',
    status: 'closed',
    evidence_media_urls: null,
    created_at: '2026-01-01T12:00:00.000Z',
    updated_at: '2026-01-02T12:00:00.000Z',
  };
  let queryText = '';
  let queryParams: unknown[] = [];
  const db = {
    async query(sql: string, params?: unknown[]) {
      queryText = sql.replace(/\s+/g, ' ').trim();
      queryParams = params ?? [];
      return { rows: [returnedTicket], rowCount: 1 };
    },
  } as unknown as Pool;
  const handlers = register(db);
  const req = authed({ status: 'closed' });
  req.params = { ticketId: 'ticket_123' };

  const res = await handlers.get('PATCH /support/tickets/:ticketId/status')!(req, createReply());

  assert.match(queryText, /WHERE id = \$2 AND user_id = \$3/);
  assert.deepEqual(queryParams, ['closed', 'ticket_123', 'user_1']);
  assert.deepEqual(res, {
    ok: true,
    ticket: {
      id: 'ticket_123',
      orderId: 'order_1234',
      topicId: 'delivery',
      topicLabel: 'Delivery',
      details: 'The parcel is late.',
      status: 'closed',
      evidenceMediaUrls: [],
      createdAt: '2026-01-01T12:00:00.000Z',
      updatedAt: '2026-01-02T12:00:00.000Z',
    },
  });
});
