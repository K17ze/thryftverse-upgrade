/**
 * payoutFeeStatement.test.ts
 *
 * Contract guards for the payout-request fee statement (wallet research
 * backlog, item 3) and the evidence premise of the withdraw gating
 * (item 1):
 *
 *  1. POST /users/:userId/payout-requests states the fee it charged on the
 *     creation response — an additive `fee` field, zero today because the
 *     route charges none. It is the statement point: a fee introduced later
 *     is computed here and every client renders it, so no confirm surface
 *     ever carries a client-side fee constant that can silently drift from
 *     the server's truth (the client constant it replaces was
 *     `formatFromFiat(0, 'GBP')` on the withdraw confirm step).
 *  2. The idempotent-replay responses OMIT the fee: the fee is not
 *     persisted on the request row, so a replay cannot state what the
 *     original charged. Omission is honest; a guessed zero would not be.
 *     Clients treat the field as optional and render no fee line when it is
 *     absent (fail-closed, AGENTS.md §37.5).
 *  3. The evidence premise for gating the wallet's Withdraw entry on sale
 *     proceeds: the 1ZE corridor's settlement fabricates its rail reference
 *     (`${rail}_${createRuntimeId('payout')}`) — no provider client exists
 *     anywhere in the payout path — so the corridor is not a genuine
 *     bank-withdrawal rail and must not be surfaced as one. If a real rail
 *     integration lands here, this guard fails and the gating decision
 *     (WalletScreen's canWithdraw / WalletSubBalanceSection's convert exit)
 *     must be revisited with it.
 *
 * Harness: whitespace-normalised source-slice asserts on index.ts
 * (moneyIntegrityFixes / wave4ContractClosure dialect). Runs without a DB.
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

/** POST /users/:userId/payout-requests handler body. */
const payoutCreateSection = index.slice(
  index.indexOf("app.post('/users/:userId/payout-requests'"),
  index.indexOf("app.post('/users/:userId/payout-requests/:requestId/status'"),
);
assert.ok(payoutCreateSection.length > 0, 'payout-requests create section must be locatable');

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

const FEE_STATEMENT = "fee: { amountGbp: 0, currency: 'GBP' }";

test('payout-request creation states the fee it charged (additive, zero today)', () => {
  assert.ok(
    payoutCreateSection.includes(FEE_STATEMENT),
    'the creation response must state the fee — clients render the server statement, never a client constant',
  );

  // Positional pin: the statement rides the 201 creation response, between
  // its status code and the safeguards block — not some other return.
  const code201 = payoutCreateSection.lastIndexOf('reply.code(201);');
  const feeAt = payoutCreateSection.indexOf(FEE_STATEMENT);
  const safeguardsAt = payoutCreateSection.indexOf('safeguards: {', code201);
  assert.ok(code201 > 0, 'creation response status code must be locatable');
  assert.ok(feeAt > code201, 'the fee statement must sit inside the 201 creation response');
  assert.ok(
    safeguardsAt > feeAt,
    'the fee statement must precede the safeguards block of the same response',
  );
});

test('the fee statement appears exactly once — replays omit it, never guess a zero', () => {
  const occurrences = payoutCreateSection.split(FEE_STATEMENT).length - 1;
  assert.equal(
    occurrences,
    1,
    'only the creation response states the fee; an idempotent replay cannot state what the original charged (the fee is not persisted on the request row), so it must omit the field',
  );

  // The replay shapes are present in the section — the omission guard is
  // only meaningful because the replays exist to omit it from.
  assert.ok(
    payoutCreateSection.includes('idempotent: true,'),
    'the idempotent-replay responses must exist for the omission contract to be about',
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