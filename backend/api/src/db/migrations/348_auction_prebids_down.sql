-- 348_auction_prebids_down.sql
-- Reverses 348_auction_prebids.sql.

DROP TABLE IF EXISTS auction_prebids;

-- Clear any 'pre_bid' claims before restoring the narrower check.
DELETE FROM auction_transaction_idempotency WHERE operation_type = 'pre_bid';
ALTER TABLE auction_transaction_idempotency
  DROP CONSTRAINT IF EXISTS auction_transaction_idempotency_operation_type_check;
ALTER TABLE auction_transaction_idempotency
  ADD CONSTRAINT auction_transaction_idempotency_operation_type_check
  CHECK (operation_type IN ('bid', 'buy_now'));

-- Restore the AML event vocabulary — fails only if a 'pre_bid' alert
-- row still exists, which is audit history and should be resolved by
-- hand rather than deleted by a down migration.
ALTER TABLE aml_alerts
  DROP CONSTRAINT IF EXISTS aml_alerts_event_type_check;
ALTER TABLE aml_alerts
  ADD CONSTRAINT aml_alerts_event_type_check CHECK (
    event_type IN ('trade', 'bid', 'buy_now', 'deposit', 'withdrawal', 'transfer', 'manual')
  );
