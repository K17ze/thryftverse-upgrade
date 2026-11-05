-- 395_listing_commerce_fields.sql
--
-- (Numbered 395, not 393 as the BE1 brief states: 393 was already taken by
-- 393_auctions_listing_live_idx.sql when this landed, and 394 is reserved
-- for BE2's listing_lifecycle migration — check-migration-prefixes.mjs
-- requires a unique sequential number.)
--
-- sellflow-v2 BE1 — structured listing commerce fields (GAP.md wire
-- contract; R4 audit items #2 "no structured shipping model", #3 "no
-- per-listing return policy", #5 "no scheduled fixed-price listings",
-- #9 "no auto-relist"). eBay's ListingDraftRequestParams carries all of
-- these in one body (R1 §1a: domesticShippingType/Service/Price,
-- localPickup, handlingDuration, returnPolicy/returnDuration/
-- returnShippingPayer/refundMethod, scheduleStartDate, autoRelist) —
-- ours mirror as columns + JSONB blobs so the wire contract stays
-- forward-compatible without another migration.
--
--   shipping_options JSONB
--       { "mode": "flat"|"calculated"|"free",
--         "options": [{"key","label","priceGbp","estimatedDays"}],
--         "dispatchDays": 1, "localPickup": false }
--       Validated by lib/listingCommerceFields.ts. Legacy
--       shipping_method/shipping_payer stay readable; this column wins
--       when present.
--   return_policy JSONB
--       { "accepted": bool, "windowDays": 14|30|60,
--         "refundType": "money_back"|"money_back_or_replacement",
--         "returnShippingPayer": "buyer"|"seller" }
--       Replaces the PDP `returnPolicy` null stub; when absent the PDP
--       falls back to the platform 14-day statutory policy.
--   scheduled_at TIMESTAMPTZ
--       eBay-style scheduled go-live (<= 21 days ahead). Written on
--       create when the seller schedules; promoted scheduled→active by
--       the BE2 activation sweep. Partial index below serves that sweep.
--   auto_relist_max / auto_relist_count SMALLINT
--       eBay "Auto-relist this item" grammar (per-site cap, max 3 here).
--       The unsold-ended sweep (BE2) relists while count < max.
--
-- The status CHECK predates this file: migration 031 created it inline on
-- the column, migration 157 recreated it under its real name
-- `listings_status_check` adding 'risk_pending'. This migration drops and
-- recreates that same constraint name, preserving every existing value
-- and adding 'scheduled'. All existing statuses are kept — no rows are
-- rewritten.
--
-- Additive and backward compatible: every new column is nullable or
-- carries a DEFAULT, so existing rows need no backfill (auto_relist_*
-- read 0 for all rows via the DEFAULT). NOT NULL + DEFAULT 0 matches the
-- migration-390/392 convention so a later explicit NULL cannot blur the
-- "no auto-relist" state.

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS shipping_options JSONB;

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS return_policy JSONB;

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS auto_relist_max SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS auto_relist_count SMALLINT NOT NULL DEFAULT 0;

-- Bounds mirror the application validators (lib/listingCommerceFields.ts:
-- max ∈ {0..3}; count is a non-negative tally). count is deliberately NOT
-- coupled to max: a seller lowering auto_relist_max after relists already
-- ran must stay writable — the sweep's `count < max` predicate stops
-- further relists either way.
ALTER TABLE listings
  DROP CONSTRAINT IF EXISTS listings_auto_relist_bounds_check;
ALTER TABLE listings
  ADD CONSTRAINT listings_auto_relist_bounds_check
  CHECK (auto_relist_max BETWEEN 0 AND 3 AND auto_relist_count >= 0);

-- Status CHECK: drop + recreate under its real name (see header). Keeps
-- every 031/157 value and adds 'scheduled' — a seller-authored go-live
-- hold that is not publicly servable until the activation sweep promotes
-- it, exactly like 'draft'.
ALTER TABLE listings
  DROP CONSTRAINT IF EXISTS listings_status_check;

ALTER TABLE listings
  ADD CONSTRAINT listings_status_check
  CHECK (status IN ('draft', 'active', 'paused', 'sold', 'deleted', 'risk_pending', 'scheduled'));

-- Serves only the activation sweep's `status='scheduled' AND
-- scheduled_at <= now()` probe — the vast majority of rows are never
-- scheduled, so a full index on scheduled_at would mostly index NULL.
CREATE INDEX IF NOT EXISTS listings_status_scheduled_at_idx
  ON listings (scheduled_at)
  WHERE status = 'scheduled';

COMMENT ON COLUMN listings.shipping_options IS
  'Structured shipping contract (GAP.md): {mode, options[], dispatchDays, localPickup}. Validated by lib/listingCommerceFields.ts; wins over shipping_method/shipping_payer when present.';
COMMENT ON COLUMN listings.return_policy IS
  'Seller return policy {accepted, windowDays, refundType, returnShippingPayer}. NULL = platform 14-day statutory fallback on the PDP.';
COMMENT ON COLUMN listings.scheduled_at IS
  'Scheduled go-live timestamp (max 21 days ahead, eBay cap). Only meaningful while status = ''scheduled''; the activation sweep promotes to ''active'' when due.';
COMMENT ON COLUMN listings.auto_relist_max IS
  'Seller-configured auto-relist cap (0-3, eBay per-site grammar). 0 = auto-relist off.';
COMMENT ON COLUMN listings.auto_relist_count IS
  'Auto-relists already performed by the unsold-ended sweep. Eligible while auto_relist_count < auto_relist_max.';
