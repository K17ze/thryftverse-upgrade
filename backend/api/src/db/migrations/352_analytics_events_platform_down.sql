-- Rollback for migration 352: drop the analytics_events.platform column.
-- The ingest route lifts payload.platform into this column; after rollback
-- the write path must not reference it (matching code revert required).

ALTER TABLE analytics_events
  DROP COLUMN IF EXISTS platform;
