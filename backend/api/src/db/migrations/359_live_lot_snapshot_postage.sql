-- 359_live_lot_snapshot_postage.sql
--
-- Lot-level postage estimate — wave-38 contract closure for the lot dock's
-- postage line (wave-37-E contract gap 2).
--
-- The immutable schedule-time snapshot is the right place for the estimate:
-- it freezes the listing's postage posture at the moment the host pinned
-- the lot, so the dock renders the same line the whole round even if the
-- seller edits the listing mid-show.
--
--   shipping_payer        — listings.shipping_payer captured verbatim
--                           ('buyer' | 'seller' | NULL on legacy rows).
--   shipping_method       — listings.shipping_method captured verbatim
--                           (e.g. 'standard' | 'tracked').
--   postage_free_shipping — the seller's users.postage_free_shipping master
--                           switch at schedule time. Seller-level, not
--                           listing-level, so it is captured (not joined
--                           live) to keep the snapshot immutable.
--
-- Projection rule (mapSnapshotRow / mapCurrentLotRow): postageGbp is 0 only
-- when the snapshot says the seller covers postage — shipping_payer =
-- 'seller' or postage_free_shipping = true. A buyer-pays figure is
-- address-quoted at checkout (commerce_shipping_quotes), so the lot emits
-- NULL rather than a fabricated estimate.

ALTER TABLE live_lot_snapshots
  ADD COLUMN IF NOT EXISTS shipping_payer TEXT,
  ADD COLUMN IF NOT EXISTS shipping_method TEXT,
  ADD COLUMN IF NOT EXISTS postage_free_shipping BOOLEAN;

COMMENT ON COLUMN live_lot_snapshots.shipping_payer IS
  'listings.shipping_payer frozen at lot-schedule time (buyer|seller). seller ⇒ postageGbp projects 0.';
COMMENT ON COLUMN live_lot_snapshots.shipping_method IS
  'listings.shipping_method frozen at lot-schedule time.';
COMMENT ON COLUMN live_lot_snapshots.postage_free_shipping IS
  'Seller postage_free_shipping switch frozen at lot-schedule time. true ⇒ postageGbp projects 0.';
