/**
 * Auction outbox drain handler (T2 / R3).
 *
 * Delivers rows staged in `auction_outbox` by the sweep passes and the
 * second-chance routes. Each row is one idempotent delivery unit:
 *
 *   - `delivery: 'realtime'`      → publishRealtimeEvent (seq/version
 *     envelope — subscribers already tolerate replay via gap recovery)
 *   - `delivery: 'notification'`  → queueUserNotification, whose
 *     (user_id, idempotency_key) upsert dedupes redelivery
 *
 * Claim semantics live in lib/auctionOutbox.ts (FOR UPDATE SKIP LOCKED +
 * processing lease + bounded backoff), mirroring the domain_outbox drain.
 *
 * Invocation sites (post-commit drain for latency):
 *   - sweepExpiredAuctions        — after the multi-pass COMMIT
 *   - POST .../second-chance/accept|decline — after their COMMIT
 * Crash recovery: processAuctionOutboxBatch rides the ~2s
 * domain_outbox_drain tick in the standalone worker process
 * (src/workers/index.ts handleOutboxDrainJob), and every auction_sweep
 * tick drains pending rows whether or not that tick produced any — so a
 * crash between COMMIT and drain is recovered at drain cadence, with the
 * sweep as the floor. Note: the API process's INLINE handleOutboxDrainJob
 * registration (src/index.ts, owned by another task) still drains only
 * domain_outbox — acceptable because production runs this standalone
 * process and the sweep tick drains regardless of where it executes.
 */
import { z } from 'zod';
import { db } from '../../db/pool.js';
import { logger } from '../../lib/logger.js';
import { publishRealtimeEvent } from '../../lib/realtime.js';
import { queueUserNotification } from '../../lib/workerRuntime.js';
import {
  type AuctionOutboxEvent,
  claimAuctionOutboxBatch,
  completeAuctionOutboxEvent,
  failAuctionOutboxEvent,
} from '../../lib/auctionOutbox.js';

export type AuctionOutboxDrainHandlerDeps = {
  /** Uses shared db singleton + worker runtime helpers. */
};

const realtimeDeliverySchema = z.object({
  delivery: z.literal('realtime'),
  topic: z.string().min(1),
  type: z.string().min(1),
  event: z.record(z.unknown()),
  seq: z.boolean().optional(),
  version: z.number().int().positive().optional(),
  userId: z.string().optional(),
  excludeUserIds: z.array(z.string()).optional(),
});

const notificationDeliverySchema = z.object({
  delivery: z.literal('notification'),
  notification: z.object({
    userId: z.string().min(1),
    title: z.string().min(1),
    body: z.string(),
    eventType: z.string().min(1),
    payload: z.record(z.unknown()).optional(),
    metadata: z.record(z.unknown()).optional(),
    route: z.record(z.unknown()).optional(),
    actorUserId: z.string().optional(),
    imageUrl: z.string().optional(),
    // Required at the producer boundary — it is the consumer-side dedupe
    // that keeps a redelivered row from double-notifying.
    idempotencyKey: z.string().min(1),
    forcePush: z.boolean().optional(),
  }),
});

const deliverySchema = z.discriminatedUnion('delivery', [
  realtimeDeliverySchema,
  notificationDeliverySchema,
]);

/**
 * Notification dispatch is a per-type switch, not a blind forward:
 * notificationContract.test.ts requires every queueUserNotification call
 * site to carry an explicit eventType literal registered in
 * NOTIFICATION_EVENT_TYPES / the V2 registry — an unknown staged type
 * fails loudly here (bounded retry → 'dead') instead of silently
 * delivering an untyped event.
 */
async function deliverStagedNotification(
  event: AuctionOutboxEvent,
  notification: z.infer<typeof notificationDeliverySchema>['notification'],
): Promise<void> {
  const base = {
    userId: notification.userId,
    title: notification.title,
    body: notification.body,
    payload: notification.payload,
    route: notification.route,
    actorUserId: notification.actorUserId,
    imageUrl: notification.imageUrl,
    idempotencyKey: notification.idempotencyKey,
    forcePush: notification.forcePush,
    metadata: { ...notification.metadata, outboxEventId: event.id },
  };
  switch (notification.eventType) {
    case 'auction_won':
      await queueUserNotification({ ...base, eventType: 'auction_won' });
      return;
    case 'auction_reserve_not_met':
      await queueUserNotification({ ...base, eventType: 'auction_reserve_not_met' });
      return;
    case 'auction_sold_awaiting_payment':
      await queueUserNotification({ ...base, eventType: 'auction_sold_awaiting_payment' });
      return;
    case 'auction_payment_expired':
      await queueUserNotification({ ...base, eventType: 'auction_payment_expired' });
      return;
    // G-03: scheduled-lot reminders emitted by the sweep's ending-soon
    // pass. Declared in NOTIFICATION_EVENT_TYPES + the V2 registry —
    // push maps through the auction_* prefix to auctionAlerts.
    case 'auction_ending_soon':
      await queueUserNotification({ ...base, eventType: 'auction_ending_soon' });
      return;
    // G-05: "Notify me" watchers are told when a scheduled lot opens.
    case 'auction_started':
      await queueUserNotification({ ...base, eventType: 'auction_started' });
      return;
    // G-04: losing bidders are told the result when the lot sells.
    case 'auction_lost':
      await queueUserNotification({ ...base, eventType: 'auction_lost' });
      return;
    default:
      throw new Error(
        `Unsupported auction outbox notification eventType: ${notification.eventType}`,
      );
  }
}

async function deliverAuctionOutboxEvent(event: AuctionOutboxEvent): Promise<void> {
  const delivery = deliverySchema.parse(event.payload);

  if (delivery.delivery === 'realtime') {
    await publishRealtimeEvent({
      topic: delivery.topic,
      type: delivery.type,
      payload: delivery.event,
      userId: delivery.userId,
      excludeUserIds: delivery.excludeUserIds,
      seq: delivery.seq,
      version: delivery.version,
    });
    return;
  }

  await deliverStagedNotification(event, delivery.notification);
}

/**
 * Claim and deliver one batch of staged auction lifecycle events.
 * Per-row failure fails only that row (bounded backoff → 'dead' at the
 * attempt ceiling); the rest of the batch still delivers. Returns the
 * number of rows claimed — matching processDomainOutboxBatch's contract.
 */
export async function processAuctionOutboxBatch(limit = 50): Promise<number> {
  const events = await claimAuctionOutboxBatch(db, limit);
  for (const event of events) {
    try {
      await deliverAuctionOutboxEvent(event);
      await completeAuctionOutboxEvent(db, event.id);
    } catch (error) {
      await failAuctionOutboxEvent(db, event.id, error);
      logger.error(
        { err: error, outboxEventId: event.id, eventType: event.eventType },
        'Auction outbox delivery failed',
      );
    }
  }
  return events.length;
}

/**
 * Post-commit drain wrapper for producers. Never throws — the transaction
 * is already committed, so a drain failure must not poison the caller's
 * success path; undelivered rows stay 'pending' for the next drain
 * invocation (next sweep tick, next second-chance route call, or the
 * dedicated drain job once registered in index.ts).
 */
export async function drainAuctionOutboxAfterCommit(context: string): Promise<void> {
  try {
    await processAuctionOutboxBatch();
  } catch (error) {
    logger.error(
      { err: error, context },
      'Auction outbox post-commit drain failed — rows stay pending for the next scheduled drain',
    );
  }
}
