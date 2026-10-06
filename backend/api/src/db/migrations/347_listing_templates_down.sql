-- Rollback for 347_listing_templates.
-- Dropping the table discards every saved template; nothing else references
-- it, so the drop is the complete rollback.
DROP TABLE IF EXISTS listing_templates;
