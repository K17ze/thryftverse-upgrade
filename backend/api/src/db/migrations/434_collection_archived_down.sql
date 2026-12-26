-- 434 down: drop the collection archive column.
ALTER TABLE collections DROP COLUMN IF EXISTS archived_at;