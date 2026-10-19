-- Auction transactional outbox (T2 / R3).
--
-- The auction sweep settles multiple passes inside ONE transaction. Before
-- this table it emitted realtime events and queued winner/seller
-- notifications mid-transaction through the global pool — a later ROLLBACK
-- (e.g. a failing pass 2/3) left visible "you won" notifications with no
-- committed winner.
--
-- Producers (sweep passes, second-chance decline advance) now append rows
-- through the SAME transaction client, so the outbox row commits or rolls
-- back with the settlement. A deduplicating drain
-- (src/workers/handlers/auctionOutboxDrainHandler.ts) publishes post-commit,
-- claims with FOR UPDATE SKIP LOCKED, and retries with bounded backoff.
-- Consumers tolerate redelivery: notifications carry stable idempotency
-- keys and realtime events carry the seq/version envelope.
--
-- Shape mirrors `domain_outbox` (migration 069) — the shared drain cannot
-- claim these rows because its dispatcher throws on unknown event types,
-- so auction lifecycle transport gets its own queue rather than racing a
-- drain it would only fail in.

CREATE TABLE IF NOT EXISTS auction_outbox (
  id TEXT PRIMARY KEY,
  aggregate_type TEXT NOT NULL DEFAULT 'auction',
  aggregate_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_version INTEGER NOT NULL DEFAULT 1 CHECK (event_version > 0),
  payload JSONB NOT NULL,
  actor_id TEXT,
  correlation_id TEXT,
  causation_id TEXT,
  idempotency_key TEXT,
  deduplication_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS auction_outbox_pending_idx
  ON auction_outbox (available_at, created_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS auction_outbox_aggregate_idx
  ON auction_outbox (aggregate_type, aggregate_id, created_at DESC);

COMMENT ON TABLE auction_outbox IS
  'Auction lifecycle events written in-transaction by the sweep/second-chance flows, awaiting retryable post-commit delivery (realtime + notifications).';
