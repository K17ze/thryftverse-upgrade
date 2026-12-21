-- 419 down: remove the colour vocabulary rows.
-- The attribute registry keeps accepting free text — nothing else is lost.

DELETE FROM taxonomy_nodes
WHERE type = 'colour';