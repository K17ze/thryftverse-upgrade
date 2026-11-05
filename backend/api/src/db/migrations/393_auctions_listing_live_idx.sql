-- 393_auctions_listing_live_idx.sql
--
-- `auctions` never had an index on listing_id: 003_market_commerce.sql
-- created the column as a FK (ON DELETE CASCADE), and PostgreSQL does not
-- index the referencing side of a foreign key automatically. Meanwhile every
-- listing read joins the live auction by listing_id —
-- src/index.ts listing detail/feed projections, routes/searchExtended.ts,
-- routes/feed.ts and routes/users.ts all use
--   LEFT JOIN auctions live_a ON live_a.listing_id = l.id AND live_a.status = 'live'
-- so each of those reads paid a sequential scan of auctions. The existing
-- auctions_status_idx (status, starts_at, ends_at) cannot serve a listing_id
-- probe: wrong leading column.
--
-- Partial on status = 'live' because that is the predicate every listing read
-- joins with; upcoming/ended/awaiting_payment rows never participate in the
-- lookup and would only bloat the index.
--
-- CREATE INDEX CONCURRENTLY (not the transactional default) so deploying this
-- migration does not hold an ACCESS EXCLUSIVE lock on auctions while the index
-- builds — auctions is read on every catalogue page containing an auction.
-- db/migrate.ts runs a migration outside BEGIN/COMMIT when the file carries
-- the `-- @noTransaction` marker (see NO_TRANSACTION_MARKER there), which is
-- exactly what CONCURRENTLY requires; 122_postgres_tuning.sql uses the same
-- escape hatch for ALTER SYSTEM. A failed concurrent build leaves an INVALID
-- index behind and `IF NOT EXISTS` would then skip it on re-run — recover with
--   REINDEX INDEX CONCURRENTLY auctions_listing_live_idx;
-- rather than dropping the index (a lock-free rebuild keeps the guard live).
--
-- @noTransaction

CREATE INDEX CONCURRENTLY IF NOT EXISTS auctions_listing_live_idx
  ON auctions (listing_id)
  WHERE status = 'live';
