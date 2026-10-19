-- 367: typed media failure contract + honest multipart session statuses.
--
-- Two gaps audited against the upload/readiness evidence
-- (docs/research/uiux-parity-2026-10/121 §B.2, §C.1):
--
--   1. `media_assets.failure_reason` is free text — nothing a client can
--      branch on. `failure_code` stores the typed taxonomy the readiness
--      projection surfaces verbatim (Snap `*_ERROR_*`-style codes mirrored in
--      src/lib/mediaLifecycle.ts). The CHECK makes the taxonomy the only
--      writeable vocabulary; unknown codes cannot silently persist.
--
--   2. `upload_multipart_sessions.status` had no constraint and its comment
--      documented 'active, completed, aborted' — but the expiry sweep
--      (workers/handlers/multipartSessionSweepHandler.ts) writes a fourth,
--      'expired', for rows whose S3 abort is still pending retry. The schema
--      now admits the real lifecycle: active → completed | aborted | expired
--      (expired → aborted once the sweep finishes the S3 AbortMultipartUpload).

ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS failure_code TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'media_assets_failure_code_check'
      AND conrelid = 'media_assets'::regclass
  ) THEN
    ALTER TABLE media_assets ADD CONSTRAINT media_assets_failure_code_check CHECK (
      failure_code IN (
        'upload_expired',
        'upload_aborted',
        'integrity_mismatch',
        'scan_infected',
        'scan_unavailable',
        'moderation_rejected',
        'moderation_unavailable',
        'transcode_failed',
        'transcode_throttled',
        'transcode_out_of_memory',
        'source_missing',
        'source_unreadable',
        'delivery_url_missing',
        'job_aborted',
        'backend_error',
        'db_write_failed',
        'revoked',
        'deleted',
        'processing_failed',
        'unknown'
      )
    );
  END IF;
END;
$$;

COMMENT ON COLUMN media_assets.failure_code IS
  'Typed pipeline failure (367 taxonomy in lib/mediaLifecycle.ts). '
  'Server-assigned for verification outcomes; worker-supplied codes are '
  'restricted to the MEDIA_PROCESSOR_FAILURE_CODES subset by the '
  'processing-results contract. NULL while the asset is healthy or in flight.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'upload_multipart_sessions_status_check'
      AND conrelid = 'upload_multipart_sessions'::regclass
  ) THEN
    ALTER TABLE upload_multipart_sessions ADD CONSTRAINT upload_multipart_sessions_status_check CHECK (
      status IN ('active', 'expired', 'completed', 'aborted')
    );
  END IF;
END;
$$;

COMMENT ON COLUMN upload_multipart_sessions.status IS
  'Session lifecycle: active → completed | aborted | expired. '
  '''expired'' rows await an S3 AbortMultipartUpload retry from the sweep and '
  'converge to ''aborted''; every endpoint already rejects expired sessions.';
