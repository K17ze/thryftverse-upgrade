-- Rollback for 381_return_case_evidence_identity.
--
-- Restates each case's attachments as the array the column used to hold, in
-- ordinal order. Blank entries the backfill never gave a row are not restorable:
-- they were dropped by design, and a rollback cannot reconstruct a thing the
-- record chose not to keep. Ids are lost with the rows, which is the honest cost
-- of reversing this migration — the capability it exists to serve (naming one
-- attachment) goes with it.

ALTER TABLE return_cases
  ADD COLUMN IF NOT EXISTS evidence_media_urls TEXT[] NOT NULL DEFAULT '{}';

UPDATE return_cases rc
   SET evidence_media_urls = COALESCE((
     SELECT array_agg(attachment.media_url ORDER BY attachment.ordinal)
     FROM return_case_evidence attachment
     WHERE attachment.return_case_id = rc.id
   ), '{}');

DROP INDEX IF EXISTS return_case_evidence_case_idx;
DROP TABLE IF EXISTS return_case_evidence;
