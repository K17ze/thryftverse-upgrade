-- Rollback for 422_wanted_item_responses.sql.
--
-- Drops the "In Search Of" answer records. The wanted_items table (421) and its
-- browse/match routes are untouched — a rollback returns the demand board to
-- its round-20 state (post + browse + match, no seller answers yet).

DROP TABLE IF EXISTS wanted_item_responses;