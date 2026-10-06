-- Rollback for migration 356: drop the listing_events engagement ledger.
DROP TABLE IF EXISTS listing_events;
