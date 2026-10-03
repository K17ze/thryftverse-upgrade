-- 343_auction_bid_retraction.sql
-- eBay-parity bid retraction: a bidder may retract their own bid (windowed —
-- inside the last 12h only bids ≤60min old are retractable), and a seller may
-- cancel a bid on their auction. Retraction marks the bidder's whole
-- participation (their ceiling row plus any auto defence/advance rows) with
-- retracted_at/retracted_reason, and the auctions row is re-resolved
-- second-price over the remaining live ledger.
--
-- Rows are never deleted: the bid ledger stays complete for the bid-history
-- read, GDPR export and audit. Every "live bid" read filters
-- retracted_at IS NULL.

ALTER TABLE auction_bids
  ADD COLUMN IF NOT EXISTS retracted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS retracted_reason TEXT;

-- The hot read inside the locked bid/retract transactions is "top live bid
-- for this auction" (ORDER BY amount_gbp DESC, id DESC). A partial index over
-- non-retracted rows keeps it an index-only hop per auction without carrying
-- dead retracted rows.
CREATE INDEX IF NOT EXISTS auction_bids_live_amount_idx
  ON auction_bids (auction_id, amount_gbp DESC, id DESC)
  WHERE retracted_at IS NULL;
