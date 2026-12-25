-- Rollback for 421_wanted_items.sql.
--
-- Drops the "In Search Of" demand-capture table. The follow-up response
-- flow (seller answers a request, buyer is notified) has not landed yet, so
-- no dependent rows exist; the drop is clean.

DROP TABLE IF EXISTS wanted_items;