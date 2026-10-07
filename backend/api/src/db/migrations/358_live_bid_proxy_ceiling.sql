-- 358_live_bid_proxy_ceiling.sql
--
-- Second-price proxy (max) bidding on live lots — wave-38 contract closure
-- for the lot dock's max-bid affordance (wave-37-E contract gap 1).
--
-- Mirrors the auction machinery from migration 342 verbatim, adapted to the
-- live_shopping_bids ledger:
--
--   max_bid_gbp  — the armed ceiling a bidder authorises on POST
--                  /streaming/sessions/:id/bids { ceiling }. NULL on a plain
--                  (non-proxy) bid. The incumbent's live ceiling is
--                  COALESCE(max_bid_gbp, amount) of their top accepted
--                  ledger row — only the leader's max is armed; every
--                  displaced bidder's ceiling dies the moment they are
--                  outbid (eBay-faithful, same as auction_bids).
--   is_proxy     — the row carries an explicit/derived ceiling.
--   is_auto      — a server-generated resolution row written inside the
--                  locked bid transaction: the incumbent's auto-defence or
--                  the winning challenger's auto-advance to the second
--                  price. Never a human-submitted bid — client_bid_id is
--                  NULL on these rows so they can never be replayed as a
--                  client intent.
--
-- Resolution itself reuses lib/auctionProxyBidding.resolveProxyBidPlan —
-- same second-price semantics, amounts in GBP major units (the ledger's
-- `amount` column is NUMERIC(14,2), matching auction_bids.amount_gbp).

ALTER TABLE live_shopping_bids
  ADD COLUMN IF NOT EXISTS max_bid_gbp NUMERIC(14, 2),
  ADD COLUMN IF NOT EXISTS is_proxy BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_auto BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN live_shopping_bids.max_bid_gbp IS
  'Armed proxy ceiling in GBP major units — the max the bidder authorised via the ceiling field on POST /streaming/sessions/:id/bids. NULL = plain bid.';
COMMENT ON COLUMN live_shopping_bids.is_proxy IS
  'True when the row carries an armed proxy ceiling.';
COMMENT ON COLUMN live_shopping_bids.is_auto IS
  'True when the row was written by the proxy resolver (auto-defence/auto-advance), not submitted by a client.';

-- The armed-ceiling read inside the locked bid transaction is the top
-- accepted row per lot ordered by amount — keep it an index-only hop.
CREATE INDEX IF NOT EXISTS live_shopping_bids_lot_amount_idx
  ON live_shopping_bids (lot_id, amount DESC)
  WHERE status = 'accepted';
