-- 362_listing_min_offer_floor.sql
--
-- Seller-configured offer floor (Depop-parity minimum-offer rule). A seller
-- can declare "offers at N% of the current price and up" on a listing;
-- POST /listings/:id/offers rejects anything below with a structured
-- OFFER_BELOW_FLOOR error that carries the computed floor price and a
-- messageSeller signal, and GET /listings/:id/offer-quote lets a composer
-- preview acceptability before submitting.
--
-- The column stores the percentage, not a price: the floor tracks the list
-- price automatically when the seller reprices, which is the honest reading
-- of "a % of the current price". 0 means "no floor" — NULL and 0 are
-- equivalent, so an unset listing accepts any positive offer.

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS min_offer_pct INTEGER
    CHECK (min_offer_pct IS NULL OR (min_offer_pct >= 0 AND min_offer_pct <= 100));
