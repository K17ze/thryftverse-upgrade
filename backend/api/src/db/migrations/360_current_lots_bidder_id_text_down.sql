-- Rollback for migration 360: restore the (broken) UUID types.
-- NOTE: only safe while both columns are NULL or contain uuid-shaped
-- values — a TEXT users.id ('u1', 'usr_…') cannot cast back to uuid and
-- the ALTER will fail, which is the correct fail-closed behaviour: the
-- UUID type is the defect being removed.
ALTER TABLE live_shopping_current_lots
  ALTER COLUMN high_bidder_id TYPE UUID USING high_bidder_id::uuid,
  ALTER COLUMN winner_id TYPE UUID USING winner_id::uuid;
