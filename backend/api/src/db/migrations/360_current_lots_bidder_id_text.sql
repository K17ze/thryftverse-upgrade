-- Align live_shopping_current_lots bidder columns with the identity model.
--
-- Migration 186 added `high_bidder_id` / `winner_id` as UUID — but the
-- identity model is users.id TEXT ('u1', 'usr_…'), the same type
-- live_lots.high_bidder_id / winner_id and live_shopping_bids.bidder_id
-- already carry (migration 188). On the real schema every accepted bid's
-- projection UPDATE (`SET high_bidder_id = $4` with a TEXT user id) raised
-- 22P02 invalid-uuid and rolled the whole bid transaction back — live
-- bidding could never land. Wave-38 smoke could not see it: no live
-- sessions were seeded.
--
-- uuid → text widens the type; existing NULLs and any stored uuid values
-- cast losslessly through ::text. No data rewrite needed (TOAST-free,
-- same storage class) — this is a catalog-only change.

ALTER TABLE live_shopping_current_lots
  ALTER COLUMN high_bidder_id TYPE TEXT USING high_bidder_id::text,
  ALTER COLUMN winner_id TYPE TEXT USING winner_id::text;

COMMENT ON COLUMN live_shopping_current_lots.high_bidder_id IS
  'users.id (TEXT) of the current high bidder — mirrors live_lots.high_bidder_id. Was UUID before 360, which could never hold a real user id.';
COMMENT ON COLUMN live_shopping_current_lots.winner_id IS
  'users.id (TEXT) of the lot winner. Was UUID before 360.';
