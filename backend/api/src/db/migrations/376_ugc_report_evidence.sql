-- 376: Structured UGC report evidence.
--
-- POST /ugc/reports previously folded attachment URIs into the 2000-char
-- `details` column, so a maximum-length note silently truncated evidence
-- references while the report still succeeded. Evidence is now persisted as
-- first-class rows: one row per attachment, carrying both the submitted URI
-- and the resolved media_assets id the intake validator matched it to.
--
-- `media_asset_id` is nullable + ON DELETE SET NULL because evidence rows are
-- the durable audit of what the reporter attached — the reference must
-- outlive the underlying asset lifecycle (revocation, erasure, GC).

CREATE TABLE IF NOT EXISTS ugc_report_evidence (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES ugc_reports(id) ON DELETE CASCADE,
  -- Submission order, so reviewers see attachments in the order the
  -- reporter attached them.
  position INTEGER NOT NULL CHECK (position >= 0),
  -- The exact URI the client submitted (original object URL or canonical
  -- delivery URL at attach time).
  uri TEXT NOT NULL,
  -- Resolved at intake after ownership + readiness validation. NULL when
  -- the asset was later deleted.
  media_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Idempotent re-attach: a retried report submission (or a post-commit
  -- evidence-write retry) re-attaches the same URI without duplicating rows.
  UNIQUE (report_id, uri)
);

CREATE INDEX IF NOT EXISTS ugc_report_evidence_report_idx
  ON ugc_report_evidence (report_id, position);

CREATE INDEX IF NOT EXISTS ugc_report_evidence_asset_idx
  ON ugc_report_evidence (media_asset_id)
  WHERE media_asset_id IS NOT NULL;
