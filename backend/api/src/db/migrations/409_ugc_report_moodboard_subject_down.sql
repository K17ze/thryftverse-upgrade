-- Down migration for 409_ugc_report_moodboard_subject.sql
-- Restores the 323 five-subject CHECK. A rollback with moodboard reports
-- already filed would violate the constraint, so the rows go first.

DELETE FROM ugc_report_evidence
  WHERE report_id IN (SELECT id FROM ugc_reports WHERE subject_type = 'moodboard');

DELETE FROM safety_notices
  WHERE subject_snapshot->>'subjectType' = 'moodboard';

DELETE FROM ugc_reports WHERE subject_type = 'moodboard';

ALTER TABLE ugc_reports
  DROP CONSTRAINT IF EXISTS ugc_reports_subject_type_check;

ALTER TABLE ugc_reports
  ADD CONSTRAINT ugc_reports_subject_type_check
  CHECK (subject_type IN (
    'look',
    'look_comment',
    'poster',
    'moodboard_comment',
    'listing_qa'
  ));
