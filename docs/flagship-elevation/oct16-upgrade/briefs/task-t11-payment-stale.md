# Task T11 — R1 (P0) payment-provider uncertainty converted to terminal failure

## Where this fits

P0 — money-path correctness. `classifyStaleSubmission` in `backend/api/src/lib/commercePayments.ts` (~184-213) maps `query_failed`, null and unknown provider statuses to `{ action: 'fail' }`; the reconciler (index.ts ~8799 sweep, ~8973 locked recheck) settles the payment as failed; settlement (`index.ts` ~7517, ~9007) treats existing succeeded/failed/cancelled as already final, so a later provider success cannot advance through the normal path. Remote acceptance + response loss → remotely paid, locally failed, compensated.

**Required fix (verbatim from report):** retain unresolved state with durable provider reference/attempt identity, bounded backoff and operator escalation; distinguish authoritative rejection/cancellation from unavailable lookup; define audited late-success reconciliation. Preserve reservation and ledger invariants across that lifecycle.

Concretely (adapt to existing structures — read the reconciler, settle, and payment_intents schema first):
- `classifyStaleSubmission` gains a non-terminal outcome (e.g. `action: 'retry'`/`'hold'`) for unavailable/unknown lookups; `fail` only for authoritative terminal evidence.
- The unresolved path persists a durable attempt/provider reference + next retry deadline (bounded retries → escalate to an operator-visible state, not silent fail); settlement must be able to accept a late success from the unresolved state exactly once (reservation + ledger stay consistent — a late success after compensation must reconcile, not double-debit).
- Migration prefix 369 if schema columns are needed (e.g. attempt state/deadline). 
- `commercePayments.test.ts:218` currently asserts the unsafe classification — update it and add cases proving the new lifecycle.

**Acceptance:** drop a response after sandbox-provider acceptance, make lookup unavailable past the stale threshold, then deliver success webhook → exactly one payment/order settles; no local final failure merely because lookup was unavailable; no duplicate debit; no contradictory receipt.

## Ownership

You may modify ONLY: `backend/api/src/lib/commercePayments.ts`, `backend/api/src/index.ts` (payment reconciler/settlement regions only — do not touch the shipping webhook region ~33900 or unrelated routes), `backend/api/src/lib/commercePayments.test.ts`, new lib files (e.g. attempt-state helper), migration 369 files, new test files.

**You are the ONLY task touching `index.ts` right now.** Keep edits minimal and localised.

## Tests + verify

- `cd backend/api && npx vitest run src/lib/commercePayments.test.ts` (or the file you create); `npx tsc --noEmit`.
- Add unit cases: query_failed → non-terminal hold/retry, authoritative cancel → fail, late success after unresolved → settles once.

## Report

Write full report to `docs/flagship-elevation/oct16-upgrade/reports/task-t11-report.md`. Return only: STATUS, files changed, one-line test summary, concerns.
