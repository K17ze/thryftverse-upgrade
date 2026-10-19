/**
 * commercePayments — 1ZE debit quote math, locked balance reads, retriable
 * provider-failure guard, and stale-submission classification.
 *
 * `computeOnezeDebitQuote` is exercised against a stateful fake pool that
 * answers the three pricing queries the function composes
 * (oneze_country_pricing_profiles, oneze_anchor_config,
 * oneze_internal_fx_rates). The core assertion is the P0 unit fix: the
 * debit is totalGbp / gbpToUsdRate — NOT the raw GBP amount — so the
 * balance the client compares can never disagree with settlement.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { QueryResult, QueryResultRow } from "pg";

import {
  classifyStaleSubmission,
  computeOnezeDebitQuote,
  isRetriableProviderPaymentFailure,
  onezeUnitsToAmount,
  readOnezeBalanceUnitsForUpdate,
  STALE_SUBMISSION_MAX_LOOKUP_ATTEMPTS,
  STALE_SUBMISSION_RETRY_BASE_DELAY_MS,
  STALE_SUBMISSION_RETRY_MAX_DELAY_MS,
  staleSubmissionRetryDelayMs,
} from "./commercePayments.js";

const GBP_TO_USD = 0.79; // 1 GBP = 1/0.79 USD… wait: fxRate is USD-per-GBP here

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function empty(): any {
  return { rows: [], rowCount: 0 };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rows(r: unknown[]): any {
  return { rows: r, rowCount: r.length };
}

interface PricingState {
  profileCurrency: string;
  fxRate: number;
  anchorValue: number;
}

function fakePricingDb(state: PricingState & { walletUnits?: number }) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    calls.push({ text, params });

    if (text.includes("FROM oneze_country_pricing_profiles")) {
      return rows([{
        country_code: "GB",
        currency: state.profileCurrency,
        fx_fee_bps: 0,
        load_fee_bps: 0,
        withdraw_fee_bps: 0,
        withdrawal_lock_hours: 0,
        daily_redeem_limit_ize: "0",
        weekly_redeem_limit_ize: "0",
        is_active: true,
        metadata: {},
        updated_at: new Date().toISOString(),
      }]) as QueryResult<T>;
    }

    if (text.includes("FROM oneze_anchor_config")) {
      return rows([{
        anchor_currency: "USD",
        anchor_value: String(state.anchorValue),
        notes: null,
        metadata: {},
        updated_at: new Date().toISOString(),
      }]) as QueryResult<T>;
    }

    if (text.includes("FROM oneze_internal_fx_rates")) {
      const [base, quote] = params as [string, string];
      if (base === "USD" && quote === "GBP") {
        return rows([{ rate: String(state.fxRate), source: "operator" }]) as QueryResult<T>;
      }
      return empty();
    }

    if (text.includes("FROM wallets") && text.includes("FOR UPDATE")) {
      if (state.walletUnits === undefined) return empty();
      return rows([{ oneze_balance_units: state.walletUnits }]) as QueryResult<T>;
    }

    return empty();
  };

  return { calls, query };
}

// ── computeOnezeDebitQuote ───────────────────────────────────────────────────

test("computeOnezeDebitQuote debits totalGbp / fxRate — not the raw GBP amount", async () => {
  // fxRate semantics match the settlement path: izeAmount = totalGbp / fxRate.
  // With fxRate 0.79 a £52.50 order requires ~66.455696 1ZE, i.e. 66456
  // units — ~27% MORE than the naive GBP figure the client used to compare.
  const db = fakePricingDb({ profileCurrency: "GBP", fxRate: GBP_TO_USD, anchorValue: 86 });
  const quote = await computeOnezeDebitQuote(db as never, 52.5);

  assert.equal(quote.totalGbp, 52.5);
  assert.equal(quote.gbpToUsdRate, GBP_TO_USD);
  assert.equal(quote.izeAmount, Number((52.5 / GBP_TO_USD).toFixed(6)));
  assert.equal(quote.debitUnits, Math.round(quote.izeAmount * 1000));
  assert.ok(quote.debitUnits > 52500, "debit units must exceed the raw GBP×1000 figure");
});

test("computeOnezeDebitQuote throws IZE_AMOUNT_INVALID on a non-positive total", async () => {
  const db = fakePricingDb({ profileCurrency: "GBP", fxRate: GBP_TO_USD, anchorValue: 86 });
  await assert.rejects(
    () => computeOnezeDebitQuote(db as never, 0),
    (error: unknown) => (error as { code?: string }).code === "IZE_AMOUNT_INVALID",
  );
});

test("computeOnezeDebitQuote throws PAYMENT_PROVIDER_UNAVAILABLE when the FX row is missing", async () => {
  const db = fakePricingDb({ profileCurrency: "GBP", fxRate: GBP_TO_USD, anchorValue: 86 });
  // Point the profile at a currency with no FX row so resolveInternalFxRate throws.
  const broken = fakePricingDb({ profileCurrency: "EUR", fxRate: GBP_TO_USD, anchorValue: 86 });
  await assert.rejects(
    () => computeOnezeDebitQuote(broken as never, 10),
    (error: unknown) => (error as { code?: string }).code === "PAYMENT_PROVIDER_UNAVAILABLE",
  );
  void db;
});

// ── readOnezeBalanceUnitsForUpdate ───────────────────────────────────────────

test("readOnezeBalanceUnitsForUpdate returns the locked balance in units", async () => {
  const db = fakePricingDb({
    profileCurrency: "GBP",
    fxRate: GBP_TO_USD,
    anchorValue: 86,
    walletUnits: 66456,
  });
  const units = await readOnezeBalanceUnitsForUpdate(db as never, "wal_1");
  assert.equal(units, 66456);
  assert.ok(
    db.calls.some((c) => c.text.includes("FOR UPDATE")),
    "balance read must hold a row lock",
  );
});

test("readOnezeBalanceUnitsForUpdate throws WALLET_NOT_FOUND on a missing row", async () => {
  const db = fakePricingDb({ profileCurrency: "GBP", fxRate: GBP_TO_USD, anchorValue: 86 });
  await assert.rejects(
    () => readOnezeBalanceUnitsForUpdate(db as never, "wal_missing"),
    (error: unknown) => (error as { code?: string }).code === "WALLET_NOT_FOUND",
  );
});

test("onezeUnitsToAmount converts minor units to major 1ZE", () => {
  assert.equal(onezeUnitsToAmount(66456), 66.456);
  assert.equal(onezeUnitsToAmount(0), 0);
});

// ── isRetriableProviderPaymentFailure (P2-7) ─────────────────────────────────

const stripeEvent = (status: string) => ({
  id: "evt_1",
  type: "payment_intent.payment_failed",
  data: { object: { id: "pi_1", object: "payment_intent", status } },
});

test("retriable guard: a declined attempt keeps the PI actionable", () => {
  assert.equal(isRetriableProviderPaymentFailure("stripe", stripeEvent("requires_payment_method")), true);
  assert.equal(isRetriableProviderPaymentFailure("stripe", stripeEvent("requires_action")), true);
  assert.equal(isRetriableProviderPaymentFailure("stripe", stripeEvent("requires_confirmation")), true);
  assert.equal(isRetriableProviderPaymentFailure("stripe", stripeEvent("processing")), true);
});

test("retriable guard: a canceled PI is terminal, not retriable", () => {
  assert.equal(isRetriableProviderPaymentFailure("stripe", stripeEvent("canceled")), false);
});

test("retriable guard: non-Stripe providers always report terminal failures", () => {
  const molliePayload = { id: "tr_1", status: "failed" };
  assert.equal(isRetriableProviderPaymentFailure("mollie", molliePayload), false);
  assert.equal(isRetriableProviderPaymentFailure("tap", { status: "DECLINED" }), false);
});

test("retriable guard: malformed payloads are terminal", () => {
  assert.equal(isRetriableProviderPaymentFailure("stripe", null), false);
  assert.equal(isRetriableProviderPaymentFailure("stripe", { data: {} }), false);
});

// ── classifyStaleSubmission (P1 reconciler) ──────────────────────────────────

test("classifyStaleSubmission settles provable terminal states", () => {
  assert.deepEqual(classifyStaleSubmission("succeeded"), {
    action: "settle",
    finalStatus: "succeeded",
  });
  assert.deepEqual(classifyStaleSubmission("failed"), {
    action: "settle",
    finalStatus: "failed",
  });
  assert.deepEqual(classifyStaleSubmission("cancelled"), {
    action: "settle",
    finalStatus: "cancelled",
  });
});

test("classifyStaleSubmission recovers intents still actionable at the provider", () => {
  assert.deepEqual(classifyStaleSubmission("requires_confirmation"), {
    action: "recover",
    status: "requires_confirmation",
  });
  assert.deepEqual(classifyStaleSubmission("processing"), {
    action: "recover",
    status: "processing",
  });
});

test("classifyStaleSubmission never fails a submission on unverifiable provider state", () => {
  // T11/R1: an unavailable lookup is uncertainty, not evidence of failure —
  // remote acceptance + response loss means the provider may already have
  // captured the money. The unsafe { action: 'fail' } mapping is gone.
  for (const queried of [null, "query_failed", "something_unmapped"] as const) {
    const decision = classifyStaleSubmission(queried);
    assert.equal(decision.action, "retry", `'${queried}' must hold, not fail`);
  }
});

test("classifyStaleSubmission classifies WHY the lookup was inconclusive", () => {
  assert.equal(
    (classifyStaleSubmission("query_failed") as { reason: string }).reason,
    "provider_lookup_unavailable",
  );
  assert.equal(
    (classifyStaleSubmission(null) as { reason: string }).reason,
    "no_provider_reference",
  );
  assert.equal(
    (classifyStaleSubmission("something_unmapped") as { reason: string }).reason,
    "unmapped_provider_status",
  );
});

test("classifyStaleSubmission retries with bounded exponential backoff", () => {
  const first = classifyStaleSubmission("query_failed", { attemptCount: 0 });
  assert.deepEqual(first, {
    action: "retry",
    reason: "provider_lookup_unavailable",
    attempt: 1,
    retryDelayMs: STALE_SUBMISSION_RETRY_BASE_DELAY_MS,
  });

  const second = classifyStaleSubmission("query_failed", { attemptCount: 1 });
  assert.equal(second.action, "retry");
  assert.equal((second as { retryDelayMs: number }).retryDelayMs, STALE_SUBMISSION_RETRY_BASE_DELAY_MS * 2);

  // Backoff grows but is capped — the sweep can never stall forever.
  const capped = classifyStaleSubmission("query_failed", { attemptCount: 3, maxAttempts: 10 });
  assert.equal(capped.action, "retry");
  assert.ok(
    (capped as { retryDelayMs: number }).retryDelayMs <= STALE_SUBMISSION_RETRY_MAX_DELAY_MS,
    "retry delay must stay under the cap",
  );
});

test("classifyStaleSubmission escalates to operator-visible unresolved, never fails, at the attempt bound", () => {
  const lastRetry = classifyStaleSubmission("query_failed", {
    attemptCount: STALE_SUBMISSION_MAX_LOOKUP_ATTEMPTS - 2,
  });
  assert.equal(lastRetry.action, "retry");

  const exhausted = classifyStaleSubmission("query_failed", {
    attemptCount: STALE_SUBMISSION_MAX_LOOKUP_ATTEMPTS - 1,
  });
  assert.deepEqual(exhausted, {
    action: "escalate",
    reason: "provider_lookup_unavailable",
    attempts: STALE_SUBMISSION_MAX_LOOKUP_ATTEMPTS,
  });

  // Even far past the bound the outcome is escalation — an inconclusive
  // lookup can NEVER produce a local terminal failure.
  const wayPast = classifyStaleSubmission(null, { attemptCount: 99 });
  assert.equal(wayPast.action, "escalate");
  assert.equal((wayPast as { reason: string }).reason, "no_provider_reference");
});

test("classifyStaleSubmission: authoritative evidence always wins, regardless of attempt count", () => {
  // A late provider answer must still settle/recover even after the retry
  // budget is notionally spent — uncertainty never masks real evidence.
  for (const attemptCount of [0, STALE_SUBMISSION_MAX_LOOKUP_ATTEMPTS - 1, 42]) {
    assert.deepEqual(classifyStaleSubmission("succeeded", { attemptCount }), {
      action: "settle",
      finalStatus: "succeeded",
    });
    assert.deepEqual(classifyStaleSubmission("cancelled", { attemptCount }), {
      action: "settle",
      finalStatus: "cancelled",
    });
    assert.deepEqual(classifyStaleSubmission("processing", { attemptCount }), {
      action: "recover",
      status: "processing",
    });
  }
});

test("staleSubmissionRetryDelayMs: deterministic backoff schedule with a hard cap", () => {
  assert.equal(staleSubmissionRetryDelayMs(1), STALE_SUBMISSION_RETRY_BASE_DELAY_MS);
  assert.equal(staleSubmissionRetryDelayMs(2), STALE_SUBMISSION_RETRY_BASE_DELAY_MS * 2);
  assert.equal(staleSubmissionRetryDelayMs(3), STALE_SUBMISSION_RETRY_BASE_DELAY_MS * 4);
  assert.equal(staleSubmissionRetryDelayMs(4), STALE_SUBMISSION_RETRY_MAX_DELAY_MS);
  assert.equal(staleSubmissionRetryDelayMs(10), STALE_SUBMISSION_RETRY_MAX_DELAY_MS);
  // Degenerate inputs never produce a zero/negative delay.
  assert.equal(staleSubmissionRetryDelayMs(0), STALE_SUBMISSION_RETRY_BASE_DELAY_MS);
});

// ── Reconciler wiring (source-level regression guards) ──────────────────────
// These pin the index.ts side of the lifecycle: the sweep must persist the
// durable attempt, respect the retry deadline, escalate to 'unknown' onto the
// ops break queue, and must NEVER route an inconclusive lookup into a
// terminal 'failed' settle (the T11/R1 defect).

test("reconciler passes the persisted attempt count into the classifier", () => {
  const index = readFileSync(new URL("../index.ts", import.meta.url), "utf8").replace(/\s+/g, " ");
  assert.ok(
    index.includes("attemptCount: Number(intent.submission_lookup_attempts"),
    "the sweep must feed the durable attempt counter into classifyStaleSubmission",
  );
  assert.ok(
    index.includes("submission_next_retry_at IS NULL OR submission_next_retry_at <= NOW()"),
    "the sweep must honour the persisted next-retry deadline",
  );
});

test("reconciler can no longer fabricate a terminal failure from an unverifiable submission", () => {
  const index = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
  assert.ok(
    !index.includes("PROVIDER_SUBMISSION_LOST"),
    "the PROVIDER_SUBMISSION_LOST settle-fail path must be gone — inconclusive lookups hold or escalate",
  );
  assert.ok(index.includes("nextStatus: 'unknown'"), "escalation must park the intent in 'unknown'");
  assert.ok(
    index.includes("'stale_unknown'"),
    "escalation must raise a 'stale_unknown' reconciliation break for operators",
  );
});

test("settlement treats a late provider success on a terminal intent as an audited break", () => {
  const index = readFileSync(new URL("../index.ts", import.meta.url), "utf8").replace(/\s+/g, " ");
  assert.ok(
    index.includes("Late provider success arrived for a terminal payment intent"),
    "a 'succeeded' arriving at a failed/cancelled intent must flag reconciliation, not pass silently",
  );
});
