-- Rollback for 383_coown_syndicates.sql
--
-- Drops the syndicate tables in dependency order (history and money rows
-- first, then membership, then the pool). All five tables are
-- CREATE TABLE IF NOT EXISTS additions with no backfill into existing
-- tables, so a rollback needs no guards beyond the drops themselves.

DROP TABLE IF EXISTS coown_syndicate_executions;
DROP TABLE IF EXISTS coown_syndicate_withdrawals;
DROP TABLE IF EXISTS coown_syndicate_contributions;
DROP TABLE IF EXISTS coown_syndicate_members;
DROP TABLE IF EXISTS coown_syndicates;
