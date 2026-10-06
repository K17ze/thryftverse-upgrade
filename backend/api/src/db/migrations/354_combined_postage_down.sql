-- Rollback for 354_combined_postage.sql.
--
-- Orders that already carry a combined/seller-covered postage_model keep
-- postage_fee_gbp as the amount that actually charged — dropping the
-- classification loses the audit label but never misstates the money.

ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS orders_postage_model_check;
ALTER TABLE orders
  DROP COLUMN IF EXISTS postage_model;

ALTER TABLE users
  DROP COLUMN IF EXISTS combined_postage;
