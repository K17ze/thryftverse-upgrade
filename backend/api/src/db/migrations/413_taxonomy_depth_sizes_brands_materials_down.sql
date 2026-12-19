-- 413 down: revert the taxonomy depth seed and the size_system column.
-- Restores the exact 171 state: 39 brands with 'Other' at sort_order 38,
-- the original levis/stussy synonym sets, no materials, 12 flat sizes,
-- no cars/yachts subcategories.

DELETE FROM taxonomy_nodes
WHERE id IN (
  -- sizes
  'size-3xl', 'size-uk-7', 'size-uk-9', 'size-uk-11', 'size-uk-14', 'size-uk-16', 'size-uk-18',
  'size-us-2', 'size-us-4', 'size-us-6', 'size-us-8', 'size-us-10',
  'size-eu-39', 'size-eu-40', 'size-eu-41', 'size-eu-42', 'size-eu-43', 'size-eu-44',
  'size-waist-28', 'size-waist-30', 'size-waist-32', 'size-waist-34',
  'size-waist-36', 'size-waist-38', 'size-waist-40', 'size-waist-42',
  -- cars / yachts subcategories
  'cars-luxury', 'cars-sports', 'cars-classic', 'cars-electric',
  'yachts-motor', 'yachts-sailing', 'yachts-classic',
  -- materials
  'material-leather', 'material-suede', 'material-denim', 'material-cotton',
  'material-cashmere', 'material-wool', 'material-silk', 'material-linen',
  'material-nylon', 'material-polyester', 'material-canvas', 'material-shearling',
  'material-silver', 'material-gold', 'material-18k-gold', 'material-stainless-steel',
  -- brands
  'brand-lacoste', 'brand-tommy-hilfiger', 'brand-calvin-klein', 'brand-armani',
  'brand-superdry', 'brand-fred-perry', 'brand-barbour', 'brand-dr-martens',
  'brand-timberland', 'brand-champion', 'brand-canada-goose', 'brand-moncler',
  'brand-michael-kors', 'brand-coach', 'brand-fendi', 'brand-celine'
);

UPDATE taxonomy_nodes SET sort_order = 38 WHERE id = 'brand-other' AND sort_order = 55;
UPDATE taxonomy_nodes SET synonyms = '["levi", "levis"]'::jsonb WHERE id = 'brand-levis';
UPDATE taxonomy_nodes SET synonyms = '[]'::jsonb WHERE id = 'brand-stussy';
UPDATE taxonomy_nodes SET synonyms = '[]'::jsonb WHERE id = 'size-xxl';
UPDATE taxonomy_nodes SET size_system = NULL WHERE type = 'size';

ALTER TABLE taxonomy_nodes DROP CONSTRAINT IF EXISTS taxonomy_nodes_size_system_check;
ALTER TABLE taxonomy_nodes DROP COLUMN IF EXISTS size_system;
