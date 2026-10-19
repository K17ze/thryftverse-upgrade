-- Rollback for migration 362: drop the seller offer-floor column.
ALTER TABLE listings
  DROP COLUMN IF EXISTS min_offer_pct;
