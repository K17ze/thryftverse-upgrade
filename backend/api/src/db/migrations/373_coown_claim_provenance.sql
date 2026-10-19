-- 373_coown_claim_provenance.sql
-- R8 / T5: provenance contracts for issuer-filed trust claims.
--
-- Before this migration, dossier claims had no provenance class: the issuer
-- refresh-appraisal path stamped appraisal_valued_at = NOW() (manufacturing
-- freshness for a historical third-party valuation), and an issuer-declared
-- insurance line projected with the same weight as a platform-verified one.
--
-- Each verifiable claim now carries:
--   *_provenance    'issuer_reported' | 'independently_verified'
--   *_reviewed_by   platform reviewer identity (users.id)
--   *_reviewed_at   when the review happened
-- Appraisal additionally carries appraisal_evidence_ref — the document
-- identity the figure was filed against, required by the refresh path.
--
-- Backfill is deliberately conservative: every appraisal/insurance figure
-- written before this column existed arrived through the issuer-only write
-- paths, so it is issuer_reported. Nothing is upgraded to verified.
--
-- 'claim_reviewed' is added to both audit event enums so the review path
-- can record a verdict without laundering it through 'appraisal_refreshed'
-- or 'insurance_changed'.

ALTER TABLE coOwn_assets
  ADD COLUMN IF NOT EXISTS appraisal_provenance TEXT
    CHECK (appraisal_provenance IS NULL OR appraisal_provenance IN ('issuer_reported', 'independently_verified')),
  ADD COLUMN IF NOT EXISTS appraisal_evidence_ref TEXT,
  ADD COLUMN IF NOT EXISTS appraisal_reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS appraisal_reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS custody_insurance_provenance TEXT
    CHECK (custody_insurance_provenance IS NULL OR custody_insurance_provenance IN ('issuer_reported', 'independently_verified')),
  ADD COLUMN IF NOT EXISTS custody_insurance_reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS custody_insurance_reviewed_at TIMESTAMPTZ;

-- Historical claims were issuer-filed by construction.
UPDATE coOwn_assets
  SET appraisal_provenance = 'issuer_reported'
  WHERE appraisal_value_gbp IS NOT NULL
    AND appraisal_provenance IS NULL;

UPDATE coOwn_assets
  SET custody_insurance_provenance = 'issuer_reported'
  WHERE custody_insured
    AND custody_insurance_provenance IS NULL;

-- Extend the trust-event enum for the review verdict event.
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
    'buyer_protection_changed',
    'claim_reviewed'
  ));

-- Same for the public market audit trail — a verification verdict is
-- public-interest disclosure and needs its own event type.
ALTER TABLE coown_market_audit_events
  DROP CONSTRAINT IF EXISTS coown_market_audit_events_event_type_check;
ALTER TABLE coown_market_audit_events
  ADD CONSTRAINT coown_market_audit_events_event_type_check
  CHECK (event_type IN (
    'price_mark', 'supply_change', 'listing_tier_transition',
    'rights_published', 'trade_settled', 'trade_failed',
    'appraisal_refreshed', 'verification_tier_changed',
    'claim_reviewed'
  ));
