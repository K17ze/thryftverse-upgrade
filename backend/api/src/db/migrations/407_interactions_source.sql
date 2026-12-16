-- 407_interactions_source.sql
--
-- Traffic-source capture on listing views (seller analytics item 1).
--
-- POST /listings/:listingId/view recorded every view without where the
-- buyer came from, so seller analytics could not break traffic down by
-- source (search / browse / recommendations / …) and the funnel's CTR
-- divided ALL views by recommendation impressions — two populations that
-- do not nest (a ratio that can exceed 100%, §11 untruthful UI).
--
-- `source` is CLIENT-DECLARED: the view endpoint validates it against the
-- allow-list below and stores NULL for anything unrecognised — an analytics
-- column must never reject a write or fail the viewing flow. NULL is the
-- honest "origin unknown" state; historical rows keep NULL and are never
-- backfilled or guessed (readers label pre-migration periods instead).
--
-- The CHECK constraint is a database-level backstop: the route sanitises
-- before insert, so no unknown value can ever reach the column, and the
-- constraint guarantees no other writer can land one either. NULL passes
-- (CHECK evaluates to NULL → not FALSE).
--
-- No index: the only reader is the period-bounded per-source aggregate in
-- GET /sellers/:sellerId/analytics, which is already driven by
-- interactions_recent_listing_idx (created_at DESC, listing_id) via the
-- listings join.

ALTER TABLE interactions
  ADD COLUMN IF NOT EXISTS source TEXT;

ALTER TABLE interactions
  DROP CONSTRAINT IF EXISTS interactions_source_check;

ALTER TABLE interactions
  ADD CONSTRAINT interactions_source_check
  CHECK (source IS NULL OR source IN (
    'search', 'browse', 'recommendations', 'promotion', 'direct', 'deep_link'
  ));

COMMENT ON COLUMN interactions.source IS
  'Client-declared traffic origin of a listing view (search / browse / recommendations / promotion / direct / deep_link). NULL = origin unknown (historical rows, clients predating capture). Validated against the allow-list at the write path; never backfilled.';
