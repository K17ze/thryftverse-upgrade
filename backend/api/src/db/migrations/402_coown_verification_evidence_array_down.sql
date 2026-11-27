-- Rollback of 402. The single `evidence_url` column was never dropped, so a
-- rollback loses only the multi-photo form: the first entry of each array is
-- still in `evidence_url`, which is what it held before the array existed.
ALTER TABLE coown_verification_demands
  DROP COLUMN IF EXISTS evidence_urls;
