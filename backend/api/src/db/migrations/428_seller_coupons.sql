-- 428_seller_coupons.sql
--
-- Seller-issued discount coupons — the eBay seller-marketing coupon family
-- (OBSERVED via REA on eBay Android 6.279.0.1: CreateCouponActivity,
-- SendCouponActivity, CampaignSelectionActivity, IncentiveCouponsActivity).
-- ThryftVerse had the buyer-side INPUT (web BagPromoCodeInput — honestly
-- fixture-only, because "POST /orders carries no promo field") and nothing
-- behind it. This migration is the seller-authored record the redeem path and
-- (next wave) checkout read.
--
-- Design notes:
--   * Codes are GLOBALLY unique — redemption resolves a code to exactly one
--     seller's coupon, never a guess between two sellers.
--   * `discount_pct` is bounded 5–50: a coupon is a marketing lever, not a
--     pricing mechanism; anything steeper is a listing-price decision.
--   * `min_subtotal_gbp` is an optional floor the redeem path enforces;
--     `max_uses`/`uses_count` bound the campaign. USE COUNTING happens at
--     order creation (the checkout wave), not at redeem — a validation that
--     consumes a use would let a dropped basket burn inventory.
--   * `expires_at` NULL = no expiry. `active` is the seller's own switch;
--     an expired-or-disabled coupon never redeems (honest 409/410).

CREATE TABLE IF NOT EXISTS seller_coupons (
  id TEXT PRIMARY KEY DEFAULT ('cpn_' || gen_random_uuid()::text),
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL
    CHECK (char_length(btrim(code)) BETWEEN 4 AND 24),
  discount_pct INTEGER NOT NULL
    CHECK (discount_pct BETWEEN 5 AND 50),
  min_subtotal_gbp NUMERIC(10, 2)
    CHECK (min_subtotal_gbp IS NULL OR min_subtotal_gbp >= 0),
  max_uses INTEGER
    CHECK (max_uses IS NULL OR max_uses >= 1),
  uses_count INTEGER NOT NULL DEFAULT 0
    CHECK (uses_count >= 0),
  expires_at TIMESTAMPTZ,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Globally unique code (case-insensitive): redemption is unambiguous.
CREATE UNIQUE INDEX IF NOT EXISTS seller_coupons_code_key
  ON seller_coupons (upper(btrim(code)));

-- Seller reads: the coupon list, newest first.
CREATE INDEX IF NOT EXISTS seller_coupons_seller_idx
  ON seller_coupons (seller_id, created_at DESC);