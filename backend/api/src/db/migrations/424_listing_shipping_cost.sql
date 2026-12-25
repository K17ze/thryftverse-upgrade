-- 424_listing_shipping_cost.sql
--
-- Seller-declared per-listing postage cost (GBP minor units) — the source
-- behind the eBay/Vinted tile line "£X postage" / "Free postage" /
-- "Postage from £X".
--
-- Truthfulness contract (AGENTS.md §11):
--   * NULL = undeclared. An undeclared listing states postage POSTURE only
--     (who pays) and never invents a cost — the tile renders no figure.
--   * 0 = the seller declares they cover postage (consistent with the
--     seller-level free-shipping posture); the tile states "Free postage".
--   * The figure is SELLER-STATED. The checkout shipping quote (migration
--     072 commerce_shipping_quotes) remains the authority at purchase; the
--     declared figure is labelled as the seller's stated cost wherever it
--     renders, never presented as a platform quote.
--   * Bounds are the durable floor: 0–£1,000 (100,000 pence) domestic
--     postage. The API layer enforces the same bound with a coded error.

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS shipping_cost_minor INT
  CHECK (shipping_cost_minor IS NULL OR shipping_cost_minor >= 0);

COMMENT ON COLUMN listings.shipping_cost_minor IS
  'Seller-declared postage cost in GBP minor units. NULL = undeclared (posture-only surfaces). 0 = seller covers postage. Seller-stated, not a platform quote.';