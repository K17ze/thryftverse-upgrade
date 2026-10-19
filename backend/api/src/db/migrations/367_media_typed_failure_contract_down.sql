-- Rollback for 367: drop the typed failure contract and the multipart
-- session status constraint, restoring the pre-367 schema shape. The
-- 'expired' status keeps working without the constraint — the sweep wrote
-- it before 367 existed; the CHECK only made the vocabulary explicit.

ALTER TABLE upload_multipart_sessions
  DROP CONSTRAINT IF EXISTS upload_multipart_sessions_status_check;

COMMENT ON COLUMN upload_multipart_sessions.status IS
  'Session lifecycle: active, completed, or aborted.';

ALTER TABLE media_assets
  DROP CONSTRAINT IF EXISTS media_assets_failure_code_check;

ALTER TABLE media_assets
  DROP COLUMN IF EXISTS failure_code;
