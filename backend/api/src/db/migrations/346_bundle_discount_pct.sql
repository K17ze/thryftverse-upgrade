-- 346: Seller-authored bundle discount — the inert postage_bundle_discount
-- boolean (migration 049) gains a real percent, and orders persist the
-- discount the server actually priced.
--
-- W26-B: until this migration the "Bundle discount on postage" seller
-- toggle persisted but nothing consumed it — every checkout charged the
-- listing price in full while fixture surfaces advertised "10% off 3+
-- items". The bundle now prices server-side in lib/orderPricing.ts
-- (computeCheckoutOrderPricing + resolveBundleDiscountContext), invoked
-- identically by POST /orders and PATCH /orders/:orderId/checkout.
--
-- users.bundle_discount_pct — the seller's configured percent off the
--   item subtotal when one checkout buys BUNDLE_DISCOUNT_MIN_ITEMS (2)+
--   listings from them. postage_bundle_discount remains the master
--   switch: a stored pct only prices when the flag is on. Capped at 50
--   so a misconfigured account can never give items away below half
--   price.
--
-- orders.bundle_discount_gbp / orders.bundle_discount_pct — the applied
--   amount and the percent snapshot at write time. subtotal_gbp carries
--   the NET merchandise amount (list price − discount): escrow release,
--   refunds and seller earnings all read subtotal_gbp, so the discount is
--   seller-funded by construction and every downstream money path stays
--   correct without a second edit. The gross list price is recoverable
--   as subtotal_gbp + bundle_discount_gbp and is also frozen into
--   quote_snapshot.listSubtotalGbp.
--
-- Idempotent throughout.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS bundle_discount_pct SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_bundle_discount_pct_check;

ALTER TABLE users
  ADD CONSTRAINT users_bundle_discount_pct_check
    CHECK (bundle_discount_pct >= 0 AND bundle_discount_pct <= 50);

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS bundle_discount_gbp NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bundle_discount_pct SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS orders_bundle_discount_gbp_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_bundle_discount_gbp_check
    CHECK (bundle_discount_gbp >= 0);

ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS orders_bundle_discount_pct_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_bundle_discount_pct_check
    CHECK (bundle_discount_pct >= 0 AND bundle_discount_pct <= 50);
