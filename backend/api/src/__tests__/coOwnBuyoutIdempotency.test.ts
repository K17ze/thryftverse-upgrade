import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { registerCoOwnRoutes } = await import('../routes/coOwn.js');

type RouteHandler = (request: any, reply: any) => Promise<any>;

function createHarness(db: Pool) {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    post(path: string, optionsOrHandler: unknown, handler?: RouteHandler) {
      handlers.set(`POST ${path}`, handler ?? optionsOrHandler as RouteHandler);
    },
    patch() {}, put() {}, delete() {},
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  registerCoOwnRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'bidder_a',
    ensureUserExists: async () => {},
    createApiError: (code: string, message: string) => Object.assign(new Error(message), { code }),
    getApiError: () => null,
    createRuntimeId: (prefix: string) => `${prefix}_test`,
    toJsonString: (value: unknown) => JSON.stringify(value),
    roundTo: (value: number, decimals: number) => {
      const factor = 10 ** decimals;
      return Math.round(value * factor) / factor;
    },
    parseQueryBoolean: () => false,
    appendComplianceAuditSafe: async () => {},
    queueUserNotification: async () => 'notification_test',
    getOnezeMintBurnHaltState: async () => ({ halted: false }),
    ledgerTablesAvailable: async () => false,
    ensureLedgerAccount: async () => 1,
    appendLedgerEntry: async () => {},
  });
  return handlers;
}

function reply() {
  return {
    statusCode: 200,
    code(code: number) { this.statusCode = code; return this; },
  };
}

test('replays only the owner’s committed order cancellation without releasing reserves twice', async () => {
  let owner = 'bidder_a';
  let reason = 'user';
  let hasReceipt = true;
  const statements: string[] = [];
  const client = {
    async query(sql: string, params?: unknown[]) {
      statements.push(sql);
      if (sql.includes('RETURNING next_sequence')) return { rows: [{ next_sequence: '15' }] };
      if (sql.includes('FROM coOwn_orders')) {
        return { rows: [{ id: 41, user_id: owner, status: 'cancelled', cancel_reason: reason, filled_units: 2, remaining_units: 0 }] };
      }
      if (sql.includes('FROM domain_outbox')) {
        assert.deepEqual(params, ['coown_order_cancelled_41', 'coown_order:asset_1:41', 'bidder_a']);
        return { rows: [], rowCount: hasReceipt ? 1 : 0 };
      }
      return { rows: [] };
    },
    release() {},
  };
  const handlers = createHarness({ connect: async () => client } as unknown as Pool);
  const cancel = handlers.get('POST /co-own/assets/:assetId/orders/:orderId/cancel');
  assert.ok(cancel);
  const request = {
    authUser: { userId: 'bidder_a' },
    params: { assetId: 'asset_1', orderId: 41 },
    body: { userId: 'bidder_a' },
  };

  assert.deepEqual(await cancel(request, reply()), {
    ok: true, order: { id: 41, status: 'cancelled', filledUnits: 2, remainingUnits: 0 },
  });
  hasReceipt = false;
  const legacyCancel = reply();
  await cancel(request, legacyCancel);
  assert.equal(legacyCancel.statusCode, 409);
  reason = 'system';
  const systemCancel = reply();
  await cancel(request, systemCancel);
  assert.equal(systemCancel.statusCode, 409);
  owner = 'other_owner';
  const wrongOwner = reply();
  await cancel(request, wrongOwner);
  assert.equal(wrongOwner.statusCode, 403);
  assert.equal(statements.filter((sql) => sql === 'ROLLBACK').length, 4);
  assert.equal(statements.some((sql) => /UPDATE coown_order_reservations|INSERT INTO domain_outbox|COMMIT/i.test(sql)), false);
});

function seededReceiptHash() {
  return crypto.createHash('sha256').update(JSON.stringify({
    offerPriceGbp: 10.1234,
    targetUnits: null,
    expiresInHours: 24,
    metadata: { alpha: 1, beta: 2 },
  })).digest('hex');
}

function createReplayPostHarness(requestHash: string) {
  const statements: string[] = [];
  const responseBody = {
    ok: true,
    offer: {
      id: 'buyout_original', assetId: 'asset_1', bidderUserId: 'bidder_a',
      offerPriceGbp: 10.1234, targetUnits: 3, acceptedUnits: 0,
      status: 'open', expiresAt: '2026-11-18T22:00:00.000Z',
      createdAt: '2026-11-17T22:00:00.000Z', updatedAt: '2026-11-17T22:00:00.000Z',
    },
    aml: null,
  };
  const client = {
    async query(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      if (normalized.includes('FROM coown_buyout_offer_idempotency')) {
        return { rows: [{ request_hash: requestHash, response_status: 201, response_body: responseBody }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  const db = {
    async connect() { return client; },
    async query() { throw new Error('replay must not query the pool'); },
  } as unknown as Pool;
  const handlers = createHarness(db);
  const handler = handlers.get('POST /co-own/assets/:assetId/buyout-offers');
  assert.ok(handler);
  return { handler, statements, responseBody };
}

test('buyout offer lookup is authenticated and scoped to the caller, asset, and key', async () => {
  const seen: unknown[][] = [];
  const responseBody = {
    ok: true,
    offer: { id: 'buyout_original', assetId: 'asset_1', bidderUserId: 'bidder_a' },
    aml: null,
  };
  const db = {
    async query(sql: string, params: unknown[]) {
      assert.match(sql, /coown_buyout_offer_idempotency/);
      seen.push(params);
      return { rows: [{ response_body: responseBody }], rowCount: 1 };
    },
  } as unknown as Pool;
  const handlers = createHarness(db);
  const handler = handlers.get('GET /co-own/assets/:assetId/buyout-offers/lookup-by-key/:idempotencyKey');
  assert.ok(handler);

  const result = await handler({
    authUser: { userId: 'bidder_a' },
    params: { assetId: 'asset_1', idempotencyKey: 'command-key-123' },
  }, reply());

  assert.deepEqual(seen, [['asset_1', 'bidder_a', 'command-key-123']]);
  assert.deepEqual(result, { ok: true, offer: responseBody.offer });
});

test('buyout offer lookup fails closed when unauthenticated', async () => {
  let queried = false;
  const db = {
    async query() { queried = true; return { rows: [], rowCount: 0 }; },
  } as unknown as Pool;
  const handlers = createHarness(db);
  const handler = handlers.get('GET /co-own/assets/:assetId/buyout-offers/lookup-by-key/:idempotencyKey');
  assert.ok(handler);
  const res = reply();

  const result = await handler({ params: { assetId: 'asset_1', idempotencyKey: 'command-key-123' } }, res);

  assert.equal(res.statusCode, 401);
  assert.deepEqual(result, { ok: false, error: 'Authentication required' });
  assert.equal(queried, false);
});

test('buyout POST replays the original response for normalized equivalent intent without side effects', async () => {
  const { handler, statements, responseBody } = createReplayPostHarness(seededReceiptHash());
  const res = reply();

  const result = await handler({
    authUser: { userId: 'bidder_a' },
    params: { assetId: 'asset_1' },
    body: {
      bidderUserId: 'bidder_a', offerPriceGbp: 10.12341,
      idempotencyKey: 'command-key-123', metadata: { beta: 2, alpha: 1 },
    },
  }, res);

  assert.equal(res.statusCode, 201);
  assert.deepEqual(result, responseBody);
  assert.deepEqual(statements.map((sql) => sql.match(/^(BEGIN|COMMIT)|pg_advisory_xact_lock|FROM coown_buyout_offer_idempotency/)?.[0]), [
    'BEGIN', 'pg_advisory_xact_lock', 'FROM coown_buyout_offer_idempotency', 'COMMIT',
  ]);
  assert.equal(statements.some((sql) => /INSERT INTO coOwn_buyout_offers|appendDomainEvent/i.test(sql)), false);
});

test('buyout POST rejects a key reused with changed terms before mutable checks or side effects', async () => {
  const { handler, statements } = createReplayPostHarness(seededReceiptHash());
  const res = reply();

  const result = await handler({
    authUser: { userId: 'bidder_a' },
    params: { assetId: 'asset_1' },
    body: {
      bidderUserId: 'bidder_a', offerPriceGbp: 11,
      idempotencyKey: 'command-key-123', metadata: { alpha: 1, beta: 2 },
    },
  }, res);

  assert.equal(res.statusCode, 409);
  assert.deepEqual(result, {
    ok: false,
    code: 'IDEMPOTENCY_KEY_REUSED',
    error: 'Idempotency key was already used with different buyout terms',
  });
  assert.equal(statements.at(-1), 'COMMIT');
  assert.equal(statements.some((sql) => /FROM coOwn_assets|INSERT INTO coOwn_buyout_offers|appendDomainEvent/i.test(sql)), false);
});
