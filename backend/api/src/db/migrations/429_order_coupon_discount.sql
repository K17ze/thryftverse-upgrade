-- 429_order_coupon_discount.sql
--
-- The buyer-applied seller coupon on the order (migration 428's checkout
-- half — eBay IncentiveCoupons/CreateCoupon grammar, OBSERVED via REA).
-- The discount rides the order as its own durable money line beside the
-- seller-funded bundle discount (migration 346), never folded into
-- subtotal_gbp: receipts, refunds and the ledger must be able to say what
-- the item cost, what the seller's bundle gave, and what the coupon gave.
--
-- Design notes:
--   * `coupon_code` snapshots the code AT CREATION — the receipt and any
--     re-bind stay honest after the seller deletes or renames the coupon
--     row (the FK is SET NULL; the snapshot is the record).
--   * `coupon_discount_gbp` is locked at creation: the coupon was validated
--     and its use counted inside the same transaction that wrote the order
--     (guarded increment — a concurrent exhaustion can never overshoot
--     max_uses). The payment intent charges orders.total_gbp, which the
--     creation write reduces by the discount, so the buyer pays the stated
--     amount with no split-tender machinery.
--   * Zero-default keeps every pre-coupon order and every coupon-less
--     checkout byte-identical to today's writes.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS coupon_discount_gbp NUMERIC(10, 2) NOT NULL DEFAULT 0;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS coupon_id TEXT REFERENCES seller_coupons(id) ON DELETE SET NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS coupon_code TEXT;