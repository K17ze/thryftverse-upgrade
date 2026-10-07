-- Rollback for migration 358: drop the proxy-ceiling columns and the
-- armed-ceiling index from live_shopping_bids.
DROP INDEX IF EXISTS live_shopping_bids_lot_amount_idx;
ALTER TABLE live_shopping_bids
  DROP COLUMN IF EXISTS max_bid_gbp,
  DROP COLUMN IF EXISTS is_proxy,
  DROP COLUMN IF EXISTS is_auto;
