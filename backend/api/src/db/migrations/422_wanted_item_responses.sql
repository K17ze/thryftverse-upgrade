-- 422_wanted_item_responses.sql
--
-- Completes "In Search Of" (migration 421) into a two-sided loop: a seller who
-- sees demand matching their own stock can ANSWER a request with a listing, and
-- the buyer is notified (wanted_item_response, deep-linked to the seller's
-- listing). This is the record of that answer.
--
-- Design notes:
--   * UNIQUE (wanted_item_id, seller_id) — one answer per seller per request.
--     The reply route upserts (ON CONFLICT DO UPDATE), so a seller who answers
--     with a different listing later REPLACES their answer rather than stacking
--     duplicates; the buyer is notified once per (request, seller) — the route's
--     idempotency key pins the pair, so a replaced answer does not re-notify.
--   * listing_id is the seller's active listing they are offering against the
--     request. The write path validates ownership + active status; this table
--     stays a thin, truthful record (no denormalised price/title — the PDP is
--     the source of truth for the offered listing).
--   * ON DELETE CASCADE from wanted_items: withdrawing a request removes its
--     answers (a withdrawn request is no longer answerable). CASCADE from
--     listings: a deleted listing takes its answer with it rather than leaving
--     a dead deep link.
--   * No "seen" flag yet — the buyer-facing delivery for this wave is the
--     notification (which deep-links to the listing); a full response inbox is
--     the follow-up surface.

CREATE TABLE IF NOT EXISTS wanted_item_responses (
  id TEXT PRIMARY KEY,
  wanted_item_id TEXT NOT NULL REFERENCES wanted_items(id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (wanted_item_id, seller_id)
);

-- The buyer-side / request detail read: all answers to one request, newest
-- first. (The notification carries the deep link for this wave; this index
-- serves the follow-up response inbox without a scan.)
CREATE INDEX IF NOT EXISTS wanted_item_responses_wanted_idx
  ON wanted_item_responses (wanted_item_id, created_at DESC);

-- The seller-side read: the answers this seller has given, newest first.
CREATE INDEX IF NOT EXISTS wanted_item_responses_seller_idx
  ON wanted_item_responses (seller_id, created_at DESC);