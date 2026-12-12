-- Listing interest ("ask to buy") — demand capture on sold listings.
-- One row per (listing, user): a second tap can never double-count.
-- The POST route gates writes to listings in 'sold' status, so the table
-- cannot accumulate interest on buyable items. Seller-side surfacing and
-- relist notifications read these rows; nothing here fabricates demand —
-- a row is only ever written by an authenticated buyer's explicit tap.
CREATE TABLE IF NOT EXISTS listing_interest (
  id TEXT PRIMARY KEY DEFAULT ('int_' || gen_random_uuid()::text),
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The idempotency guarantee lives in the schema: replaying a double tap
-- hits the unique index and writes nothing.
CREATE UNIQUE INDEX IF NOT EXISTS listing_interest_unique_idx
  ON listing_interest (listing_id, user_id);

-- Seller-side demand reads count per listing.
CREATE INDEX IF NOT EXISTS listing_interest_listing_idx
  ON listing_interest (listing_id);