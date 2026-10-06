-- 350_shop_boosts.sql
--
-- Boost shop — whole-shop promotion scope (Depop parity, W28-D).
--
-- Model (documented divergence from Depop, which charges a fee-on-sale):
--   * Our billing stays the flat per-day budget per listing. A shop boost
--     sets ONE per-listing daily budget; every live listing enrols as its
--     own `listing_promotions` row at that budget, so the honest daily
--     cost is per-listing-budget × boosted-listings. No shared-cap or
--     fee-on-sale model is invented — every debit is still a real
--     `promotion_charges` row + paired ledger posting.
--   * While a boost is 'active', new/activated listings auto-enrol: the
--     enrolment sweep runs inside `settlePromotionLifecycle` (which runs
--     on every promoted-serving request) and POST /listings hooks the
--     same path at publish. Enrolment is durable backend state, not a
--     client flag.
--   * A listing already carrying its own active promotion is skipped —
--     the one-active-promotion-per-listing index stays the guard.
--   * A listing that was enrolled under THIS boost before (row with this
--     shop_boost_id exists in any status) is never re-enrolled — a seller
--     who paused/ended one listing's boost keeps that choice.
--   * Boost-owned promotions are open-ended (ends_at NULL = "while the
--     boost is on"). The CHECK below makes NULL ends_at lawful ONLY for
--     boost-owned rows; standalone promotions still require ends_at.
--
-- shop_boosts                    — one active boost per seller (partial
--                                  unique index), status 'active'|'ended'
-- listing_promotions.shop_boost_id — provenance link; ending the boost
--                                  ends every non-ended row under it

CREATE TABLE IF NOT EXISTS shop_boosts (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Flat daily fee per enrolled listing, GBP minor units — same bounds as
  -- listing_promotions.daily_budget_minor (£1–£500/day).
  per_listing_daily_budget_minor INT NOT NULL
    CHECK (per_listing_daily_budget_minor BETWEEN 100 AND 50000),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'ended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

-- At most one active boost per seller — re-enabling after 'ended' creates
-- a fresh row, so a listing opted out under the old boost is re-enrolled
-- only if the seller explicitly starts a new boost.
CREATE UNIQUE INDEX IF NOT EXISTS shop_boosts_active_seller_idx
  ON shop_boosts (seller_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS shop_boosts_seller_idx
  ON shop_boosts (seller_id, created_at DESC);

ALTER TABLE listing_promotions
  ADD COLUMN IF NOT EXISTS shop_boost_id TEXT REFERENCES shop_boosts(id);

-- Open-ended ('while the boost is on') enrolments need a nullable ends_at.
ALTER TABLE listing_promotions
  ALTER COLUMN ends_at DROP NOT NULL;

-- NULL ends_at is lawful only when the row belongs to a boost — standalone
-- promotions can never silently lose their end window.
ALTER TABLE listing_promotions
  ADD CONSTRAINT listing_promotions_ends_at_or_boost_check
  CHECK (ends_at IS NOT NULL OR shop_boost_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS listing_promotions_boost_idx
  ON listing_promotions (shop_boost_id)
  WHERE shop_boost_id IS NOT NULL;
