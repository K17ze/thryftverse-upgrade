-- 429 down: drop the order coupon-discount money lines.
ALTER TABLE orders
  DROP COLUMN IF EXISTS coupon_code;

ALTER TABLE orders
  DROP COLUMN IF EXISTS coupon_id;

ALTER TABLE orders
  DROP COLUMN IF EXISTS coupon_discount_gbp;