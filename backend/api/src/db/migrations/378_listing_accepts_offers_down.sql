-- Rollback for migration 378: drop the per-listing offer opt-out column.
ALTER TABLE listings
  DROP COLUMN IF EXISTS accepts_offers;
