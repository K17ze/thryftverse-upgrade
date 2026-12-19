import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * The payout by-key lookup answered 404 'safe_to_retry' whenever no
 * committed payout row was visible. The payout POST inserts its row only
 * after taking FOR UPDATE locks (payout_accounts, the seller_payable
 * ledger account) that a concurrent payout can hold past the client's
 * 15s request timeout — so the lookup answered mid-stall, the client
 * cleared its idempotency key, and a retry under a freshly minted key
 * could commit a second payout after the first one landed (the
 * unique index on (user_id, idempotency_key) cannot help: the retry
 * carries a different key).
 *
 * These assertions pin the repaired contract — the 1ZE conversions
 * lookup grammar (walletBuyRecoveryLookup.test.ts): absence is never
 * proof. An invisible row is 'processing'; the route never answers a
 * safe-retry claim from a plain SELECT.
 */

const source = readFileSync(fileURLToPath(new URL('../index.ts', import.meta.url)), 'utf8');

const LOOKUP_SIGNATURE = "app.get('/users/:userId/payout-requests/lookup-by-key/:idempotencyKey'";
const POST_SIGNATURE = "app.post('/users/:userId/payout-requests', async (request, reply)";

function lookupSection(): string {
  const start = source.indexOf(LOOKUP_SIGNATURE);
  assert.ok(start >= 0, 'the payout by-key lookup route must exist');
  const end = source.indexOf(POST_SIGNATURE, start);
  assert.ok(end > start, 'the lookup route must be followed by the payout POST route');
  return source.slice(start, end);
}

test('an invisible payout row is reported as processing, never as a safe retry', () => {
  const section = lookupSection();
  assert.match(
    section,
    /status: 'processing' as const/,
    'a missing row must keep the caller polling with its key',
  );
  assert.ok(
    !/reply\.code\(404\)/.test(section),
    'a 404 mid-stall tells the client its key is spent while the payout transaction may still commit',
  );
  assert.ok(
    !/'safe_to_retry'/.test(section),
    'absence of the payout row is never proof that no payout was created',
  );
});

test('the acknowledged branch still returns the committed payout row', () => {
  const section = lookupSection();
  assert.match(section, /status: 'acknowledged' as const/);
  assert.match(
    section,
    /payoutRequest: toPayoutRequestPayload\(result\.rows\[0\]\)/,
    'a visible row is the commit record and must be replayed as the acknowledgement',
  );
});

test('the acknowledged branch restates the persisted fee statement', () => {
  // The unknown-outcome receipt re-states an acknowledged payout from the
  // stored row — so the row's fee statement (migration 411) must be read
  // and carried. A lookup that omits the statement columns leaves the
  // receipt unable to restate the fee it charged (the wave-67 defect).
  const section = lookupSection();
  assert.match(
    section,
    /fee_amount_gbp,\s*fee_currency,/,
    'the lookup SELECT must read the persisted fee statement columns',
  );
});

test('the payout POST still claims its key on the money row with a unique-index replay', () => {
  // The lookup fix is only sound alongside the POST's own dedupe: the
  // (user_id, idempotency_key) unique index plus the 23505 replay keep a
  // same-key concurrent POST from committing twice. Pin that the POST
  // route still carries both halves.
  const start = source.indexOf(POST_SIGNATURE);
  assert.ok(start >= 0, 'the payout POST route must exist');
  const end = source.indexOf("app.post('/users/:userId/payout-requests/:requestId/status'", start);
  assert.ok(end > start, 'the POST route must be followed by the status route');
  const section = source.slice(start, end);
  assert.match(section, /idempotency_key = \$2/, 'the POST must dedupe on the stored key');
  assert.match(section, /23505/, 'the concurrent same-key insert must replay the winner, not 500');
});