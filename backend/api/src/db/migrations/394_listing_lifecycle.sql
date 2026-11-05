-- 394_listing_lifecycle.sql
--
-- sellflow-v2 BE2 — listing lifecycle clone linkage + lifecycle-operation
-- idempotency (GAP.md wire contract; R4 audit items #1 "no relist or
-- sell-similar endpoint", #2 "no scheduled fixed-price listings", #9 "no
-- auto-relist").
--
--   listings.relisted_from_id TEXT → listings(id)
--       Relist lineage. POST /listings/:id/relist and the auto-relist path
--       write a NEW listing row whose relisted_from_id points at the
--       listing it was cloned from (eBay RELIST_ITEM grammar; our
--       terminal-status model clones rather than resurrecting, so the
--       linkage is what preserves honest provenance — GAP.md §
--       listing.relisted_from_id). NULL on every original listing and on
--       "sell similar" duplicates, which are new listings with no
--       continuity claim. listings.id is TEXT, so the column is TEXT —
--       the BE2 brief's `UUID` sketch predates that fact.
--       ON DELETE SET NULL: a hard-deleted parent must never orphan the
--       child's lineage column into a dangling reference (soft delete is
--       the norm, but the FK must survive a hard one).
--
--   listing_lifecycle_idempotency
--       Durable request receipts for the four lifecycle POSTs (relist,
--       duplicate, schedule, unschedule), mirroring
--       auction_transaction_idempotency (047): claim row first inside the
--       mutation transaction, store the response body before commit, replay
--       the stored response on a retried key. request_hash detects
--       same-key-different-payload conflicts.
--
-- Depends on: 001 (listings), 395 (the scheduled/auto-relist columns the
-- lifecycle endpoints write — this file does not create them and must not
-- collide with them).
--
-- Additive and backward compatible: the new column is nullable so existing
-- rows need no backfill; the new table is empty by construction.

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS relisted_from_id TEXT REFERENCES listings(id) ON DELETE SET NULL;

-- Partial: the overwhelming majority of rows are originals (NULL lineage),
-- so a full index would mostly index nothing. The index serves lineage
-- reads ("what was cloned from this listing") and relist-chain audits.
CREATE INDEX IF NOT EXISTS listings_relisted_from_idx
  ON listings (relisted_from_id)
  WHERE relisted_from_id IS NOT NULL;

COMMENT ON COLUMN listings.relisted_from_id IS
  'Relist lineage: the listing this row was cloned from by POST /listings/:id/relist or the auto-relist path. NULL on originals and on sell-similar duplicates.';

CREATE TABLE IF NOT EXISTS listing_lifecycle_idempotency (
  id BIGSERIAL PRIMARY KEY,
  idempotency_key TEXT NOT NULL,
  operation_type TEXT NOT NULL
    CHECK (operation_type IN ('relist', 'duplicate', 'schedule', 'unschedule')),
  -- The SOURCE listing the operation targeted (for relist/duplicate) or
  -- the listing being scheduled/unscheduled. Never the clone — the clone
  -- id lives inside response_body.
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_hash TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One claim per listing + user + operation + key: the same client key may
-- legitimately relist different listings or run different operations on
-- the same listing, matching the auction_transaction_idempotency
-- uniqueness convention (047).
CREATE UNIQUE INDEX IF NOT EXISTS listing_lifecycle_idempotency_key_idx
  ON listing_lifecycle_idempotency (listing_id, user_id, operation_type, idempotency_key);

CREATE INDEX IF NOT EXISTS listing_lifecycle_idempotency_created_idx
  ON listing_lifecycle_idempotency (created_at);
