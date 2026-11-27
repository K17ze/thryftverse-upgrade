-- A seller answering a verification demand photographs a fact more than once: the
-- item from two angles, the serial plate, the packaging label. The demand carried
-- one `evidence_url`, so the app put the first photo in that column and wrote the
-- remaining URLs into `evidence_notes` as a sentence ("Evidence photos: url, url")
-- just to keep them. Structured evidence stored as prose: nothing could read it
-- back, and the answered demand showed the parties one photograph when several
-- had been submitted.
--
-- The array is the first-class form. `evidence_url` stays, and remains the first
-- entry of the array, so every existing row and every consumer that already
-- renders "the" evidence keeps working without guessing. This is the shape
-- 315_seller_standards_appeals.sql already uses for appeal evidence
-- (`evidence_urls TEXT[]`); the demand table is being brought to it rather than
-- given a second design.
ALTER TABLE coown_verification_demands
  ADD COLUMN IF NOT EXISTS evidence_urls TEXT[];

-- An answer that survives from before this column existed had exactly one
-- evidence URL. Recording it as a one-item array states what it already was.
UPDATE coown_verification_demands
   SET evidence_urls = ARRAY[evidence_url]
 WHERE evidence_url IS NOT NULL
   AND evidence_urls IS NULL;
