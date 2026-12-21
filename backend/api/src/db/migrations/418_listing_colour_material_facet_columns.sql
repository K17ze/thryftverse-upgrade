-- 418: First-class colour + material facet dimensions.
--
-- The catalogue's filter engine (lib/listingPredicates.ts) only ever facet-
-- aggregated three dimensions — brand, size, condition — because colour and
-- material had no column to aggregate: both live inside listings.attributes
-- JSONB as free text (COLOUR_CONSTRAINT / MATERIAL_CONSTRAINT, migration
-- 328's registry). Consequences observed on the web:
--
--   1. The Colour refinement group was a CLIENT-SIDE heuristic — word-
--      boundary matching of a colour vocabulary against title + description
--      (web filterTypes.listingColourNames). It never read the seller's
--      declared attribute, its counts described only the loaded page, and
--      pagination could shrink them silently.
--   2. Material had no facet at all, although migration 413 seeded the
--      secondhand-market material vocabulary and declared "a later wave
--      tightens the constraint" — this is that wave's data foundation.
--   3. /search/facets could not count colour/material because the shared
--      predicate builder had no dimension for them.
--
-- WHY GENERATED COLUMNS, NOT WRITE-PATH CHANGES:
--   listings.attributes is written by six mutation paths (seller upsert,
--   PATCH, clone, bulk import, draft resume, catalogue import). Adding a
--   hand-maintained column to each would be six chances to drift. A STORED
--   generated column keeps attributes the ONE write target — Postgres
--   recomputes the projection on every write, and the ALTER backfills every
--   legacy row (including free-text values that predate the vocabulary)
--   automatically. The expression is immutable (jsonb ->> + btrim/lower/
--   NULLIF are all immutable), so STORED is legal.
--
-- Value shape: lowercased + trimmed, '' collapsed to NULL by NULLIF so the
-- facet aggregate's blank-value guard (BTRIM <> '') sees a single empty
-- representation. Facet matching is EXACT on these columns (see
-- listingFacetValuePredicate): they are a normalised vocabulary, and a
-- substring match ("black" inside "blackout denim") would overclaim.
--
-- Indexes are partial — only rows that declare the attribute are indexed,
-- which keeps them small while the declaration rate is modest.

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS colour TEXT
  GENERATED ALWAYS AS (NULLIF(btrim(lower(attributes ->> 'colour')), '')) STORED;

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS material TEXT
  GENERATED ALWAYS AS (NULLIF(btrim(lower(attributes ->> 'material')), '')) STORED;

CREATE INDEX IF NOT EXISTS listings_colour_idx
  ON listings (colour)
  WHERE colour IS NOT NULL;

CREATE INDEX IF NOT EXISTS listings_material_idx
  ON listings (material)
  WHERE material IS NOT NULL;