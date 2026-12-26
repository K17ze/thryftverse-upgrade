-- 436: Seller return address — where a buyer sends an approved return back
-- (eBay addresses_primary_return_address / addresses_set_as_primary_return
-- grammar, OBSERVED via REA in the eBay resource dump).
--
-- One address per seller (the unique index is the upsert identity: saving
-- replaces). It is a RETURN destination, not an order address: it is disclosed
-- to a buyer only through the order-side return-case read, which is
-- participant-gated. A seller who has not declared one yields null on that
-- read and every surface says nothing about it — fail-closed, never a
-- fabricated address (§11).

CREATE TABLE IF NOT EXISTS seller_return_addresses (
  id TEXT PRIMARY KEY DEFAULT ('sra_' || gen_random_uuid()::text),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL
    CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  street TEXT NOT NULL
    CHECK (char_length(btrim(street)) BETWEEN 1 AND 240),
  city TEXT NOT NULL
    CHECK (char_length(btrim(city)) BETWEEN 1 AND 120),
  postcode TEXT NOT NULL
    CHECK (char_length(btrim(postcode)) BETWEEN 2 AND 16),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One declared return address per seller — the save path upserts on this key.
CREATE UNIQUE INDEX IF NOT EXISTS seller_return_addresses_owner_key
  ON seller_return_addresses (user_id);