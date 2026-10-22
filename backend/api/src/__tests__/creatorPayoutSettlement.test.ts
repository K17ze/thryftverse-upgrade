import assert from 'node:assert/strict';
import test from 'node:test';
import type { PoolClient } from 'pg';
import {
  releaseMaturedCreatorEarnings,
  settleCreatorEarningEntries,
} from '../lib/creatorPayoutSettlement.js';

/**
 * Bank-destination creator payouts park sources + payout entry in 'held'.
 * These tests pin the settlement contract: 'paid' flips held → paid,
 * 'failed'/'cancelled' release sources and reverse the payout entry, and
 * everything is a no-op when the link column or payout entry is missing.
 */

type RecordedQuery = { sql: string; params?: unknown[] };

function createClient(opts: {
  linkColumnPresent?: boolean;
  payoutEntryId?: string | null;
}) {
  const queries: RecordedQuery[] = [];
  const client = {
    async query(sql: string, params?: unknown[]) {
      const text = sql.replace(/\s+/g, ' ').trim();
      queries.push({ sql: text, params });
      if (text.includes('information_schema.columns')) {
        return { rows: [{ present: opts.linkColumnPresent ?? true }], rowCount: 1 };
      }
      if (text.startsWith('SELECT id FROM creator_earning_entries')) {
        return {
          rows: opts.payoutEntryId ? [{ id: opts.payoutEntryId }] : [],
          rowCount: opts.payoutEntryId ? 1 : 0,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as PoolClient;
  return { client, queries };
}

test('paid: flips payout entry and held sources to paid', async () => {
  const { client, queries } = createClient({ payoutEntryId: 'pay_1' });
  const result = await settleCreatorEarningEntries(client, 'req_1', 'paid');

  assert.equal(result.settled, true);
  const updates = queries.filter((q) => q.sql.startsWith('UPDATE creator_earning_entries'));
  assert.equal(updates.length, 1);
  assert.match(updates[0].sql, /SET status = 'paid'/);
  assert.match(updates[0].sql, /reversed_entry_id = \$1/);
  assert.match(updates[0].sql, /status = 'held'/);
  assert.deepEqual(updates[0].params, ['pay_1']);
});

test('failed: releases sources to available and reverses payout entry', async () => {
  const { client, queries } = createClient({ payoutEntryId: 'pay_1' });
  const result = await settleCreatorEarningEntries(client, 'req_1', 'failed');

  assert.equal(result.settled, true);
  const updates = queries.filter((q) => q.sql.startsWith('UPDATE creator_earning_entries'));
  assert.equal(updates.length, 2);
  assert.match(updates[0].sql, /SET status = 'available', reversed_entry_id = NULL/);
  assert.match(updates[0].sql, /WHERE reversed_entry_id = \$1 AND status = 'held'/);
  assert.match(updates[1].sql, /SET status = 'reversed'/);
  assert.match(updates[1].sql, /WHERE id = \$1 AND status = 'held'/);
});

test('cancelled: same release semantics as failed', async () => {
  const { client, queries } = createClient({ payoutEntryId: 'pay_1' });
  await settleCreatorEarningEntries(client, 'req_1', 'cancelled');

  const updates = queries.filter((q) => q.sql.startsWith('UPDATE creator_earning_entries'));
  assert.equal(updates.length, 2);
  assert.match(updates[0].sql, /SET status = 'available'/);
  assert.match(updates[1].sql, /SET status = 'reversed'/);
});

test('no-op when link column is absent (pre-migration database)', async () => {
  const { client, queries } = createClient({ linkColumnPresent: false });
  const result = await settleCreatorEarningEntries(client, 'req_1', 'paid');

  assert.equal(result.settled, false);
  assert.equal(queries.length, 1);
});

test('no-op when no payout entry links to the request', async () => {
  const { client, queries } = createClient({ payoutEntryId: null });
  const result = await settleCreatorEarningEntries(client, 'req_1', 'paid');

  assert.equal(result.settled, false);
  assert.equal(
    queries.filter((q) => q.sql.startsWith('UPDATE')).length,
    0
  );
});

test('lookup is scoped to the payout request id and payout entries', async () => {
  const { client, queries } = createClient({ payoutEntryId: 'pay_1' });
  await settleCreatorEarningEntries(client, 'req_9', 'paid');

  const lookup = queries.find(
    (q) => q.sql.startsWith('SELECT id FROM creator_earning_entries')
  );
  assert.ok(lookup);
  assert.match(lookup.sql, /related_payout_request_id = \$1/);
  assert.match(lookup.sql, /entry_type = 'payout'/);
  assert.deepEqual(lookup.params, ['req_9']);
});

// ── Maturity release ─────────────────────────────────────────────────────
// order.fulfilled writes commission as 'pending' with available_at 30 days
// out, and the payout request pays only 'available' rows. These cases hold
// ledger rows and apply the statement's own predicate to them, so what is
// asserted is which money became payable, not the shape of the SQL.

interface EarningRow {
  id: string;
  creator_id: string;
  status: string;
  available_at: string | null;
  amount_minor: number;
}

function ledgerClient(rows: EarningRow[]) {
  const client = {
    async query(sql: string, params: unknown[] = []) {
      const text = sql.replace(/\s+/g, ' ').trim();
      if (!text.startsWith("UPDATE creator_earning_entries SET status = 'available' WHERE creator_id = $1")) {
        throw new Error(`Unexpected query in test double: ${text.slice(0, 120)}`);
      }
      const [creatorId, nowIso] = params as [string, string];
      let rowCount = 0;
      for (const row of rows) {
        if (
          row.creator_id === creatorId &&
          row.status === 'pending' &&
          row.available_at !== null &&
          Date.parse(row.available_at) <= Date.parse(nowIso)
        ) {
          row.status = 'available';
          rowCount += 1;
        }
      }
      return { rows: [], rowCount };
    },
  } as unknown as PoolClient;
  return client;
}

test('maturity: commission past its release date becomes payable; earlier commission stays pending', async () => {
  const rows: EarningRow[] = [
    { id: 'ern_old', creator_id: 'seller_1', status: 'pending', available_at: '2026-09-01T00:00:00.000Z', amount_minor: 1000 },
    // The refund reversal for ern_old copied its status and date - it must
    // mature in the same statement, or 'available' would hold the full £10.
    { id: 'rev_old', creator_id: 'seller_1', status: 'pending', available_at: '2026-09-01T00:00:00.000Z', amount_minor: -300 },
    { id: 'ern_new', creator_id: 'seller_1', status: 'pending', available_at: '2026-11-15T00:00:00.000Z', amount_minor: 800 },
  ];
  const released = await releaseMaturedCreatorEarnings(
    ledgerClient(rows),
    'seller_1',
    new Date('2026-10-22T00:00:00.000Z'),
  );

  assert.equal(released, 2);
  const payable = rows.filter((r) => r.status === 'available');
  assert.deepEqual(payable.map((r) => r.id), ['ern_old', 'rev_old']);
  // What the payout request will now sum: the commission net of its refund.
  assert.equal(payable.reduce((sum, r) => sum + r.amount_minor, 0), 700);
  assert.equal(rows.find((r) => r.id === 'ern_new')!.status, 'pending');
});

test('maturity: never touches another creator, held/paid money, or an entry with no release date', async () => {
  const rows: EarningRow[] = [
    { id: 'ern_other', creator_id: 'seller_2', status: 'pending', available_at: '2026-01-01T00:00:00.000Z', amount_minor: 500 },
    { id: 'ern_held', creator_id: 'seller_1', status: 'held', available_at: '2026-01-01T00:00:00.000Z', amount_minor: 400 },
    { id: 'ern_paid', creator_id: 'seller_1', status: 'paid', available_at: '2026-01-01T00:00:00.000Z', amount_minor: 300 },
    { id: 'ern_undated', creator_id: 'seller_1', status: 'pending', available_at: null, amount_minor: 200 },
  ];
  const client = ledgerClient(rows);
  const now = new Date('2026-10-22T00:00:00.000Z');

  assert.equal(await releaseMaturedCreatorEarnings(client, 'seller_1', now), 0);
  assert.deepEqual(rows.map((r) => r.status), ['pending', 'held', 'paid', 'pending']);
  // Replaying the release is a no-op, which is what lets both the earnings
  // read and the payout transaction run it.
  assert.equal(await releaseMaturedCreatorEarnings(client, 'seller_1', now), 0);
});
