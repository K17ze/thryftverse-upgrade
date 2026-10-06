-- 356_listing_events.sql
--
-- Listing engagement ledger — the table /feed/trending reads its
-- velocity signal from. The endpoint shipped referencing
-- `listing_events` without the migration, so the read 500s (42P01)
-- whenever trending is hit. This creates the missing ledger.
--
-- Events are coarse engagement facts about a listing — a view, a save,
-- a share, an offer, an auction bid. Writers should insert one row per
-- occurrence; readers aggregate by (listing_id, created_at window).
-- actor_user_id is nullable: anonymous browsing still counts.
CREATE TABLE IF NOT EXISTS listing_events (
  id              TEXT PRIMARY KEY,                -- 'le_<uuid>'
  listing_id      TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  event_type      TEXT NOT NULL
    CHECK (event_type IN (
      'view',            -- PDP impression
      'save',            -- added to saved/watchlist
      'share',           -- share sheet completed
      'offer',           -- offer submitted
      'bid',             -- auction bid placed
      'question',        -- buyer messaged about the listing
      'purchase'         -- checkout completed
    )),
  actor_user_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The trending read path: count events per listing in a recency window.
CREATE INDEX IF NOT EXISTS idx_listing_events_recent
  ON listing_events (created_at);

CREATE INDEX IF NOT EXISTS idx_listing_events_listing_recent
  ON listing_events (listing_id, created_at);

COMMENT ON TABLE listing_events IS
  'Engagement ledger per listing — the velocity source for /feed/trending. One row per observed interaction; readers aggregate by listing_id over a recency window.';

COMMENT ON COLUMN listing_events.event_type IS
  'Coarse interaction class. Weighting (if any) is the reader''s concern — the ledger records raw occurrences.';
