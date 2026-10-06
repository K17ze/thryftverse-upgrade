-- Rollback for 350_shop_boosts.sql
--
-- Order matters: open-ended promotions must regain an ends_at before the
-- NOT NULL is restored, and the boost-provenance column drops before the
-- shop_boosts table it references.

ALTER TABLE listing_promotions
  DROP CONSTRAINT IF EXISTS listing_promotions_ends_at_or_boost_check;

-- Any open-ended enrolment gets a concrete end so no row is left without
-- a window once the boost machinery is gone.
UPDATE listing_promotions
  SET ends_at = NOW()
  WHERE ends_at IS NULL;

ALTER TABLE listing_promotions
  ALTER COLUMN ends_at SET NOT NULL;

DROP INDEX IF EXISTS listing_promotions_boost_idx;

ALTER TABLE listing_promotions
  DROP COLUMN IF EXISTS shop_boost_id;

DROP INDEX IF EXISTS shop_boosts_active_seller_idx;
DROP INDEX IF EXISTS shop_boosts_seller_idx;
DROP TABLE IF EXISTS shop_boosts;
