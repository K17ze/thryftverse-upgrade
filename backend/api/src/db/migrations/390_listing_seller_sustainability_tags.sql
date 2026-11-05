-- Seller-declared sustainability tags are listing facts authored by the
-- seller. They are distinct from sustainability_grade, which is computed
-- from platform evidence and remains unchanged by this column.
ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS sustainability_tags TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE listings
  ADD CONSTRAINT listings_sustainability_tags_allowed_check
  CHECK (sustainability_tags <@ ARRAY[
    'pre-loved', 'vintage', 'sustainable-brand', 'upcycled', 'plastic-free-packaging'
  ]::TEXT[]);

COMMENT ON COLUMN listings.sustainability_tags IS
  'Seller-declared sustainability tags. Not verified and not used to compute sustainability_grade.';
