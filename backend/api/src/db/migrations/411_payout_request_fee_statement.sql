-- Persist the payout fee statement on the payout_requests row at write time.
--
-- Honesty contract:
--  - The payout POST states the fee it charged on its 201 response
--    (`fee: { amountGbp, currency }`). Before this migration that statement
--    existed only in the response: an idempotent replay, the 23505
--    concurrent-loser replay, and the unknown-outcome lookup-by-key
--    acknowledgement could never restate it, because the row stored nothing.
--    The fee is now written onto the row in the same transaction as the
--    insert, so every replay and lookup re-states the statement the request
--    was actually charged.
--  - Both columns are NULLABLE on purpose. NULL means the row predates the
--    statement (written before this migration): the receipt renders no fee
--    line for those rows — fail-closed, never a fabricated zero (AGENTS.md
--    §37.5). A row written after this migration always carries the statement.
--  - The value stored today is zero: the payout rail charges no fee. This
--    migration makes the STATEMENT durable and restatable, not the pricing.
ALTER TABLE payout_requests
  ADD COLUMN IF NOT EXISTS fee_amount_gbp NUMERIC(12, 2) CHECK (fee_amount_gbp >= 0),
  ADD COLUMN IF NOT EXISTS fee_currency TEXT CHECK (fee_currency IS NULL OR char_length(fee_currency) = 3);