-- Rollback for 420_interactions_action_listing_idx.sql.
--
-- Drops the composite (action, listing_id) index. A plain DROP INDEX is fine
-- here: removing an index is a catalog operation with only a brief lock, and
-- this runs only on an explicit rollback, never on the hot path.

DROP INDEX IF EXISTS interactions_action_listing_idx;