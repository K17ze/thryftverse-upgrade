-- Rollback for 412_live_session_summaries.
-- Drops the persisted session-summary record; the seller surface falls back
-- to its pre-412 behaviour (the end event's ephemeral numbers only, no
-- re-openable history) and the summaries read route reports no rows.
DROP TABLE IF EXISTS live_session_summaries;