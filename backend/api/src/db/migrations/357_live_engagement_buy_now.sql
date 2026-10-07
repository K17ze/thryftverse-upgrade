-- 357_live_engagement_buy_now.sql
--
-- Wave-34 H-5 live contract closure: the two persistence gaps behind the
-- mobile live surfaces that today honest-stub (`{success:false}` off demo
-- mode).
--
-- 1. `live_shopping_sessions.like_count` — the durable aggregate counter
--    for the stream-like (hearts) interaction. The POST
--    /streaming/sessions/:sessionId/like route increments it atomically
--    (`like_count = like_count + 1`) and the `live.like` realtime event
--    carries the post-increment total to every `live.session:{id}`
--    subscriber. Per-viewer burst control lives in the route (token
--    bucket), not in a per-like ledger — hearts are an aggregate
--    engagement signal, not an auditable action.
--
-- 2. `live_lots.buy_now_price_minor` — the host-declared fixed purchase
--    price for a lot, in canonical integer minor units (pence), matching
--    the start_price_minor / reserve_price_minor / min_increment_minor
--    convention from migration 188. When set, viewers may buy the lot
--    outright at that price through POST
--    /streaming/sessions/:sessionId/lots/:lotId/buy-now, which closes the
--    lot 'sold' and creates the order through the same machinery the
--    settle path uses. NULL means the lot is auction-only — clients must
--    not render a buy-now affordance for it.

ALTER TABLE live_shopping_sessions
  ADD COLUMN IF NOT EXISTS like_count BIGINT NOT NULL DEFAULT 0;

COMMENT ON COLUMN live_shopping_sessions.like_count IS
  'Aggregate like (heart) count for the live session. Incremented atomically by POST /streaming/sessions/:sessionId/like; broadcast via the live.like realtime event.';

ALTER TABLE live_lots
  ADD COLUMN IF NOT EXISTS buy_now_price_minor BIGINT
    CHECK (buy_now_price_minor IS NULL OR buy_now_price_minor > 0);

COMMENT ON COLUMN live_lots.buy_now_price_minor IS
  'Host-declared fixed buy-now price in integer minor units (pence). NULL = auction-only lot.';
