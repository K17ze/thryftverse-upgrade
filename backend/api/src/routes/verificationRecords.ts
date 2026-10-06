/**
 * VerificationRecord routes (O3 — verification-record-spec §3).
 *
 * The durable, dual-visible QC artefact surface behind the checkout
 * `verification_requested` flag. Domain logic lives in
 * lib/verificationRecord.ts — this module owns HTTP concerns only: party /
 * role gating, zod contract validation, and post-commit fan-out
 * (notifications + commerce cards) through injected deps so fixture tests
 * observe emissions without Redis.
 *
 * Party-facing — buyer and seller read the IDENTICAL report; inspector
 * identity reduces to { role: 'inspector' }, never a user id:
 *   GET  /orders/:orderId/verification
 *   POST /orders/:orderId/verification/accept          — buyer accepts a differs_* verdict
 *   POST /orders/:orderId/verification/request-refund  — buyer takes the refund path
 *
 * Inspector/ops-facing (role 'inspector' | 'ops' | 'admin' — the spec's
 * flagged role decision; no new auth subsystem):
 *   GET  /ops/verification/queue          — SLA-sorted worklist
 *   GET  /ops/verification/:recordId      — internal detail (inspector ids visible)
 *   POST /ops/verification/:recordId/claim
 *   PUT  /ops/verification/:recordId/checks
 *   POST /ops/verification/:recordId/verdict
 *   POST /ops/verification/sla-sweep      — manual trigger; same lib call as the worker
 *
 * Honesty constraints (spec): a verdict is refused while any required check
 * is unchecked; rejected records engage the EXISTING refund machinery via
 * initiateVerificationRefund (support ticket + refund_executions
 * pending_check), never a parallel flow; dispatch is only released by a
 * verified record or a buyer accept.
 */
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { config } from '../config.js';
import { appendDomainEvent } from '../lib/domainOutbox.js';
import {
  emitOrderCommerceCard,
  type EmitOrderCommerceCardInput,
} from '../lib/orderChatCards.js';
import { toJsonString, type DbQueryable } from '../lib/workerHelpers.js';
import {
  appendOrderVerificationEvent,
  appendVerificationRecordEvent,
  BUYER_DECISION_WINDOW_HOURS,
  getVerificationRecordById,
  getVerificationRecordForOrder,
  initiateVerificationRefund,
  listVerificationChecks,
  listVerificationEvents,
  recordVerificationTrustEvidence,
  runVerificationSlaSweep,
  seedVerificationChecks,
  STANDARD_VERIFICATION_CHECKS,
  toPartyVerificationView,
  VERIFICATION_TERMINAL_STATUSES,
  verificationTablesAvailable,
  type VerificationCheckRow,
  type VerificationRecordRow,
} from '../lib/verificationRecord.js';

/** workerRuntime owns the canonical notification queue. Imported lazily —
 *  the module instantiates the Redis singleton at load time, which must not
 *  run in unit tests that never queue a notification (pattern:
 *  routes/orderFulfilment.ts). */
type QueueUserNotificationFn = (input: {
  userId: string;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  eventType?: string;
  actorUserId?: string;
  imageUrl?: string;
  route?: Record<string, unknown>;
  idempotencyKey?: string;
  forcePush?: boolean;
}) => Promise<string | null>;

const queueUserNotificationLazy: QueueUserNotificationFn = async (input) => {
  const mod = await import('../lib/workerRuntime.js');
  return mod.queueUserNotification(input);
};

/** Looser-than-`typeof` test seam: stubs resolve with minimal results, so
 *  the dep contract is the card input with an intentionally ignored
 *  return. The production default is the real emitter. */
type EmitOrderCommerceCardFn = (
  input: EmitOrderCommerceCardInput,
) => Promise<unknown>;

export interface VerificationRecordRouteDeps {
  app: FastifyInstance;
  db: Pool;
  /** Injectable for tests — defaults to the canonical notification queue
   *  (lazy-imported workerRuntime.queueUserNotification). */
  queueUserNotificationFn?: QueueUserNotificationFn;
  /** Injectable for tests — defaults to the real commerce-card emitter. */
  emitOrderCommerceCardFn?: EmitOrderCommerceCardFn;
}

// ─── Auth + schemas ─────────────────────────────────────────────────────────

type AuthUser = { userId?: string; role?: string };

function authUserOf(request: FastifyRequest): AuthUser | undefined {
  return (request as FastifyRequest & { authUser?: AuthUser }).authUser;
}

/** Inspector work is an ops surface — the inspector pool, ops tooling and
 *  admins share one gate (spec §3 role flag; no new auth subsystem). */
const OPS_VERIFICATION_ROLES = new Set(['inspector', 'ops', 'admin']);

const orderIdParamsSchema = z.object({
  orderId: z.string().min(4).max(64),
});

const recordIdParamsSchema = z.object({
  recordId: z.string().min(4).max(80),
});

const checkItemSchema = z.object({
  checkCode: z.string().min(1).max(80),
  state: z.enum(['unchecked', 'pass', 'fail', 'not_applicable']),
  note: z.string().max(4000).nullish(),
  evidenceMediaIds: z.array(z.string().min(1).max(128)).max(32).optional(),
});

const checksBodySchema = z.object({
  items: z.array(checkItemSchema).min(1).max(50),
  /** Optional optimistic-concurrency guard against the record version. */
  version: z.number().int().positive().optional(),
});

const verdictBodySchema = z.object({
  verdict: z.enum(['matches', 'differs_acceptable', 'differs_drastically']),
  verdictNotes: z.string().max(4000).nullish(),
  authenticityResult: z
    .enum(['authentic', 'counterfeit', 'inconclusive'])
    .nullish(),
  method: z.enum(['ai_photo_triage', 'remote_expert', 'lab']).nullish(),
  methodDetail: z.record(z.unknown()).optional(),
  certificateId: z.string().min(4).max(128).nullish(),
});

const queueQuerySchema = z.object({
  status: z
    .enum([
      'requested',
      'in_triage',
      'in_review',
      'verdict_recorded',
      'verified',
      'rejected',
      'cancelled',
    ])
    .optional(),
  breached: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

const sweepBodySchema = z.object({
  batchSize: z.number().int().min(1).max(1000).optional(),
});

// ─── Shared reads ───────────────────────────────────────────────────────────

type OrderPartyRow = {
  id: string;
  buyer_id: string;
  seller_id: string;
  status: string;
  total_gbp: string | number | null;
};

const ORDER_PARTY_SELECT =
  `SELECT id, buyer_id, seller_id, status, total_gbp::text FROM orders WHERE id = $1 LIMIT 1`;

/** Resolve evidence refs (media_assets ids on check rows) to renderable
 *  urls — the canonical object-storage url first, the upload url as the
 *  receipt fallback. */
async function loadEvidenceMedia(
  client: DbQueryable,
  checks: VerificationCheckRow[],
): Promise<Map<string, { id: string; url: string | null }>> {
  const ids = [
    ...new Set(checks.flatMap((check) => check.evidence_media_ids ?? [])),
  ];
  const media = new Map<string, { id: string; url: string | null }>();
  if (ids.length === 0) {
    return media;
  }
  const result = await client.query<{ id: string; url: string | null }>(
    `SELECT id, COALESCE(canonical_url, original_object_url) AS url
     FROM media_assets
     WHERE id = ANY($1::text[])`,
    [ids],
  );
  for (const row of result.rows) {
    media.set(row.id, { id: row.id, url: row.url });
  }
  return media;
}

/** The dual-visible party view — identical payload for buyer and seller. */
async function partyVerificationView(
  client: DbQueryable,
  record: VerificationRecordRow,
) {
  const checks = await listVerificationChecks(client, record.id);
  const events = await listVerificationEvents(client, record.id);
  const evidenceMedia = await loadEvidenceMedia(client, checks);
  return toPartyVerificationView({ record, checks, events, evidenceMedia });
}

/**
 * Required-checklist completeness for the verdict gate. Missing catalogue
 * rows (checklist not yet seeded) count as unchecked — the standard five
 * checks are the contract, not just the rows that happen to exist.
 */
function incompleteRequiredCheckCodes(checks: VerificationCheckRow[]): string[] {
  const byCode = new Map(checks.map((check) => [check.check_code, check]));
  return STANDARD_VERIFICATION_CHECKS.filter((check) => check.required)
    .filter((check) => {
      const row = byCode.get(check.checkCode);
      return !row || row.state === 'unchecked';
    })
    .map((check) => check.checkCode);
}

export function registerVerificationRecordRoutes({
  app,
  db,
  queueUserNotificationFn = queueUserNotificationLazy,
  emitOrderCommerceCardFn = emitOrderCommerceCard,
}: VerificationRecordRouteDeps): void {
  // ─── GET /orders/:orderId/verification ─────────────────────────────────────
  app.get('/orders/:orderId/verification', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const { orderId } = orderIdParamsSchema.parse(request.params);

    const orderResult = await db.query<OrderPartyRow>(ORDER_PARTY_SELECT, [
      orderId,
    ]);
    const order = orderResult.rows[0];
    if (!order) {
      reply.code(404);
      return { ok: false, error: 'Order not found', code: 'ORDER_NOT_FOUND' };
    }
    const isParty =
      actor.role === 'admin'
      || actor.userId === order.buyer_id
      || actor.userId === order.seller_id;
    if (!isParty) {
      reply.code(403);
      return {
        ok: false,
        error: 'Forbidden: order access denied',
        code: 'FORBIDDEN',
      };
    }

    // Pre-migration tolerance: honest absence, same as 'not_requested'.
    if (!(await verificationTablesAvailable(db))) {
      return { ok: true, verification: null };
    }
    const record = await getVerificationRecordForOrder(db, orderId);
    if (!record) {
      return { ok: true, verification: null };
    }
    return { ok: true, verification: await partyVerificationView(db, record) };
  });

  // ─── POST /orders/:orderId/verification/accept ─────────────────────────────
  // Buyer accepts a differs_* verdict → verified + dispatch released.
  // Idempotent on replay; 409 when no decision window is open.
  app.post('/orders/:orderId/verification/accept', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const { orderId } = orderIdParamsSchema.parse(request.params);

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const order = (
        await client.query<OrderPartyRow>(`${ORDER_PARTY_SELECT} FOR UPDATE`, [
          orderId,
        ])
      ).rows[0];
      if (!order) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Order not found', code: 'ORDER_NOT_FOUND' };
      }
      // The decision window belongs to the buyer alone — not the seller,
      // not ops (spec: buyer-auth'd).
      if (order.buyer_id !== actor.userId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return {
          ok: false,
          error: 'Only the buyer can accept a verification verdict',
          code: 'FORBIDDEN',
        };
      }
      if (!(await verificationTablesAvailable(client))) {
        await client.query('ROLLBACK');
        reply.code(503);
        return {
          ok: false,
          error: 'Verification tables unavailable — run migration 355',
          code: 'VERIFICATION_UNAVAILABLE',
        };
      }
      const record = (
        await client.query<VerificationRecordRow>(
          `SELECT * FROM verification_records WHERE order_id = $1 LIMIT 1 FOR UPDATE`,
          [orderId],
        )
      ).rows[0];
      if (!record) {
        await client.query('ROLLBACK');
        reply.code(404);
        return {
          ok: false,
          error: 'No verification record for this order',
          code: 'VERIFICATION_NOT_FOUND',
        };
      }

      if (record.buyer_decision === 'accepted') {
        const view = await partyVerificationView(client, record);
        await client.query('COMMIT');
        return { ok: true, idempotent: true, verification: view };
      }
      if (record.buyer_decision !== null) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `A buyer decision is already recorded (${record.buyer_decision})`,
          code: 'VERIFICATION_DECISION_RECORDED',
        };
      }
      if (record.status !== 'verdict_recorded') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'No buyer decision window is open for this verification',
          code: 'VERIFICATION_NO_DECISION_WINDOW',
        };
      }

      await client.query(
        `UPDATE verification_records
         SET buyer_decision = 'accepted',
             buyer_decided_at = NOW(),
             status = 'verified',
             dispatch_released_at = COALESCE(dispatch_released_at, NOW()),
             version = version + 1,
             updated_at = NOW()
         WHERE id = $1
           AND status = 'verdict_recorded'
           AND buyer_decision IS NULL`,
        [record.id],
      );
      await appendVerificationRecordEvent(client, {
        recordId: record.id,
        eventType: 'buyer_accepted',
        actorId: actor.userId,
        actorKind: 'buyer',
        deduplicationKey: `buyer_accepted:${record.id}`,
        metadata: { orderId, verdict: record.verdict },
      });
      await appendVerificationRecordEvent(client, {
        recordId: record.id,
        eventType: 'dispatch_released',
        actorKind: 'system',
        deduplicationKey: `dispatch_released:${record.id}`,
        metadata: { reason: 'buyer_accepted' },
      });
      await appendOrderVerificationEvent(client, {
        orderId,
        eventType: 'order.verification_verified',
        actorId: actor.userId,
        deduplicationKey: `order.verification_verified:${record.id}`,
        metadata: {
          verificationRecordId: record.id,
          verdict: record.verdict,
          buyerDecision: 'accepted',
        },
      });
      await appendDomainEvent(client, {
        aggregateType: 'verification_record',
        aggregateId: record.id,
        eventType: 'order.verification.completed',
        payload: {
          orderId,
          verificationRecordId: record.id,
          status: 'verified',
          verdict: record.verdict,
          buyerDecision: 'accepted',
        },
        actorId: actor.userId,
        deduplicationKey: `order.verification.completed:${record.id}`,
      });

      const fresh = await getVerificationRecordById(client, record.id);
      const view = fresh ? await partyVerificationView(client, fresh) : null;
      await client.query('COMMIT');

      // Post-commit fan-out — card to the order thread + seller notice.
      if (record.order_id) {
        await emitOrderCommerceCardFn({
          orderId: record.order_id,
          stateType: 'order_verified',
          log: request.log,
        }).catch((error) => {
          request.log.warn(
            { err: error, orderId: record.order_id },
            'Failed to emit order_verified card after buyer accept',
          );
        });
        await queueUserNotificationFn({
          userId: order.seller_id,
          title: 'Verification accepted',
          body: 'The buyer accepted the verification findings — dispatch is released.',
          eventType: 'order_verification_verdict',
          payload: { orderId, verificationRecordId: record.id },
          idempotencyKey: `order_verification_accepted:${record.id}:${order.seller_id}`,
          route: { name: 'order_detail', orderId },
        }).catch((error) => {
          request.log.warn(
            { err: error, orderId },
            'Failed to queue verification-accepted notification',
          );
        });
      }

      return { ok: true, idempotent: false, verification: view };
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Client may already be released.
      }
      request.log.error({ err: error, orderId }, 'Verification accept failed');
      reply.code(500);
      return {
        ok: false,
        error: 'Verification accept failed',
        code: 'INTERNAL',
      };
    } finally {
      client.release();
    }
  });

  // ─── POST /orders/:orderId/verification/request-refund ─────────────────────
  // Buyer declines a differs_* verdict → rejected + the EXISTING refund
  // machinery engaged in-transaction (buyer_protection ticket +
  // refund_executions pending_check — never a parallel flow).
  app.post(
    '/orders/:orderId/verification/request-refund',
    async (request, reply) => {
      const actor = authUserOf(request);
      if (!actor?.userId) {
        reply.code(401);
        return { ok: false, error: 'Unauthorized' };
      }
      const { orderId } = orderIdParamsSchema.parse(request.params);

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const order = (
          await client.query<OrderPartyRow>(
            `${ORDER_PARTY_SELECT} FOR UPDATE`,
            [orderId],
          )
        ).rows[0];
        if (!order) {
          await client.query('ROLLBACK');
          reply.code(404);
          return {
            ok: false,
            error: 'Order not found',
            code: 'ORDER_NOT_FOUND',
          };
        }
        if (order.buyer_id !== actor.userId) {
          await client.query('ROLLBACK');
          reply.code(403);
          return {
            ok: false,
            error: 'Only the buyer can request a verification refund',
            code: 'FORBIDDEN',
          };
        }
        if (!(await verificationTablesAvailable(client))) {
          await client.query('ROLLBACK');
          reply.code(503);
          return {
            ok: false,
            error: 'Verification tables unavailable — run migration 355',
            code: 'VERIFICATION_UNAVAILABLE',
          };
        }
        const record = (
          await client.query<VerificationRecordRow>(
            `SELECT * FROM verification_records WHERE order_id = $1 LIMIT 1 FOR UPDATE`,
            [orderId],
          )
        ).rows[0];
        if (!record) {
          await client.query('ROLLBACK');
          reply.code(404);
          return {
            ok: false,
            error: 'No verification record for this order',
            code: 'VERIFICATION_NOT_FOUND',
          };
        }

        // Replay — the refund machinery is already engaged; never double it.
        if (
          record.buyer_decision === 'refund_requested'
          || record.buyer_decision === 'auto_refund'
        ) {
          const view = await partyVerificationView(client, record);
          await client.query('COMMIT');
          return { ok: true, idempotent: true, verification: view };
        }
        if (record.buyer_decision !== null) {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: `A buyer decision is already recorded (${record.buyer_decision})`,
            code: 'VERIFICATION_DECISION_RECORDED',
          };
        }
        if (record.status !== 'verdict_recorded') {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: 'No buyer decision window is open for this verification',
            code: 'VERIFICATION_NO_DECISION_WINDOW',
          };
        }

        await client.query(
          `UPDATE verification_records
           SET buyer_decision = 'refund_requested',
               buyer_decided_at = NOW(),
               status = 'rejected',
               version = version + 1,
               updated_at = NOW()
           WHERE id = $1
             AND status = 'verdict_recorded'
             AND buyer_decision IS NULL`,
          [record.id],
        );
        const refund = await initiateVerificationRefund(client, {
          orderId,
          recordId: record.id,
          buyerId: order.buyer_id,
          sellerId: order.seller_id,
          amountGbp: Number(order.total_gbp ?? 0),
          decision: 'refund_requested',
          verdict: record.verdict,
        });
        await appendVerificationRecordEvent(client, {
          recordId: record.id,
          eventType: 'buyer_refund_requested',
          actorId: actor.userId,
          actorKind: 'buyer',
          deduplicationKey: `buyer_refund_requested:${record.id}`,
          metadata: {
            orderId,
            verdict: record.verdict,
            refundExecutionId: refund.refundExecutionId,
          },
        });
        await appendOrderVerificationEvent(client, {
          orderId,
          eventType: 'order.verification_rejected',
          actorId: actor.userId,
          deduplicationKey: `order.verification_rejected:${record.id}`,
          metadata: {
            verificationRecordId: record.id,
            verdict: record.verdict,
            buyerDecision: 'refund_requested',
          },
        });
        await appendDomainEvent(client, {
          aggregateType: 'verification_record',
          aggregateId: record.id,
          eventType: 'order.verification.completed',
          payload: {
            orderId,
            verificationRecordId: record.id,
            status: 'rejected',
            verdict: record.verdict,
            buyerDecision: 'refund_requested',
          },
          actorId: actor.userId,
          deduplicationKey: `order.verification.completed:${record.id}`,
        });

        const fresh = await getVerificationRecordById(client, record.id);
        const view = fresh ? await partyVerificationView(client, fresh) : null;
        await client.query('COMMIT');

        if (record.order_id) {
          await emitOrderCommerceCardFn({
            orderId: record.order_id,
            stateType: 'order_verification_failed',
            log: request.log,
          }).catch((error) => {
            request.log.warn(
              { err: error, orderId: record.order_id },
              'Failed to emit order_verification_failed card after refund request',
            );
          });
          for (const userId of [order.buyer_id, order.seller_id]) {
            await queueUserNotificationFn({
              userId,
              title: 'Verification refund initiated',
              body: 'Verification found the item differs from its listing — a full refund has been initiated.',
              eventType: 'order_verification_refund_initiated',
              payload: { orderId, verificationRecordId: record.id },
              idempotencyKey: `order_verification_refund_initiated:${record.id}:${userId}`,
              route: { name: 'order_detail', orderId },
            }).catch((error) => {
              request.log.warn(
                { err: error, orderId, userId },
                'Failed to queue verification-refund notification',
              );
            });
          }
        }

        return {
          ok: true,
          idempotent: false,
          verification: view,
          refundExecutionId: refund.refundExecutionId,
          supportTicketId: refund.supportTicketId,
        };
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Client may already be released.
        }
        request.log.error(
          { err: error, orderId },
          'Verification refund request failed',
        );
        reply.code(500);
        return {
          ok: false,
          error: 'Verification refund request failed',
          code: 'INTERNAL',
        };
      } finally {
        client.release();
      }
    },
  );

  // ─── GET /ops/verification/queue ───────────────────────────────────────────
  app.get('/ops/verification/queue', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!OPS_VERIFICATION_ROLES.has(actor.role ?? '')) {
      reply.code(403);
      return {
        ok: false,
        error: 'Forbidden: inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const query = queueQuerySchema.parse(request.query ?? {});

    if (!(await verificationTablesAvailable(db))) {
      reply.code(503);
      return {
        ok: false,
        error: 'Verification tables unavailable — run migration 355',
        code: 'VERIFICATION_UNAVAILABLE',
      };
    }

    // Default worklist is the in-flight set; ?status= narrows it. SLA-sorted
    // so the oldest promise is always at the top of an inspector's queue.
    const result = await db.query<{
      id: string;
      order_id: string | null;
      listing_id: string;
      status: string;
      path: string;
      verdict: string | null;
      sla_due_at: string | null;
      sla_breached_at: string | null;
      inspector_id: string | null;
      created_at: string;
      order_status: string | null;
      unchecked_required: string;
    }>(
      `SELECT vr.id, vr.order_id, vr.listing_id, vr.status, vr.path,
              vr.verdict, vr.sla_due_at::text, vr.sla_breached_at::text,
              vr.inspector_id, vr.created_at::text,
              o.status AS order_status,
              (SELECT COUNT(*)::text
               FROM verification_record_checks c
               WHERE c.record_id = vr.id
                 AND c.required = TRUE
                 AND c.state = 'unchecked') AS unchecked_required
       FROM verification_records vr
       LEFT JOIN orders o ON o.id = vr.order_id
       WHERE (
           ($1::text IS NULL AND vr.status IN ('requested', 'in_triage', 'in_review'))
           OR vr.status = $1::text
         )
         AND (
           $2::boolean IS NULL
           OR (vr.sla_breached_at IS NOT NULL) = $2::boolean
         )
       ORDER BY vr.sla_due_at ASC NULLS LAST, vr.created_at ASC
       LIMIT $3`,
      [
        query.status ?? null,
        query.breached === undefined ? null : query.breached === 'true',
        query.limit,
      ],
    );

    return {
      ok: true,
      items: result.rows.map((row) => ({
        recordId: row.id,
        orderId: row.order_id,
        listingId: row.listing_id,
        status: row.status,
        path: row.path,
        verdict: row.verdict,
        slaDueAt: row.sla_due_at,
        slaBreachedAt: row.sla_breached_at,
        inspectorId: row.inspector_id,
        orderStatus: row.order_status,
        uncheckedRequired: Number(row.unchecked_required ?? 0),
        createdAt: row.created_at,
      })),
    };
  });

  // ─── GET /ops/verification/:recordId ───────────────────────────────────────
  app.get('/ops/verification/:recordId', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!OPS_VERIFICATION_ROLES.has(actor.role ?? '')) {
      reply.code(403);
      return {
        ok: false,
        error: 'Forbidden: inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const { recordId } = recordIdParamsSchema.parse(request.params);

    if (!(await verificationTablesAvailable(db))) {
      reply.code(503);
      return {
        ok: false,
        error: 'Verification tables unavailable — run migration 355',
        code: 'VERIFICATION_UNAVAILABLE',
      };
    }
    const record = await getVerificationRecordById(db, recordId);
    if (!record) {
      reply.code(404);
      return {
        ok: false,
        error: 'Verification record not found',
        code: 'VERIFICATION_NOT_FOUND',
      };
    }
    const checks = await listVerificationChecks(db, record.id);
    const events = await listVerificationEvents(db, record.id);
    const evidenceMedia = await loadEvidenceMedia(db, checks);

    // Internal view — unlike the party view this keeps inspector/actor ids.
    return {
      ok: true,
      record: {
        recordId: record.id,
        orderId: record.order_id,
        listingId: record.listing_id,
        buyerId: record.buyer_id,
        sellerId: record.seller_id,
        path: record.path,
        status: record.status,
        verdict: record.verdict,
        verdictNotes: record.verdict_notes,
        verdictRecordedAt: record.verdict_recorded_at,
        verdictRecordedBy: record.verdict_recorded_by,
        method: record.method,
        methodDetail: record.method_detail ?? {},
        authenticityResult: record.authenticity_result,
        inspectorId: record.inspector_id,
        inspectorClaimedAt: record.inspector_claimed_at,
        pipelineRequestId: record.pipeline_request_id,
        certificateId: record.certificate_id,
        slaDueAt: record.sla_due_at,
        slaBreachedAt: record.sla_breached_at,
        slaBreachNotifiedAt: record.sla_breach_notified_at,
        buyerDecisionDueAt: record.buyer_decision_due_at,
        buyerDecision: record.buyer_decision,
        buyerDecidedAt: record.buyer_decided_at,
        dispatchReleasedAt: record.dispatch_released_at,
        version: record.version,
        createdAt: record.created_at,
        updatedAt: record.updated_at,
      },
      checks: checks.map((check) => ({
        checkCode: check.check_code,
        label: check.label,
        required: check.required,
        state: check.state,
        note: check.note,
        checkedAt: check.checked_at,
        checkedBy: check.checked_by,
        evidenceMedia: check.evidence_media_ids
          .map((id) => evidenceMedia.get(id))
          .filter((m): m is { id: string; url: string | null } => Boolean(m)),
      })),
      events: events.map((event) => ({
        type: event.event_type,
        actorId: event.actor_id,
        actorKind: event.actor_kind,
        metadata: event.metadata,
        at: event.created_at,
      })),
    };
  });

  // ─── POST /ops/verification/:recordId/claim ────────────────────────────────
  app.post('/ops/verification/:recordId/claim', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!OPS_VERIFICATION_ROLES.has(actor.role ?? '')) {
      reply.code(403);
      return {
        ok: false,
        error: 'Forbidden: inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const { recordId } = recordIdParamsSchema.parse(request.params);

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      if (!(await verificationTablesAvailable(client))) {
        await client.query('ROLLBACK');
        reply.code(503);
        return {
          ok: false,
          error: 'Verification tables unavailable — run migration 355',
          code: 'VERIFICATION_UNAVAILABLE',
        };
      }
      const record = (
        await client.query<VerificationRecordRow>(
          `SELECT * FROM verification_records WHERE id = $1 LIMIT 1 FOR UPDATE`,
          [recordId],
        )
      ).rows[0];
      if (!record) {
        await client.query('ROLLBACK');
        reply.code(404);
        return {
          ok: false,
          error: 'Verification record not found',
          code: 'VERIFICATION_NOT_FOUND',
        };
      }
      if (VERIFICATION_TERMINAL_STATUSES.has(record.status)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Verification record is already ${record.status}`,
          code: 'VERIFICATION_TERMINAL',
        };
      }
      if (record.inspector_id && record.inspector_id !== actor.userId) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'Verification record is already claimed by another inspector',
          code: 'VERIFICATION_ALREADY_CLAIMED',
        };
      }

      const claimed = (
        await client.query<VerificationRecordRow>(
          `UPDATE verification_records
           SET inspector_id = $2,
               inspector_claimed_at = COALESCE(inspector_claimed_at, NOW()),
               status = 'in_review',
               version = version + 1,
               updated_at = NOW()
           WHERE id = $1
             AND status IN ('requested', 'in_triage', 'in_review')
             AND (inspector_id IS NULL OR inspector_id = $2)
           RETURNING *`,
          [recordId, actor.userId],
        )
      ).rows[0];
      if (!claimed) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'Verification record could not be claimed',
          code: 'VERIFICATION_ALREADY_CLAIMED',
        };
      }

      // Claiming seeds the versioned checklist — real 'unchecked' rows so
      // partial saves and the party view stay honest about progress.
      await seedVerificationChecks(client, recordId);
      await appendVerificationRecordEvent(client, {
        recordId,
        eventType: 'claimed',
        actorId: actor.userId,
        actorKind: 'inspector',
        deduplicationKey: `claimed:${recordId}:${actor.userId}`,
        metadata: { previousStatus: record.status },
      });
      if (record.order_id) {
        await appendOrderVerificationEvent(client, {
          orderId: record.order_id,
          eventType: 'order.verification_in_review',
          actorId: actor.userId,
          deduplicationKey: `order.verification_in_review:${recordId}`,
          metadata: { verificationRecordId: recordId },
        });
      }

      const view = await partyVerificationView(client, claimed);
      await client.query('COMMIT');
      return { ok: true, verification: view };
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Client may already be released.
      }
      request.log.error({ err: error, recordId }, 'Verification claim failed');
      reply.code(500);
      return {
        ok: false,
        error: 'Verification claim failed',
        code: 'INTERNAL',
      };
    } finally {
      client.release();
    }
  });

  // ─── PUT /ops/verification/:recordId/checks ────────────────────────────────
  // Bulk upsert of checklist rows — partial saves are legal (spec: the
  // report shows real 'unchecked' rows rather than hiding progress).
  app.put('/ops/verification/:recordId/checks', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!OPS_VERIFICATION_ROLES.has(actor.role ?? '')) {
      reply.code(403);
      return {
        ok: false,
        error: 'Forbidden: inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const { recordId } = recordIdParamsSchema.parse(request.params);
    const body = checksBodySchema.parse(request.body ?? {});

    // Contract validation before any write — unknown codes and unexplained
    // not_applicable states never reach the table.
    const catalogue = new Map(
      STANDARD_VERIFICATION_CHECKS.map((check) => [check.checkCode, check]),
    );
    const unknownChecks = body.items
      .filter((item) => !catalogue.has(item.checkCode))
      .map((item) => item.checkCode);
    if (unknownChecks.length > 0) {
      reply.code(422);
      return {
        ok: false,
        error: `Unknown verification check code(s): ${unknownChecks.join(', ')}`,
        code: 'VERIFICATION_UNKNOWN_CHECK',
        unknownChecks,
      };
    }
    const notesRequired = body.items
      .filter(
        (item) =>
          item.state === 'not_applicable' && !(item.note && item.note.trim()),
      )
      .map((item) => item.checkCode);
    if (notesRequired.length > 0) {
      reply.code(422);
      return {
        ok: false,
        error: 'A note is required when a check is marked not_applicable',
        code: 'VERIFICATION_CHECK_NOTE_REQUIRED',
        checkCodes: notesRequired,
      };
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      if (!(await verificationTablesAvailable(client))) {
        await client.query('ROLLBACK');
        reply.code(503);
        return {
          ok: false,
          error: 'Verification tables unavailable — run migration 355',
          code: 'VERIFICATION_UNAVAILABLE',
        };
      }
      const record = (
        await client.query<VerificationRecordRow>(
          `SELECT * FROM verification_records WHERE id = $1 LIMIT 1 FOR UPDATE`,
          [recordId],
        )
      ).rows[0];
      if (!record) {
        await client.query('ROLLBACK');
        reply.code(404);
        return {
          ok: false,
          error: 'Verification record not found',
          code: 'VERIFICATION_NOT_FOUND',
        };
      }
      if (VERIFICATION_TERMINAL_STATUSES.has(record.status)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Verification record is already ${record.status}`,
          code: 'VERIFICATION_TERMINAL',
        };
      }
      if (body.version !== undefined && body.version !== record.version) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Record version mismatch (expected ${record.version})`,
          code: 'VERIFICATION_VERSION_MISMATCH',
          version: record.version,
        };
      }

      const checkedAt = new Date().toISOString();
      for (const item of body.items) {
        const catalogueEntry = catalogue.get(item.checkCode)!;
        await client.query(
          `INSERT INTO verification_record_checks (
             record_id, check_code, label, required, state, note,
             evidence_media_ids, checked_at, checked_by
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7::text[], $8, $9)
           ON CONFLICT (record_id, check_code) DO UPDATE SET
             state = EXCLUDED.state,
             note = EXCLUDED.note,
             evidence_media_ids = EXCLUDED.evidence_media_ids,
             checked_at = EXCLUDED.checked_at,
             checked_by = EXCLUDED.checked_by`,
          [
            recordId,
            item.checkCode,
            catalogueEntry.label,
            catalogueEntry.required,
            item.state,
            item.note ?? null,
            item.evidenceMediaIds ?? [],
            item.state === 'unchecked' ? null : checkedAt,
            item.state === 'unchecked' ? null : actor.userId,
          ],
        );
      }

      // Checklist activity means review work — promote pre-review statuses
      // to in_review; every write bumps the optimistic-concurrency version.
      const nextStatus =
        record.status === 'requested' || record.status === 'in_triage'
          ? 'in_review'
          : record.status;
      const bumped = await client.query<{ version: number }>(
        `UPDATE verification_records
         SET status = $2, version = version + 1, updated_at = NOW()
         WHERE id = $1
         RETURNING version`,
        [recordId, nextStatus],
      );
      await appendVerificationRecordEvent(client, {
        recordId,
        eventType: 'checks_updated',
        actorId: actor.userId,
        actorKind: 'inspector',
        deduplicationKey: `checks_updated:${recordId}:v${bumped.rows[0]?.version ?? record.version + 1}`,
        metadata: {
          states: Object.fromEntries(
            body.items.map((item) => [item.checkCode, item.state]),
          ),
        },
      });

      const fresh = await getVerificationRecordById(client, recordId);
      const view = fresh ? await partyVerificationView(client, fresh) : null;
      await client.query('COMMIT');
      return { ok: true, verification: view };
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Client may already be released.
      }
      request.log.error(
        { err: error, recordId },
        'Verification checks update failed',
      );
      reply.code(500);
      return {
        ok: false,
        error: 'Verification checks update failed',
        code: 'INTERNAL',
      };
    } finally {
      client.release();
    }
  });

  // ─── POST /ops/verification/:recordId/verdict ──────────────────────────────
  // Three-state verdict. Refuses while any required check is unchecked
  // (422 VERIFICATION_INCOMPLETE, listing which). 'matches' → verified +
  // dispatch released immediately; differs_* → verdict_recorded + the 72h
  // buyer decision window opens. Idempotent on replay; a contradicting
  // verdict is a 409.
  app.post('/ops/verification/:recordId/verdict', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!OPS_VERIFICATION_ROLES.has(actor.role ?? '')) {
      reply.code(403);
      return {
        ok: false,
        error: 'Forbidden: inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const { recordId } = recordIdParamsSchema.parse(request.params);
    const body = verdictBodySchema.parse(request.body ?? {});

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      if (!(await verificationTablesAvailable(client))) {
        await client.query('ROLLBACK');
        reply.code(503);
        return {
          ok: false,
          error: 'Verification tables unavailable — run migration 355',
          code: 'VERIFICATION_UNAVAILABLE',
        };
      }
      const record = (
        await client.query<VerificationRecordRow>(
          `SELECT * FROM verification_records WHERE id = $1 LIMIT 1 FOR UPDATE`,
          [recordId],
        )
      ).rows[0];
      if (!record) {
        await client.query('ROLLBACK');
        reply.code(404);
        return {
          ok: false,
          error: 'Verification record not found',
          code: 'VERIFICATION_NOT_FOUND',
        };
      }

      // Verdict is write-once: a replayed identical verdict is the idempotent
      // read of the committed state; a contradicting one is a conflict.
      if (record.verdict !== null) {
        if (record.verdict === body.verdict) {
          const view = await partyVerificationView(client, record);
          await client.query('COMMIT');
          return { ok: true, idempotent: true, verification: view };
        }
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `A verdict is already recorded (${record.verdict})`,
          code: 'VERDICT_ALREADY_RECORDED',
          verdict: record.verdict,
        };
      }
      if (VERIFICATION_TERMINAL_STATUSES.has(record.status)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Verification record is already ${record.status}`,
          code: 'VERIFICATION_TERMINAL',
        };
      }

      // The checklist gate — a verdict over unchecked required items would
      // claim rigour that never happened. Missing seeded rows count as
      // unchecked (the catalogue is the contract).
      const checks = await listVerificationChecks(client, recordId);
      const incompleteChecks = incompleteRequiredCheckCodes(checks);
      if (incompleteChecks.length > 0) {
        await client.query('ROLLBACK');
        reply.code(422);
        return {
          ok: false,
          error: 'Required verification checks are still unchecked',
          code: 'VERIFICATION_INCOMPLETE',
          incompleteChecks,
        };
      }

      const isMatch = body.verdict === 'matches';
      const nextStatus = isMatch ? 'verified' : 'verdict_recorded';
      const buyerDecisionDueAt = isMatch
        ? null
        : new Date(
            Date.now() + BUYER_DECISION_WINDOW_HOURS * 3600_000,
          ).toISOString();
      const methodDetail = toJsonString({
        ...(record.method_detail ?? {}),
        ...(body.methodDetail ?? {}),
      });

      const updated = (
        await client.query<VerificationRecordRow>(
          `UPDATE verification_records
           SET verdict = $2,
               verdict_notes = $3,
               verdict_recorded_at = NOW(),
               verdict_recorded_by = $4,
               authenticity_result = $5,
               method = COALESCE($6, method),
               method_detail = $7::jsonb,
               certificate_id = COALESCE($8, certificate_id),
               status = $9,
               buyer_decision_due_at = $10,
               dispatch_released_at = CASE
                 WHEN $9 = 'verified'
                   THEN COALESCE(dispatch_released_at, NOW())
                 ELSE dispatch_released_at
               END,
               version = version + 1,
               updated_at = NOW()
           WHERE id = $1
             AND verdict IS NULL
             AND status NOT IN ('verified', 'rejected', 'cancelled')
           RETURNING *`,
          [
            recordId,
            body.verdict,
            body.verdictNotes ?? null,
            actor.userId,
            body.authenticityResult ?? null,
            body.method ?? null,
            methodDetail,
            body.certificateId ?? null,
            nextStatus,
            buyerDecisionDueAt,
          ],
        )
      ).rows[0];
      if (!updated) {
        // Lost a concurrent-verdict race — resolve to replay-or-conflict.
        await client.query('ROLLBACK');
        const concurrent = await getVerificationRecordById(db, recordId);
        if (concurrent?.verdict === body.verdict) {
          const view = concurrent
            ? await partyVerificationView(db, concurrent)
            : null;
          return { ok: true, idempotent: true, verification: view };
        }
        reply.code(409);
        return {
          ok: false,
          error: 'A verdict is already recorded for this record',
          code: 'VERDICT_ALREADY_RECORDED',
          verdict: concurrent?.verdict ?? null,
        };
      }

      await appendVerificationRecordEvent(client, {
        recordId,
        eventType: 'verdict_recorded',
        actorId: actor.userId,
        actorKind: 'inspector',
        deduplicationKey: `verdict_recorded:${recordId}`,
        metadata: {
          verdict: body.verdict,
          authenticityResult: body.authenticityResult ?? null,
          method: body.method ?? record.method,
        },
      });

      if (record.order_id) {
        await appendOrderVerificationEvent(client, {
          orderId: record.order_id,
          eventType: 'order.verification_verdict',
          actorId: actor.userId,
          deduplicationKey: `order.verification_verdict:${recordId}`,
          metadata: {
            verificationRecordId: recordId,
            verdict: body.verdict,
            authenticityResult: body.authenticityResult ?? null,
          },
        });
        if (isMatch) {
          await appendOrderVerificationEvent(client, {
            orderId: record.order_id,
            eventType: 'order.verification_verified',
            deduplicationKey: `order.verification_verified:${recordId}`,
            metadata: {
              verificationRecordId: recordId,
              via: 'verdict_matches',
            },
          });
        } else {
          await appendOrderVerificationEvent(client, {
            orderId: record.order_id,
            eventType: 'order.verification_decision_due',
            deduplicationKey: `order.verification_decision_due:${recordId}`,
            metadata: {
              verificationRecordId: recordId,
              verdict: body.verdict,
              buyerDecisionDueAt,
            },
          });
        }
      }

      if (isMatch) {
        await appendVerificationRecordEvent(client, {
          recordId,
          eventType: 'dispatch_released',
          actorKind: 'system',
          deduplicationKey: `dispatch_released:${recordId}`,
          metadata: { reason: 'verdict_matches' },
        });
      }

      await appendDomainEvent(client, {
        aggregateType: 'verification_record',
        aggregateId: recordId,
        eventType: isMatch
          ? 'order.verification.completed'
          : 'order.verification.verdict_recorded',
        payload: {
          orderId: record.order_id,
          verificationRecordId: recordId,
          status: nextStatus,
          verdict: body.verdict,
          authenticityResult: body.authenticityResult ?? null,
          buyerDecisionDueAt,
        },
        actorId: actor.userId,
        deduplicationKey: isMatch
          ? `order.verification.completed:${recordId}`
          : `order.verification.verdict_recorded:${recordId}`,
      });

      // Durable negative evidence against the seller — the trust projection
      // reads these rows rather than a verdict floating free.
      if (body.authenticityResult === 'counterfeit') {
        await recordVerificationTrustEvidence(client, {
          sellerId: record.seller_id,
          recordId,
          outcome: 'counterfeit',
        });
      }
      if (body.verdict === 'differs_drastically') {
        await recordVerificationTrustEvidence(client, {
          sellerId: record.seller_id,
          recordId,
          outcome: 'differs_drastically',
        });
      }

      const view = await partyVerificationView(client, updated);
      await client.query('COMMIT');

      // Post-commit fan-out — notifications + the thread card on a terminal
      // positive. A differs_* verdict emits no card: the thread gets the
      // truth once the buyer's window resolves (accept → order_verified,
      // refund → order_verification_failed).
      if (record.order_id) {
        if (isMatch) {
          await emitOrderCommerceCardFn({
            orderId: record.order_id,
            stateType: 'order_verified',
            log: request.log,
          }).catch((error) => {
            request.log.warn(
              { err: error, orderId: record.order_id },
              'Failed to emit order_verified card after verdict',
            );
          });
          for (const userId of [record.buyer_id, record.seller_id]) {
            if (!userId) continue;
            await queueUserNotificationFn({
              userId,
              title: 'Item verified',
              body: 'The item was verified — it matches its listing.',
              eventType: 'order_verification_verdict',
              payload: {
                orderId: record.order_id,
                verificationRecordId: recordId,
              },
              idempotencyKey: `order_verification_verdict:${recordId}:${userId}`,
              route: { name: 'order_detail', orderId: record.order_id },
            }).catch((error) => {
              request.log.warn(
                { err: error, orderId: record.order_id, userId },
                'Failed to queue verification-verdict notification',
              );
            });
          }
        } else {
          if (record.buyer_id) {
            await queueUserNotificationFn({
              userId: record.buyer_id,
              title: 'Verification found differences — your decision is needed',
              body: 'The item differs from its listing. Accept it or take a full refund within 72 hours.',
              eventType: 'order_verification_decision_required',
              payload: {
                orderId: record.order_id,
                verificationRecordId: recordId,
                verdict: body.verdict,
                buyerDecisionDueAt,
              },
              idempotencyKey: `order_verification_decision_required:${recordId}:${record.buyer_id}`,
              route: { name: 'order_detail', orderId: record.order_id },
            }).catch((error) => {
              request.log.warn(
                { err: error, orderId: record.order_id },
                'Failed to queue decision-required notification',
              );
            });
          }
          await queueUserNotificationFn({
            userId: record.seller_id,
            title: 'Verification verdict recorded',
            body: 'The item check found differences — the buyer is reviewing the findings.',
            eventType: 'order_verification_verdict',
            payload: {
              orderId: record.order_id,
              verificationRecordId: recordId,
            },
            idempotencyKey: `order_verification_verdict:${recordId}:${record.seller_id}`,
            route: { name: 'order_detail', orderId: record.order_id },
          }).catch((error) => {
            request.log.warn(
              { err: error, orderId: record.order_id },
              'Failed to queue verification-verdict notification',
            );
          });
        }
      }

      return { ok: true, idempotent: false, verification: view };
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Client may already be released.
      }
      request.log.error(
        { err: error, recordId },
        'Verification verdict failed',
      );
      reply.code(500);
      return {
        ok: false,
        error: 'Verification verdict failed',
        code: 'INTERNAL',
      };
    } finally {
      client.release();
    }
  });

  // ─── POST /ops/verification/sla-sweep ──────────────────────────────────────
  // Manual trigger of the same lib sweep the worker handler runs — breach
  // marking, expired-window auto-refund, orphan-flag healing. Notifications
  // fan out post-commit, identical to verificationSlaSweepHandler.
  app.post('/ops/verification/sla-sweep', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!OPS_VERIFICATION_ROLES.has(actor.role ?? '')) {
      reply.code(403);
      return {
        ok: false,
        error: 'Forbidden: inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const body = sweepBodySchema.parse(request.body ?? {});

    const result = await runVerificationSlaSweep(db, {
      batchSize: body.batchSize ?? 200,
      slaBusinessDays: config.verificationSlaBusinessDays,
    });
    if (result === null) {
      reply.code(503);
      return {
        ok: false,
        error: 'Verification tables unavailable — run migration 355',
        code: 'VERIFICATION_UNAVAILABLE',
      };
    }

    let notificationsSent = 0;
    for (const notification of result.notifications) {
      try {
        await queueUserNotificationFn({
          userId: notification.userId,
          title:
            notification.kind === 'sla_breached'
              ? 'Verification is taking longer than promised'
              : 'Verification refund initiated',
          body:
            notification.kind === 'sla_breached'
              ? "The item check has passed its promised deadline — we're on it."
              : 'The buyer decision window closed without a response — a full refund has been initiated.',
          eventType: notification.eventType,
          payload: {
            orderId: notification.orderId,
            verificationRecordId: notification.recordId,
          },
          idempotencyKey: `${notification.eventType}:${notification.recordId}:${notification.userId}`,
          route: { name: 'order_detail', orderId: notification.orderId },
        });
        notificationsSent += 1;
      } catch (error) {
        request.log.warn(
          {
            err: error,
            recordId: notification.recordId,
            userId: notification.userId,
          },
          'Verification sweep notification fan-out failed',
        );
      }
    }

    return {
      ok: true,
      breachedCount: result.breachedRecordIds.length,
      autoRefundedCount: result.autoRefundedRecordIds.length,
      healedCount: result.healedOrderIds.length,
      breachedRecordIds: result.breachedRecordIds,
      autoRefundedRecordIds: result.autoRefundedRecordIds,
      healedOrderIds: result.healedOrderIds,
      notificationsSent,
    };
  });
}
