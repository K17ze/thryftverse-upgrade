-- 351_promotion_charges_listing_day.sql
--
-- Same-day listing-level billing dedup for promoted placements (W28 repair
-- of final-review finding M3).
--
-- `promotion_charges` was keyed (promotion_id, charge_day) — durable against
-- concurrent debits of the SAME promotion, but blind to the same listing
-- being billed twice in one UTC day under DIFFERENT promotion ids. The
-- reachable case: `POST /seller/shop-boost/end` retires a boost's
-- enrolments, a fresh `POST /seller/shop-boost` mints new promotion ids,
-- and every re-enrolled listing legitimately posted its day fee a second
-- time — an honest debit, but the same placement billed twice for the same
-- day.
--
-- Fix: denormalise listing_id onto the charge row (backfilled from the
-- owning promotion) and add a partial unique index on
-- (listing_id, charge_day) WHERE status = 'charged'. One paid coverage
-- claim per listing per UTC day, regardless of which promotion paid it.
-- 'insufficient_balance' rows deliberately do NOT block — a failed claim
-- must never freeze a listing out of being billed once funded.
--
-- The charge path (chargePromotionForToday) inserts with
-- ON CONFLICT DO NOTHING and disambiguates the absorbed row, so a lost
-- listing-day claim returns 'listing_day_covered' and marks the promotion's
-- day settled at £0 — auditable, never a silent skip.
--
-- Deploy ordering: run this migration with or before the API deploy that
-- inserts listing_id — the column is NOT NULL once this lands.

ALTER TABLE promotion_charges
  ADD COLUMN IF NOT EXISTS listing_id TEXT
  REFERENCES listings(id) ON DELETE CASCADE;

-- Backfill from the owning promotion; every existing row has one (FK).
UPDATE promotion_charges c
  SET listing_id = p.listing_id
  FROM listing_promotions p
  WHERE c.promotion_id = p.id
    AND c.listing_id IS NULL;

ALTER TABLE promotion_charges
  ALTER COLUMN listing_id SET NOT NULL;

-- One paid coverage claim per listing per UTC day. Partial on
-- status='charged' so failed (insufficient_balance) claims don't block a
-- later successful debit for the listing that day.
CREATE UNIQUE INDEX IF NOT EXISTS promotion_charges_listing_day_idx
  ON promotion_charges (listing_id, charge_day)
  WHERE status = 'charged';
