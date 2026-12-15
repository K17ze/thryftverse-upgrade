/**
 * Wallet snapshot idempotency (2026-12-15 audit closure).
 *
 * POST /wallets/:userId/snapshot was a bare INSERT into
 * wallet_secure_snapshots — a client retry (response lost after commit)
 * stacked a second snapshot row while the client believed the write was
 * unresolved. The keyed path now claims the client's idempotencyKey on
 * wallet_idempotency_keys inside the snapshot transaction (the repo's
 * claim-before-mutate discipline: INSERT ... ON CONFLICT DO NOTHING with a
 * pending marker, completed with the real receipt in the same transaction),
 * so a replay returns the original receipt and never a second row.
 *
 * These tests drive writeWalletSnapshotWithIdempotency — the exact function
 * the route calls — with a stateful fake receipt store.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import type { DbQueryable } from '../lib/workerHelpers.js';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { writeWalletSnapshotWithIdempotency } = await import('../lib/walletMoneyPath.js');

interface Receipt {
  request_hash: string;
  response_payload: Record<string, unknown>;
}

function setup(options: { seedReceipt?: Receipt; seedHash?: string } = {}) {
  const receipts = new Map<string, Receipt>();
  if (options.seedReceipt && options.seedHash) {
    receipts.set('user_1|wallet_snapshot|snapshot-key-1', options.seedReceipt);
  }
  const statements: string[] = [];
  const snapshotInserts: unknown[][] = [];
  let nextSnapshotId = 100;

  const client = {
    async query(sql: string, params: unknown[] = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      statements.push(norm);

      if (norm.startsWith('INSERT INTO wallet_idempotency_keys')) {
        const [userId, operation, key, hash, payload] = params as [
          string, string, string, string, string,
        ];
        const id = `${userId}|${operation}|${key}`;
        if (receipts.has(id)) {
          return { rows: [], rowCount: 0 };
        }
        receipts.set(id, { request_hash: hash, response_payload: JSON.parse(payload) as Receipt['response_payload'] });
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
        const [userId, operation, key, hash, payload] = params as [
          string, string, string, string, string,
        ];
        const existing = receipts.get(`${userId}|${operation}|${key}`);
        if (!existing || existing.request_hash !== hash) {
          return { rows: [], rowCount: 0 };
        }
        existing.response_payload = JSON.parse(payload) as Receipt['response_payload'];
        return { rows: [], rowCount: 1 };
      }

      if (norm.includes('INSERT INTO wallet_secure_snapshots')) {
        snapshotInserts.push(params);
        nextSnapshotId += 1;
        return { rows: [{ id: nextSnapshotId - 1, created_at: '2026-12-15T00:00:00.000Z' }], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    },
    release() {},
  };

  // The fake satisfies the query shape the money path uses; DbQueryable's
  // overloaded pg signatures accept it only through this boundary cast.
  return { client: client as unknown as DbQueryable, statements, snapshotInserts, receipts };
}

const baseInput = {
  userId: 'user_1',
  ciphertext: 'cipher-v1',
  keyVersion: 3,
  idempotencyKey: 'snapshot-key-1',
  requestHash: 'hash-a',
};

test('first keyed write appends one snapshot and stores the receipt', async () => {
  const { client, statements, snapshotInserts, receipts } = setup();

  const result = await writeWalletSnapshotWithIdempotency(client, baseInput);

  assert.equal(result.status, 'written');
  assert.equal(snapshotInserts.length, 1);
  assert.equal((result.responsePayload as { ok: boolean }).ok, true);

  const receipt = receipts.get('user_1|wallet_snapshot|snapshot-key-1');
  assert.equal(receipt?.request_hash, 'hash-a');
  assert.deepEqual(receipt?.response_payload, result.responsePayload);

  // Claim precedes the snapshot append — the receipt must never be completed
  // for a write that never happened.
  const claimIdx = statements.findIndex((s) => s.startsWith('INSERT INTO wallet_idempotency_keys'));
  const insertIdx = statements.findIndex((s) => s.includes('INSERT INTO wallet_secure_snapshots'));
  const completeIdx = statements.findIndex((s) => s.startsWith('UPDATE wallet_idempotency_keys'));
  assert.ok(claimIdx >= 0 && insertIdx > claimIdx && completeIdx > insertIdx);
});

test('retried write with the same key replays the stored receipt — no second snapshot', async () => {
  const first = setup();
  const written = await writeWalletSnapshotWithIdempotency(first.client, baseInput);
  assert.equal(written.status, 'written');

  // Same store, second request: the claim conflicts, the committed receipt
  // replays, and no snapshot row is appended.
  const { client, snapshotInserts } = first;
  const replayed = await writeWalletSnapshotWithIdempotency(client, baseInput);

  assert.equal(replayed.status, 'replay');
  assert.deepEqual(replayed.responsePayload, written.responsePayload);
  assert.equal(snapshotInserts.length, 1, 'the retry must not append a second snapshot row');
});

test('same key with a different request payload is rejected, never replayed', async () => {
  const { client, snapshotInserts } = setup();
  await writeWalletSnapshotWithIdempotency(client, baseInput);

  await assert.rejects(
    () => writeWalletSnapshotWithIdempotency(client, { ...baseInput, requestHash: 'hash-b' }),
    (error: { code?: string; statusCode?: number }) => {
      assert.equal(error.code, 'IDEMPOTENCY_KEY_REUSED');
      assert.equal(error.statusCode, 409);
      return true;
    }
  );
  assert.equal(snapshotInserts.length, 1);
});

test('an unresolved in-flight claim reports in_progress without appending', async () => {
  const { client, snapshotInserts } = setup({
    seedReceipt: {
      request_hash: 'hash-a',
      response_payload: { __walletIdempotencyClaim: 'in_progress' },
    },
    seedHash: 'hash-a',
  });

  const result = await writeWalletSnapshotWithIdempotency(client, baseInput);

  assert.equal(result.status, 'in_progress');
  assert.equal(snapshotInserts.length, 0);
});