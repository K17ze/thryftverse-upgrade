-- Per-item optimistic concurrency for wishlist hearts. A row is created only
-- by the versioned endpoint; that durable marker fences legacy POST writes.
CREATE TABLE IF NOT EXISTS user_wishlist_revisions (
  user_id    text   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id text   NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  revision   bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  versioned  boolean NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, listing_id)
);
