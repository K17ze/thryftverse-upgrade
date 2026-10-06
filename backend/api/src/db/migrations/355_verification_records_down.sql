-- Rollback for 355_verification_records.sql.
--
-- Order matters: orders.verification_record_id references
-- verification_records, so the columns drop before the table. The
-- seller_trust_evidence CHECK returns to the 205 code set — any persisted
-- 'verification_failed' row would violate it; revoke-to-audit rows are
-- deleted here because a rolled-back schema cannot represent them.

ALTER TABLE seller_trust_evidence
  DROP CONSTRAINT IF EXISTS seller_trust_evidence_code_check;
DELETE FROM seller_trust_evidence WHERE code = 'verification_failed';
ALTER TABLE seller_trust_evidence
  ADD CONSTRAINT seller_trust_evidence_code_check
    CHECK (code IN (
      'identity_checked', 'trader_verified', 'top_rated',
      'fast_dispatch', 'responsive_seller'
    ));

ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS orders_verification_path_check,
  DROP COLUMN IF EXISTS verification_record_id,
  DROP COLUMN IF EXISTS verification_path;

DROP TABLE IF EXISTS verification_record_events;
DROP TABLE IF EXISTS verification_record_checks;
DROP TABLE IF EXISTS verification_records;
