-- 412_live_session_summaries.sql
-- Persisted per-session live performance record.
--
-- Before this table the post-stream seller summary was an ephemeral moment:
-- POST /streaming/sessions/:roomId/end computed the tallies, broadcast them
-- on `live.session.ended`, and nothing durable remained — a seller had no
-- way to re-open a past show's numbers. The end route now writes one record
-- per session at the natural end point (the same aggregate read that feeds
-- the end event, so the record and the broadcast can never disagree).
--
-- Field provenance (fail-closed, AGENTS §37.5 — null means no evidence):
--
--   viewer_count_at_end  the end route's tracked viewer count — the size of
--                         the in-memory membership set at end (the same
--                         computation `live.session.ended` carries as
--                         totalViewers). NOT NULL: the end route always
--                         computes a number; 0 means "no viewers present at
--                         end" or "presence was not tracked by this process"
--                         — the honest value the product already broadcast.
--
--   peak_viewers         the peak tracked concurrent viewers observed while
--                         the session was live (updated on every viewer
--                         token issuance, where the membership set is the
--                         authoritative count). NULLABLE: the viewer_count
--                         column is deliberately never incremented and the
--                         membership set dies with the process, so a session
--                         ended by a process that never issued a viewer
--                         token for it has NO peak evidence — the column
--                         stays NULL and the seller surface renders no peak
--                         line rather than a fabricated zero.
--
--   lots_shown           lots that actually opened on air (opens_at IS NOT
--                         NULL — the engine stamps opens_at at open time;
--                         scheduled-only lots never appear). Counted at end.
--
--   lots_sold / gmv_minor  sold lots and their hammer-price total at end
--                         (SUM(high_bid_minor) WHERE status='sold' — the
--                         same figures the end event broadcasts as
--                         lotsSold/totalSales). Snapshot semantics: the
--                         record is the show's performance as of stream
--                         end; a lot the sweep closes after end stays on
--                         the order/receipt surfaces, which remain the
--                         commerce truth for anything settling later.
--
--   clips_requested / clips_ended / clips_failed
--                         per-lot clip egress outcomes at end, counted from
--                         live_lots.clip_egress_id / clip_egress_status
--                         (migration 353 — terminal states written ONLY by
--                         the verified egress_ended webhook).
--
--   host_user_id         denormalised from the session at end so the
--                         host-scoped history read needs no join filter;
--                         the session row remains the title/identity
--                         source (the read joins it).
--
-- ON CONFLICT DO NOTHING on session_id: the end route is retryable (the
-- client's unknown-outcome retry posts the same end again) — first record
-- wins, a retried end can never rewrite the show's record or regress a
-- recorded peak to NULL.
--
-- All DDL is idempotent (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS live_session_summaries (
  session_id TEXT PRIMARY KEY
    REFERENCES live_shopping_sessions(id) ON DELETE CASCADE,
  host_user_id TEXT NOT NULL,
  ended_at TIMESTAMPTZ NOT NULL,
  viewer_count_at_end INTEGER NOT NULL,
  peak_viewers INTEGER,
  lots_shown INTEGER NOT NULL DEFAULT 0,
  lots_sold INTEGER NOT NULL DEFAULT 0,
  gmv_minor BIGINT NOT NULL DEFAULT 0,
  clips_requested INTEGER NOT NULL DEFAULT 0,
  clips_ended INTEGER NOT NULL DEFAULT 0,
  clips_failed INTEGER NOT NULL DEFAULT 0
);

-- Host-scoped history read: one host's most recent shows first.
CREATE INDEX IF NOT EXISTS idx_live_session_summaries_host
  ON live_session_summaries (host_user_id, ended_at DESC);

COMMENT ON TABLE live_session_summaries IS
  'Persisted per-session live shopping performance record, written once at stream end.';
COMMENT ON COLUMN live_session_summaries.peak_viewers IS
  'Peak tracked concurrent viewers at any point in the stream. NULL when the ending process never tracked viewer presence for the session — fail-closed, the surface renders no peak line.';
COMMENT ON COLUMN live_session_summaries.viewer_count_at_end IS
  'Tracked viewer count at end — the live.session.ended totalViewers computation (in-memory membership set size).';
COMMENT ON COLUMN live_session_summaries.gmv_minor IS
  'Gross merchandise value in minor units — SUM of sold lots hammer price at end (same figures the end event broadcasts).';
