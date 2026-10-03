-- 343_auction_bid_retraction_down.sql
-- Reverses 343_auction_bid_retraction.sql.

DROP INDEX IF EXISTS auction_bids_live_amount_idx;

ALTER TABLE auction_bids
  DROP COLUMN IF EXISTS retracted_at,
  DROP COLUMN IF EXISTS retracted_reason;
