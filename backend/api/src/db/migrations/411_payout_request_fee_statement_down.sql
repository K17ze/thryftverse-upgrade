-- Rollback for 411_payout_request_fee_statement.sql.
-- Drops the persisted fee statement; the API falls back to its pre-411
-- behaviour (the statement lives only in the 201 response, replays and
-- lookups carry no fee).
ALTER TABLE payout_requests
  DROP COLUMN IF EXISTS fee_currency,
  DROP COLUMN IF EXISTS fee_amount_gbp;