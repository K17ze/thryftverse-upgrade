-- Rollback for migration 345 — restores the superseded v1 article versions
-- (including their chunks) and removes the corrected v2 rows. Note this
-- reinstates the incorrect fee/claim-window claims; rollback is for
-- migration mechanics, not because v1 copy is desirable.

DELETE FROM support_article_chunks
WHERE article_version_id IN ('artv_fees_v2', 'artv_platform_charge_v2', 'artv_cancellation_v2');

DELETE FROM support_article_versions
WHERE id IN ('artv_fees_v2', 'artv_platform_charge_v2', 'artv_cancellation_v2');

UPDATE support_article_versions
SET effective_to = NULL
WHERE id IN ('artv_fees_v1', 'artv_platform_charge_v1', 'artv_cancellation_v1')
  AND effective_to IS NOT NULL;

INSERT INTO support_article_chunks (id, article_version_id, ordinal, text)
SELECT 'chunk_' || v.id || '_0', v.id, 0, v.title || E'\n\n' || v.body_markdown
FROM support_article_versions v
WHERE v.id IN ('artv_fees_v1', 'artv_platform_charge_v1', 'artv_cancellation_v1')
  AND NOT EXISTS (SELECT 1 FROM support_article_chunks c WHERE c.article_version_id = v.id);
