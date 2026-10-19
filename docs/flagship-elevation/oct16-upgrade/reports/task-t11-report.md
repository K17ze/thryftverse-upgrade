# Task T11 — R1 (P0): payment-provider uncertainty no longer collapses to terminal failure

## Defect

`classifyStaleSubmission` mapped `query_failed`, `null` (no queryable
reference) and unmapped provider statuses to `{ action: 'fail' }`. The stale
submission reconciler then called `settlePaymentIntent(finalStatus:
'failed')`, which cancelled the bound order and released the listing
reservation. Since settlement treats `succeeded`/`failed`/`cancelled` as
already-final, a later provider 'succeeded' hit a terminal intent and was
silently dropped — remote acceptance + response loss produced
remotely-paid / locally-failed / order-compensated with no audit trail.

## Fix — unresolved lifecycle instead of fabricated failure

### `src/lib/commercePayments.ts` — classification

- `StaleSubmissionDecision` is now `settle | recover | retry | escalate`.
  The `{ action: 'fail' }` outcome is **deleted** — inconclusive provider
  evidence can no longer produce a terminal local status.
- New `StaleSubmissionHoldReason` distinguishes the failure mode for
  operators: `provider_lookup_unavailable` (I/O error),
  `no_provider_reference` (nothing to query with), `unmapped_provider_status`.
- `classifyStaleSubmission(queriedStatus, { attemptCount, maxAttempts })`
  accepts the persisted attempt counter: attempts < `maxAttempts` →
  `retry` with an exponential `retryDelayMs`; at the bound → `escalate`.
  Authoritative statuses always win regardless of attempt count (a late
  provider answer settles/recovers even when the budget is notionally spent).
- Exported `STALE_SUBMISSION_MAX_LOOKUP_ATTEMPTS` (5),
  `staleSubmissionRetryDelayMs` (15m → 30m → 60m → 120m cap), and the
  base/max delay constants.

### Migration 375 — `375_payment_submission_retry_state.sql` (+ `_down`)

Adds to `payment_intents` (all `IF NOT EXISTS`, additive):

- `submission_lookup_attempts INTEGER NOT NULL DEFAULT 0` (CHECK ≥ 0)
- `submission_next_retry_at TIMESTAMPTZ` — per-intent retry deadline
- `submission_escalated_at TIMESTAMPTZ` — set when the intent parks in
  `unknown`
- Partial index `payment_intents_submission_retry_idx` on
  `(submission_next_retry_at) WHERE status = 'provider_submission_pending'`.

(`payment_intents.status` needed no vocabulary change — migration 131
already admits `unknown`/`reconciled`, and 305 rebuilt the CHECK with them.)

### `src/index.ts` — reconciler + settlement regions only

- `PaymentIntentStatus` gains `'unknown'` (non-terminal; matches the DB
  CHECK and the in-flight guards in `commerceCheckoutLifecycle.ts`, which
  already shield `unknown` unconditionally).
- `allowedTransitions`: `provider_submission_pending → unknown` added;
  `unknown → requires_payment_method/requires_confirmation/processing/
  succeeded/failed/cancelled` added so a late authoritative outcome (or
  operator action) can still advance it.
- `reconcileStaleProviderSubmissions`:
  - Sweep SELECT now honours `submission_next_retry_at` and reads the
    attempt counter + money columns; if migration 375 is absent the scan
    fails closed (logs and skips — never falls back to the old fail path).
  - `classifyStaleSubmission(queried, { attemptCount })`.
  - `retry`: inserts a durable `payment_attempts` row (`status='unknown'`,
    `provider_attempt_ref='submission_lookup:<intentId>:<attempt>'`,
    ON CONFLICT DO NOTHING), increments `submission_lookup_attempts`, sets
    `submission_next_retry_at = NOW() + backoff`, writes a metadata audit
    record. The intent stays `provider_submission_pending`.
  - `escalate`: same durable attempt row, then
    `transitionPaymentIntentStatus → 'unknown'` (non-terminal,
    in-flight-shielded), stamps `submission_escalated_at`, clears the retry
    deadline, inserts a `reconciliation_breaks` row
    (`break_type='stale_unknown'`, `severity='critical'`, deduped while
    open/investigating), appends a deduped `payment.submission_unresolved`
    domain event and a `payment.submission_escalated` order_events row, and
    fires a `reconciliation_critical` ops alert **post-commit** so alert
    delivery can never roll the escalation back.
  - Return shape is now `{ scanned, settled, recovered, held, escalated }`;
    the only caller is the interval scheduler (`withScheduledJobGuard`),
    which ignores the payload.
- `settlePaymentIntent` terminal early-return now audits the money
  contradiction: a provider `'succeeded'` arriving at a locally
  `failed`/`cancelled` commerce intent whose order is not `paid` flags
  `flagOrphanedCommercePayment` (order timeline + `reconciliation_breaks`)
  instead of returning `alreadyFinal` silently. Still a settle no-op —
  never resurrected, never double-debited.

## Why the invariants hold

- **Reservation**: `provider_submission_pending` and `unknown` are both in
  `IN_FLIGHT_PROVIDER_INTENT_STATUSES`, so `cancelOrderOnReservationExpiry`
  / `releaseParkedPaymentIntent` keep the order `created` and the listing
  reserved while the submission is unverifiable — the reservation can no
  longer be released under money that may already be moving.
- **Exactly-once late success**: a late `succeeded` settles through the
  normal path — `settlePaymentIntent` sees a non-terminal intent
  (`provider_submission_pending`/`unknown`), the paid-order UPDATE matches
  the still-`created` order, escrow/ledger write once; a duplicate webhook
  hits the terminal `alreadyFinal` short-circuit + the
  `payment_attempts` `(gateway_id, provider_attempt_ref)` unique key.
- **Late success after prior compensation** (legacy-failed intents, or an
  intent failed by another path): settle stays a no-op but the break is now
  flagged to the ops reconciliation queue instead of disappearing.
- **Bounded**: max 5 provider lookups on a 15m→120m backoff, then the intent
  leaves the sweep's status filter entirely in `unknown`; ops works the
  `stale_unknown` break to resolution.

## Files changed

- `backend/api/src/lib/commercePayments.ts` — new decision vocabulary,
  bounded-backoff helpers, `fail` removed.
- `backend/api/src/index.ts` — `PaymentIntentStatus`, transition map,
  stale-submission sweep (retry/escalate), `settlePaymentIntent` late-success
  audit. Reconciler/settlement regions only; shipping webhook untouched.
- `backend/api/src/lib/commercePayments.test.ts` — unsafe assertion replaced;
  lifecycle + wiring cases added.
- `backend/api/src/db/migrations/375_payment_submission_retry_state.sql` (new)
- `backend/api/src/db/migrations/375_payment_submission_retry_state_down.sql` (new)

## Tests

`node --import tsx --test src/lib/commercePayments.test.ts` — **21/21 pass**
(18 → 21). Related suites: `checkoutMoneyPathGuards.test.ts` +
`paymentP0Gates.test.ts` — 57/57 pass.

`npx tsc --noEmit` — zero errors in touched files; 22 pre-existing errors in
unrelated dirty-tree files (`auctionSweepHandler.ts` modified by another
session, plus untracked `auctionOutbox.test.ts`, `promotionServedImpressions.test.ts`,
`evalRunner.test.ts`) — none caused by this change.

## Acceptance mapping

"Drop response after provider acceptance → lookup unavailable past TTL →
success webhook": intent holds via `retry` (never fails on unverifiable
lookup) → webhook `succeeded` settles the non-terminal intent exactly once —
one paid order, one ledger debit, reservation converts, no contradictory
receipt. If the provider never answers, the intent escalates to `unknown`
with a critical `stale_unknown` break — operator-visible, order stays
shielded.

## Concerns / follow-ups

- **Phase-2 synchronous path unchanged by design**: a thrown
  `createGatewayPaymentIntent` still calls `markIntentFailed` (needed for
  the synchronous client contract — retry would hit
  `ORDER_PAYMENT_INTENT_CONFLICT`). A provider timeout there is the same
  uncertainty class; flag for a follow-up if we want timeout-class errors
  to park instead of fail. The new terminal-intent late-success audit now
  surfaces any capture that slips through as a reconciliation break.
- `unknown` intents hold the listing reservation indefinitely until the
  provider or an operator resolves them — intentional (safe direction) but
  worth an ops SLA on the `stale_unknown` queue.
- Migration 375 must run before the new sweep logic takes effect; until
  then the sweep fails closed (skips, warns) — never degrades to the old
  unsafe fail.
- Docker was down: unit + source-level tests only; the end-to-end sandbox
  scenario (acceptance criterion) needs a DB-backed verification pass.
