-- Creator transcriptions — async speech-to-text for creator document video
-- clips. A transcription row is the durable job record for one
-- `creator_transcription` BullMQ job: it carries the request scope
-- (document + optional page), the provider/model that ran, the terminal
-- status, and a safe bounded error. Cues are the provider's timestamped
-- segments re-timed onto the document timeline (absolute ms, half-open
-- [start_ms, end_ms)) so a later caption pass can materialize them as timed
-- text layers without re-deriving clip timing.
--
-- Status machine: pending → processing → completed | failed. 'processing'
-- rows are re-enterable (a crashed worker leaves one behind; the handler
-- wipes and rewrites cues idempotently). completed/failed are terminal —
-- a re-run is a NEW row, never a mutation of a finished one.
--
-- The partial unique index enforces one ACTIVE transcription per
-- (document, page) scope at the database level: page_id NULL means
-- "every video clip in the document", so COALESCE folds the two NULL
-- semantics into a single dedupe key. The service also checks before
-- insert, but only the index survives a concurrent double-submit.

CREATE TABLE IF NOT EXISTS creator_transcriptions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES creator_documents(id) ON DELETE CASCADE,
  -- NULL = whole-document scope (every transcribable video clip).
  page_id TEXT,
  requested_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  -- Optional BCP-47-ish language hint forwarded to the provider.
  language TEXT,
  -- Provider identifier, e.g. 'openai-whisper'. Never NULL: an
  -- transcription always names the engine that (will have) produced it.
  provider TEXT NOT NULL,
  -- Provider model identifier, e.g. 'whisper-1'.
  model TEXT,
  -- Safe bounded failure detail — never a raw provider body or URL.
  error TEXT,
  cue_count INTEGER NOT NULL DEFAULT 0 CHECK (cue_count >= 0),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS creator_transcriptions_document_idx
  ON creator_transcriptions (document_id, created_at DESC);

-- Stuck-job visibility: pending/processing rows are the only ones a
-- worker or an operator ever needs to find quickly.
CREATE INDEX IF NOT EXISTS creator_transcriptions_active_idx
  ON creator_transcriptions (status, created_at)
  WHERE status IN ('pending', 'processing');

CREATE UNIQUE INDEX IF NOT EXISTS creator_transcriptions_active_scope_uniq
  ON creator_transcriptions (document_id, COALESCE(page_id, ''))
  WHERE status IN ('pending', 'processing');

-- Auto-update updated_at (generic trigger fn from migration 120).
DROP TRIGGER IF EXISTS trg_creator_transcriptions_updated_at ON creator_transcriptions;
CREATE TRIGGER trg_creator_transcriptions_updated_at
  BEFORE UPDATE ON creator_transcriptions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- One row per timed caption cue. cue_index is the deterministic order
-- within the transcription (sorted by document-timeline start, then end).
-- page_id/layer_id are provenance: which clip produced the cue — a
-- whole-document transcription interleaves cues from several clips.
CREATE TABLE IF NOT EXISTS creator_transcription_cues (
  id TEXT PRIMARY KEY,
  transcription_id TEXT NOT NULL REFERENCES creator_transcriptions(id) ON DELETE CASCADE,
  cue_index INTEGER NOT NULL CHECK (cue_index >= 0),
  page_id TEXT,
  layer_id TEXT,
  start_ms INTEGER NOT NULL CHECK (start_ms >= 0),
  end_ms INTEGER NOT NULL CHECK (end_ms > start_ms),
  text TEXT NOT NULL,
  -- Provider confidence in [0,1] when the engine reports one; Whisper's
  -- verbose_json does not, so NULL is the honest common case.
  confidence NUMERIC(4,3)
    CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  -- Speaker label when the engine diarizes; NULL otherwise.
  speaker TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (transcription_id, cue_index)
);

CREATE INDEX IF NOT EXISTS creator_transcription_cues_transcription_idx
  ON creator_transcription_cues (transcription_id, start_ms);

CREATE INDEX IF NOT EXISTS creator_transcription_cues_page_idx
  ON creator_transcription_cues (page_id, start_ms)
  WHERE page_id IS NOT NULL;
