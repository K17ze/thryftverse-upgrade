-- 378_listing_accepts_offers.sql
--
-- Per-listing offer opt-out (eBay "Accepts offers" parity). Offers have
-- always been a platform capability on every buyable listing; this column
-- gives the seller a real opt-out. POST /listings/:id/offers rejects with
-- OFFERS_DISABLED when false, and browse/search can honour the buyer-side
-- "accepts offers" filter as a server predicate instead of a client-side
-- narrowing of the loaded page.
--
-- DEFAULT true preserves the existing platform behaviour for every row —
-- absence of the flag has always meant "offers allowed", so backfilling
-- true keeps semantics identical. The column is deliberately distinct
-- from min_offer_pct (migration 362): the floor constrains HOW MUCH an
-- offer may be; this flag controls WHETHER offers exist at all.

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS accepts_offers BOOLEAN NOT NULL DEFAULT true;
