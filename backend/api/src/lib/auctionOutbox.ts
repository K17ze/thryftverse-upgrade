/**
 * Auction lifecycle transactional outbox (T2 / R3).
 *
 * The auction sweep settles several passes inside ONE transaction and the
 * second-chance decline route advances the offer chain inside another.
 * Before this module, both emitted realtime events and queued user
 * notifications mid-transaction through the global pool — a later
 * ROLLBACK left visible "you won" notifications with no committed winner,
 * and a crash between COMMIT and publish lost the event entirely.
 *
 * Producers now append rows through the SAME transaction client, so the
 * outbox row commits or rolls back with the settlement it describes.
 * `processAuctionOutboxBatch` (workers/handlers/auctionOutboxDrainHandler.ts)
 * drains post-commit: producers invoke it immediately after COMMIT for
 * latency, the scheduled auction-sweep tick re-drains for crash recovery,
 * and `deduplication_key` (UNIQUE) makes replays collapse instead of
 * duplicating. Consumers tolerate redelivery: notification deliveries
 * carry stable `idempotencyKey`s that notification_events dedupes on
 * (user_id, idempotency_key); realtime deliveries ride the existing
 * seq/version envelope clients already gap-recover on.
 *
 * Table shape mirrors `domain_outbox` (migration 069). Auction lifecycle
 * transport gets its own table (migration 368) because the shared drain's
 * dispatcher throws on unknown event types — it would dead-letter every
 * auction row it managed to claim.
 */
import crypto from 'node:crypto';
import type { Pool } from 'pg';

/**
 * Minimal queryable — satisfied by Pool, PoolClient, and the narrower
 * `SweepClient` shape the sweep handler uses, so producers inside a
 * transaction can pass their tx client without a cast.
 */
type DbQueryable = {
  query: <T = any>(
    text: string,
    values?: any[],
  ) => Promise<{ rows: T[]; rowCount?: number | null }>;
};

/** A realtime publish staged inside the settlement transaction. */
export type AuctionRealtimeDelivery = {
  delivery: 'realtime';
  topic: string;
  type: string;
  /** The realtime payload (`payload` field of publishRealtimeEvent). */
  event: Record<string, unknown>;
  seq?: boolean;
  version?: number;
  userId?: string;
  excludeUserIds?: string[];
};

/**
 * A user notification staged inside the settlement transaction. The shape
 * is the `queueUserNotification` input verbatim — the drain validates it
 * and hands it to the real pipeline unchanged. `idempotencyKey` is
 * REQUIRED here: it is the consumer-side dedupe that makes a redelivered
 * row harmless.
 */
export type AuctionNotificationDelivery = {
  delivery: 'notification';
  notification: {
    userId: string;
    title: string;
    body: string;
    eventType: string;
    payload?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    route?: Record<string, unknown>;
    actorUserId?: string;
    imageUrl?: string;
    idempotencyKey: string;
    forcePush?: boolean;
  };
};

export type AuctionOutboxDelivery =
  | AuctionRealtimeDelivery
  | AuctionNotificationDelivery;

export interface AuctionOutboxEvent {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  eventVersion: number;
  payload: Record<string, unknown>;
  actorId: string | null;
  correlationId: string | null;
  causationId: string | null;
  idempotencyKey: string | null;
  deduplicationKey: string;
  attempts: number;
}

type AuctionOutboxRow = {
  id: string;
  aggregate_type: string;
  aggregate_id: string;
  event_type: string;
  event_version: number;
  payload: Record<string, unknown>;
  actor_id: string | null;
  correlation_id: string | null;
  causation_id: string | null;
  idempotency_key: string | null;
  deduplication_key: string;
  attempts: number;
};

function mapEvent(row: AuctionOutboxRow): AuctionOutboxEvent {
  return {
    id: row.id,
    aggregateType: row.aggregate_type,
    aggregateId: row.aggregate_id,
    eventType: row.event_type,
    eventVersion: row.event_version,
    payload: row.payload,
    actorId: row.actor_id,
    correlationId: row.correlation_id,
    causationId: row.causation_id,
    idempotencyKey: row.idempotency_key,
    deduplicationKey: row.deduplication_key,
    attempts: row.attempts,
  };
}

/**
 * Append one staged delivery to the auction outbox. MUST be called with
 * the transaction client that owns the settlement — passing the global
 * pool reintroduces the phantom-notification bug this table exists to
 * close.
 *
 * `ON CONFLICT (deduplication_key) DO NOTHING` semantics: a replayed
 * producer (retried decline, double-fired sweep tick) collapses onto the
 * already-staged row and returns its id. Mirrors appendDomainEvent's
 * no-op update so the RETURNING row is the pre-existing one.
 */
export async function appendAuctionOutboxEvent(
  db: DbQueryable,
  input: {
    aggregateId: string;
    /** Semantic event name (e.g. 'auction.awaiting_payment', 'auction_won'). */
    eventType: string;
    delivery: AuctionOutboxDelivery;
    /**
     * Stable identity for the logical emission — `rt:<type>:<auction>:<disc>`
     * for realtime, `nt:<notification idempotency key>` for notifications.
     */
    deduplicationKey: string;
    aggregateType?: string;
    actorId?: string | null;
    correlationId?: string | null;
    causationId?: string | null;
    eventVersion?: number;
  },
): Promise<string> {
  const id = `aevt_${crypto.randomUUID()}`;
  const notificationKey =
    input.delivery.delivery === 'notification'
      ? input.delivery.notification.idempotencyKey
      : null;
  const result = await db.query<{ id: string }>(
    `INSERT INTO auction_outbox (
       id, aggregate_type, aggregate_id, event_type, event_version,
       payload, actor_id, correlation_id, causation_id, idempotency_key,
       deduplication_key
     )
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11)
     ON CONFLICT (deduplication_key)
     DO UPDATE SET updated_at = auction_outbox.updated_at
     RETURNING id`,
    [
      id,
      input.aggregateType ?? 'auction',
      input.aggregateId,
      input.eventType,
      input.eventVersion ?? 1,
      JSON.stringify(input.delivery),
      input.actorId ?? null,
      input.correlationId ?? null,
      input.causationId ?? null,
      notificationKey ?? input.deduplicationKey,
      input.deduplicationKey,
    ],
  );
  // RETURNING always yields a row on Postgres; the fallback keeps
  // SQL-inspecting test doubles (which answer unknown statements with
  // empty rows) from crashing the caller.
  return result.rows[0]?.id ?? id;
}

/**
 * Claim a batch of pending auction outbox rows for delivery. Identical
 * lease/reap semantics to claimDomainOutboxBatch: rows stuck in
 * 'processing' past the lease (worker died between claim and outcome)
 * return to 'pending', or dead-letter at the same attempt ceiling — so a
 * crash-looping event cannot spin forever. Handlers must be idempotent: a
 * slow-but-alive worker can still have its claim reclaimed once the lease
 * expires.
 */
export async function claimAuctionOutboxBatch(
  db: Pool,
  limit = 50,
  staleProcessingLeaseMs = 10 * 60 * 1000,
): Promise<AuctionOutboxEvent[]> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE auction_outbox
       SET status = CASE WHEN attempts >= 10 THEN 'dead' ELSE 'pending' END,
           available_at = CASE
             WHEN attempts >= 10 THEN available_at
             ELSE NOW()
           END,
           locked_at = NULL,
           last_error = CASE
             WHEN attempts >= 10
               THEN 'processing lease expired; attempt ceiling reached'
             ELSE last_error
           END,
           updated_at = NOW()
       WHERE status = 'processing'
         AND locked_at IS NOT NULL
         AND locked_at < NOW() - ($1::double precision * INTERVAL '1 millisecond')`,
      [Math.max(1_000, staleProcessingLeaseMs)],
    );
    const result = await client.query<AuctionOutboxRow>(
      `WITH claimable AS (
         SELECT id
         FROM auction_outbox
         WHERE status = 'pending'
           AND available_at <= NOW()
         ORDER BY available_at ASC, created_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE auction_outbox events
       SET status = 'processing',
           attempts = attempts + 1,
           locked_at = NOW(),
           updated_at = NOW()
       FROM claimable
       WHERE events.id = claimable.id
       RETURNING
         events.id, events.aggregate_type, events.aggregate_id,
         events.event_type, events.event_version, events.payload,
         events.actor_id, events.correlation_id, events.causation_id,
         events.idempotency_key, events.deduplication_key, events.attempts`,
      [Math.max(1, Math.min(200, limit))],
    );
    await client.query('COMMIT');
    return result.rows.map(mapEvent);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function completeAuctionOutboxEvent(
  db: DbQueryable,
  eventId: string,
): Promise<void> {
  await db.query(
    `UPDATE auction_outbox
     SET status = 'completed',
         processed_at = NOW(),
         locked_at = NULL,
         last_error = NULL,
         updated_at = NOW()
     WHERE id = $1`,
    [eventId],
  );
}

export async function failAuctionOutboxEvent(
  db: DbQueryable,
  eventId: string,
  error: unknown,
): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  await db.query(
    `UPDATE auction_outbox
     SET status = CASE WHEN attempts >= 10 THEN 'dead' ELSE 'pending' END,
         available_at = CASE
           WHEN attempts >= 10 THEN available_at
           ELSE NOW() + (
             LEAST(900, CAST(POWER(2, GREATEST(0, attempts - 1)) AS INTEGER))
             * INTERVAL '1 second'
           )
         END,
         locked_at = NULL,
         last_error = $2,
         updated_at = NOW()
     WHERE id = $1`,
    [eventId, message.slice(0, 2_000)],
  );
}
