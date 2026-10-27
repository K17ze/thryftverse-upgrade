-- 382_checkout_reservation_live_lot_source.sql
--
-- Admit the provenance the live-lot checkout path already writes.
--
-- routes/liveLotEngine.ts (createLiveLotCheckoutOrder) reserves the listing for a
-- sold lot with source 'live_lot' — the same reservation row the direct-buy and
-- accepted-offer paths use, so the shared expiry/reconciliation triggers apply.
-- Migration 071 created listing_checkout_reservations.source with
-- CHECK (source IN ('direct', 'offer', 'auction')), so that INSERT raises a
-- 23514 check_violation, the route's catch rolls the whole transaction back, and
-- the buyer is told the purchase failed after the server had already transitioned
-- the lot to 'sold'. A buy-now or a winner settlement in a live stream therefore
-- could not place an order against a real database, while the fake-database tests
-- of these routes kept passing: they assert on the SQL text, not on the schema
-- that text runs against.
--
-- The value is widened rather than the write changed. 'live_lot' is a provenance
-- the code carries end to end (the quote snapshot's `source`, the
-- lot.settlement_started / lot.order_created payloads, the settlement source in
-- LiveLotCheckoutResult), and collapsing it into 'auction' would make a lot
-- purchase indistinguishable from an auction win in the reservation history the
-- ops and payment-reconciliation paths read. Nothing filters on this column: the
-- expiry sweep keys on status/expires_at and the pause restore keys on
-- listings.pause_source, so admitting a fourth value changes no behaviour today —
-- it makes the write legal.
--
-- Idempotent in both directions. The constraint is dropped under the name Postgres
-- assigned to 071's inline `ADD COLUMN … CHECK` (listing_checkout_reservations_source_check)
-- and re-added under that same explicit name, so pg_constraint always has exactly
-- one entry for it and a re-run is a no-op apart from the re-add.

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
  CHECK (source IN ('direct', 'offer', 'auction', 'live_lot'));

COMMENT ON COLUMN listing_checkout_reservations.source IS
  'How this hold was created: direct (Buy Now checkout), offer (accepted offer), auction (auction win settlement), live_lot (sold lot in a live stream — buy-now or winner settlement). Provenance for audit and reconciliation only: no read path filters on it, and hold expiry keys on status/expires_at while listing unpause keys on listings.pause_source.';
