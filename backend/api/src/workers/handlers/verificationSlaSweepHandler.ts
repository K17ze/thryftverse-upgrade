/**
 * VerificationRecord SLA sweep handler (O3 — verification-record-spec §3.5).
 *
 * Periodic sweep over `verification_records`:
 *   1. marks `sla_breached_at` on remote_check records past `sla_due_at`
 *      (breach is marked + notified, never auto-failed — same posture as
 *      slaEscalationHandler);
 *   2. closes expired 72h buyer-decision windows → `auto_refund` →
 *      `rejected` + engages the existing refund machinery;
 *   3. heals orphan `orders.verification_requested` flags that never got a
 *      durable record (self-heals the pre-355 Redis-only failure mode).
 *
 * All writes are dedup-keyed and SKIP LOCKED — re-runs and concurrent
 * schedulers are safe. Party notifications fan out post-commit through the
 * canonical user-notification queue.
 */
import { db } from '../../db/pool.js';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { queueUserNotification } from '../../lib/workerRuntime.js';
import {
  runVerificationSlaSweep,
  type VerificationSlaSweepResult,
} from '../../lib/verificationRecord.js';

export interface VerificationSlaSweepJobData {
  reason: 'scheduled' | 'manual';
  batchSize?: number;
}

export type VerificationSlaSweepHandlerDeps = {
  /** Injectable for tests — defaults to the shared db singleton. */
  db?: typeof db;
  /** Injectable for tests — defaults to the canonical queue. */
  queueNotificationFn?: typeof queueUserNotification;
};

export async function processVerificationSlaSweep(
  job: VerificationSlaSweepJobData = { reason: 'scheduled' },
  deps: VerificationSlaSweepHandlerDeps = {},
): Promise<VerificationSlaSweepResult | null> {
  const pool = deps.db ?? db;
  const queueNotification = deps.queueNotificationFn ?? queueUserNotification;
  const batchSize = job.batchSize ?? 200;

  logger.info(
    { reason: job.reason, batchSize },
    '[verificationSlaSweepHandler] starting verification SLA sweep',
  );

  const result = await runVerificationSlaSweep(pool, {
    batchSize,
    slaBusinessDays: config.verificationSlaBusinessDays,
  });
  if (result === null) {
    logger.debug('[verificationSlaSweepHandler] verification tables absent — skipping');
    return null;
  }

  // Post-commit party notifications — deduped per (event, record, user).
  for (const n of result.notifications) {
    try {
      await queueNotification({
        userId: n.userId,
        title:
          n.kind === 'sla_breached'
            ? 'Verification is taking longer than promised'
            : 'Verification refund initiated',
        body:
          n.kind === 'sla_breached'
            ? "The item check has passed its promised deadline — we're on it."
            : 'The buyer decision window closed without a response — a full refund has been initiated.',
        eventType: n.eventType,
        payload: { orderId: n.orderId, verificationRecordId: n.recordId },
        idempotencyKey: `${n.eventType}:${n.recordId}:${n.userId}`,
        route: { name: 'order_detail', orderId: n.orderId },
      });
    } catch (error) {
      logger.warn(
        { err: error, recordId: n.recordId, userId: n.userId },
        '[verificationSlaSweepHandler] notification fan-out failed',
      );
    }
  }

  logger.info(
    {
      reason: job.reason,
      breached: result.breachedRecordIds.length,
      autoRefunded: result.autoRefundedRecordIds.length,
      healed: result.healedOrderIds.length,
    },
    '[verificationSlaSweepHandler] verification SLA sweep completed',
  );
  return result;
}
