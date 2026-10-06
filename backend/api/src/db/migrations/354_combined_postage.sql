-- 354: Postage model v2 (W30-A) — the seller's combined-postage opt-in and
-- the per-order postage classification the brief calls the "surcharge
-- breakdown row so receipts stay honest".
--
-- users.combined_postage — seller-level opt-in (default FALSE, opt-out is
--   the historical behaviour). When a checkout's items share ONE seller
--   and the flag is on, the group's postage is the MAX single-item quote
--   rather than the per-item sum — eBay-parity combined postage, priced
--   server-side in lib/orderPricing.ts (resolvePostageGroupContext +
--   decidePostageCharge) so POST /orders, PATCH /orders/:orderId/checkout
--   and the payment-time re-validation can never diverge. Orders are
--   single-listing rows in this schema, so the group charge lands on the
--   order whose listing carries the max quote ('combined_payer'); the
--   sibling lines carry 0 ('combined_member'). Postage already settled on
--   a paid sibling counts toward the group — a late joiner charges the
--   residual (groupMax − settled postage), never more, so Σ charged across
--   the group stays equal to the max single-item quote.
--
-- orders.postage_model — the pricing classification persisted beside the
--   charge it produced:
--     'per_item'        → postage_fee_gbp = the bound shipping quote
--     'seller_covered'  → listings.shipping_payer = 'seller'; the buyer's
--                         postage is £0 and the seller absorbs the label
--     'combined_payer'  → this order's listing carries the group's max
--                         quote; it bills the group residual
--     'combined_member' → a sibling order carries the group postage —
--                         this line bills £0
--   The full grouping detail (member listing ids, group postage, payer
--   listing id, frozen shipping_payer) is recorded inside
--   orders.quote_snapshot.postage — the audit row receipts serialize —
--   so postage_model stays a compact classification, not a blob.
--
-- Idempotent throughout.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS combined_postage BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS postage_model TEXT NOT NULL DEFAULT 'per_item';

ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS orders_postage_model_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_postage_model_check
    CHECK (postage_model IN (
      'per_item',
      'seller_covered',
      'combined_payer',
      'combined_member'
    ));
