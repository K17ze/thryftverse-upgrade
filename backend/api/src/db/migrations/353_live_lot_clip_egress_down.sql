-- 353_live_lot_clip_egress_down.sql
-- Reverses 353_live_lot_clip_egress.sql.

ALTER TABLE live_lots
  DROP CONSTRAINT IF EXISTS live_lots_clip_egress_status_check;

DROP INDEX IF EXISTS idx_live_lots_clip_egress_id;

ALTER TABLE live_lots
  DROP COLUMN IF EXISTS clip_url,
  DROP COLUMN IF EXISTS clip_egress_status,
  DROP COLUMN IF EXISTS clip_egress_id;
