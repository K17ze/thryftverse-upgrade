'use strict';

/**
 * The co-own distribution ledger's money rule.
 *
 * A distribution row answers one question the whole product has to answer the same way: is this
 * money that belongs to the reader? The answer is not a display preference and it is not derivable
 * from the row's colour. Two surfaces in this app were answering it differently:
 *
 *   backend/api/src/routes/users.ts:1522-1540 — the tax-year ledger:
 *       status IN ('settled', 'reinvested', 'retained_cash', 'reinvest_failed')
 *     with the reason written above the query: "'reinvest_failed' rows are declared income whose
 *     reinvestment leg failed — they belong on the document (as retained-cash-equivalent) rather
 *     than vanishing. The per-status breakdown lets the summary surface the failed subset honestly
 *     instead of merging it invisibly into the total."
 *
 *   frontend/src/screens/DistributionHistoryScreen.tsx — the ledger a user actually reads: its
 *     "Total received" counted settled/reinvested/retained_cash and left `reinvest_failed` out of
 *     every bucket, while its own history list still printed those rows. So a distribution could be
 *     on screen, in the list, contributing to no total anywhere — the exact vanishing the backend
 *     comment exists to prevent — and the two screens disagreed about the same person's income.
 *
 * The status vocabulary itself is fixed by the database, not by convention:
 * `backend/api/src/db/migrations/279_coown_wave11_contracts.sql:98-106` adds
 * `coown_distributions_status_check`. Anything outside that set is a backend the app does not know
 * yet, and it must not be silently counted as income nor silently dropped.
 *
 * A failed reinvestment is not a failed distribution. The cash was declared; only the reinvestment
 * leg died (`coOwnDripExecutionHandler.ts:765-813` dead-letters it with a receipt), and
 * `retained_cash` is the skipped leg (`:860-880`). So the treatment axis is: does the money belong
 * to the reader, is it still on its way, or was it taken back. The reinvestment outcome is a
 * separate fact and is reported as its own subset, exactly as the tax document reports
 * `totalReinvestFailedGbpMinor` beside `totalDistributionsGbpMinor` rather than hiding inside it.
 *
 * Money is summed in minor units only. Nothing here converts currency or rounds.
 */

/** Canonical status set — `coown_distributions_status_check`, migration 279. */
const CANONICAL_DISTRIBUTION_STATUSES = Object.freeze([
  'scheduled',
  'pending',
  'settled',
  'reversed',
  'reinvested',
  'reinvest_failed',
  'retained_cash',
]);

/** Statuses whose cash belongs to the reader — the tax ledger's own IN list. */
const DISTRIBUTION_INCOME_STATUSES = Object.freeze([
  'settled',
  'reinvested',
  'reinvest_failed',
  'retained_cash',
]);

/** Declared but not yet paid. */
const DISTRIBUTION_IN_FLIGHT_STATUSES = Object.freeze(['scheduled', 'pending']);

/** Paid, then taken back. */
const DISTRIBUTION_REVERSAL_STATUSES = Object.freeze(['reversed']);

/**
 * The one income status that must never be merged invisibly into a total: the cash was declared,
 * the reinvestment leg failed. Reported as its own subset by the backend summary and by this
 * module.
 */
const DISTRIBUTION_REINVESTMENT_FAILURE_STATUS = 'reinvest_failed';

const DISTRIBUTION_MONEY_TREATMENTS = Object.freeze(['income', 'inFlight', 'reversal', 'uncounted']);

/**
 * The second question a ledger row answers, and the one that decides what the row may claim about
 * the reader's balance. It is not the same axis as the treatment above: `reinvested` is income and
 * put no cash into the balance, and `retained_cash` is income whose credit the backend explicitly
 * refuses to claim.
 *
 *   credited            — settled. The tax ledger keys its period on `settled_at`.
 *   converted           — `reinvested`. `coOwnDripExecutionHandler.ts:15` — the reinvestment
 *                         succeeded, so the value became units, not cash.
 *   retainedUncredited  — `retained_cash` and `reinvest_failed`. `coOwnDripExecutionHandler.ts:422-431`
 *                         marks retained_cash and carries the observed ledger evidence "so the user
 *                         notification can state the true state instead of claiming a cash credit
 *                         that may not exist (SEP20-FIN-14)"; `users.ts:1522-1526` calls
 *                         reinvest_failed retained-cash-equivalent. Both are money the reader is
 *                         owed; neither may be drawn as a confirmed credit.
 *   clawedBack          — `reversed`.
 *   notYetPaid          — `pending` and `scheduled`.
 *   unknown             — a status outside the CHECK constraint.
 */
const DISTRIBUTION_CASH_EFFECTS = Object.freeze([
  'credited',
  'converted',
  'retainedUncredited',
  'clawedBack',
  'notYetPaid',
  'unknown',
]);

const DISTRIBUTION_CASH_EFFECT_BY_STATUS = Object.freeze({
  settled: 'credited',
  reinvested: 'converted',
  retained_cash: 'retainedUncredited',
  reinvest_failed: 'retainedUncredited',
  reversed: 'clawedBack',
  pending: 'notYetPaid',
  scheduled: 'notYetPaid',
});

/** Distribution types the product words. The column is an unconstrained string. */
const KNOWN_DISTRIBUTION_TYPES = Object.freeze(['revenue_share', 'dividend']);

/** Catalogue key paths. Never display strings — the client maps these to words.
 *
 * Two of these deliberately point at frames this namespace already ships in every locale. Naming a
 * status is the same fact as naming the money that is in that state on the summary above it, and a
 * word given a second home is a word that drifts. */
const DISTRIBUTION_STATUS_LABEL_KEYS = Object.freeze({
  scheduled: 'distributions.statuses.scheduled',
  pending: 'distributions.summary.pending',
  settled: 'distributions.statuses.settled',
  reversed: 'distributions.summary.reversed',
  reinvested: 'distributions.statuses.reinvested',
  reinvest_failed: 'distributions.statuses.reinvestFailed',
  retained_cash: 'distributions.statuses.retainedCash',
});

const DISTRIBUTION_TYPE_LABEL_KEYS = Object.freeze({
  revenue_share: 'distributions.types.revenueShare',
  dividend: 'distributions.types.dividend',
});

/**
 * The key a row falls back to when the type is one the product has never seen. Declared here so a
 * surface cannot invent a word by capitalising the raw column value.
 */
const DISTRIBUTION_TYPE_FALLBACK_KEY = 'distributions.fallbacks.type';

function normaliseDistributionStatus(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  return CANONICAL_DISTRIBUTION_STATUSES.includes(value) ? value : null;
}

/**
 * What a row means for the reader's money. An unrecognised status is 'uncounted' on purpose: it is
 * neither income nor in-flight nor reversed, and it must not disappear from a ledger.
 */
function resolveDistributionMoneyTreatment(status) {
  const normalised = normaliseDistributionStatus(status);
  if (!normalised) return 'uncounted';
  if (DISTRIBUTION_INCOME_STATUSES.includes(normalised)) return 'income';
  if (DISTRIBUTION_IN_FLIGHT_STATUSES.includes(normalised)) return 'inFlight';
  return 'reversal';
}

/** What this row may claim about the reader's balance. */
function resolveDistributionCashEffect(status) {
  const normalised = normaliseDistributionStatus(status);
  if (!normalised) return 'unknown';
  return DISTRIBUTION_CASH_EFFECT_BY_STATUS[normalised] ?? 'unknown';
}

function resolveDistributionStatusLabelKey(status) {
  const normalised = normaliseDistributionStatus(status);
  return normalised ? DISTRIBUTION_STATUS_LABEL_KEYS[normalised] : null;
}

/** A type the product knows gets its key; anything else gets the declared fallback key. */
function resolveDistributionTypeLabelKey(type) {
  if (typeof type !== 'string') return DISTRIBUTION_TYPE_FALLBACK_KEY;
  const normalised = type.trim().toLowerCase();
  return DISTRIBUTION_TYPE_LABEL_KEYS[normalised] ?? DISTRIBUTION_TYPE_FALLBACK_KEY;
}

function isKnownDistributionType(type) {
  return typeof type === 'string' && KNOWN_DISTRIBUTION_TYPES.includes(type.trim().toLowerCase());
}

function isReinvestmentFailure(status) {
  return normaliseDistributionStatus(status) === DISTRIBUTION_REINVESTMENT_FAILURE_STATUS;
}

function safeMinor(value) {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

/**
 * Bucket a ledger by money treatment, in minor units, with the reinvestment-failed subset split out
 * of income. Mirrors `users.ts`'s own summary shape: a total, plus the failed subset stated
 * separately rather than folded in.
 *
 * Amounts that are not safe integers are not added anywhere and are reported as `unsafeAmountCount`
 * rather than guessed at.
 */
function summariseDistributionLedger(rows) {
  const summary = {
    income: { totalGbpMinor: 0, count: 0 },
    reinvestmentFailed: { totalGbpMinor: 0, count: 0 },
    inFlight: { totalGbpMinor: 0, count: 0 },
    reversal: { totalGbpMinor: 0, count: 0 },
    uncounted: { totalGbpMinor: 0, count: 0 },
    unsafeAmountCount: 0,
  };
  if (!Array.isArray(rows)) return summary;

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const treatment = resolveDistributionMoneyTreatment(row.status);
    const bucket = treatment === 'income'
      ? summary.income
      : treatment === 'inFlight'
        ? summary.inFlight
        : treatment === 'reversal'
          ? summary.reversal
          : summary.uncounted;

    bucket.count += 1;
    if (isReinvestmentFailure(row.status)) summary.reinvestmentFailed.count += 1;

    if (!safeMinor(row.amountGbpMinor)) {
      summary.unsafeAmountCount += 1;
      continue;
    }
    bucket.totalGbpMinor += row.amountGbpMinor;
    if (isReinvestmentFailure(row.status)) summary.reinvestmentFailed.totalGbpMinor += row.amountGbpMinor;
  }

  return summary;
}

module.exports = {
  CANONICAL_DISTRIBUTION_STATUSES,
  DISTRIBUTION_INCOME_STATUSES,
  DISTRIBUTION_IN_FLIGHT_STATUSES,
  DISTRIBUTION_REVERSAL_STATUSES,
  DISTRIBUTION_REINVESTMENT_FAILURE_STATUS,
  DISTRIBUTION_MONEY_TREATMENTS,
  DISTRIBUTION_CASH_EFFECTS,
  DISTRIBUTION_CASH_EFFECT_BY_STATUS,
  KNOWN_DISTRIBUTION_TYPES,
  DISTRIBUTION_STATUS_LABEL_KEYS,
  DISTRIBUTION_TYPE_LABEL_KEYS,
  DISTRIBUTION_TYPE_FALLBACK_KEY,
  normaliseDistributionStatus,
  resolveDistributionMoneyTreatment,
  resolveDistributionCashEffect,
  resolveDistributionStatusLabelKey,
  resolveDistributionTypeLabelKey,
  isKnownDistributionType,
  isReinvestmentFailure,
  summariseDistributionLedger,
};
