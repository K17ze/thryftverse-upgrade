CREATE TABLE IF NOT EXISTS listing_revision_receipts (
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  listing_status TEXT NOT NULL,
  listing_updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (listing_id, seller_id, revision_id)
);
