-- Rollback for 346_bundle_discount_pct.sql.
--
-- Orders that already carry a bundle discount keep subtotal_gbp as the
-- net (discounted) amount — dropping the columns loses the audit trail
-- but never misstates what the buyer paid or the seller received.

ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS orders_bundle_discount_gbp_check;
ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS orders_bundle_discount_pct_check;
ALTER TABLE orders
  DROP COLUMN IF EXISTS bundle_discount_gbp,
  DROP COLUMN IF EXISTS bundle_discount_pct;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_bundle_discount_pct_check;
ALTER TABLE users
  DROP COLUMN IF EXISTS bundle_discount_pct;
