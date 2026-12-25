-- 427_feed_mutes.sql
--
-- Feed tuning — the buyer's category/brand mutes (eBay Android 6.279.0.1
-- OBSERVED via REA: com.ebay.mobile.feedpreferences.FeedPreferencesActivity;
-- the same "tune your feed" lever Pinterest builds interests on). ThryftVerse
-- already has the per-LISTING negative loop (not_interested suppression,
-- reversible, bound in search and recommendation retrieval); what was missing
-- is the coarser lever: "stop showing me this category/brand at all".
--
-- Design notes:
--   * Two kinds only — category and brand. Sizes and conditions stay filters,
--     not mutes: a mute is a taste statement, and inventing more kinds would
--     invent semantics the feed does not honour.
--   * Case-insensitive per (owner, kind) uniqueness — "Nike" and "nike" are
--     one mute.
--   * Enforcement is in /feed/home's listings query (the same in-SQL
--     exclusion shape as the bidirectional block clause — never post-LIMIT,
--     which would shrink pages). Guests have no mutes and pay nothing.
--   * Owner-only; the mute list is never public.

CREATE TABLE IF NOT EXISTS feed_mutes (
  id TEXT PRIMARY KEY DEFAULT ('fm_' || gen_random_uuid()::text),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('category', 'brand')),
  value TEXT NOT NULL
    CHECK (char_length(btrim(value)) BETWEEN 1 AND 60),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Case-insensitive dedupe identity: one mute per (owner, kind, value).
CREATE UNIQUE INDEX IF NOT EXISTS feed_mutes_owner_kind_value_key
  ON feed_mutes (user_id, kind, lower(btrim(value)));

-- Owner reads: the full mute list for the feed exclusion.
CREATE INDEX IF NOT EXISTS feed_mutes_owner_idx
  ON feed_mutes (user_id);