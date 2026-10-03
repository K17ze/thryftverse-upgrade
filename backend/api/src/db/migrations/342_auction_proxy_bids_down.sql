-- 342_auction_proxy_bids_down.sql
-- Reverses 342_auction_proxy_bids.sql.
-- max_bid_gbp / is_proxy are owned by 197_auction_lifecycle_closure.sql and
-- are deliberately NOT dropped here.

DROP INDEX IF EXISTS auction_bids_auction_amount_idx;

ALTER TABLE auction_bids
  DROP COLUMN IF EXISTS is_auto;
