-- 421_wanted_items.sql
--
-- "In Search Of" — Vinted's signature demand-capture feature, previously
-- absent from ThryftVerse. A buyer posts what they are hunting for ("size 10
-- doc marten", "90s Carhartt Detroit jacket"); the demand becomes a public
-- browse surface and a seller-side matching signal. This is the canonical
-- server record the web /wanted-items page and the mobile WantedItemsScreen
-- read.
--
-- Design notes:
--   * `query` is the buyer's free-text hunt — always present. `category`,
--     `size`, `brand`, `max_price_gbp` are optional structured hints; when the
--     buyer gives them, the seller-side match (GET /wanted-items/matches-for-
--     me) is exact and explainable. The free-text query is stored for the
--     follow-up search-index-based match; this wave matches on the structured
--     hints only, never on a fuzzy guess presented as a fact.
--   * `status` is a small honest vocabulary: 'open' (still hunting — the only
--     status the public browse serves), 'fulfilled' (the buyer found it; a
--     follow-up response flow sets this), 'withdrawn' (the buyer removed the
--     request — a soft delete so the demand history stays truthful and a stale
--     response can never silently reappear).
--   * Anonymous by design on the public browse: this is a demand board, not a
--     social feed. Buyer identity is never projected to other users — the same
--     privacy fail-closed discipline listing_interest applies (aggregate/
--     content only, never participant identities).
--   * No responses table yet: the seller "answer with a listing" flow and the
--     buyer notification are a deliberate follow-up wave. This migration lands
--     the capture + browse + structured-match signal the clients read today.

CREATE TABLE IF NOT EXISTS wanted_items (
  id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  query TEXT NOT NULL,
  category TEXT,
  size TEXT,
  brand TEXT,
  max_price_gbp NUMERIC(10, 2),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'fulfilled', 'withdrawn')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Public browse: open requests, newest first. The partial index keeps the scan
-- bounded to the open set — fulfilled/withdrawn rows never enter the browse and
-- never bloat it.
CREATE INDEX IF NOT EXISTS wanted_items_open_created_idx
  ON wanted_items (created_at DESC)
  WHERE status = 'open';

-- Per-user listing (GET /wanted-items/mine) — all statuses, newest first.
CREATE INDEX IF NOT EXISTS wanted_items_buyer_idx
  ON wanted_items (buyer_id, created_at DESC);