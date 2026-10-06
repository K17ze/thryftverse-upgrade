-- Rollback for 351_promotion_charges_listing_day.sql
--
-- Order matters: drop the dedup index before the column it covers. Note the
-- API deploy running the listing-day claim insert (chargePromotionForToday
-- writes listing_id) must roll back with this migration — the insert fails
-- once the column is gone.

DROP INDEX IF EXISTS promotion_charges_listing_day_idx;

ALTER TABLE promotion_charges
  DROP COLUMN IF EXISTS listing_id;
