-- Rollback for migration 361: drop editorial authorship and block structure.
DROP INDEX IF EXISTS galleria_editorials_author_idx;
ALTER TABLE galleria_editorials
  DROP COLUMN IF EXISTS body_blocks,
  DROP COLUMN IF EXISTS updated_at,
  DROP COLUMN IF EXISTS author_id;
