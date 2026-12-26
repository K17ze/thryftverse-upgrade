-- 433 down: drop the transfer memo column.
ALTER TABLE transfers DROP COLUMN IF EXISTS memo;