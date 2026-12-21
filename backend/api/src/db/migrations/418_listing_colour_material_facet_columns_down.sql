-- 418 down: drop the derived facet columns and their indexes.
-- listings.attributes remains the source of truth — nothing else is lost.

DROP INDEX IF EXISTS listings_material_idx;
DROP INDEX IF EXISTS listings_colour_idx;

ALTER TABLE listings
  DROP COLUMN IF EXISTS material;

ALTER TABLE listings
  DROP COLUMN IF EXISTS colour;