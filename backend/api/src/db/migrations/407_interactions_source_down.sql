-- Rollback: drop the traffic-source column. Seller analytics simply lose
-- the per-source breakdown and the CTR falls back to its previous
-- (mixed-population) shape; no other table references this column.
ALTER TABLE interactions
  DROP CONSTRAINT IF EXISTS interactions_source_check;

ALTER TABLE interactions
  DROP COLUMN IF EXISTS source;
