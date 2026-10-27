-- Rollback for 382_checkout_reservation_live_lot_source.sql
--
-- Restores the 071 three-value CHECK. A live-lot reservation row written after
-- 382 cannot satisfy the restored constraint, so the rollback requires those rows
-- to be ended first ('cancelled' or 'expired' rows are still rows with
-- source = 'live_lot' — clear them or re-source them before rolling back). The
-- comment is dropped with the constraint's replacement, matching 382's shape:
-- one guarded drop, one re-add, no ambiguity about which constraint is current.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'listing_checkout_reservations_source_check'
       AND conrelid = 'public.listing_checkout_reservations'::regclass
  ) THEN
    ALTER TABLE listing_checkout_reservations
      DROP CONSTRAINT listing_checkout_reservations_source_check;
  END IF;
END $$;

ALTER TABLE listing_checkout_reservations
  ADD CONSTRAINT listing_checkout_reservations_source_check
  CHECK (source IN ('direct', 'offer', 'auction'));

COMMENT ON COLUMN listing_checkout_reservations.source IS NULL;
