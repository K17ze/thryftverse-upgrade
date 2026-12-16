-- 406_analytics_viewer_dedupe.sql
--
-- Server-side per-viewer dedupe window for public engagement counters
-- (lib/analyticsDedupe.ts). Two endpoints feed creator-facing demand
-- signals with NO working dedupe:
--
--   POST /listings/:listingId/view — built a unique-per-call idempotency
--     key (`view_${id}_${Date.now()}_${random}`), so the interactions
--     unique index never conflicted: every PDP re-open counted.
--   POST /posters/:posterId/tags/:tagId/click — bare click_count + 1 with
--     no dedupe of any kind: an anonymous script can inflate a creator's
--     tag demand signal within the global IP rate limit.
--
-- One row per (viewer, subject). viewer_key is the user id for
-- authenticated viewers or a SHA-256-hashed IP bucket for anonymous ones
-- (an IP is personal data; it is never stored raw here, unlike the Redis
-- rate-limit keyspace). last_counted_at anchors a 24h fixed window that
-- repeats do NOT extend: one counted view per listing per viewer per day,
-- re-admitted when the window expires.
--
-- The table grows one row per distinct (viewer, subject) pair and is only
-- ever read/written by the atomic claim in lib/analyticsDedupe.ts; rows
-- for expired subjects are harmless and can be pruned by an ops sweep if
-- the table ever warrants one. No FK on subject_id: interactions rows
-- cascade on listing delete, and a stale dedupe anchor must never block a
-- recreated subject.
CREATE TABLE IF NOT EXISTS analytics_viewer_dedupe (
  viewer_key TEXT NOT NULL,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('listing_view', 'poster_tag_click')),
  subject_id TEXT NOT NULL,
  first_counted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_counted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (viewer_key, subject_type, subject_id)
);

-- Subject-side reads (e.g. "how many distinct viewers claimed a click on
-- this tag") scan by subject before the anchor.
CREATE INDEX IF NOT EXISTS analytics_viewer_dedupe_subject_idx
  ON analytics_viewer_dedupe (subject_type, subject_id, last_counted_at);

COMMENT ON TABLE analytics_viewer_dedupe IS
  'Per-viewer time-window dedupe anchors for engagement counters; one counted event per (viewer, subject) per 24h fixed window.';