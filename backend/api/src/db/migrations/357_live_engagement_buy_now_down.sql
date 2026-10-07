-- Rollback for migration 357: drop the live-engagement counter and the
-- lot buy-now price column.
ALTER TABLE live_lots DROP COLUMN IF EXISTS buy_now_price_minor;
ALTER TABLE live_shopping_sessions DROP COLUMN IF EXISTS like_count;
