-- 423_listing_bumps.sql
--
-- Listing Bump — the one-off paid re-surfacing action (Vinted "Bump" /
-- "sell items faster" mechanic). Complements the daily-fee Sponsored
-- placements (migration 301): a Bump is a single charged action that puts
-- the listing back at the TOP of the discovery feed for a fixed window,
-- carrying an honest "Bumped" marker for exactly that window.
--
-- Truthfulness contract (AGENTS.md §11):
--   * The marker is server-stamped from an active row — no row, no marker.
--   * The fee is debited ONCE from the seller's `seller_payable` ledger
--     account (the same balance the Wallet screen reads) and paired to a
--     `platform_revenue` credit with source_type 'promotion' and
--     line_type 'listing_bump_fee', so spend reporting is auditable.
--   * A bump that cannot pay is never created — the charge and the row
--     land in one transaction; failure leaves no half-state.
--   * Expiry is lazy-settled (status flip on read paths); an expired bump
--     stops boosting and stops marking immediately via the expires_at
--     predicate — the status column is audit truth, the predicate is
--     serving truth.
--
-- listing_bumps — one row per paid bump action

CREATE TABLE IF NOT EXISTS listing_bumps (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The fee actually charged, GBP minor units (pence). The price table is
  -- a server-side constant (routes/listingBumps.ts); the CHECK is the
  -- durable floor — no zero or negative charges, ever.
  price_minor INT NOT NULL CHECK (price_minor > 0),
  duration_days INT NOT NULL CHECK (duration_days IN (1, 3, 7)),
  charged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'expired')),
  -- Client-supplied replay key; UNIQUE per seller so a retried POST
  -- returns the original bump instead of charging twice.
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS listing_bumps_idempotency_idx
  ON listing_bumps (seller_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- At most one ACTIVE bump per listing — a listing never carries two live
-- boosts at once. Expired rows do not block a new bump.
CREATE UNIQUE INDEX IF NOT EXISTS listing_bumps_active_listing_idx
  ON listing_bumps (listing_id)
  WHERE status = 'active';

-- Hot path for feed serving: active, in-window bumps.
CREATE INDEX IF NOT EXISTS listing_bumps_serving_idx
  ON listing_bumps (expires_at)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS listing_bumps_seller_idx
  ON listing_bumps (seller_id, created_at DESC);