/**
 * VerificationRecord routes (O3 — verification-record-spec §3).
 *
 * The durable, dual-visible QC artefact behind the checkout
 * `verification_requested` flag (migration 286) and the Redis-only
 * authentication pipeline. The Postgres record (migration 355) is the
 * source of truth the moment it exists; Redis pipeline state remains
 * working scratch only.
 *
 * Party-facing (consumer auth — buyer and seller read the identical
 * report, inspector identity reduces to a role label, never a user id):
 *   GET  /orders/:orderId/verification
 *   POST /orders/:orderId/verification/accept           (buyer, 72h window)
 *   POST /orders/:orderId/verification/request-refund   (buyer, 72h window)
 *
 * Inspector/ops plane (authUser.role ∈ admin | moderator | inspector).
 * Every handler is a thin auth + transport shim over an exported *Op
 * function returning { status, body } — the workforce /ops/v1 surface
 * (opsConsole.ts) can reuse the identical logic under its own auth plane
 * without duplicating SQL:
 *   GET  /ops/verification/queue
 *   GET  /ops/verification/:recordId
 *   POST /ops/verification/:recordId/claim
 *   POST /ops/verification/:recordId/escalate
 *   PUT  /ops/verification/:recordId/checks
 *   POST /ops/verification/:recordId/verdict
 *   POST /ops/verification/sla-sweep
 *
 * Honesty rules enforced here (spec §0/§5/§6):
 *   - remote_check verifies *evidence* (seller/listing photos and details)
 *     in the paid→shipped window — there is no physical hub, so `method`
 *     and `method_detail` must always say what was actually examined.
 *   - SLA breaches are marked + notified, never auto-failed.
 *   - Buyer silence inside the 72h decision window auto-refunds (the
 *     sweep), never auto-accepts.
 *   - `rejected` engages the existing refund machinery (support ticket +
 *     refund_executions pending_check) via initiateVerificationRefund —
 *     never a parallel flow — and dispatch never releases.
 *   - All writes are idempotent: dedup-keyed events, ON CONFLICT upserts,
 *     version-guarded updates, replayable decision endpoints.
 */
import { z } from 'zod';
import type {
  FastifyBaseLogger,
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from 'fastify';
import type { Pool } from 'pg';
import { config } from '../config.js';
import { appendDomainEvent } from '../lib/domainOutbox.js';
import {
  emitOrderCommerceCard,
  type EmitOrderCommerceCardInput,
} from '../lib/orderChatCards.js';
import { toJsonString, type DbQueryable } from '../lib/workerHelpers.js';
import {
  STANDARD_VERIFICATION_CHECKS,
  VERIFICATION_IN_FLIGHT_STATUSES,
  addBusinessDays,
  appendOrderVerificationEvent,
  appendVerificationRecordEvent,
  getVerificationRecordById,
  getVerificationRecordForOrder,
  initiateVerificationRefund,
  listVerificationChecks,
  listVerificationEvents,
  recordVerificationTrustEvidence,
  runVerificationSlaSweep,
  seedVerificationChecks,
  toPartyVerificationView,
  verificationTablesAvailable,
  type VerificationAuthenticityResult,
  type VerificationCheckRow,
  type VerificationCheckState,
  type VerificationMethod,
  type VerificationRecordRow,
  type VerificationVerdict,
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

/** Card emits are best-effort post-commit — the injected test double only
 *  needs to accept the input and resolve; the return value is advisory. */
type EmitOrderCommerceCardFn = (
  input: EmitOrderCommerceCardInput,
) => Promise<unknown>;

type RouteLog = Pick<FastifyBaseLogger, 'info' | 'warn' | 'error' | 'debug'>;

type AuthUser = { userId?: string; role?: string };

function authUserOf(request: FastifyRequest): AuthUser | undefined {
  return (request as FastifyRequest & { authUser?: AuthUser }).authUser;
}

/**
 * Inspector-plane gate. The consumer auth role set already covers
 * admin/moderator; 'inspector' is the dedicated QC claim added for this
 * surface (verification-record-spec §3 — the role decision lands on the
 * existing ops set + inspector, no new auth subsystem).
 */
export function isInspectorOrOps(role: string | undefined | null): boolean {
  return role === 'admin' || role === 'moderator' || role === 'inspector';
}

/** Three-state verdict set (migration 355 CHECK). */
export const VERDICTS: ReadonlySet<VerificationVerdict> = new Set([
  'matches',
  'differs_acceptable',
  'differs_drastically',
]);

/**
 * Vestiaire rule: only differs_* opens the 72h buyer decision window.
 * 'matches' resolves straight to verified — dispatch releases at verdict.
 */
export function verdictOpensBuyerWindow(
  verdict: string | null | undefined,
): boolean {
  return verdict === 'differs_acceptable' || verdict === 'differs_drastically';
}

// ─── Op plumbing — one result type for both auth planes ───────────────────

export interface VerificationOpResult {
  status: number;
  body: Record<string, unknown>;
}

export function opOk(
  body: Record<string, unknown> = {},
  status = 200,
): VerificationOpResult {
  return { status, body: { ok: true, ...body } };
}

export function opError(
  status: number,
  code: string,
  error: string,
  extra: Record<string, unknown> = {},
): VerificationOpResult {
  return { status, body: { ok: false, error, code, ...extra } };
}

/**
 * What an op needs: the pool (ops own their transactions), the acting
 * principal, and the injectable fan-out seams. Both auth planes build the
 * same shape — consumer routes pass request.authUser, the workforce
 * surface passes its resolved principal.
 */
export interface VerificationOpContext {
  db: Pool;
  actorId: string;
  role: string;
  log?: RouteLog;
  queueUserNotificationFn?: QueueUserNotificationFn;
  emitOrderCommerceCardFn?: EmitOrderCommerceCardFn;
}

function notifyFn(ctx: VerificationOpContext): QueueUserNotificationFn {
  return ctx.queueUserNotificationFn ?? queueUserNotificationLazy;
}

function cardFn(ctx: VerificationOpContext): EmitOrderCommerceCardFn {
  return ctx.emitOrderCommerceCardFn ?? emitOrderCommerceCard;
}

// ─── Shared row loaders ────────────────────────────────────────────────────

type OrderSummaryRow = {
  id: string;
  buyer_id: string;
  seller_id: string;
  status: string;
  total_gbp: string | number | null;
};

async function loadOrderRow(
  client: DbQueryable,
  orderId: string,
): Promise<OrderSummaryRow | null> {
  const result = await client.query<OrderSummaryRow>(
    `SELECT id, buyer_id, seller_id, status, total_gbp::text
     FROM orders
     WHERE id = $1
     LIMIT 1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

async function lockVerificationRecord(
  client: DbQueryable,
  recordId: string,
): Promise<VerificationRecordRow | null> {
  const result = await client.query<VerificationRecordRow>(
    `SELECT * FROM verification_records WHERE id = $1 LIMIT 1 FOR UPDATE`,
    [recordId],
  );
  return result.rows[0] ?? null;
}

async function lockVerificationRecordForOrder(
  client: DbQueryable,
  orderId: string,
): Promise<VerificationRecordRow | null> {
  const result = await client.query<VerificationRecordRow>(
    `SELECT * FROM verification_records WHERE order_id = $1 LIMIT 1 FOR UPDATE`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

/**
 * The dual-visible party view — identical for buyer and seller. Checklist
 * rows come from the versioned catalogue; evidence media ids resolve
 * through media_assets so the report never references phantom files.
 */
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
 * Party fan-out — one notification per party, dedup-keyed per
 * (eventType, record, user). Best-effort post-commit: a queue failure is
 * logged, never rolled back into the committed state transition.
 */
async function notifyVerificationParties(
  notify: QueueUserNotificationFn,
  input: {
    orderId: string;
    recordId: string;
    buyerId?: string | null;
    sellerId?: string | null;
    // Notification-contract grammar: emit sites carry an event literal so
    // the registry/push-category scan can audit every emitter.
    eventType:
      | 'order_verification_verdict'
      | 'order_verification_decision_required'
      | 'order_verification_refund_initiated';
    title: string;
    body: string;
    log?: RouteLog;
  },
): Promise<void> {
  const recipients = [input.buyerId, input.sellerId].filter(
    (id): id is string => typeof id === 'string' && id.length > 0,
  );
  for (const userId of recipients) {
    try {
      const shared = {
        userId,
        title: input.title,
        body: input.body,
        payload: {
          orderId: input.orderId,
          verificationRecordId: input.recordId,
        },
        route: { name: 'order_detail', orderId: input.orderId },
        idempotencyKey: `${input.eventType}:${input.recordId}:${userId}`,
      };
      if (input.eventType === 'order_verification_verdict') {
        await notify({ ...shared, eventType: 'order_verification_verdict' });
      } else if (input.eventType === 'order_verification_decision_required') {
        await notify({
          ...shared,
          eventType: 'order_verification_decision_required',
        });
      } else {
        await notify({
          ...shared,
          eventType: 'order_verification_refund_initiated',
        });
      }
    } catch (error) {
      input.log?.warn(
        { err: error, userId, eventType: input.eventType, recordId: input.recordId },
        'verification notification fan-out failed',
      );
    }
  }
}

/**
 * Project check evidence_media_ids to resolvable media — to_regclass probe
 * keeps the route honest pre-migration; only published/publishable assets
 * surface on the party report.
 */
async function loadEvidenceMedia(
  client: DbQueryable,
  checks: VerificationCheckRow[],
): Promise<Map<string, { id: string; url: string | null }>> {
  const media = new Map<string, { id: string; url: string | null }>();
  const ids = [...new Set(checks.flatMap((c) => c.evidence_media_ids ?? []))];
  if (ids.length === 0) {
    return media;
  }
  const probe = await client.query<{ ready: boolean }>(
    `SELECT to_regclass('public.media_assets') IS NOT NULL AS ready`,
  );
  if (probe.rows[0]?.ready !== true) {
    return media;
  }
  const result = await client.query<{ id: string; url: string | null }>(
    `SELECT id, COALESCE(canonical_url, original_object_url) AS url
     FROM media_assets
     WHERE id = ANY($1::text[])
       AND status IN ('publishable', 'published')`,
    [ids],
  );
  for (const row of result.rows) {
    media.set(row.id, { id: row.id, url: row.url });
  }
  return media;
}

async function emitVerificationCardSafely(
  ctx: VerificationOpContext,
  orderId: string,
  stateType: EmitOrderCommerceCardInput['stateType'],
): Promise<void> {
  try {
    await cardFn(ctx)({
      orderId,
      stateType,
      queryable: ctx.db,
      log: ctx.log,
    });
  } catch (error) {
    ctx.log?.warn(
      { err: error, orderId, stateType },
      'verification commerce card emit failed',
    );
  }
}

// ─── Ops layer — shared by the consumer /ops routes and the workforce
//     /ops/v1 surface (same logic, two auth planes). ──────────────────────

/**
 * Inspector queue — SLA-sorted list of live records. With no status filter
 * the queue defaults to the in-flight set (requested/in_triage/in_review).
 */
export async function listVerificationQueueOp(
  ctx: VerificationOpContext,
  query: { status?: string; breached?: boolean; limit?: number },
): Promise<VerificationOpResult> {
  if (!(await verificationTablesAvailable(ctx.db))) {
    return opError(
      503,
      'VERIFICATION_UNAVAILABLE',
      'Verification records are unavailable',
    );
  }
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? 50), 1), 500);
  const result = await ctx.db.query<{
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
    unchecked_required: string | number;
  }>(
    `SELECT vr.id, vr.order_id, vr.listing_id, vr.status, vr.path, vr.verdict,
            vr.sla_due_at, vr.sla_breached_at, vr.inspector_id, vr.created_at,
            o.status AS order_status,
            (SELECT COUNT(*)::int
             FROM verification_record_checks c
             WHERE c.record_id = vr.id
               AND c.required = TRUE
               AND c.state = 'unchecked') AS unchecked_required
     FROM verification_records vr
     LEFT JOIN orders o ON o.id = vr.order_id
     WHERE (
         ($1::text IS NULL AND vr.status IN ('requested', 'in_triage', 'in_review'))
         OR vr.status = $1
       )
       AND (
         $2::boolean IS NULL
         OR (vr.sla_breached_at IS NOT NULL) = $2
       )
     ORDER BY vr.sla_due_at ASC NULLS LAST, vr.created_at ASC
     LIMIT $3`,
    [query.status ?? null, query.breached ?? null, limit],
  );
  return opOk({ items: result.rows });
}

/**
 * Internal record detail — the ops plane sees the full row including
 * inspector_id and internal notes; the party route never exposes this.
 */
export async function getVerificationRecordDetailOp(
  ctx: VerificationOpContext,
  input: { recordId: string },
): Promise<VerificationOpResult> {
  if (!(await verificationTablesAvailable(ctx.db))) {
    return opError(
      503,
      'VERIFICATION_UNAVAILABLE',
      'Verification records are unavailable',
    );
  }
  const record = await getVerificationRecordById(ctx.db, input.recordId);
  if (!record) {
    return opError(404, 'VERIFICATION_NOT_FOUND', 'Verification record not found');
  }
  const checks = await listVerificationChecks(ctx.db, record.id);
  const events = await listVerificationEvents(ctx.db, record.id);
  const evidenceMedia = await loadEvidenceMedia(ctx.db, checks);
  const order = record.order_id ? await loadOrderRow(ctx.db, record.order_id) : null;
  return opOk({
    record,
    checks,
    events,
    order,
    evidenceMedia: [...evidenceMedia.values()],
  });
}

/**
 * Claim — sets inspector_id, moves the record to in_review and seeds the
 * versioned checklist. Idempotent for the same inspector; 409 when another
 * inspector owns it.
 */
export async function claimVerificationRecordOp(
  ctx: VerificationOpContext,
  input: { recordId: string },
): Promise<VerificationOpResult> {
  const client = await ctx.db.connect();
  try {
    await client.query('BEGIN');
    if (!(await verificationTablesAvailable(client))) {
      await client.query('ROLLBACK');
      return opError(
        503,
        'VERIFICATION_UNAVAILABLE',
        'Verification records are unavailable',
      );
    }
    const record = await lockVerificationRecord(client, input.recordId);
    if (!record) {
      await client.query('ROLLBACK');
      return opError(404, 'VERIFICATION_NOT_FOUND', 'Verification record not found');
    }
    if (
      record.inspector_id === ctx.actorId
      && VERIFICATION_IN_FLIGHT_STATUSES.has(record.status)
    ) {
      // Same inspector re-claiming — make sure the checklist exists anyway
      // (self-heals a record claimed before seeding shipped).
      await seedVerificationChecks(client, record.id);
      const checks = await listVerificationChecks(client, record.id);
      await client.query('COMMIT');
      return opOk({ record, alreadyClaimed: true, checks });
    }
    if (record.inspector_id) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERIFICATION_ALREADY_CLAIMED',
        'Verification record is already claimed by another inspector',
      );
    }
    if (!VERIFICATION_IN_FLIGHT_STATUSES.has(record.status)) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERIFICATION_NOT_CLAIMABLE',
        `Record status '${record.status}' cannot be claimed`,
        { status: record.status },
      );
    }
    const claimed = await client.query<VerificationRecordRow>(
      `UPDATE verification_records
       SET inspector_id = $2,
           inspector_claimed_at = COALESCE(inspector_claimed_at, NOW()),
           status = 'in_review',
           version = version + 1,
           updated_at = NOW()
       WHERE id = $1
         AND inspector_id IS NULL
         AND status IN ('requested', 'in_triage', 'in_review')
       RETURNING *`,
      [record.id, ctx.actorId],
    );
    const claimedRecord = claimed.rows[0];
    if (!claimedRecord) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERIFICATION_ALREADY_CLAIMED',
        'Verification record was claimed concurrently',
      );
    }
    await seedVerificationChecks(client, record.id);
    await appendVerificationRecordEvent(client, {
      recordId: record.id,
      eventType: 'inspector_claimed',
      actorId: ctx.actorId,
      actorKind: 'inspector',
      deduplicationKey: `inspector_claimed:${record.id}:${ctx.actorId}`,
      metadata: {},
    });
    if (record.order_id) {
      await appendOrderVerificationEvent(client, {
        orderId: record.order_id,
        eventType: 'order.verification_in_review',
        actorId: ctx.actorId,
        deduplicationKey: `order.verification_in_review:${record.id}`,
        metadata: { verificationRecordId: record.id },
      });
    }
    const checks = await listVerificationChecks(client, record.id);
    await client.query('COMMIT');
    return opOk({ record: claimedRecord, checks });
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Client may already be released.
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Escalate — extends the verdict SLA to the escalated promise (paid_at +
 * config.verificationEscalatedSlaBusinessDays) and clears the breach mark.
 * The 'sla_breached' event stays in the audit trail; the new deadline
 * supersedes it.
 */
export async function escalateVerificationRecordOp(
  ctx: VerificationOpContext,
  input: { recordId: string; reason?: string; slaBusinessDays?: number },
): Promise<VerificationOpResult> {
  const client = await ctx.db.connect();
  try {
    await client.query('BEGIN');
    if (!(await verificationTablesAvailable(client))) {
      await client.query('ROLLBACK');
      return opError(
        503,
        'VERIFICATION_UNAVAILABLE',
        'Verification records are unavailable',
      );
    }
    const record = await lockVerificationRecord(client, input.recordId);
    if (!record) {
      await client.query('ROLLBACK');
      return opError(404, 'VERIFICATION_NOT_FOUND', 'Verification record not found');
    }
    if (!VERIFICATION_IN_FLIGHT_STATUSES.has(record.status)) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERIFICATION_NOT_IN_FLIGHT',
        `Record status '${record.status}' cannot be escalated`,
        { status: record.status },
      );
    }
    // The SLA promise is anchored to order paid_at — the extension keeps the
    // same anchor (paid + 5 business days), never a from-now reset.
    let anchor = new Date(record.created_at);
    if (record.order_id) {
      const paid = await client.query<{ paid_at: string | null }>(
        `SELECT paid_at::text FROM orders WHERE id = $1 LIMIT 1`,
        [record.order_id],
      );
      if (paid.rows[0]?.paid_at) {
        anchor = new Date(paid.rows[0].paid_at);
      }
    }
    const dueAt = addBusinessDays(
      anchor,
      input.slaBusinessDays ?? config.verificationEscalatedSlaBusinessDays,
    ).toISOString();
    await client.query(
      `UPDATE verification_records
       SET sla_due_at = $2,
           sla_breached_at = NULL,
           sla_breach_notified_at = NULL,
           version = version + 1,
           updated_at = NOW()
       WHERE id = $1
         AND status IN ('requested', 'in_triage', 'in_review')`,
      [record.id, dueAt],
    );
    await appendVerificationRecordEvent(client, {
      recordId: record.id,
      eventType: 'escalated',
      actorId: ctx.actorId,
      actorKind: 'inspector',
      deduplicationKey: `escalated:${record.id}:${record.version}`,
      metadata: {
        reason: input.reason ?? null,
        slaDueAt: dueAt,
      },
    });
    const fresh = await lockVerificationRecord(client, record.id);
    await client.query('COMMIT');
    return opOk({ record: fresh ?? record });
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Client may already be released.
    }
    throw error;
  } finally {
    client.release();
  }
}

export interface VerificationCheckUpdateItem {
  checkCode: string;
  state: VerificationCheckState;
  note?: string;
  evidenceMediaIds?: string[];
}

const CHECK_STATES: ReadonlySet<VerificationCheckState> = new Set([
  'unchecked',
  'pass',
  'fail',
  'not_applicable',
]);

/**
 * Bulk checklist upsert — partial saves are legal (spec §5 partial QC).
 * Validated against the versioned catalogue: unknown codes are refused and
 * 'not_applicable' must carry a note. The record version is bumped and the
 * write is version-guarded (expectedVersion) for optimistic concurrency.
 */
export async function updateVerificationChecksOp(
  ctx: VerificationOpContext,
  input: {
    recordId: string;
    items: VerificationCheckUpdateItem[];
    expectedVersion?: number;
  },
): Promise<VerificationOpResult> {
  if (input.items.length === 0) {
    return opError(422, 'VERIFICATION_CHECKS_EMPTY', 'items must not be empty');
  }
  const client = await ctx.db.connect();
  try {
    await client.query('BEGIN');
    if (!(await verificationTablesAvailable(client))) {
      await client.query('ROLLBACK');
      return opError(
        503,
        'VERIFICATION_UNAVAILABLE',
        'Verification records are unavailable',
      );
    }
    const record = await lockVerificationRecord(client, input.recordId);
    if (!record) {
      await client.query('ROLLBACK');
      return opError(404, 'VERIFICATION_NOT_FOUND', 'Verification record not found');
    }
    if (!VERIFICATION_IN_FLIGHT_STATUSES.has(record.status)) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERIFICATION_NOT_IN_REVIEW',
        `Record status '${record.status}' no longer accepts checklist writes`,
        { status: record.status },
      );
    }
    // The claiming inspector owns the checklist; ops leads (admin/moderator)
    // may write through for QA.
    if (
      record.inspector_id
      && record.inspector_id !== ctx.actorId
      && ctx.role !== 'admin'
      && ctx.role !== 'moderator'
    ) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERIFICATION_ALREADY_CLAIMED',
        'Verification record is claimed by another inspector',
      );
    }
    if (
      input.expectedVersion !== undefined
      && input.expectedVersion !== record.version
    ) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERIFICATION_VERSION_CONFLICT',
        'Record version mismatch — re-read before writing',
        { version: record.version },
      );
    }
    const catalogue = new Map(
      STANDARD_VERIFICATION_CHECKS.map((c) => [c.checkCode, c]),
    );
    for (const item of input.items) {
      if (!catalogue.has(item.checkCode)) {
        await client.query('ROLLBACK');
        return opError(
          422,
          'VERIFICATION_UNKNOWN_CHECK',
          `Unknown verification check code: ${item.checkCode}`,
          { checkCode: item.checkCode },
        );
      }
      if (!CHECK_STATES.has(item.state)) {
        await client.query('ROLLBACK');
        return opError(
          422,
          'VERIFICATION_CHECK_STATE_INVALID',
          `Unknown check state: ${item.state}`,
          { checkCode: item.checkCode },
        );
      }
      if (item.state === 'not_applicable' && !(item.note && item.note.trim())) {
        await client.query('ROLLBACK');
        return opError(
          422,
          'VERIFICATION_CHECK_NOTE_REQUIRED',
          'not_applicable checks require a note explaining why',
          { checkCode: item.checkCode },
        );
      }
    }

    const existing = await listVerificationChecks(client, record.id);
    const existingByCode = new Map(existing.map((c) => [c.check_code, c]));
    const checkedAt = new Date().toISOString();
    for (const item of input.items) {
      const entry = catalogue.get(item.checkCode)!;
      const prior = existingByCode.get(item.checkCode);
      const isChecked = item.state !== 'unchecked';
      await client.query(
        `INSERT INTO verification_record_checks (
           record_id, check_code, label, required,
           state, note, evidence_media_ids, checked_at, checked_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::text[], $8, $9)
         ON CONFLICT (record_id, check_code) DO UPDATE SET
           state = EXCLUDED.state,
           note = EXCLUDED.note,
           evidence_media_ids = EXCLUDED.evidence_media_ids,
           checked_at = EXCLUDED.checked_at,
           checked_by = EXCLUDED.checked_by`,
        [
          record.id,
          item.checkCode,
          entry.label,
          entry.required,
          item.state,
          item.note ?? null,
          item.evidenceMediaIds ?? prior?.evidence_media_ids ?? [],
          isChecked ? checkedAt : null,
          isChecked ? ctx.actorId : null,
        ],
      );
    }

    // Checklist writes imply review is underway and bump the optimistic-
    // concurrency version so a racing write fails loudly.
    const bumped = await client.query<{ version: number }>(
      `UPDATE verification_records
       SET status = $2, version = version + 1, updated_at = NOW()
       WHERE id = $1
         AND version = $3
         AND status IN ('requested', 'in_triage', 'in_review')
       RETURNING version`,
      [record.id, 'in_review', record.version],
    );
    const nextVersion = bumped.rows[0]?.version;
    if (nextVersion === undefined) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERIFICATION_VERSION_CONFLICT',
        'Record changed while writing checks — retry',
      );
    }
    await appendVerificationRecordEvent(client, {
      recordId: record.id,
      eventType: 'check_updated',
      actorId: ctx.actorId,
      actorKind: 'inspector',
      deduplicationKey: `check_updated:${record.id}:${nextVersion}`,
      metadata: {
        items: input.items.map((i) => ({
          checkCode: i.checkCode,
          state: i.state,
        })),
      },
    });
    const checks = await listVerificationChecks(client, record.id);
    await client.query('COMMIT');
    return opOk({ recordId: record.id, version: nextVersion, checks });
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Client may already be released.
    }
    throw error;
  } finally {
    client.release();
  }
}

export interface VerificationVerdictOpInput {
  recordId: string;
  verdict: VerificationVerdict;
  verdictNotes?: string;
  authenticityResult?: VerificationAuthenticityResult;
  method?: VerificationMethod;
  methodDetail?: Record<string, unknown>;
  certificateId?: string;
  /** Caller's Idempotency-Key — recorded on the verdict event. */
  idempotencyKey?: string;
}

/**
 * Record the three-state verdict. Refuses while any required check is
 * unchecked or unseeded (422 VERIFICATION_INCOMPLETE listing which). On
 * 'matches' the record goes terminal 'verified' and dispatch releases; on
 * differs_* the 72h buyer decision window opens. Replay of the same verdict
 * is a 200 idempotent no-op; a contradicting verdict is a 409.
 */
export async function recordVerificationVerdictOp(
  ctx: VerificationOpContext,
  input: VerificationVerdictOpInput,
): Promise<VerificationOpResult> {
  if (!VERDICTS.has(input.verdict)) {
    return opError(
      422,
      'VERDICT_INVALID',
      'verdict must be one of matches | differs_acceptable | differs_drastically',
    );
  }
  const client = await ctx.db.connect();
  try {
    await client.query('BEGIN');
    if (!(await verificationTablesAvailable(client))) {
      await client.query('ROLLBACK');
      return opError(
        503,
        'VERIFICATION_UNAVAILABLE',
        'Verification records are unavailable',
      );
    }
    const record = await lockVerificationRecord(client, input.recordId);
    if (!record) {
      await client.query('ROLLBACK');
      return opError(404, 'VERIFICATION_NOT_FOUND', 'Verification record not found');
    }
    // A recorded verdict is the artefact of record — replay of the same
    // verdict is idempotent, a different one is a hard conflict. The verdict
    // is never rewritten once recorded (spec §5).
    if (record.verdict !== null) {
      if (record.verdict === input.verdict) {
        await client.query('COMMIT');
        return opOk({ idempotent: true, record });
      }
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERDICT_ALREADY_RECORDED',
        `Record already carries verdict '${record.verdict}'`,
        { verdict: record.verdict },
      );
    }
    if (!VERIFICATION_IN_FLIGHT_STATUSES.has(record.status)) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERIFICATION_NOT_IN_REVIEW',
        `Record status '${record.status}' cannot receive a verdict`,
        { status: record.status },
      );
    }
    if (
      record.inspector_id
      && record.inspector_id !== ctx.actorId
      && ctx.role !== 'admin'
      && ctx.role !== 'moderator'
    ) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERIFICATION_ALREADY_CLAIMED',
        'Verification record is claimed by another inspector',
      );
    }

    // A verdict cannot be recorded while any required check is unresolved —
    // a missing row counts the same as an explicit 'unchecked' (the
    // checklist skeleton is seeded lazily; absence is not completion).
    const checks = await listVerificationChecks(client, record.id);
    const checkByCode = new Map(checks.map((c) => [c.check_code, c]));
    const incomplete = new Set<string>();
    for (const entry of STANDARD_VERIFICATION_CHECKS) {
      if (!entry.required) {
        continue;
      }
      const row = checkByCode.get(entry.checkCode);
      if (!row || row.state === 'unchecked') {
        incomplete.add(entry.checkCode);
      }
    }
    for (const row of checks) {
      if (row.required && row.state === 'unchecked') {
        incomplete.add(row.check_code);
      }
    }
    if (incomplete.size > 0) {
      await client.query('ROLLBACK');
      return opError(
        422,
        'VERIFICATION_INCOMPLETE',
        'Required verification checks are still unchecked',
        { incompleteChecks: [...incomplete] },
      );
    }

    const opensWindow = verdictOpensBuyerWindow(input.verdict);
    const nextStatus = opensWindow ? 'verdict_recorded' : 'verified';
    const decisionDueAt = opensWindow
      ? new Date(
          Date.now() + config.verificationBuyerDecisionWindowHours * 3600_000,
        ).toISOString()
      : null;
    const methodDetail = {
      ...(record.method_detail ?? {}),
      ...(input.methodDetail ?? {}),
    };

    const updated = await client.query<VerificationRecordRow>(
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
             WHEN $9 = 'verified' THEN COALESCE(dispatch_released_at, NOW())
             ELSE dispatch_released_at
           END,
           version = version + 1,
           updated_at = NOW()
       WHERE id = $1
         AND verdict IS NULL
         AND status IN ('requested', 'in_triage', 'in_review')
       RETURNING *`,
      [
        input.recordId,
        input.verdict,
        input.verdictNotes ?? null,
        ctx.actorId,
        input.authenticityResult ?? null,
        input.method ?? null,
        toJsonString(methodDetail),
        input.certificateId ?? null,
        nextStatus,
        decisionDueAt,
      ],
    );
    const updatedRecord = updated.rows[0];
    if (!updatedRecord) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERDICT_ALREADY_RECORDED',
        'A verdict was recorded concurrently — re-read the record',
      );
    }

    await appendVerificationRecordEvent(client, {
      recordId: record.id,
      eventType: 'verdict_recorded',
      actorId: ctx.actorId,
      actorKind: 'inspector',
      deduplicationKey: `verdict_recorded:${record.id}`,
      metadata: {
        verdict: input.verdict,
        method: input.method ?? null,
        authenticityResult: input.authenticityResult ?? null,
        certificateId: input.certificateId ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
      },
    });
    if (record.order_id) {
      await appendOrderVerificationEvent(client, {
        orderId: record.order_id,
        eventType: 'order.verification_verdict',
        actorId: ctx.actorId,
        deduplicationKey: `order.verification_verdict:${record.id}`,
        metadata: {
          verificationRecordId: record.id,
          verdict: input.verdict,
          method: input.method ?? record.method,
        },
      });
    }
    await appendDomainEvent(client, {
      aggregateType: 'verification_record',
      aggregateId: record.id,
      eventType: 'order.verification.verdict_recorded',
      payload: {
        orderId: record.order_id,
        verificationRecordId: record.id,
        verdict: input.verdict,
        status: nextStatus,
        method: input.method ?? record.method,
        authenticityResult: input.authenticityResult ?? null,
      },
      actorId: ctx.actorId,
      deduplicationKey: `order.verification.verdict_recorded:${record.id}`,
    });

    if (nextStatus === 'verified') {
      await appendVerificationRecordEvent(client, {
        recordId: record.id,
        eventType: 'dispatch_released',
        actorKind: 'system',
        deduplicationKey: `dispatch_released:${record.id}`,
        metadata: { reason: 'verdict_matches' },
      });
      if (record.order_id) {
        await appendOrderVerificationEvent(client, {
          orderId: record.order_id,
          eventType: 'order.verification_verified',
          actorId: ctx.actorId,
          deduplicationKey: `order.verification_verified:${record.id}`,
          metadata: {
            verificationRecordId: record.id,
            verdict: input.verdict,
          },
        });
      }
      await appendDomainEvent(client, {
        aggregateType: 'verification_record',
        aggregateId: record.id,
        eventType: 'order.verification.completed',
        payload: {
          orderId: record.order_id,
          verificationRecordId: record.id,
          status: 'verified',
          verdict: input.verdict,
        },
        actorId: ctx.actorId,
        deduplicationKey: `order.verification.completed:${record.id}`,
      });
    } else if (record.order_id) {
      await appendOrderVerificationEvent(client, {
        orderId: record.order_id,
        eventType: 'order.verification_decision_due',
        actorId: ctx.actorId,
        deduplicationKey: `order.verification_decision_due:${record.id}`,
        metadata: {
          verificationRecordId: record.id,
          verdict: input.verdict,
          buyerDecisionDueAt: decisionDueAt,
        },
      });
    }

    // A counterfeit result or a drastically-differing verdict is durable
    // negative evidence against the seller — the trust projection reads the
    // evidence table, not the verdict row (spec §3 seller-trust hook).
    if (
      input.authenticityResult === 'counterfeit'
      || input.verdict === 'differs_drastically'
    ) {
      await recordVerificationTrustEvidence(client, {
        sellerId: record.seller_id,
        recordId: record.id,
        outcome:
          input.authenticityResult === 'counterfeit'
            ? 'counterfeit'
            : 'differs_drastically',
      });
    }

    await client.query('COMMIT');

    // ── Post-commit fan-out — dedup-keyed, best-effort. ──────────────────
    if (record.order_id) {
      const notify = notifyFn(ctx);
      await notifyVerificationParties(notify, {
        orderId: record.order_id,
        recordId: record.id,
        buyerId: record.buyer_id,
        sellerId: record.seller_id,
        eventType: 'order_verification_verdict',
        title:
          nextStatus === 'verified'
            ? 'Item verified — matches its listing'
            : 'Verification outcome available',
        body:
          nextStatus === 'verified'
            ? 'The item passed verification and the seller can now dispatch.'
            : 'The check found differences from the listing — the full report is on the order.',
        log: ctx.log,
      });
      if (opensWindow && record.buyer_id) {
        try {
          await notify({
            userId: record.buyer_id,
            title: 'Verification decision needed',
            body: 'The item differs from its listing — review the report and choose to accept or request a refund within 72 hours.',
            eventType: 'order_verification_decision_required',
            payload: {
              orderId: record.order_id,
              verificationRecordId: record.id,
            },
            route: { name: 'order_detail', orderId: record.order_id },
            idempotencyKey: `order_verification_decision_required:${record.id}:${record.buyer_id}`,
          });
        } catch (error) {
          ctx.log?.warn(
            { err: error, recordId: record.id },
            'verification decision-required notification failed',
          );
        }
      }
      if (nextStatus === 'verified') {
        await emitVerificationCardSafely(ctx, record.order_id, 'order_verified');
      }
    }

    return opOk({ record: updatedRecord });
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Client may already be released.
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Manual SLA sweep trigger (mirrors the periodic
 * verificationSlaSweepHandler): mark breaches, close expired buyer-decision
 * windows to auto_refund, heal orphan verification_requested flags. The
 * sweep itself lives in lib/verificationRecord.ts so the worker handler and
 * this route share one implementation; this op adds the ops-auth shim and
 * the post-commit party fan-out.
 */
export async function runVerificationSweepOp(
  ctx: VerificationOpContext,
  input: { batchSize?: number; slaBusinessDays?: number },
): Promise<VerificationOpResult> {
  const result = await runVerificationSlaSweep(ctx.db, {
    batchSize: input.batchSize ?? 200,
    slaBusinessDays:
      input.slaBusinessDays ?? config.verificationSlaBusinessDays,
  });
  if (!result) {
    return opOk({
      skipped: true,
      reason: 'verification_tables_unavailable',
      breachedCount: 0,
      autoRefundedCount: 0,
      healedCount: 0,
      breachedRecordIds: [],
      autoRefundedRecordIds: [],
      healedOrderIds: [],
    });
  }

  const notify = notifyFn(ctx);
  for (const n of result.notifications) {
    try {
      // Literal eventType at the emit site — the notification-contract
      // test source-scans for a declared literal, so the kind branch is
      // written as two emits rather than a runtime field passthrough.
      const shared = {
        userId: n.userId,
        payload: { orderId: n.orderId, verificationRecordId: n.recordId },
        idempotencyKey: `${n.eventType}:${n.recordId}:${n.userId}`,
        route: { name: 'order_detail', orderId: n.orderId },
      };
      if (n.kind === 'sla_breached') {
        await notify({
          ...shared,
          title: 'Verification is taking longer than promised',
          body: "The item check has passed its promised deadline — we're on it.",
          eventType: 'order_verification_sla_breached',
        });
      } else {
        await notify({
          ...shared,
          title: 'Verification refund initiated',
          body: 'The buyer decision window closed without a response — a full refund has been initiated.',
          eventType: 'order_verification_refund_initiated',
        });
      }
    } catch (error) {
      ctx.log?.warn(
        { err: error, recordId: n.recordId, userId: n.userId },
        'verification sweep notification fan-out failed',
      );
    }
  }

  return opOk({
    breachedCount: result.breachedRecordIds.length,
    autoRefundedCount: result.autoRefundedRecordIds.length,
    healedCount: result.healedOrderIds.length,
    breachedRecordIds: result.breachedRecordIds,
    autoRefundedRecordIds: result.autoRefundedRecordIds,
    healedOrderIds: result.healedOrderIds,
  });
}

// ─── Buyer decision (party plane only — the decision is the buyer's) ──────

function decisionWindowOpen(record: VerificationRecordRow): boolean {
  return (
    record.status === 'verdict_recorded'
    && record.buyer_decision === null
    && record.buyer_decision_due_at !== null
    && verdictOpensBuyerWindow(record.verdict)
  );
}

/**
 * accept | refund_requested — the buyer's response inside the 72h window.
 * The same verdict is a replayable 200; a closed/absent window is 409
 * VERIFICATION_NO_DECISION_WINDOW. request-refund routes money through the
 * existing refund machinery — support ticket + refund_executions
 * pending_check — never a parallel flow.
 */
async function applyBuyerDecision(
  ctx: VerificationOpContext,
  orderId: string,
  decision: 'accepted' | 'refund_requested',
): Promise<VerificationOpResult> {
  const client = await ctx.db.connect();
  let refundInitiation: { refundExecutionId: string; supportTicketId: string } | null =
    null;
  let cardState: 'order_verified' | 'order_verification_failed' | null = null;
  let notifyEventType:
    | 'order_verification_verdict'
    | 'order_verification_refund_initiated'
    | null = null;
  let notifyTitle = '';
  let notifyBody = '';
  try {
    await client.query('BEGIN');
    if (!(await verificationTablesAvailable(client))) {
      await client.query('ROLLBACK');
      return opError(
        503,
        'VERIFICATION_UNAVAILABLE',
        'Verification records are unavailable',
      );
    }
    const order = await loadOrderRow(client, orderId);
    if (!order) {
      await client.query('ROLLBACK');
      return opError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }
    // The decision is the buyer's — the seller never speaks for them.
    if (order.buyer_id !== ctx.actorId && ctx.role !== 'admin') {
      await client.query('ROLLBACK');
      return opError(
        403,
        'FORBIDDEN',
        'Only the buyer can respond to a verification outcome',
      );
    }
    const record = await lockVerificationRecordForOrder(client, orderId);
    if (!record) {
      await client.query('ROLLBACK');
      return opError(
        404,
        'VERIFICATION_NOT_FOUND',
        'No verification record exists for this order',
      );
    }

    // Replay — the recorded decision stands; never re-decide.
    if (record.buyer_decision === decision) {
      const verification = await partyVerificationView(client, record);
      await client.query('COMMIT');
      return opOk({ idempotent: true, verification });
    }

    if (!decisionWindowOpen(record)) {
      await client.query('ROLLBACK');
      return opError(
        409,
        'VERIFICATION_NO_DECISION_WINDOW',
        'No open buyer decision window for this verification',
        {
          status: record.status,
          buyerDecision: record.buyer_decision,
          buyerDecisionDueAt: record.buyer_decision_due_at,
        },
      );
    }

    if (decision === 'accepted') {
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
        actorId: ctx.actorId,
        actorKind: 'buyer',
        deduplicationKey: `buyer_accepted:${record.id}`,
        metadata: { verdict: record.verdict },
      });
      await appendVerificationRecordEvent(client, {
        recordId: record.id,
        eventType: 'dispatch_released',
        actorKind: 'system',
        deduplicationKey: `dispatch_released:${record.id}`,
        metadata: { reason: 'buyer_accepted_differing' },
      });
      await appendOrderVerificationEvent(client, {
        orderId,
        eventType: 'order.verification_verified',
        actorId: ctx.actorId,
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
        actorId: ctx.actorId,
        deduplicationKey: `order.verification.completed:${record.id}`,
      });
      cardState = 'order_verified';
      notifyEventType = 'order_verification_verdict';
      notifyTitle = 'Item verified';
      notifyBody =
        'The buyer accepted the verification report — dispatch is now released.';
    } else {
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
      await appendVerificationRecordEvent(client, {
        recordId: record.id,
        eventType: 'buyer_refund_requested',
        actorId: ctx.actorId,
        actorKind: 'buyer',
        deduplicationKey: `buyer_refund_requested:${record.id}`,
        metadata: { verdict: record.verdict },
      });
      await appendOrderVerificationEvent(client, {
        orderId,
        eventType: 'order.verification_rejected',
        actorId: ctx.actorId,
        deduplicationKey: `order.verification_rejected:${record.id}`,
        metadata: {
          verificationRecordId: record.id,
          verdict: record.verdict,
          buyerDecision: 'refund_requested',
        },
      });
      // Engage the EXISTING refund machinery — a buyer_protection support
      // ticket (already a hard escrow block) plus a refund_executions row on
      // the maker-checker queue. Never a parallel flow.
      refundInitiation = await initiateVerificationRefund(client, {
        orderId,
        recordId: record.id,
        buyerId: order.buyer_id,
        sellerId: order.seller_id,
        amountGbp: Number(order.total_gbp ?? 0),
        decision: 'refund_requested',
        verdict: record.verdict,
      });
      if (record.verdict === 'differs_drastically') {
        await recordVerificationTrustEvidence(client, {
          sellerId: record.seller_id,
          recordId: record.id,
          outcome: 'differs_drastically',
        });
      }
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
        actorId: ctx.actorId,
        deduplicationKey: `order.verification.completed:${record.id}`,
      });
      cardState = 'order_verification_failed';
      notifyEventType = 'order_verification_refund_initiated';
      notifyTitle = 'Verification refund initiated';
      notifyBody =
        'The buyer declined the item after verification — a full refund has been initiated.';
    }

    const fresh = await getVerificationRecordById(client, record.id);
    const verification = fresh
      ? await partyVerificationView(client, fresh)
      : null;
    await client.query('COMMIT');

    // Post-commit fan-out — card + party notifications are best-effort and
    // dedup-keyed; a queue/card failure never rolls back the decision.
    if (cardState) {
      await emitVerificationCardSafely(ctx, orderId, cardState);
    }
    if (notifyEventType) {
      await notifyVerificationParties(notifyFn(ctx), {
        orderId,
        recordId: record.id,
        buyerId: record.buyer_id ?? ctx.actorId,
        sellerId: record.seller_id,
        eventType: notifyEventType,
        title: notifyTitle,
        body: notifyBody,
        log: ctx.log,
      });
    }

    return opOk({
      verification,
      ...(refundInitiation
        ? {
            refundExecutionId: refundInitiation.refundExecutionId,
            supportTicketId: refundInitiation.supportTicketId,
          }
        : {}),
    });
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Client may already be released.
    }
    throw error;
  } finally {
    client.release();
  }
}

// ─── Route registration ───────────────────────────────────────────────────

export interface VerificationRecordRouteDeps {
  app: FastifyInstance;
  db: Pool;
  /** Injectable for tests — defaults to the canonical notification queue
   *  (lazy-imported workerRuntime.queueUserNotification). */
  queueUserNotificationFn?: QueueUserNotificationFn;
  /** Injectable for tests — defaults to the real commerce-card emitter. */
  emitOrderCommerceCardFn?: EmitOrderCommerceCardFn;
}

const orderIdParamsSchema = z.object({
  orderId: z.string().min(4).max(64),
});

const recordIdParamsSchema = z.object({
  recordId: z.string().min(3).max(80),
});

const queueQuerySchema = z.object({
  status: z.string().max(40).optional(),
  breached: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

const checksBodySchema = z.object({
  items: z
    .array(
      z.object({
        checkCode: z.string().min(1).max(80),
        state: z.enum(['unchecked', 'pass', 'fail', 'not_applicable']),
        note: z.string().max(2000).optional(),
        evidenceMediaIds: z.array(z.string().min(1).max(120)).max(20).optional(),
      }),
    )
    .min(1)
    .max(50),
  expectedVersion: z.number().int().positive().optional(),
});

const verdictBodySchema = z.object({
  verdict: z.enum(['matches', 'differs_acceptable', 'differs_drastically']),
  verdictNotes: z.string().max(4000).optional(),
  authenticityResult: z
    .enum(['authentic', 'counterfeit', 'inconclusive'])
    .optional(),
  method: z.enum(['ai_photo_triage', 'remote_expert', 'lab']).optional(),
  methodDetail: z.record(z.unknown()).optional(),
  certificateId: z.string().min(3).max(120).optional(),
});

const escalateBodySchema = z.object({
  reason: z.string().max(500).optional(),
  slaBusinessDays: z.number().int().min(1).max(30).optional(),
});

const sweepBodySchema = z.object({
  batchSize: z.number().int().min(1).max(5000).optional(),
  slaBusinessDays: z.number().int().min(1).max(30).optional(),
});

export function registerVerificationRecordRoutes({
  app,
  db,
  queueUserNotificationFn = queueUserNotificationLazy,
  emitOrderCommerceCardFn = emitOrderCommerceCard,
}: VerificationRecordRouteDeps): void {
  const opContext = (
    request: FastifyRequest,
    actor: { userId: string; role?: string },
  ): VerificationOpContext => ({
    db,
    actorId: actor.userId,
    role: actor.role ?? 'user',
    log: request.log,
    queueUserNotificationFn,
    emitOrderCommerceCardFn,
  });

  const send = (reply: FastifyReply, result: VerificationOpResult) => {
    reply.code(result.status);
    return result.body;
  };

  // ── GET /orders/:orderId/verification — dual-visible party read ────────
  app.get('/orders/:orderId/verification', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const { orderId } = orderIdParamsSchema.parse(request.params);

    const order = await loadOrderRow(db, orderId);
    if (!order) {
      reply.code(404);
      return { ok: false, error: 'Order not found', code: 'ORDER_NOT_FOUND' };
    }
    const isParty =
      actor.userId === order.buyer_id
      || actor.userId === order.seller_id
      || isInspectorOrOps(actor.role);
    if (!isParty) {
      reply.code(403);
      return {
        ok: false,
        error: 'Forbidden: order access denied',
        code: 'FORBIDDEN',
      };
    }

    // Pre-migration tolerance + honest absence — 'verification: null' is
    // the 'not_requested' convention, never a fabricated record.
    if (!(await verificationTablesAvailable(db))) {
      return { ok: true, verification: null };
    }
    const record = await getVerificationRecordForOrder(db, orderId);
    if (!record) {
      return { ok: true, verification: null };
    }
    const verification = await partyVerificationView(db, record);
    return { ok: true, verification };
  });

  // ── POST /orders/:orderId/verification/accept — buyer decision ──────────
  app.post('/orders/:orderId/verification/accept', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const { orderId } = orderIdParamsSchema.parse(request.params);
    const result = await applyBuyerDecision(
      opContext(request, { userId: actor.userId, role: actor.role }),
      orderId,
      'accepted',
    );
    return send(reply, result);
  });

  // ── POST /orders/:orderId/verification/request-refund — buyer decision ──
  app.post(
    '/orders/:orderId/verification/request-refund',
    async (request, reply) => {
      const actor = authUserOf(request);
      if (!actor?.userId) {
        reply.code(401);
        return { ok: false, error: 'Unauthorized' };
      }
      const { orderId } = orderIdParamsSchema.parse(request.params);
      const result = await applyBuyerDecision(
        opContext(request, { userId: actor.userId, role: actor.role }),
        orderId,
        'refund_requested',
      );
      return send(reply, result);
    },
  );

  // ── GET /ops/verification/queue — inspector work list ──────────────────
  app.get('/ops/verification/queue', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!isInspectorOrOps(actor.role)) {
      reply.code(403);
      return {
        ok: false,
        error: 'Inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const query = queueQuerySchema.parse(request.query ?? {});
    const result = await listVerificationQueueOp(
      opContext(request, { userId: actor.userId, role: actor.role }),
      query,
    );
    return send(reply, result);
  });

  // ── GET /ops/verification/:recordId — full internal record ─────────────
  app.get('/ops/verification/:recordId', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!isInspectorOrOps(actor.role)) {
      reply.code(403);
      return {
        ok: false,
        error: 'Inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const { recordId } = recordIdParamsSchema.parse(request.params);
    const result = await getVerificationRecordDetailOp(
      opContext(request, { userId: actor.userId, role: actor.role }),
      { recordId },
    );
    return send(reply, result);
  });

  // ── POST /ops/verification/:recordId/claim ─────────────────────────────
  app.post('/ops/verification/:recordId/claim', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!isInspectorOrOps(actor.role)) {
      reply.code(403);
      return {
        ok: false,
        error: 'Inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const { recordId } = recordIdParamsSchema.parse(request.params);
    const result = await claimVerificationRecordOp(
      opContext(request, { userId: actor.userId, role: actor.role }),
      { recordId },
    );
    return send(reply, result);
  });

  // ── POST /ops/verification/:recordId/escalate ──────────────────────────
  app.post('/ops/verification/:recordId/escalate', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!isInspectorOrOps(actor.role)) {
      reply.code(403);
      return {
        ok: false,
        error: 'Inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const { recordId } = recordIdParamsSchema.parse(request.params);
    const body = escalateBodySchema.parse(request.body ?? {});
    const result = await escalateVerificationRecordOp(
      opContext(request, { userId: actor.userId, role: actor.role }),
      { recordId, ...body },
    );
    return send(reply, result);
  });

  // ── PUT /ops/verification/:recordId/checks — checklist upsert ──────────
  app.put('/ops/verification/:recordId/checks', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!isInspectorOrOps(actor.role)) {
      reply.code(403);
      return {
        ok: false,
        error: 'Inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const { recordId } = recordIdParamsSchema.parse(request.params);
    const body = checksBodySchema.parse(request.body ?? {});
    const result = await updateVerificationChecksOp(
      opContext(request, { userId: actor.userId, role: actor.role }),
      { recordId, items: body.items, expectedVersion: body.expectedVersion },
    );
    return send(reply, result);
  });

  // ── POST /ops/verification/:recordId/verdict ───────────────────────────
  app.post('/ops/verification/:recordId/verdict', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!isInspectorOrOps(actor.role)) {
      reply.code(403);
      return {
        ok: false,
        error: 'Inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const { recordId } = recordIdParamsSchema.parse(request.params);
    const body = verdictBodySchema.parse(request.body ?? {});
    const idempotencyKey = request.headers['idempotency-key'];
    const result = await recordVerificationVerdictOp(
      opContext(request, { userId: actor.userId, role: actor.role }),
      {
        recordId,
        verdict: body.verdict,
        verdictNotes: body.verdictNotes,
        authenticityResult: body.authenticityResult,
        method: body.method,
        methodDetail: body.methodDetail,
        certificateId: body.certificateId,
        idempotencyKey:
          typeof idempotencyKey === 'string' ? idempotencyKey.slice(0, 200) : undefined,
      },
    );
    return send(reply, result);
  });

  // ── POST /ops/verification/sla-sweep — manual sweep trigger ────────────
  app.post('/ops/verification/sla-sweep', async (request, reply) => {
    const actor = authUserOf(request);
    if (!actor?.userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    if (!isInspectorOrOps(actor.role)) {
      reply.code(403);
      return {
        ok: false,
        error: 'Inspector or ops role required',
        code: 'FORBIDDEN',
      };
    }
    const body = sweepBodySchema.parse(request.body ?? {});
    const result = await runVerificationSweepOp(
      opContext(request, { userId: actor.userId, role: actor.role }),
      body,
    );
    return send(reply, result);
  });
}
