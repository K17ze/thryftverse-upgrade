/**
 * Beneficiary creation idempotency (2026-12-15 audit closure).
 *
 * POST /users/:userId/beneficiaries was a bare INSERT — a retried POST
 * minted a duplicate payout destination (the frontend transfersApi had to
 * disable auto-retry for this write with an explicit comment). The route
 * now accepts an optional client idempotencyKey and claims it on
 * wallet_idempotency_keys inside the create transaction (claim-before-
 * mutate: INSERT ... ON CONFLICT DO NOTHING pending marker + stored
 * response replay), so a retried POST replays the original beneficiary
 * instead of duplicating the payee.
 *
 * Route-level retry tests through registerFxWalletRoutes + inject.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { registerFxWalletRoutes } = await import('../routes/fxWallet.js');

interface Receipt {
  request_hash: string;
  response_payload: Record<string, unknown>;
}

function setup() {
  const receipts = new Map<string, Receipt>();
  const statements: string[] = [];
  const beneficiaryInserts: unknown[][] = [];
  let idCounter = 0;

  const beneficiaryRow = {
    id: 'ben_test1',
    user_id: 'user_1',
    display_name: 'Mum',
    legal_name: null,
    country_code: 'GB',
    currency: 'GBP',
    account_type: 'local_account',
    fields: { accountNumber: '12345678' },
    validation: { checkedAt: '2026-12-15T00:00:00.000Z', checks: [] },
    status: 'active',
    created_at: '2026-12-15T00:00:00.000Z',
    updated_at: '2026-12-15T00:00:00.000Z',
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

      if (norm.includes('INSERT INTO beneficiaries')) {
        beneficiaryInserts.push(params);
        return { rows: [beneficiaryRow], rowCount: 1 };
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
      // fxWalletTablesAvailable runs on the pool — every fx table exists.
      if (norm.includes('to_regclass')) {
        return { rows: [{ exists: true }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const app = Fastify();
  registerFxWalletRoutes({
    app,
    db: db as never,
    resolveAuthenticatedUserId: () => 'user_1',
    ensureWallet: async () => {
      throw new Error('ensureWallet must not run for the beneficiaries route');
    },
    assertFxOperationsNotHalted: async () => {},
    evaluateWalletCapability: async () => ({ allowed: true }),
  });

  return { app, statements, beneficiaryInserts, receipts };
}

const createBody = {
  displayName: 'Mum',
  countryCode: 'GB',
  currency: 'GBP',
  accountType: 'local_account',
  fields: { accountNumber: '12345678' },
};

test('first keyed creation inserts one beneficiary and stores the receipt', async () => {
  const harness = setup();

  const response = await harness.app.inject({
    method: 'POST',
    url: '/users/user_1/beneficiaries',
    payload: { ...createBody, idempotencyKey: 'ben-key-0001' },
  });

  assert.equal(response.statusCode, 201);
  assert.equal(response.json().ok, true);
  assert.equal(harness.beneficiaryInserts.length, 1);
  assert.ok(harness.receipts.has('user_1|beneficiary_create|ben-key-0001'));

  const claimIdx = harness.statements.findIndex((s) => s.startsWith('INSERT INTO wallet_idempotency_keys'));
  const insertIdx = harness.statements.findIndex((s) => s.includes('INSERT INTO beneficiaries'));
  assert.ok(claimIdx >= 0 && insertIdx > claimIdx, 'the claim must precede the beneficiary row');

  await harness.app.close();
});

test('retried creation with the same key replays the original beneficiary — no duplicate payee', async () => {
  const harness = setup();

  const first = await harness.app.inject({
    method: 'POST',
    url: '/users/user_1/beneficiaries',
    payload: { ...createBody, idempotencyKey: 'ben-key-0001' },
  });
  assert.equal(first.statusCode, 201);

  const retry = await harness.app.inject({
    method: 'POST',
    url: '/users/user_1/beneficiaries',
    payload: { ...createBody, idempotencyKey: 'ben-key-0001' },
  });

  assert.equal(retry.statusCode, 200);
  assert.deepEqual(retry.json(), first.json());
  assert.equal(harness.beneficiaryInserts.length, 1, 'the retry must not mint a second payee');

  await harness.app.close();
});

test('same key with a different payload is a named 409, never a silent replay', async () => {
  const harness = setup();

  await harness.app.inject({
    method: 'POST',
    url: '/users/user_1/beneficiaries',
    payload: { ...createBody, idempotencyKey: 'ben-key-0001' },
  });

  const conflict = await harness.app.inject({
    method: 'POST',
    url: '/users/user_1/beneficiaries',
    payload: {
      ...createBody,
      displayName: 'Not Mum',
      idempotencyKey: 'ben-key-0001',
    },
  });

  assert.equal(conflict.statusCode, 409);
  assert.equal(conflict.json().code, 'IDEMPOTENCY_KEY_REUSED');
  assert.equal(harness.beneficiaryInserts.length, 1);

  await harness.app.close();
});

test('distinct intent (different key) creates a distinct beneficiary', async () => {
  const harness = setup();

  const first = await harness.app.inject({
    method: 'POST',
    url: '/users/user_1/beneficiaries',
    payload: { ...createBody, idempotencyKey: 'ben-key-0001' },
  });
  const second = await harness.app.inject({
    method: 'POST',
    url: '/users/user_1/beneficiaries',
    payload: { ...createBody, displayName: 'Dad', idempotencyKey: 'ben-key-0002' },
  });

  assert.equal(first.statusCode, 201);
  assert.equal(second.statusCode, 201);
  assert.equal(harness.beneficiaryInserts.length, 2);

  await harness.app.close();
});

test('unkeyed creation keeps the legacy insert with no claim statements', async () => {
  const harness = setup();

  const response = await harness.app.inject({
    method: 'POST',
    url: '/users/user_1/beneficiaries',
    payload: createBody,
  });

  assert.equal(response.statusCode, 201);
  assert.equal(harness.beneficiaryInserts.length, 1);
  assert.equal(
    harness.statements.some((s) => s.includes('wallet_idempotency_keys')),
    false
  );

  await harness.app.close();
});