-- 353_live_lot_clip_egress.sql
-- W29-F: per-lot clip egress seam.
--
-- live_lots gains the three columns that bind a lot to its clip capture:
--
--   clip_egress_id      LiveKit egressId of the lot-window room-composite
--                       egress, persisted by startLotClipEgress at the
--                       lot-open boundary (lib/streaming/lotEgress.ts).
--                       This is the join key the verified egress_ended
--                       webhook (routes/streaming.ts) uses to attribute a
--                       finished egress to a lot — the egress's roomName is
--                       only the session id, which cannot disambiguate a
--                       per-lot clip from the whole-show recording.
--
--   clip_egress_status  'none' (default, no egress in flight) → 'recording'
--                       (start confirmed by the API) → 'ended' | 'failed'
--                       (terminal, written ONLY by the verified webhook
--                       payload — never assumed at stop time).
--
--   clip_url            The confirmed clip artifact URL, written ONLY by
--                       the egress_ended webhook when EgressInfo carries a
--                       fetchable http(s) location (fileResults[].location,
--                       segment playlist, stream url, manifest). The
--                       sale-receipt route serves this as source 'lot_clip'
--                       — it is never written from an assumed/computed URL.
--
-- All DDL is idempotent (IF NOT EXISTS / guarded constraint).

ALTER TABLE live_lots
  ADD COLUMN IF NOT EXISTS clip_egress_id TEXT,
  ADD COLUMN IF NOT EXISTS clip_egress_status TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS clip_url TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'live_lots_clip_egress_status_check'
       AND conrelid = 'public.live_lots'::regclass
  ) THEN
    ALTER TABLE live_lots
      ADD CONSTRAINT live_lots_clip_egress_status_check
      CHECK (clip_egress_status IN ('none', 'recording', 'ended', 'failed'));
  END IF;
END $$;

-- Webhook lookup path: egressId → lot row.
CREATE INDEX IF NOT EXISTS idx_live_lots_clip_egress_id
  ON live_lots (clip_egress_id)
  WHERE clip_egress_id IS NOT NULL;

COMMENT ON COLUMN live_lots.clip_egress_id IS
  'LiveKit egressId of the per-lot clip egress started at lot open. Join key for the egress_ended webhook.';
COMMENT ON COLUMN live_lots.clip_egress_status IS
  'Clip egress lifecycle: none (default), recording (started), ended | failed (terminal, written only by the verified webhook).';
COMMENT ON COLUMN live_lots.clip_url IS
  'Confirmed per-lot clip artifact URL, persisted only by the egress_ended webhook for a fetchable http(s) location. Never assumed.';
