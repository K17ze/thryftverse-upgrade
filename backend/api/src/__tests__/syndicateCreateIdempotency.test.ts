/**
 * Syndicate pool-creation idempotency (2026-12-15 audit closure).
 *
 * POST /co-own/syndicates was a bare three-row create with no dedupe — a
 * double-tap (or a retry after a lost response) minted two pools on the
 * same asset. The route now accepts an optional client idempotencyKey and
 * claims it on wallet_idempotency_keys inside the create transaction (the
 * repo's claim-before-mutate discipline: INSERT ... ON CONFLICT DO NOTHING
 * pending marker + stored response replay), so a retried POST replays the
 * original pool instead of opening a second one. Creators may still open
 * multiple pools: no natural key is imposed when no key is supplied.
 *
 * Route-level retry tests through registerCoOwnSyndicateRoutes + inject.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify, { type FastifyInstance } from 'fastify';
import type { ApiError } from '../lib/workerHelpers.js';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { registerCoOwnSyndicateRoutes } = await import('../routes/coOwnSyndicates.js');
const { hashWalletIdempotencyPayload } = await import('../lib/walletMoneyPath.js');

interface Receipt {
  request_hash: string;
  response_payload: Record<string, unknown>;
}

function setup() {
  const receipts = new Map<string, Receipt>();
  const statements: string[] = [];
  const syndicateInserts: unknown[][] = [];
  let idCounter = 0;
  const nextId = (prefix: string) => `${prefix}_test${(idCounter += 1)}`;

  const syndicateRow = {
    id: 'syn_created',
    name: 'Vintage Denim Pool',
    creator_user_id: 'user_1',
    asset_id: 'asset_1',
    member_cap: 10,
    units_target: 100,
    min_contribution_gbp: '5.0000',
    max_contribution_gbp: '500.0000',
    terms_note: null,
    status: 'open',
    created_at: '2026-12-15T00:00:00.000Z',
    funding_deadline: '2026-12-29T00:00:00.000Z',
    funded_at: null,
    execution_deadline: null,
    funded_price_gbp: null,
    organizer_username: 'creator_x',
    unit_price_gbp: '5.00',
    asset_is_open: true,
    asset_listing_tier: 'listed',
    asset_available_units: 500,
  };

  const client = {
    async query(sql: string, params: unknown[] = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      statements.push(norm);

      if (norm.includes("to_regclass('public.wallet_idempotency_keys')")) {
        return { rows: [{ exists: true }], rowCount: 1 };
      }

      if (norm.startsWith('INSERT INTO wallet_idempotency_keys')) {
        const [userId, operation, key, hash, payload] = params as [string, string, string, string, string];
        const id = `${userId}|${operation}|${key}`;
        if (receipts.has(id)) {
          return { rows: [], rowCount: 0 };
        }
        receipts.set(id, {
          request_hash: hash,
          response_payload: JSON.parse(payload) as Receipt['response_payload'],
        });
        return { rows: [{ idempotency_key: key }], rowCount: 1 };
      }

      if (norm.includes('FROM wallet_idempotency_keys') && norm.includes('FOR UPDATE')) {
        const [userId, operation, key] = params as [string, string, string];
        const row = receipts.get(`${userId}|${operation}|${key}`);
        return {
          rows: row ? [{ request_hash: row.request_hash, response_payload: row.response_payload }] : [],
          rowCount: row ? 1 : 0,
        };
      }

      if (norm.startsWith('UPDATE wallet_idempotency_keys')) {
        const [userId, operation, key, hash, payload] = params as [string, string, string, string, string];
        const existing = receipts.get(`${userId}|${operation}|${key}`);
        if (!existing || existing.request_hash !== hash) {
          return { rows: [], rowCount: 0 };
        }
        existing.response_payload = JSON.parse(payload) as Receipt['response_payload'];
        return { rows: [], rowCount: 1 };
      }

      if (norm.includes('INSERT INTO coown_syndicates')) {
        syndicateInserts.push(params);
        return { rows: [], rowCount: 1 };
      }
      if (norm.includes('INSERT INTO coown_syndicate_members')) {
        return { rows: [], rowCount: 1 };
      }
      if (norm.includes('INSERT INTO coown_syndicate_executions')) {
        return { rows: [], rowCount: 1 };
      }

      if (norm.includes('FROM coown_syndicates s')) {
        return { rows: [syndicateRow], rowCount: 1 };
      }
      if (norm.includes('FROM coown_syndicate_members m')) {
        return {
          rows: [
            {
              syndicate_id: 'syn_created',
              id: 'synm_test',
              user_id: 'user_1',
              role: 'organizer',
              joined_at: '2026-12-15T00:00:00.000Z',
              username: 'creator_x',
              display_name: null,
              avatar: null,
              contribution_gbp: '0',
            },
          ],
          rowCount: 1,
        };
      }
      if (norm.includes('FROM coown_syndicate_executions e')) {
        return {
          rows: [
            {
              syndicate_id: 'syn_created',
              id: 'sye_test',
              kind: 'note',
              actor_username: 'creator_x',
              amount_gbp: null,
              units: null,
              note: 'Pool opened by @creator_x.',
              created_at: '2026-12-15T00:00:00.000Z',
            },
          ],
          rowCount: 1,
        };
      }

      return { rows: [], rowCount: 0 };
    },
    release() {},
  };

  const db = {
    connect: async () => client,
    async query(sql: string) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      statements.push(norm);
      if (norm.includes('FROM coOwn_assets')) {
        return { rows: [{ id: 'asset_1', total_units: 500 }], rowCount: 1 };
      }
      if (norm.includes('FROM users')) {
        return { rows: [{ username: 'creator_x' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  let app: FastifyInstance = Fastify();
  registerCoOwnSyndicateRoutes({
    app,
    db: db as never,
    resolveAuthenticatedUserId: () => 'user_1',
    ensureUserExists: async () => {},
    createApiError: (code: string, message: string) =>
      Object.assign(new Error(message), { code, statusCode: 409 }),
    getApiError: (error: unknown) => {
      if (error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string') {
        return error as unknown as ApiError;
      }
      return null;
    },
    createRuntimeId: nextId,
    toJsonString: (value: unknown) => JSON.stringify(value),
    roundTo: (value: number, decimals: number) => {
      const factor = 10 ** decimals;
      return Math.round(value * factor) / factor;
    },
    // This suite pins creation idempotency, not the trading policy — the
    // fake DB models no compliance tables and no Redis, so the shared
    // policy (halt → exit → eligibility → capability) is injected
    // permissive here, the same posture coOwnDripSettlement.test.ts takes.
    // The policy's own acceptance matrix lives in
    // syndicateTradingPolicy.test.ts.
    tradingPolicy: {
      getHaltState: async () => ({ halted: false }),
      evaluateMarketEligibility: async () => ({
        allowed: true,
        code: 'ELIGIBLE',
        message: 'eligible',
      }),
      evaluateWalletCapability: async () => ({
        allowed: true,
        code: 'CAPABLE',
      }),
    },
  });

  return { app, statements, syndicateInserts, receipts, client };
}

const createBody = {
  name: 'Vintage Denim Pool',
  assetId: 'asset_1',
  memberCap: 10,
  unitsTarget: 100,
  minContributionGbp: 5,
  maxContributionGbp: 500,
};

test('first keyed pool creation inserts once and stores the receipt', async () => {
  const harness = setup();
  const app = harness.app;

  const response = await app.inject({
    method: 'POST',
    url: '/co-own/syndicates',
    payload: { ...createBody, idempotencyKey: 'open-pool-key-1' },
  });

  assert.equal(response.statusCode, 201);
  assert.equal(response.json().ok, true);
  assert.equal(harness.syndicateInserts.length, 1);
  assert.ok(harness.receipts.has('user_1|syndicate_create|open-pool-key-1'));

  const claimIdx = harness.statements.findIndex((s) => s.startsWith('INSERT INTO wallet_idempotency_keys'));
  const insertIdx = harness.statements.findIndex((s) => s.includes('INSERT INTO coown_syndicates'));
  assert.ok(claimIdx >= 0 && insertIdx > claimIdx, 'the claim must precede the pool rows');

  await app.close();
});

test('retried creation with the same key replays the original pool — no second pool', async () => {
  const harness = setup();
  const app = harness.app;

  const first = await app.inject({
    method: 'POST',
    url: '/co-own/syndicates',
    payload: { ...createBody, idempotencyKey: 'open-pool-key-1' },
  });
  assert.equal(first.statusCode, 201);

  const retry = await app.inject({
    method: 'POST',
    url: '/co-own/syndicates',
    payload: { ...createBody, idempotencyKey: 'open-pool-key-1' },
  });

  assert.equal(retry.statusCode, 200);
  assert.deepEqual(retry.json(), first.json());
  assert.equal(harness.syndicateInserts.length, 1, 'the retry must not open a second pool');

  await app.close();
});

test('same key with a different payload is a named 409, never a silent replay', async () => {
  const harness = setup();
  const app = harness.app;

  await app.inject({
    method: 'POST',
    url: '/co-own/syndicates',
    payload: { ...createBody, idempotencyKey: 'open-pool-key-1' },
  });

  const conflict = await app.inject({
    method: 'POST',
    url: '/co-own/syndicates',
    payload: { ...createBody, memberCap: 20, idempotencyKey: 'open-pool-key-1' },
  });

  assert.equal(conflict.statusCode, 409);
  assert.equal(conflict.json().code, 'IDEMPOTENCY_KEY_REUSED');
  assert.equal(harness.syndicateInserts.length, 1);

  await app.close();
});

test('an unresolved in-flight claim reports IDEMPOTENCY_IN_PROGRESS without creating', async () => {
  const harness = setup();
  const app = harness.app;

  // Pre-seed a pending marker exactly as an in-flight claim would leave it,
  // under the hash the route computes for this payload.
  harness.receipts.set('user_1|syndicate_create|open-pool-key-1', {
    request_hash: hashWalletIdempotencyPayload({
      name: createBody.name,
      assetId: createBody.assetId,
      memberCap: createBody.memberCap,
      unitsTarget: createBody.unitsTarget,
      minContributionGbp: 5,
      maxContributionGbp: 500,
      termsNote: null,
    }),
    response_payload: { __walletIdempotencyClaim: 'in_progress' },
  });

  const response = await app.inject({
    method: 'POST',
    url: '/co-own/syndicates',
    payload: { ...createBody, idempotencyKey: 'open-pool-key-1' },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(response.json().code, 'IDEMPOTENCY_IN_PROGRESS');
  assert.equal(harness.syndicateInserts.length, 0);

  await app.close();
});

test('distinct intent (different key) opens a distinct pool', async () => {
  const harness = setup();
  const app = harness.app;

  const first = await app.inject({
    method: 'POST',
    url: '/co-own/syndicates',
    payload: { ...createBody, idempotencyKey: 'open-pool-key-1' },
  });
  const second = await app.inject({
    method: 'POST',
    url: '/co-own/syndicates',
    payload: { ...createBody, name: 'Second Pool', idempotencyKey: 'open-pool-key-2' },
  });

  assert.equal(first.statusCode, 201);
  assert.equal(second.statusCode, 201);
  assert.equal(harness.syndicateInserts.length, 2);

  await app.close();
});

test('unkeyed creation keeps the legacy append behaviour with no claim statements', async () => {
  const harness = setup();
  const app = harness.app;

  const response = await app.inject({
    method: 'POST',
    url: '/co-own/syndicates',
    payload: createBody,
  });

  assert.equal(response.statusCode, 201);
  assert.equal(harness.syndicateInserts.length, 1);
  assert.equal(
    harness.statements.some((s) => s.includes('wallet_idempotency_keys')),
    false
  );

  await app.close();
});