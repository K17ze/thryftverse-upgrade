-- 419: Colour vocabulary — the declared-facet wave's seller-side foundation.
--
-- Migration 413 projected listings.attributes colour/material into queryable
-- generated columns and seeded the MATERIAL vocabulary (16 rows), noting the
-- CHECK has always allowed type='colour' with zero rows seeded in the DB.
-- The mobile taxonomy seed (frontend/src/contracts/taxonomy.ts colourNodes)
-- already carried 18 colour rows client-side; the DB half stayed empty while:
--
--   1. the write-path normaliser (lib/taxonomyValidation.ts) converges
--      category/condition/size/brand against taxonomy_nodes but NOT the
--      attributes map — 'Navy' / 'navy' / 'Navy Blue' / 'navy blue' all
--      store verbatim and split the listings.colour facet into near-duplicate
--      options;
--   2. the suggestion layer carried its own hardcoded colour lists (the
--      backend's `knownColors`, mobile aiListingApi's COLOR_KEYWORDS) that
--      the vocabulary cannot confirm — the exact drift waves 80/81/88 closed
--      for brand and condition;
--   3. the composer's attribute pickers offered enums from the registry but
--      free text for colour/material — a seller could never be steered onto
--      a value the facet would actually count.
--
-- This migration seeds the colour vocabulary into the DB — the 18 rows the
-- mobile seed already carried (ids and sortOrder identical, so the two
-- vocabularies stay 1:1) plus three the facet work surfaced (Teal, Gold,
-- Multicolour — the seed mirror picks them up in the same wave) — and the
-- synonyms that fold the documented drift spellings ('gray' → Grey,
-- 'maroon' → Burgundy, 'navy blue' → Navy, …).
--
-- It changes NO validation — the attribute registry still accepts free text
-- (lenient by contract, migration 328's rule); the rows are the vocabulary
-- the read-path normaliser, the suggestion layer and the composer pickers
-- converge onto. Unrecognised values keep passing through verbatim: the
-- marketplace is open, and a normaliser that rejects would be a product
-- decision this wave does not make.
--
-- display_key carries the hyphenated slug form ('navy-blue') so the
-- composer can carry a stable value while the display name stays title-case.

INSERT INTO taxonomy_nodes (id, name, display_key, type, parent_id, sort_order, synonyms) VALUES
  ('colour-black',        'Black',        'black',        'colour', NULL, 0,  '["jet black", "true black"]'::jsonb),
  ('colour-white',        'White',        'white',        'colour', NULL, 1,  '["off-white", "off white"]'::jsonb),
  ('colour-navy',         'Navy',         'navy',         'colour', NULL, 2,  '["navy blue", "dark blue"]'::jsonb),
  ('colour-blue',         'Blue',         'blue',         'colour', NULL, 3,  '["royal blue", "light blue", "sky blue"]'::jsonb),
  ('colour-red',          'Red',          'red',          'colour', NULL, 4,  '["scarlet", "fire red"]'::jsonb),
  ('colour-green',        'Green',        'green',        'colour', NULL, 5,  '["bottle green", "forest green"]'::jsonb),
  ('colour-brown',        'Brown',        'brown',        'colour', NULL, 6,  '["chocolate"]'::jsonb),
  ('colour-beige',        'Beige',        'beige',        'colour', NULL, 7,  '["nude", "sand"]'::jsonb),
  ('colour-grey',         'Grey',         'grey',         'colour', NULL, 8,  '["gray", "charcoal", "heather grey"]'::jsonb),
  ('colour-cream',        'Cream',        'cream',        'colour', NULL, 9,  '["ivory"]'::jsonb),
  ('colour-olive',        'Olive',        'olive',        'colour', NULL, 10, '["khaki", "army green"]'::jsonb),
  ('colour-burgundy',     'Burgundy',     'burgundy',     'colour', NULL, 11, '["maroon", "wine", "oxblood"]'::jsonb),
  ('colour-pink',         'Pink',         'pink',         'colour', NULL, 12, '["blush", "hot pink"]'::jsonb),
  ('colour-yellow',       'Yellow',       'yellow',       'colour', NULL, 13, '["mustard"]'::jsonb),
  ('colour-orange',       'Orange',       'orange',       'colour', NULL, 14, '["rust", "terracotta"]'::jsonb),
  ('colour-purple',       'Purple',       'purple',       'colour', NULL, 15, '["lilac", "lavender", "violet"]'::jsonb),
  ('colour-khaki',        'Khaki',        'khaki',        'colour', NULL, 16, '[]'::jsonb),
  ('colour-tan',          'Tan',          'tan',          'colour', NULL, 17, '["camel"]'::jsonb),
  ('colour-teal',         'Teal',         'teal',         'colour', NULL, 18, '["turquoise"]'::jsonb),
  ('colour-gold',         'Gold',         'gold',         'colour', NULL, 19, '["metallic gold"]'::jsonb),
  ('colour-multicolour',  'Multicolour',  'multicolour',  'colour', NULL, 20, '["multi", "multicolor", "colourful", "colorful"]'::jsonb)
ON CONFLICT (id) DO NOTHING;