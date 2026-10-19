-- 371: authoring-session creation key for moodboards (task T3 / R4).
--
-- The moodboard editor creates a board eagerly on mount. A dropped create
-- response (timeout, app kill, offline-queue replay) previously minted a
-- brand-new UUID per attempt, so retries accumulated duplicate "Untitled"
-- boards — each with its own owner membership row.
--
-- `creation_key` is a client-generated identity for one authoring session.
-- It is persisted client-side until the creation outcome resolves, sent on
-- POST /moodboards, and deduped here on (creator_id, creation_key) among
-- non-deleted boards: a retry replays the originally committed board
-- instead of writing a second row.
--
-- The index is partial on `deleted_at IS NULL` so a board that was created
-- and later trashed does not permanently block its key — a much-later retry
-- of the same key creates a fresh board rather than resurrecting a trashed
-- one. NULL keys (older clients, non-editor creates) are never deduped.

ALTER TABLE moodboards
  ADD COLUMN IF NOT EXISTS creation_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS moodboards_creator_creation_key_idx
  ON moodboards (creator_id, creation_key)
  WHERE creation_key IS NOT NULL AND deleted_at IS NULL;

COMMENT ON COLUMN moodboards.creation_key IS
  'Client-generated authoring-session identity for POST /moodboards. '
  'Retries with the same (creator_id, creation_key) replay the original '
  'board; NULL on boards created before 371 or without a session key.';
