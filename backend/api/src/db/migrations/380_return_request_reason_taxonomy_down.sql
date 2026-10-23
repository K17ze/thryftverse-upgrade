-- 380_return_request_reason_taxonomy_down.sql
--
-- The forward pass changed stored values, not schema, so this cannot undo it: the
-- rows whose `reason` was the constant 'return' no longer hold that constant, and
-- nothing here can recover what was never recorded. Rolling back returns the column
-- comment and leaves the data normalised — which is the safe direction, because
-- `reason` is NOT NULL and every value it now holds is one the application can read.
--
-- Removing the vocabulary from the code is a separate act: RETURN_REQUEST_REASONS in
-- routes/returns.ts is what asks for this column to hold a code, and it stays the
-- single place the list is written.

COMMENT ON COLUMN return_cases.reason IS
  'Free-text return reason as supplied by the requesting client. No controlled '
  'vocabulary is enforced at the storage layer before 380.';
