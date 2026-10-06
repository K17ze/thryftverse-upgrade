-- 349_order_sale_receipts.sql
-- W28-A: order-attached sale receipts (live-sale "video receipt" parity).
--
-- Every order that originated from a live-shopping lot gets one durable
-- receipt row linking order -> lot -> session, the sale-moment segment
-- bounds inside the session recording, and a bounded retention deadline
-- (receipt_expires_at, sold_at + 60 days by default — the API enforces the
-- window at read time and never serves a clip after it).
--
-- Recording seam today: the only real artifact is the whole-show
-- live_shopping_sessions.recording_url, persisted by the LiveKit
-- 'egress_ended' webhook (routes/streaming.ts). No per-lot clip egress
-- exists yet, so clip_url stays NULL until a real per-lot clip object is
-- produced — clip_start_seconds/clip_end_seconds carry the honest segment
-- bounds within the session recording so clients can seek. clip_status is
-- a snapshot of the clip verdict at issuance; the read path re-derives the
-- authoritative state from the session row on every request.
--
-- The timeline itself is NOT stored here — it is derived live from
-- live_lot_events + live_shopping_bids (both real, append-only ledgers) so
-- the receipt never duplicates or drifts from the authoritative log.
--
-- All DDL is idempotent (IF NOT EXISTS / ON CONFLICT-safe).

CREATE TABLE IF NOT EXISTS order_sale_receipts (
  id TEXT PRIMARY KEY,
  -- One receipt per order — a live lot produces at most one order.
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  lot_id TEXT NOT NULL REFERENCES live_lots(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES live_shopping_sessions(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,

  -- Sale facts frozen at issuance (the order row can still move).
  sold_at TIMESTAMPTZ NOT NULL,
  sale_price_minor BIGINT NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'GBP',

  -- Clip artifact. Reserved for a future per-lot egress object — the API
  -- only ever serves a URL derived live from the session recording, gated
  -- to buyer + seller, and never after receipt_expires_at.
  clip_url TEXT,
  clip_start_seconds INTEGER,
  clip_end_seconds INTEGER,
  clip_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (clip_status IN ('pending', 'available', 'no_recording', 'recording_disabled', 'expired')),

  -- Retention window — after this the clip is withheld entirely.
  receipt_expires_at TIMESTAMPTZ NOT NULL,

  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS order_sale_receipts_lot_idx
  ON order_sale_receipts (lot_id);
CREATE INDEX IF NOT EXISTS order_sale_receipts_session_idx
  ON order_sale_receipts (session_id);
CREATE INDEX IF NOT EXISTS order_sale_receipts_expiry_idx
  ON order_sale_receipts (receipt_expires_at);

COMMENT ON TABLE order_sale_receipts IS
  'Durable per-order live-sale receipt: order -> lot -> session recording segment with a bounded retention window. Party-gated (buyer + seller) — never a public clip URL.';
COMMENT ON COLUMN order_sale_receipts.clip_url IS
  'Reserved for a future per-lot clip object. NULL today — the read path serves the session recording URL with segment bounds instead.';
COMMENT ON COLUMN order_sale_receipts.clip_start_seconds IS
  'Offset of the lot open moment inside the session recording (seconds from session start).';
COMMENT ON COLUMN order_sale_receipts.clip_end_seconds IS
  'Offset of the lot close moment inside the session recording (seconds from session start).';
COMMENT ON COLUMN order_sale_receipts.receipt_expires_at IS
  'Bounded retention deadline (sold_at + retention window). The API withholds the clip URL after this timestamp.';
