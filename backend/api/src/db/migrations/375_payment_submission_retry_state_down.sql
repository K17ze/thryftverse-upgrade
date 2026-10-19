DROP INDEX IF EXISTS payment_intents_submission_retry_idx;

ALTER TABLE payment_intents
  DROP CONSTRAINT IF EXISTS payment_intents_submission_lookup_attempts_check;

ALTER TABLE payment_intents
  DROP COLUMN IF EXISTS submission_lookup_attempts,
  DROP COLUMN IF EXISTS submission_next_retry_at,
  DROP COLUMN IF EXISTS submission_escalated_at;
