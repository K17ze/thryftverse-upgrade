-- 425: Code-verified in-person handover for local-pickup orders.
--
-- Reference grammar (eBay Android 6.279.0.1, OBSERVED via REA —
-- com.ebay.mobile.viewitem.securelocalpickup.ui.BuyerShowCodeActivity /
-- SellerValidateCodeActivity): the buyer shows a platform-issued code at the
-- handover and the seller types it to confirm the parcel changed hands. The
-- code is the proof-of-handoff trust event; without it a seller-side
-- "handed over" claim is unverifiable.
--
-- Design notes:
--   * The code is issued lazily (first buyer read of a paid, pickup-eligible
--     order) and stored in plain text on purpose: it is a handover token shown
--     to the counterparty in person, not a credential. It is scoped to one
--     order and worthless once the order leaves 'paid'.
--   * Confirmation advances orders.status to 'delivered' inside the confirm
--     transaction. The 076 lifecycle trigger stamps shipped_at/delivered_at,
--     the escrow sweep pays 'delivered' orders, and the canonical
--     order_delivered notification/email family dedupes on the same
--     per-order idempotency keys — no new settlement or notification path.
--   * Eligibility is the listing's declared fact (shipping_options JSONB
--     `localPickup`, validated by lib/listingCommerceFields.ts) — the order
--     route reads it fail-closed; no listing, no pickup flow.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS pickup_handover_code TEXT;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS pickup_handover_confirmed_at TIMESTAMPTZ;

-- Codes are random and unique in practice, but the unique index makes a
-- generation collision impossible rather than merely unlikely.
CREATE UNIQUE INDEX IF NOT EXISTS orders_pickup_handover_code_key
  ON orders (pickup_handover_code)
  WHERE pickup_handover_code IS NOT NULL;