/**
 * payoutFeeStatement.test.ts
 *
 * Contract guards for the payout-request fee statement (wallet research
 * backlog, item 3 — wave 67 durability pass) and the evidence premise of
 * the withdraw gating (item 1):
 *
 *  1. The fee has ONE source of truth: PAYOUT_REQUEST_FEE_STATEMENT in
 *     lib/money.ts. The payout rail charges no fee today, so the value is
 *     zero — this contract makes the STATEMENT durable and restatable, not
 *     the pricing. Every payout_requests write path persists the statement
 *     onto the row at insert time (fee_amount_gbp / fee_currency,
 *     migration 411), in the same transaction as the row.
 *  2. Every acknowledged response path restates the PERSISTED statement —
 *     the 201 creation response, both idempotent replays (in-transaction
 *     and the 23505 concurrent-loser), and the lookup-by-key
 *     acknowledgement. Before wave 67 the replays and the lookup omitted
 *     the fee (it existed only in the 201 response), so the unknown-outcome
 *     receipt path could never restate the fee it charged. The single
 *     derivation is payoutFeeStatementFromRow: a response path that omits
 *     the fee, or a SELECT that omits the statement columns, fails these
 *     locks — the day a fee column is added, no response path can silently
 *     drop it.
 *  3. Fail-closed: payoutFeeStatementFromRow returns null when the row
 *     carries no statement (rows written before migration 411), so receipts
 *     for those rows render no fee line — never a fabricated zero.
 *  4. The evidence premise for gating the wallet's Withdraw entry on sale
 *     proceeds: the 1ZE corridor's settlement fabricates its rail reference
 *     (`${rail}_${createRuntimeId('payout')}`) — no provider client exists
 *     anywhere in the payout path — so the corridor is not a genuine
 *     bank-withdrawal rail and must not be surfaced as one. If a real rail
 *     integration lands here, this guard fails and the gating decision
 *     (WalletScreen's canWithdraw / WalletSubBalanceSection's convert exit)
 *     must be revisited with it.
 *
 * Harness: whitespace-normalised source-slice asserts on index.ts +
 * lib/money.ts + routes/creatorAnalytics.ts (moneyIntegrityFixes /
 * wave4ContractClosure dialect). Runs without a DB. Static imports only —
 * no top-level await (wave-65: --test-force-exit kills files whose later
 * tests register after an awaited import).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, '..');
const repoSrc = (rel: string) =>
  readFileSync(path.join(srcRoot, rel), 'utf8').replace(/\s+/g, ' ');

const index = repoSrc('index.ts');
const moneyLib = repoSrc('lib/money.ts');
const creatorRoutes = repoSrc('routes/creatorAnalytics.ts');

/** POST /users/:userId/payout-requests handler body. */
const payoutCreateSection = index.slice(
  index.indexOf("app.post('/users/:userId/payout-requests'"),
  index.indexOf("app.post('/users/:userId/payout-requests/:requestId/status'"),
);
assert.ok(payoutCreateSection.length > 0, 'payout-requests create section must be locatable');

/** GET lookup-by-key handler body (it precedes the POST route). */
const lookupSection = index.slice(
  index.indexOf("app.get('/users/:userId/payout-requests/lookup-by-key/:idempotencyKey'"),
  index.indexOf("app.post('/users/:userId/payout-requests'"),
);
assert.ok(lookupSection.length > 0, 'payout by-key lookup section must be locatable');

/** The single fee derivation + the payout payload mapper. */
const feeDerivationSection = index.slice(
  index.indexOf('function payoutFeeStatementFromRow'),
  index.indexOf('function toWalletIzeTransferPayload'),
);
assert.ok(feeDerivationSection.length > 0, 'fee derivation section must be locatable');

/** executeReservedWithdrawal — the settlement the corridor routes and the
 *  queue worker both run through. */
const withdrawExecutionSection = index.slice(
  index.indexOf('async function executeReservedWithdrawal'),
  index.indexOf('async function ensureLedgerAccount'),
);
assert.ok(withdrawExecutionSection.length > 0, 'withdrawal execution section must be locatable');

const workerRuntime = repoSrc('lib/workerRuntime.ts');
const workerExecutionSection = workerRuntime.slice(
  workerRuntime.indexOf('async function executeReservedWithdrawal'),
  workerRuntime.length,
);
assert.ok(workerExecutionSection.length > 0, 'worker runtime execution section must be locatable');

test('the fee statement has one source of truth, charged zero today', () => {
  assert.match(
    moneyLib,
    /export const PAYOUT_REQUEST_FEE_STATEMENT = \{ amountGbp: 0, currency: 'GBP' \} as const/,
    'lib/money.ts must own the one fee statement — zero today because the rail charges no fee (this wave makes the STATEMENT durable, not the pricing)',
  );
  // Both consumers import the shared constant; neither re-declares a fee.
  assert.match(index, /PAYOUT_REQUEST_FEE_STATEMENT,[\s\S]{0,200}from '\.\/lib\/money\.js'/);
  assert.match(creatorRoutes, /import \{ moneyFromMinor, PAYOUT_REQUEST_FEE_STATEMENT \} from '\.\.\/lib\/money\.js'/);
});

test('every payout_requests write path persists the statement at insert time', () => {
  // Scan every INSERT INTO payout_requests in the three files that write
  // the table: each column list must carry fee_amount_gbp + fee_currency,
  // bound to the shared constant. A new write path added without the
  // statement fails this lock — the receipt for that row could never
  // restate a fee (the exact defect this wave closes).
  const insertSites: Array<[string, string]> = [
    ['index.ts', index],
    ['creatorAnalytics.ts', creatorRoutes],
  ];
  for (const [name, source] of insertSites) {
    const sections = source.split('INSERT INTO payout_requests').slice(1);
    assert.ok(sections.length > 0, `${name} must contain payout_requests inserts`);
    for (const section of sections) {
      // The insert body up to its parameter tail — columns must include the
      // statement pair, values must bind the shared constant.
      const body = section.slice(0, 2500);
      assert.match(
        body,
        /fee_amount_gbp, fee_currency/,
        `${name}: every payout_requests insert must persist the fee statement columns`,
      );
      assert.match(
        body,
        /PAYOUT_REQUEST_FEE_STATEMENT\.amountGbp/,
        `${name}: the persisted fee must be the shared statement, never a re-declared literal`,
      );
    }
  }
});

test('the one fee derivation reads the persisted columns and fails closed', () => {
  assert.match(
    feeDerivationSection,
    /fee: payoutFeeStatementFromRow\(row\)/,
    'toPayoutRequestPayload must derive the fee through the single row derivation — every acknowledged path (list, detail, settle, lookup, replays) restates it from here',
  );
  assert.match(
    feeDerivationSection,
    /row\.fee_amount_gbp === undefined \|\| row\.fee_amount_gbp === null \|\| !row\.fee_currency/,
    'a row without a persisted statement yields null (fail-closed) — receipts render no fee line, never a fabricated zero',
  );
});

test('the 201, both idempotent replays, and the lookup restate the persisted statement', () => {
  // 201 — derived from the row just written, so the response and the
  // stored statement cannot diverge.
  assert.match(
    payoutCreateSection,
    /fee: payoutFeeStatementFromRow\(result\.rows\[0\]\)/,
    'the 201 must state the fee the row stores, not a response-only value',
  );
  // In-transaction same-key replay.
  assert.match(
    payoutCreateSection,
    /fee: payoutFeeStatementFromRow\(existing\.rows\[0\]\)/,
    'the in-transaction replay must restate the stored fee — omission was the old defect',
  );
  // 23505 concurrent-loser replay.
  assert.match(
    payoutCreateSection,
    /fee: payoutFeeStatementFromRow\(existingRow\)/,
    'the concurrent-loser replay must restate the winner row\'s stored fee',
  );
  // Lookup-by-key acknowledgement — the unknown-outcome receipt path.
  assert.match(
    lookupSection,
    /payoutRequest: toPayoutRequestPayload\(result\.rows\[0\]\)/,
    'the acknowledged branch must replay the stored row (its payload now carries the fee)',
  );
  assert.match(
    lookupSection,
    /fee_amount_gbp, fee_currency,/,
    'the lookup SELECT must read the statement columns — a receipt that cannot restate the fee it charged is the defect this wave closes',
  );
});

test('the POST route\'s row reads carry the statement columns', () => {
  // The in-transaction existing-key SELECT feeds the 200 replay; it (and
  // the INSERT RETURNING) must read the statement pair. The 23505 replay
  // uses SELECT * and needs no column list.
  const statementReads = payoutCreateSection.split('fee_amount_gbp').length - 1;
  assert.ok(
    statementReads >= 2,
    'the in-transaction SELECT and the INSERT RETURNING must both read fee_amount_gbp',
  );
  assert.match(
    payoutCreateSection,
    /idempotent: true, payoutRequest: toPayoutRequestPayload\(existing\.rows\[0\]\),[\s\S]{0,400}fee: payoutFeeStatementFromRow\(existing\.rows\[0\]\)/,
    'the in-transaction replay response must pair the row with its fee statement',
  );
});

test('the corridor settlement fabricates its rail reference — the withdraw gating premise', () => {
  // Both copies of the settlement (the route's and the worker runtime's)
  // mint the rail ref when the caller supplies none. No provider client
  // (razorpay/mollie/wise/tap/flutterwave) exists in the payout path —
  // paymentProviders.ts is a slug registry — so a PAID_OUT reached through
  // here states a settlement no rail performed. This is why the wallet's
  // Withdraw entry gates on sale proceeds and the 1ZE exit is Convert.
  const fabricatedRef = /railRef = input\.railRef \?\? [`'"]\$\{withdrawal\.rail\}_\$\{createRuntimeId\('payout'\)\}[`'"]/;
  assert.ok(
    fabricatedRef.test(withdrawExecutionSection),
    'index.ts executeReservedWithdrawal must keep minting the rail ref (premise of closure (b) — revisit the gating if a real rail lands)',
  );
  assert.ok(
    fabricatedRef.test(workerExecutionSection),
    'workerRuntime.ts executeReservedWithdrawal must keep minting the rail ref (same premise on the queued path)',
  );
});