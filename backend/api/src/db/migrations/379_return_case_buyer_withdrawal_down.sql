-- Rollback for migration 379: remove the buyer-withdrawal marker.
-- Dropping the columns loses which closed cases a buyer ended themselves; the
-- 'closed' status and its existing transitions are unaffected by the rollback.
ALTER TABLE return_cases
  DROP CONSTRAINT IF EXISTS return_cases_withdrawal_pair;

ALTER TABLE return_cases
  DROP COLUMN IF EXISTS withdrawal_reason,
  DROP COLUMN IF EXISTS withdrawn_at;
