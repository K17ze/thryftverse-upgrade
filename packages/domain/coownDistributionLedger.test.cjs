'use strict';

/**
 * The distribution ledger's money rule, and the two places in the backend it must keep agreeing with.
 *
 * Run by `npm run parity:domain`.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const D = require('./coownDistributionLedger.js');

const REPO = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(REPO, rel), 'utf8');
}

test('the ledger knows every status the database allows', () => {
  const sql = read('backend/api/src/db/migrations/279_coown_wave11_contracts.sql');
  const block = sql.match(/coown_distributions_status_check[\s\S]{0,400}?CHECK \(status IN \(([\s\S]*?)\)\)/);
  assert.ok(block, 'the status CHECK constraint was not found — the ledger set has no source to agree with');
  const allowed = [...block[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual([...D.CANONICAL_DISTRIBUTION_STATUSES].sort(), allowed);
});

test('the ledger counts as income exactly what the tax document counts as income', () => {
  const route = read('backend/api/src/routes/users.ts');
  const query = route.match(/FROM coown_distributions\s*\n?\s*WHERE recipient_user_id = \$1 AND status IN \(([^)]*)\)/);
  assert.ok(query, 'the tax-year distribution query was not found — the income rule has no source to agree with');
  const counted = [...query[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual([...D.DISTRIBUTION_INCOME_STATUSES].sort(), counted);
});

test('a distribution states what it means for the readers money', () => {
  assert.equal(D.resolveDistributionMoneyTreatment('settled'), 'income');
  // The whole point of the rule: the reinvestment failed, the money did not.
  assert.equal(D.resolveDistributionMoneyTreatment('reinvest_failed'), 'income');
  assert.equal(D.resolveDistributionMoneyTreatment('retained_cash'), 'income');
  assert.equal(D.resolveDistributionMoneyTreatment('reinvested'), 'income');

  assert.equal(D.resolveDistributionMoneyTreatment('pending'), 'inFlight');
  assert.equal(D.resolveDistributionMoneyTreatment('scheduled'), 'inFlight');
  assert.equal(D.resolveDistributionMoneyTreatment('reversed'), 'reversal');

  // An unknown status is not income, and it is not nothing either.
  assert.equal(D.resolveDistributionMoneyTreatment('clawed_back'), 'uncounted');
  assert.equal(D.resolveDistributionMoneyTreatment(null), 'uncounted');
  assert.equal(D.resolveDistributionMoneyTreatment(''), 'uncounted');
});

test('a ledger is added up in minor units, with the failed reinvestment kept visible inside the total', () => {
  const rows = [
    { status: 'settled', amountGbpMinor: 1250 },
    { status: 'reinvested', amountGbpMinor: 4000 },
    { status: 'retained_cash', amountGbpMinor: 800 },
    { status: 'reinvest_failed', amountGbpMinor: 600 },
    { status: 'pending', amountGbpMinor: 900 },
    { status: 'scheduled', amountGbpMinor: 700 },
    { status: 'reversed', amountGbpMinor: 500 },
  ];
  const s = D.summariseDistributionLedger(rows);

  // 1250 + 4000 + 800 + 600 — the same total the tax document would produce for these rows.
  assert.equal(s.income.totalGbpMinor, 6650);
  assert.equal(s.income.count, 4);
  // …and the subset the tax document reports beside the total, so it cannot vanish.
  assert.equal(s.reinvestmentFailed.totalGbpMinor, 600);
  assert.equal(s.reinvestmentFailed.count, 1);

  assert.equal(s.inFlight.totalGbpMinor, 1600);
  assert.equal(s.inFlight.count, 2);
  assert.equal(s.reversal.totalGbpMinor, 500);
  assert.equal(s.reversal.count, 1);

  // Every row is accounted for somewhere.
  assert.equal(
    s.income.count + s.inFlight.count + s.reversal.count + s.uncounted.count,
    rows.length,
  );
});

test('an amount that cannot be trusted is not guessed at', () => {
  const s = D.summariseDistributionLedger([
    { status: 'settled', amountGbpMinor: 1000 },
    { status: 'settled', amountGbpMinor: 10.5 },
    { status: 'settled', amountGbpMinor: '1000' },
    { status: 'settled' },
  ]);
  assert.equal(s.income.totalGbpMinor, 1000);
  assert.equal(s.income.count, 4);
  assert.equal(s.unsafeAmountCount, 3);
});

test('every status the ledger can render answers what it may claim about the balance', () => {
  // The two claims this axis exists to stop. Both were drawn as a "+".
  assert.equal(D.resolveDistributionCashEffect('pending'), 'notYetPaid');
  assert.equal(D.resolveDistributionCashEffect('reinvest_failed'), 'retainedUncredited');

  assert.equal(D.resolveDistributionCashEffect('settled'), 'credited');
  assert.equal(D.resolveDistributionCashEffect('reinvested'), 'converted');
  assert.equal(D.resolveDistributionCashEffect('retained_cash'), 'retainedUncredited');
  assert.equal(D.resolveDistributionCashEffect('reversed'), 'clawedBack');
  assert.equal(D.resolveDistributionCashEffect('scheduled'), 'notYetPaid');
  assert.equal(D.resolveDistributionCashEffect('unknown_status'), 'unknown');

  // No status the database can produce is left unanswered.
  for (const status of D.CANONICAL_DISTRIBUTION_STATUSES) {
    assert.ok(D.DISTRIBUTION_CASH_EFFECTS.includes(D.resolveDistributionCashEffect(status)));
  }
  // Only a settled payment may be drawn as money that arrived.
  const credited = D.CANONICAL_DISTRIBUTION_STATUSES.filter(
    (s) => D.resolveDistributionCashEffect(s) === 'credited',
  );
  assert.deepEqual(credited, ['settled']);
  // …and the money the reader is owed but which cannot be drawn as a confirmed credit is exactly
  // the subset the backend warns about.
  assert.deepEqual(
    D.CANONICAL_DISTRIBUTION_STATUSES.filter(
      (s) => D.resolveDistributionCashEffect(s) === 'retainedUncredited',
    ),
    ['reinvest_failed', 'retained_cash'],
  );
});

test('the ledger asks for catalogue entries instead of making words up', () => {
  const catalogue = JSON.parse(read('frontend/src/i18n/locales/en.json'));
  // The screen asks the `coOwn` namespace for these keys, so the paths are relative to it.
  const resolveWord = (keyPath) => keyPath.split('.').reduce((node, part) => (node ?? {})[part], catalogue.coOwn);

  for (const status of D.CANONICAL_DISTRIBUTION_STATUSES) {
    const key = D.resolveDistributionStatusLabelKey(status);
    assert.ok(key, `${status} has no catalogue entry`);
    assert.equal(typeof resolveWord(key), 'string', `${key} is not a word the app ships`);
    assert.ok(resolveWord(key).trim().length > 0, `${key} is empty`);
  }
  assert.equal(D.resolveDistributionStatusLabelKey('nonsense'), null);
  // Words already shipped in every locale are reused rather than given a second home.
  assert.equal(D.resolveDistributionStatusLabelKey('pending'), 'distributions.summary.pending');
  assert.equal(D.resolveDistributionStatusLabelKey('reversed'), 'distributions.summary.reversed');

  assert.equal(D.resolveDistributionTypeLabelKey('revenue_share'), 'distributions.types.revenueShare');
  assert.equal(D.resolveDistributionTypeLabelKey('dividend'), 'distributions.types.dividend');
  // The defect this replaces: `type.charAt(0).toUpperCase() + type.slice(1).replace(/_/g,' ')`
  // invented a headline out of a column value, in English, invisible to every locale.
  assert.equal(D.resolveDistributionTypeLabelKey('loyalty_allocation'), D.DISTRIBUTION_TYPE_FALLBACK_KEY);
  assert.equal(D.resolveDistributionTypeLabelKey(null), D.DISTRIBUTION_TYPE_FALLBACK_KEY);
  assert.equal(typeof resolveWord(D.DISTRIBUTION_TYPE_FALLBACK_KEY), 'string');
  assert.equal(D.isKnownDistributionType('loyalty_allocation'), false);
  assert.equal(D.isKnownDistributionType(' Dividend '), true);
});
