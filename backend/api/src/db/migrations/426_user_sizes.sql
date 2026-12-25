-- 426_user_sizes.sql
--
-- "My Sizes" — the buyer's declared size profile (eBay Android 6.279.0.1
-- OBSERVED via REA: com.ebay.mobile.ui.MySizesActivity; the same profile is
-- Vinted's size-preference core). ThryftVerse already stores broad
-- personalisation (a preferred size MIX via /users/me/personalisation) and
-- saved searches can already match `filters.sizes` — what was missing is the
-- buyer's concrete sizes ("UK 9", "M", "42") as one canonical record that
-- search filters, saved searches and size-aware surfaces can read.
--
-- Design notes:
--   * One flat, self-describing list per buyer. No category dimension: listing
--     sizes in this catalogue are free-text labels ("UK 9", "M") that carry
--     their own context, and a fabricated category taxonomy would invent
--     structure the catalogue does not have.
--   * Case-insensitive uniqueness per owner — "uk 9" and "UK 9" are one size.
--   * Bounded list (application enforces 20): this is a profile, not an
--     archive.
--   * Privacy: owner-only reads and writes. Nothing here is public.

CREATE TABLE IF NOT EXISTS user_sizes (
  id TEXT PRIMARY KEY DEFAULT ('usz_' || gen_random_uuid()::text),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  size_label TEXT NOT NULL
    CHECK (char_length(btrim(size_label)) BETWEEN 1 AND 24),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Case-insensitive dedupe identity: one size label per owner, whatever the
-- casing the client typed.
CREATE UNIQUE INDEX IF NOT EXISTS user_sizes_owner_label_key
  ON user_sizes (user_id, lower(btrim(size_label)));

-- Owner reads: the profile list, newest last (order of declaration).
CREATE INDEX IF NOT EXISTS user_sizes_owner_idx
  ON user_sizes (user_id, created_at);