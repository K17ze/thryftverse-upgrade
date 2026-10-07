-- Rollback for migration 359: drop the postage-estimate columns from
-- live_lot_snapshots.
ALTER TABLE live_lot_snapshots
  DROP COLUMN IF EXISTS shipping_payer,
  DROP COLUMN IF EXISTS shipping_method,
  DROP COLUMN IF EXISTS postage_free_shipping;
