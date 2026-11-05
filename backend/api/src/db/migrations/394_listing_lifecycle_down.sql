-- Rollback for 394_listing_lifecycle.sql
--
-- Drops the lifecycle idempotency table (and with it every stored request
-- receipt — replayed relist/duplicate/schedule/unschedule requests will
-- re-execute after rollback) and the relist lineage column + index.
-- No status CHECK is touched; 394 adds no enum values.

DROP TABLE IF EXISTS listing_lifecycle_idempotency;

DROP INDEX IF EXISTS listings_relisted_from_idx;

ALTER TABLE listings
  DROP COLUMN IF EXISTS relisted_from_id;
