-- 373_coown_claim_provenance_down.sql
--
-- Rollback for 373. Honest caveats:
--  * Dropping the provenance columns discards which claims were
--    independently verified and who reviewed them. That history only
--    survives in coown_asset_trust_events / coown_market_audit_events.
--  * 'claim_reviewed' rows cannot coexist with the restored enums, so they
--    are deleted before the original CHECK constraints are re-added.

ALTER TABLE coOwn_assets
  DROP COLUMN IF EXISTS appraisal_provenance,
  DROP COLUMN IF EXISTS appraisal_evidence_ref,
  DROP COLUMN IF EXISTS appraisal_reviewed_by,
  DROP COLUMN IF EXISTS appraisal_reviewed_at,
  DROP COLUMN IF EXISTS custody_insurance_provenance,
  DROP COLUMN IF EXISTS custody_insurance_reviewed_by,
  DROP COLUMN IF EXISTS custody_insurance_reviewed_at;

DELETE FROM coown_asset_trust_events WHERE event_type = 'claim_reviewed';
ALTER TABLE coown_asset_trust_events
  DROP CONSTRAINT IF EXISTS coown_asset_trust_events_event_type_check;
ALTER TABLE coown_asset_trust_events
  ADD CONSTRAINT coown_asset_trust_events_event_type_check
  CHECK (event_type IN (
    'trust_profile_created',
    'authenticity_updated',
    'custody_changed',
    'insurance_changed',
    'appraisal_refreshed',
    'vehicle_updated',
    'buyer_protection_changed'
  ));

DELETE FROM coown_market_audit_events WHERE event_type = 'claim_reviewed';
ALTER TABLE coown_market_audit_events
  DROP CONSTRAINT IF EXISTS coown_market_audit_events_event_type_check;
ALTER TABLE coown_market_audit_events
  ADD CONSTRAINT coown_market_audit_events_event_type_check
  CHECK (event_type IN (
    'price_mark', 'supply_change', 'listing_tier_transition',
    'rights_published', 'trade_settled', 'trade_failed',
    'appraisal_refreshed', 'verification_tier_changed'
  ));
