-- Durable request identity for creator schedule POST replay.
-- Existing rows remain NULL so legacy requests can be recognized and failed
-- closed without blocking this migration or silently choosing among duplicates.
-- Rollout order: apply this additive migration before deploying the new route.
-- Clients may rely on replay only after old API instances have been drained;
-- old handlers neither write fingerprints nor honor the replay contract.
ALTER TABLE creator_schedules
  ADD COLUMN IF NOT EXISTS request_hash TEXT;

-- Only fingerprinted (new-contract) rows participate. Historical duplicate
-- keys remain untouched; route code detects and rejects ambiguous lookups.
CREATE UNIQUE INDEX IF NOT EXISTS creator_schedules_request_key_unique_idx
  ON creator_schedules (document_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL AND request_hash IS NOT NULL;

COMMENT ON COLUMN creator_schedules.request_hash IS
  'SHA-256 of the canonical normalized schedule request (original dueAt, timezone, immediate, and publish command); NULL for legacy rows that cannot be safely replayed.';
