-- 409: Public moodboards become reportable UGC subjects.
--
-- The polymorphic UGC surface (323) covers look, look_comment, poster,
-- moodboard_comment and listing_qa. A public board's own title, description
-- and cover had no report path — only the comments under it did — while the
-- store-compliance rule 323 was written for (all user-generated content must
-- be reportable, Apple guideline 1.2) applies to a board exactly as it applies
-- to a look. The CHECK is the gate: 'moodboard' must be admitted before the
-- route resolver can file one.

ALTER TABLE ugc_reports
  DROP CONSTRAINT IF EXISTS ugc_reports_subject_type_check;

ALTER TABLE ugc_reports
  ADD CONSTRAINT ugc_reports_subject_type_check
  CHECK (subject_type IN (
    'look',
    'look_comment',
    'poster',
    'moodboard',
    'moodboard_comment',
    'listing_qa'
  ));
