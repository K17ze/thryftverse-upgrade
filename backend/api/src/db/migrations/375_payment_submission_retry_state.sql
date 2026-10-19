-- T11/R1: durable retry + escalation state for provider_submission_pending
-- reconciliation.
--
-- Previously the stale-submission sweep (reconcileStaleProviderSubmissions)
-- collapsed every inconclusive provider lookup — 'query_failed', no
-- queryable reference, unmapped status — to a terminal local 'failed'. With
-- remote acceptance + response loss that produced a remotely-paid /
-- locally-failed / order-compensated break a late provider 'succeeded'
-- could no longer heal (settle treats terminal intents as already-final).
--
-- These columns give the reconciler a durable, bounded retry contract:
--   submission_lookup_attempts  — how many inconclusive provider lookups
--                                 have been consumed (attempt identity).
--   submission_next_retry_at    — earliest time the sweep may look the
--                                 submission up again (backoff deadline).
--   submission_escalated_at     — set when the bounded retries exhaust and
--                                 the intent escalates to 'unknown' —
--                                 the operator-visible unresolved state
--                                 (migration 131 vocabulary) that stays
--                                 in-flight-shielded and can still settle
--                                 to a late authoritative outcome exactly
--                                 once.
--
-- The provider reference itself remains provider_intent_ref (or the
-- deterministic tx_ref = intent id for Flutterwave); each inconclusive
-- lookup additionally records a payment_attempts 'unknown' row keyed by
-- (gateway_id, 'submission_lookup:<intentId>:<attempt>').
--
-- Additive and idempotent (IF NOT EXISTS). No destructive changes.

ALTER TABLE payment_intents
  ADD COLUMN IF NOT EXISTS submission_lookup_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS submission_next_retry_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS submission_escalated_at TIMESTAMPTZ;

ALTER TABLE payment_intents
  DROP CONSTRAINT IF EXISTS payment_intents_submission_lookup_attempts_check;
ALTER TABLE payment_intents
  ADD CONSTRAINT payment_intents_submission_lookup_attempts_check
  CHECK (submission_lookup_attempts >= 0);

-- The sweep selects 'provider_submission_pending' intents whose retry
-- deadline has passed; keep that partial scan cheap on the hot table.
CREATE INDEX IF NOT EXISTS payment_intents_submission_retry_idx
  ON payment_intents (submission_next_retry_at)
  WHERE status = 'provider_submission_pending';
