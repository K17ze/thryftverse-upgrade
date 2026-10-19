-- Rollback for 371: drop the creation-key dedupe index and column,
-- restoring the pre-371 schema shape. Boards created under 371 lose their
-- authoring-session identity; retries revert to minting new UUIDs.

DROP INDEX IF EXISTS moodboards_creator_creation_key_idx;

ALTER TABLE moodboards
  DROP COLUMN IF EXISTS creation_key;
