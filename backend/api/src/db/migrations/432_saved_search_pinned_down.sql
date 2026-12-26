-- 432 down: drop the pin column.
ALTER TABLE saved_searches DROP COLUMN IF EXISTS pinned_at;