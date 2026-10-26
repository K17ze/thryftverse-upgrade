-- Rollback for 385_collection_item_sort_order.sql
--
-- Drops the ordering index and the sort_order column. The column was a
-- pure addition (NOT NULL DEFAULT 0, no constraints referencing it), so a
-- rollback needs no guards beyond the drops. Item order falls back to the
-- pre-migration read: added_at DESC.

DROP INDEX IF EXISTS collection_items_sort_idx;
ALTER TABLE collection_items DROP COLUMN IF EXISTS sort_order;
