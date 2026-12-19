-- 413: Taxonomy depth — size families, cars/yachts subcategories, materials, brand expansion.
--
-- Wave 79 data foundation for the catalogue program. Migration 171 seeded the
-- flat vocabulary; three consumers had already outgrown it:
--
--   1. mapping/catalog/sizeMapping.ts routes source labels through
--      category-group maps (TOP/BOTTOM/SHOE/DRESS) whose canonical values
--      ('UK 7', 'EU 42', 'US 4', waist '28'–'42', '3XL') were NOT among the
--      12 seeded sizes — an orphaned grammar with no vocabulary to land in.
--   2. lib/categoryAttributes.ts (and both client categoryAttributes/policy
--      contracts) key seven cars/yachts subcategory ids ('cars-luxury',
--      'yachts-motor', …) that never existed as taxonomy rows, and the
--      backend listingCategoryPolicy knew neither the subcategories nor the
--      cars/yachts top-level fallbacks the frontend contract carries.
--   3. The CHECK constraint has always allowed type='material' but zero
--      material rows were seeded, so the declared-then-empty dimension stayed
--      empty while the attribute registry's free-text 'material' slot had no
--      vocabulary to converge on.
--
-- SIZE FAMILY MODEL — why a column, not parent rows:
--   The composer must route a listing's category to its size system (shoes
--   pick UK/EU, bottoms pick waist, dresses pick UK/US). Grouping sizes under
--   per-family parent nodes via parent_id was rejected: every consumer
--   (groupNodesByType, the template normaliser, the write-path normaliser)
--   treats every type='size' row as a selectable value, so a group row would
--   surface as a pickable size. The table has no metadata column, so the
--   least-invasive honest expression is one nullable, CHECKed column:
--   size_system. NULL means "unclassified" and legacy rows are backfilled
--   below, so no consumer ever sees an untagged size.
--   Domain: 'alpha' | 'uk' | 'us' | 'eu' | 'waist' — the canonical families
--   of sizeMapping.ts's SizeSystem (its 'numeric' is source-label detection,
--   not a canonical family: bare numerals are resolved per group by the
--   grammar before they ever reach the taxonomy).
--
-- BRAND SPELLING DECISION (one canonical display name per brand, recorded):
--   taxonomy_nodes.name is the canonical display name everywhere:
--     'Adidas' (not the 'adidas' stylisation listingIntelligence emits),
--     'Uniqlo' (not 'UNIQLO'), 'Stussy' (not 'Stüssy'), 'Celine' (the
--     brand's post-2018 spelling; 'Céline' rides as a synonym).
--   Variants that differ only by case, accent or punctuation need NO
--   synonym — lib/brandResolver.ts normalises NFKD/accent/case/punctuation,
--   so 'HERMÈS', 'hermes', "Levi's", 'levis', 'calvin-klein' all resolve.
--   Synonyms are added only where the words genuinely differ:
--     'levi strauss' (the corporate name secondhand listings use),
--     'céline' (accented spelling — the write-path normaliser is
--     case-fold-only, it does not strip accents),
--     'docs' (Dr. Martens' colloquial name),
--     'tommy' (the short form listingIntelligence maps),
--     'giorgio armani' (the full house name).
--
-- MATERIAL NOTE (for the attribute-registry work that follows):
--   lib/categoryAttributes.ts already declares an optional free-text
--   'material' attribute (MATERIAL_CONSTRAINT, maxLength 80) on the
--   apparel/shoes/bags/accessories/home/sports schemas, but it is a plain
--   string constraint — nothing enforces a vocabulary. These rows do not
--   change validation; they fix the declared-then-empty dimension so a
--   later wave can tighten the constraint to enum-over-taxonomy without a
--   data migration. Do not wire the composer to them here.

-- ── size_system column ─────────────────────────────────────────────────────

ALTER TABLE taxonomy_nodes
  ADD COLUMN IF NOT EXISTS size_system TEXT
  CONSTRAINT taxonomy_nodes_size_system_check
  CHECK (size_system IS NULL OR size_system IN ('alpha', 'uk', 'us', 'eu', 'waist'));

-- Backfill the 171 sizes so every seeded size row carries a system.
UPDATE taxonomy_nodes SET size_system = 'alpha'
WHERE id IN ('size-xxs', 'size-xs', 'size-s', 'size-m', 'size-l', 'size-xl', 'size-xxl', 'size-one-size');
UPDATE taxonomy_nodes SET size_system = 'uk'
WHERE id IN ('size-uk-6', 'size-uk-8', 'size-uk-10', 'size-uk-12');

-- ── Sizes: the families the orphaned sizeMapping grammar routes to ─────────
-- Canonical values mirror TOP/BOTTOM/SHOE/DRESS_SIZE_MAP exactly
-- (mapping/catalog/sizeMapping.ts). Waist rows are named as the bare
-- inch measure the grammar emits ('28'…'42'); the composer's waist-group
-- filter renders them under their category, so the bare name reads true.
-- '2XL'/'2x' ride as synonyms of XXL because that is what the grammar
-- collapses them to (TOP_SIZE_MAP['2XL'].canonical === 'XXL').
UPDATE taxonomy_nodes
   SET synonyms = '["2xl", "2x"]'::jsonb
 WHERE id = 'size-xxl';

INSERT INTO taxonomy_nodes (id, name, display_key, type, parent_id, sort_order, synonyms, size_system) VALUES
  ('size-3xl', '3XL', '3XL', 'size', NULL, 12, '[]'::jsonb, 'alpha'),
  ('size-uk-7', 'UK 7', 'UK 7', 'size', NULL, 13, '[]'::jsonb, 'uk'),
  ('size-uk-9', 'UK 9', 'UK 9', 'size', NULL, 14, '[]'::jsonb, 'uk'),
  ('size-uk-11', 'UK 11', 'UK 11', 'size', NULL, 15, '[]'::jsonb, 'uk'),
  ('size-uk-14', 'UK 14', 'UK 14', 'size', NULL, 16, '[]'::jsonb, 'uk'),
  ('size-uk-16', 'UK 16', 'UK 16', 'size', NULL, 17, '[]'::jsonb, 'uk'),
  ('size-uk-18', 'UK 18', 'UK 18', 'size', NULL, 18, '[]'::jsonb, 'uk'),
  ('size-us-2', 'US 2', 'US 2', 'size', NULL, 19, '[]'::jsonb, 'us'),
  ('size-us-4', 'US 4', 'US 4', 'size', NULL, 20, '[]'::jsonb, 'us'),
  ('size-us-6', 'US 6', 'US 6', 'size', NULL, 21, '[]'::jsonb, 'us'),
  ('size-us-8', 'US 8', 'US 8', 'size', NULL, 22, '[]'::jsonb, 'us'),
  ('size-us-10', 'US 10', 'US 10', 'size', NULL, 23, '[]'::jsonb, 'us'),
  ('size-eu-39', 'EU 39', 'EU 39', 'size', NULL, 24, '[]'::jsonb, 'eu'),
  ('size-eu-40', 'EU 40', 'EU 40', 'size', NULL, 25, '[]'::jsonb, 'eu'),
  ('size-eu-41', 'EU 41', 'EU 41', 'size', NULL, 26, '[]'::jsonb, 'eu'),
  ('size-eu-42', 'EU 42', 'EU 42', 'size', NULL, 27, '[]'::jsonb, 'eu'),
  ('size-eu-43', 'EU 43', 'EU 43', 'size', NULL, 28, '[]'::jsonb, 'eu'),
  ('size-eu-44', 'EU 44', 'EU 44', 'size', NULL, 29, '[]'::jsonb, 'eu'),
  ('size-waist-28', '28', '28', 'size', NULL, 30, '["28w", "w28"]'::jsonb, 'waist'),
  ('size-waist-30', '30', '30', 'size', NULL, 31, '["30w", "w30"]'::jsonb, 'waist'),
  ('size-waist-32', '32', '32', 'size', NULL, 32, '["32w", "w32"]'::jsonb, 'waist'),
  ('size-waist-34', '34', '34', 'size', NULL, 33, '["34w", "w34"]'::jsonb, 'waist'),
  ('size-waist-36', '36', '36', 'size', NULL, 34, '["36w", "w36"]'::jsonb, 'waist'),
  ('size-waist-38', '38', '38', 'size', NULL, 35, '["38w", "w38"]'::jsonb, 'waist'),
  ('size-waist-40', '40', '40', 'size', NULL, 36, '["40w", "w40"]'::jsonb, 'waist'),
  ('size-waist-42', '42', '42', 'size', NULL, 37, '["42w", "w42"]'::jsonb, 'waist')
ON CONFLICT (id) DO NOTHING;

-- ── Cars / Yachts subcategories ────────────────────────────────────────────
-- The seven ids lib/categoryAttributes.ts (and both client mirrors) already
-- key their schemas on. Seeded here so the taxonomy stops being the layer
-- that drifts: the attribute registry and the (updated) backend
-- listingCategoryPolicy resolve these ids to real rows.

INSERT INTO taxonomy_nodes (id, name, display_key, type, parent_id, sort_order, synonyms) VALUES
  ('cars-luxury', 'Luxury', 'cars-luxury', 'category', 'cars', 0, '[]'::jsonb),
  ('cars-sports', 'Sports', 'cars-sports', 'category', 'cars', 1, '[]'::jsonb),
  ('cars-classic', 'Classic', 'cars-classic', 'category', 'cars', 2, '[]'::jsonb),
  ('cars-electric', 'Electric', 'cars-electric', 'category', 'cars', 3, '[]'::jsonb),
  ('yachts-motor', 'Motor', 'yachts-motor', 'category', 'yachts', 0, '[]'::jsonb),
  ('yachts-sailing', 'Sailing', 'yachts-sailing', 'category', 'yachts', 1, '[]'::jsonb),
  ('yachts-classic', 'Classic', 'yachts-classic', 'category', 'yachts', 2, '[]'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- ── Materials ──────────────────────────────────────────────────────────────
-- Modest secondhand-market vocabulary. See the MATERIAL NOTE above: the
-- attribute registry still validates 'material' as free text; these rows
-- are the vocabulary a later wave tightens the constraint against.

INSERT INTO taxonomy_nodes (id, name, display_key, type, parent_id, sort_order, synonyms) VALUES
  ('material-leather', 'Leather', 'leather', 'material', NULL, 0, '[]'::jsonb),
  ('material-suede', 'Suede', 'suede', 'material', NULL, 1, '[]'::jsonb),
  ('material-denim', 'Denim', 'denim', 'material', NULL, 2, '[]'::jsonb),
  ('material-cotton', 'Cotton', 'cotton', 'material', NULL, 3, '[]'::jsonb),
  ('material-cashmere', 'Cashmere', 'cashmere', 'material', NULL, 4, '[]'::jsonb),
  ('material-wool', 'Wool', 'wool', 'material', NULL, 5, '[]'::jsonb),
  ('material-silk', 'Silk', 'silk', 'material', NULL, 6, '[]'::jsonb),
  ('material-linen', 'Linen', 'linen', 'material', NULL, 7, '[]'::jsonb),
  ('material-nylon', 'Nylon', 'nylon', 'material', NULL, 8, '[]'::jsonb),
  ('material-polyester', 'Polyester', 'polyester', 'material', NULL, 9, '[]'::jsonb),
  ('material-canvas', 'Canvas', 'canvas', 'material', NULL, 10, '[]'::jsonb),
  ('material-shearling', 'Shearling', 'shearling', 'material', NULL, 11, '[]'::jsonb),
  ('material-silver', 'Silver', 'silver', 'material', NULL, 12, '[]'::jsonb),
  ('material-gold', 'Gold', 'gold', 'material', NULL, 13, '[]'::jsonb),
  ('material-18k-gold', '18k Gold', '18k-gold', 'material', NULL, 14, '["18kt gold", "18k gold"]'::jsonb),
  ('material-stainless-steel', 'Stainless steel', 'stainless-steel', 'material', NULL, 15, '[]'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- ── Brands: UK/US secondhand-market expansion ──────────────────────────────
-- The 171 set (39 rows) stays intact; 'Other' moves to the tail so it keeps
-- its picker position. New rows continue sortOrder 39–54.

INSERT INTO taxonomy_nodes (id, name, display_key, type, parent_id, sort_order, synonyms) VALUES
  ('brand-lacoste', 'Lacoste', 'Lacoste', 'brand', NULL, 39, '[]'::jsonb),
  ('brand-tommy-hilfiger', 'Tommy Hilfiger', 'Tommy Hilfiger', 'brand', NULL, 40, '["tommy"]'::jsonb),
  ('brand-calvin-klein', 'Calvin Klein', 'Calvin Klein', 'brand', NULL, 41, '[]'::jsonb),
  ('brand-armani', 'Armani', 'Armani', 'brand', NULL, 42, '["giorgio armani"]'::jsonb),
  ('brand-superdry', 'Superdry', 'Superdry', 'brand', NULL, 43, '[]'::jsonb),
  ('brand-fred-perry', 'Fred Perry', 'Fred Perry', 'brand', NULL, 44, '[]'::jsonb),
  ('brand-barbour', 'Barbour', 'Barbour', 'brand', NULL, 45, '[]'::jsonb),
  ('brand-dr-martens', 'Dr. Martens', 'Dr. Martens', 'brand', NULL, 46, '["docs"]'::jsonb),
  ('brand-timberland', 'Timberland', 'Timberland', 'brand', NULL, 47, '[]'::jsonb),
  ('brand-champion', 'Champion', 'Champion', 'brand', NULL, 48, '[]'::jsonb),
  ('brand-canada-goose', 'Canada Goose', 'Canada Goose', 'brand', NULL, 49, '[]'::jsonb),
  ('brand-moncler', 'Moncler', 'Moncler', 'brand', NULL, 50, '[]'::jsonb),
  ('brand-michael-kors', 'Michael Kors', 'Michael Kors', 'brand', NULL, 51, '[]'::jsonb),
  ('brand-coach', 'Coach', 'Coach', 'brand', NULL, 52, '[]'::jsonb),
  ('brand-fendi', 'Fendi', 'Fendi', 'brand', NULL, 53, '[]'::jsonb),
  ('brand-celine', 'Celine', 'Celine', 'brand', NULL, 54, '["céline"]'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- 'Other' keeps its role as the picker tail.
UPDATE taxonomy_nodes SET sort_order = 55 WHERE id = 'brand-other' AND sort_order = 38;

-- Genuinely-different spellings only (case/accent/punctuation variants are
-- the resolver's job, not synonyms — see the header).
UPDATE taxonomy_nodes
   SET synonyms = '["levi", "levis", "levi strauss"]'::jsonb
 WHERE id = 'brand-levis';
UPDATE taxonomy_nodes
   SET synonyms = '["stüssy"]'::jsonb
 WHERE id = 'brand-stussy';
