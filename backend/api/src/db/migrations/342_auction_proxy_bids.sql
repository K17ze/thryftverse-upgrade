-- 342_auction_proxy_bids.sql
-- T1: second-price proxy (max) bidding — gap G1.
--
-- max_bid_gbp, is_proxy and auction_sequence already exist on auction_bids
-- (197_auction_lifecycle_closure.sql); the IF NOT EXISTS clauses below are
-- defensive repeats. What this migration actually adds is is_auto, the
-- marker for server-generated proxy rows (the incumbent's auto-defence and
-- the winner's auto-advance), plus an index matching the hot "current top
-- bid" read inside the locked bid transaction.
ALTER TABLE auction_bids
  ADD COLUMN IF NOT EXISTS max_bid_gbp NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS is_proxy BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_auto BOOLEAN NOT NULL DEFAULT FALSE;

-- Top-bid + armed-ceiling resolution reads auction_bids ordered by amount
-- (with id as the same-transaction tiebreak) inside the FOR UPDATE bid
-- transaction — keep it an index-only hop per auction.
CREATE INDEX IF NOT EXISTS auction_bids_auction_amount_idx
  ON auction_bids (auction_id, amount_gbp DESC, id DESC);
