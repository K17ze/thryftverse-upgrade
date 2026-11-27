-- Durable create-command receipt for Co-Own buyout offers. The response and
-- offer commit together, so a lost HTTP response can be reconciled safely.
CREATE TABLE IF NOT EXISTS coown_buyout_offer_idempotency (
  asset_id TEXT NOT NULL REFERENCES coOwn_assets(id) ON DELETE CASCADE,
  bidder_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  offer_id TEXT NOT NULL UNIQUE REFERENCES coOwn_buyout_offers(id) ON DELETE CASCADE,
  response_status INTEGER NOT NULL CHECK (response_status BETWEEN 200 AND 599),
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (asset_id, bidder_user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS coown_buyout_offer_idempotency_bidder_idx
  ON coown_buyout_offer_idempotency (bidder_user_id, created_at DESC);
