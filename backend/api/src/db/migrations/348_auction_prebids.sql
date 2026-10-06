-- 348_auction_prebids.sql
-- W27-A: scheduled-auction pre-bids (absentee bids).
--
-- Pre-bids are commitments placed while a lot is still scheduled
-- (starts_at in the future). They live in their own table so the
-- committed amounts stay private until go-live — sellers and
-- spectators only ever see a COUNT. When the auction opens, pending
-- pre-bids fold into auction_bids in (created_at, id) order through the
-- same proxy resolver the live bid route runs, so the existing ledger,
-- tie-break (earlier wins equal ceilings), retraction and settlement
-- machinery stays authoritative.

CREATE TABLE IF NOT EXISTS auction_prebids (
  id BIGSERIAL PRIMARY KEY,
  auction_id TEXT NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
  bidder_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The bid the row places when it folds — validated at write time
  -- against the opening floor (starting_bid + min_increment).
  amount_gbp NUMERIC(12, 2) NOT NULL CHECK (amount_gbp > 0),
  -- Optional armed ceiling — folds as max_bid_gbp on the ledger row.
  max_bid_gbp NUMERIC(12, 2),
  idempotency_key TEXT,
  -- cancelled_at: the bidder withdrew before go-live. folded_at +
  -- folded_bid_id: the row entered the live ledger — after that the
  -- folded bid is governed by the normal retraction rules.
  cancelled_at TIMESTAMPTZ,
  folded_at TIMESTAMPTZ,
  folded_bid_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT auction_prebids_max_covers_amount
    CHECK (max_bid_gbp IS NULL OR max_bid_gbp >= amount_gbp)
);

-- One live commitment per bidder per lot. A cancelled or folded row is
-- terminal — a fresh pre-bid opens a new row.
CREATE UNIQUE INDEX IF NOT EXISTS auction_prebids_live_per_bidder
  ON auction_prebids (auction_id, bidder_id)
  WHERE cancelled_at IS NULL AND folded_at IS NULL;

-- The public count and the fold scan share the pending predicate — the
-- count is truthful, amounts are never projected.
CREATE INDEX IF NOT EXISTS auction_prebids_pending_idx
  ON auction_prebids (auction_id, created_at, id)
  WHERE cancelled_at IS NULL AND folded_at IS NULL;

CREATE INDEX IF NOT EXISTS auction_prebids_bidder_idx
  ON auction_prebids (bidder_id, created_at DESC);

-- Widen the shared auction idempotency operation set — pre-bid
-- placement replays through the same claim/response machinery.
ALTER TABLE auction_transaction_idempotency
  DROP CONSTRAINT IF EXISTS auction_transaction_idempotency_operation_type_check;
ALTER TABLE auction_transaction_idempotency
  ADD CONSTRAINT auction_transaction_idempotency_operation_type_check
  CHECK (operation_type IN ('bid', 'buy_now', 'pre_bid'));

-- AML pre-trade evaluation runs on pre-bid commitments too — widen the
-- alert event vocabulary so a blocked pre-bid records 'pre_bid', not a
-- misleading 'bid'.
ALTER TABLE aml_alerts
  DROP CONSTRAINT IF EXISTS aml_alerts_event_type_check;
ALTER TABLE aml_alerts
  ADD CONSTRAINT aml_alerts_event_type_check CHECK (
    event_type IN ('trade', 'bid', 'buy_now', 'pre_bid', 'deposit', 'withdrawal', 'transfer', 'manual')
  );
