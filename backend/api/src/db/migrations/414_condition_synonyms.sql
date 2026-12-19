-- 414: Condition vocabulary synonyms — wave 80 write-path convergence.
--
-- The four canonical conditions (migration 171) are the marketplace's only
-- condition vocabulary, but free text arrives from three directions:
--
--   1. the listing write path (POST /listings, PATCH, batch edit, sync,
--      clone) normalises free-text condition through name + synonyms
--      (lib/taxonomyValidation.ts — wired wave 80),
--   2. the catalogue-import seller_package path resolves the CSV condition
--      column through the same vocabulary (mapping/catalog/conditionMapping.ts),
--   3. used-market labels ('Used - Very good', 'Fair') are the genuinely
--      different words every external platform prints for these tiers.
--
-- Migration 413 established the synonym rule this follows: synonyms are added
-- only where the words genuinely differ — case/accent variants are the
-- resolver's job, not data. These rows are exactly that: the used-market
-- spellings that mean a canonical tier and nothing else.
--
-- ANTI-UPGRADE RULE (why 'new' is deliberately NOT a synonym):
--   'New' alone is ambiguous between 'New with tags' and new-without-tags —
--   eBay condition 1500 ('New other') maps to 'Very good', never NWT
--   (mapping/catalog/conditionMapping.ts). Converging a bare 'new' to
--   'New with tags' would be a silent condition upgrade on a material
--   claim, so it is refused at the vocabulary level. Every synonym here is
--   rank-neutral or a downgrade toward the canonical scale:
--     'excellent'  → Very good   (no tier exists above Very good but NWT)
--     'acceptable' → Satisfactory (same tier, different word)
--     'fair'       → Satisfactory (eBay 6000 already maps here)
--
-- Idempotent: plain UPDATEs of the synonyms column.

UPDATE taxonomy_nodes SET synonyms = '["nwt", "with tags"]'::jsonb
 WHERE id = 'condition-new-with-tags';

UPDATE taxonomy_nodes SET synonyms = '["very good condition", "used - very good", "excellent"]'::jsonb
 WHERE id = 'condition-very-good';

UPDATE taxonomy_nodes SET synonyms = '["good condition", "used - good"]'::jsonb
 WHERE id = 'condition-good';

UPDATE taxonomy_nodes SET synonyms = '["fair", "used - fair", "acceptable"]'::jsonb
 WHERE id = 'condition-satisfactory';
