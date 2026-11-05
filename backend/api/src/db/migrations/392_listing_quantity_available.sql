-- 392_listing_quantity_available.sql
--
-- Multi-quantity listings (eBay parity). The marketplace model could not
-- express stock at all: POST /listings had no field for "how many do you
-- have", listings had no column to store it, and GET /listings/:id could
-- not tell a buyer whether anything was left. Catalog import already
-- normalises a quantity for every extracted product
-- (mapping/catalog/canonicalListingSchema.ts) and previously dropped it.
--
-- Additive and backward compatible: DEFAULT 1 is the truthful backfill,
-- because every listing created so far is a single-unit listing — the
-- marketplace never had a way to declare more and no purchase path has
-- ever decremented anything. The CHECK bounds the counter at zero so the
-- follow-up decrement can never drive it negative.
--
-- Storage + read/write contract only. No purchase, checkout or order path
-- reads or decrements quantity_available yet — the decrement is a
-- deliberate follow-up. Until then this column is seller-authored truth.

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS quantity_available INTEGER NOT NULL DEFAULT 1;

ALTER TABLE listings
  ADD CONSTRAINT listings_quantity_available_nonnegative
  CHECK (quantity_available >= 0);

COMMENT ON COLUMN listings.quantity_available IS
  'Units still purchasable. Seller-authored on create; the purchase decrement path is a follow-up, not part of migration 392.';
