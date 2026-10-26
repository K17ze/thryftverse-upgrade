-- 385_collection_item_sort_order.sql
--
-- Persisted display order for collection_items. /collection/[id] lets the
-- owner drag tiles (or use the move-earlier/move-later controls) into a
-- chosen order; POST /collections/:collectionId/items/reorder commits the
-- full effective order. The mechanism mirrors moodboard_items (migration
-- 127): an INTEGER sort_order ordered ASC per parent, rewritten
-- transactionally on reorder.
--
-- The backfill preserves today's read order exactly: the collection detail
-- query sorts added_at DESC, so ROW_NUMBER() over (added_at DESC,
-- listing_id) hands the currently-first item sort_order 1. Rows inserted
-- later keep the DEFAULT 0 and therefore still land at the front — the
-- same newest-first placement the added_at DESC ordering produced before
-- positions existed (equal 0s fall back to added_at DESC, so multiple new
-- rows read newest-first too).

ALTER TABLE collection_items
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

WITH ranked AS (
  SELECT collection_id, listing_id,
         ROW_NUMBER() OVER (
           PARTITION BY collection_id
           ORDER BY added_at DESC, listing_id
         ) AS rn
  FROM collection_items
)
UPDATE collection_items ci
SET sort_order = ranked.rn
FROM ranked
WHERE ci.collection_id = ranked.collection_id
  AND ci.listing_id = ranked.listing_id;

CREATE INDEX IF NOT EXISTS collection_items_sort_idx
  ON collection_items (collection_id, sort_order);
