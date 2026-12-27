/**
 * latestKycFailureReason — the decline-reason read (Coinbase KYC_FAILURE_REASON
 * grammar, OBSERVED via REA). The vendor's human-readable reason is stored on
 * kyc_cases.decision_reason by the provider webhook; this read surfaces it to
 * the status endpoint for a declined user.
 *
 * Pinned here: the query reads ONLY decision cases (a verified user's history
 * must never explain a current decline), newest first, one row; a blank or
 * absent reason yields null — the surface keeps its generic copy and never
 * invents a reason (§11).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { latestKycFailureReason } from '../lib/compliance.js';

function fakeDb(result: { rows: Array<{ decision_reason: string | null }> }) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  return {
    calls,
    query: async (text: string, params?: unknown[]) => {
      calls.push({ text, params });
      return { rows: result.rows, rowCount: result.rows.length };
    },
  };
}

test('latestKycFailureReason returns the newest recorded reason', async () => {
  const db = fakeDb({ rows: [{ decision_reason: 'The document image was too blurry to read.' }] });
  const reason = await latestKycFailureReason(db as never, 'usr_1');
  assert.equal(reason, 'The document image was too blurry to read.');

  const sql = db.calls[0].text;
  assert.match(sql, /FROM kyc_cases/);
  assert.match(sql, /status IN \('rejected', 'cancelled', 'expired'\)/);
  assert.match(sql, /ORDER BY updated_at DESC/);
  assert.match(sql, /LIMIT 1/);
  assert.deepEqual(db.calls[0].params, ['usr_1']);
});

test('latestKycFailureReason is null when no case carries a reason', async () => {
  const db = fakeDb({ rows: [] });
  assert.equal(await latestKycFailureReason(db as never, 'usr_1'), null);
});

test('latestKycFailureReason refuses a blank reason', async () => {
  const db = fakeDb({ rows: [{ decision_reason: '   ' }] });
  assert.equal(await latestKycFailureReason(db as never, 'usr_1'), null);
});