/**
 * VerificationRecord domain library (O3 — spec:
 * docs/superpowers/plans/verification-record-spec.md).
 *
 * The durable, party-facing QC artefact behind the checkout
 * `verification_requested` flag (migration 286) and the Redis-only
 * authentication pipeline. Three tables (migration 355):
 *
 *   verification_records        — one record per order (or listing-level,
 *                                 order_id NULL, for seller-initiated
 *                                 pre-sale verification → the pre_verified
 *                                 inventory a later checkout rebinds)
 *   verification_record_checks  — itemised checklist, seeded from the
 *                                 versioned catalogue below
 *   verification_record_events  — append-only audit, dedup-keyed
 *
 * Honesty constraints baked in:
 *   - `remote_check` verifies *evidence* (photos/details) in the
 *     paid→shipped window — there is no physical hub, so the method must
 *     always say what was actually examined.
 *   - SLA breaches are *marked and notified*, never auto-failed. A silent
 *     buyer decision window auto-refunds (never auto-accepts).
 *   - `rejected` routes money to the existing refund machinery (support
 *     ticket + refund_executions pending_check), never to the seller.
 */
import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { appendDomainEvent } from './domainOutbox.js';
import { toJsonString, type DbQueryable } from './workerHelpers.js';

// ─── Types ──────────────────────────────────────────────────────────────────

export type VerificationPath = 'remote_check' | 'pre_verified';

export type VerificationRecordStatus =
  | 'requested'
  | 'in_triage'
  | 'in_review'
  | 'verdict_recorded'
  | 'verified'
  | 'rejected'
  | 'cancelled';

export type VerificationVerdict =
  | 'matches'
  | 'differs_acceptable'
  | 'differs_drastically';

export type VerificationMethod =
  | 'ai_photo_triage'
  | 'remote_expert'
  | 'lab';

export type VerificationAuthenticityResult =
  | 'authentic'
  | 'counterfeit'
  | 'inconclusive';

export type VerificationCheckState =
  | 'unchecked'
  | 'pass'
  | 'fail'
  | 'not_applicable';

export type VerificationBuyerDecision =
  | 'accepted'
  | 'refund_requested'
  | 'auto_refund';

export interface VerificationRecordRow {
  id: string;
  order_id: string | null;
  listing_id: string;
  buyer_id: string | null;
  seller_id: string;
  path: VerificationPath;
  status: VerificationRecordStatus;
  verdict: VerificationVerdict | null;
  verdict_notes: string | null;
  verdict_recorded_at: string | null;
  verdict_recorded_by: string | null;
  method: VerificationMethod | null;
  method_detail: Record<string, unknown>;
  authenticity_result: VerificationAuthenticityResult | null;
  inspector_id: string | null;
  inspector_claimed_at: string | null;
  pipeline_request_id: string | null;
  certificate_id: string | null;
  sla_due_at: string | null;
  sla_breached_at: string | null;
  sla_breach_notified_at: string | null;
  buyer_decision_due_at: string | null;
  buyer_decision: VerificationBuyerDecision | null;
  buyer_decided_at: string | null;
  dispatch_released_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface VerificationCheckRow {
  id: number;
  record_id: string;
  check_code: string;
  label: string;
  required: boolean;
  state: VerificationCheckState;
  note: string | null;
  evidence_media_ids: string[];
  checked_at: string | null;
  checked_by: string | null;
}

export interface VerificationRecordEventRow {
  id: number;
  record_id: string;
  event_type: string;
  actor_id: string | null;
  actor_kind: 'buyer' | 'seller' | 'inspector' | 'system';
  deduplication_key: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

// ─── Checklist catalogue (method_detail.checksVersion = 1) ─────────────────

export const VERIFICATION_CHECKS_VERSION = 1;

export const STANDARD_VERIFICATION_CHECKS: ReadonlyArray<{
  checkCode: string;
  label: string;
  required: boolean;
}> = [
  {
    checkCode: 'item_identity',
    label: 'Item matches listing title, brand and variant',
    required: true,
  },
  {
    checkCode: 'condition_vs_listing',
    label: "Condition consistent with the listing's declared condition",
    required: true,
  },
  {
    checkCode: 'authenticity_signals',
    label: 'No counterfeit indicators in photos/details',
    required: true,
  },
  {
    checkCode: 'completeness',
    label: 'Accessories/parts described in the listing are present in evidence',
    required: false,
  },
  {
    checkCode: 'photo_evidence_quality',
    label: 'Seller/listing photos are sufficient to judge the above',
    required: true,
  },
];

export const VERIFICATION_TERMINAL_STATUSES: ReadonlySet<VerificationRecordStatus> =
  new Set(['verified', 'rejected', 'cancelled']);

export const VERIFICATION_IN_FLIGHT_STATUSES: ReadonlySet<VerificationRecordStatus> =
  new Set(['requested', 'in_triage', 'in_review']);

/** Buyer decision window on differs_* verdicts (Vestiaire 72h). */
export const BUYER_DECISION_WINDOW_HOURS = 72;

// ─── Business-day helper ────────────────────────────────────────────────────
// No business-day calendar helper exists elsewhere in the codebase (dispatch
// SLA uses calendar days) — the remote_check "2 business days from paid"
// promise lands here per the spec.

export function addBusinessDays(base: Date, days: number): Date {
  const result = new Date(base.getTime());
  let remaining = days;
  while (remaining > 0) {
    result.setUTCDate(result.getUTCDate() + 1);
    const dow = result.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      remaining -= 1;
    }
  }
  return result;
}

// ─── Availability probes (pre-migration tolerance) ─────────────────────────

export async function verificationTablesAvailable(
  client: DbQueryable,
): Promise<boolean> {
  const result = await client.query<{ ready: boolean }>(
    `SELECT to_regclass('public.verification_records') IS NOT NULL
        AND to_regclass('public.verification_record_checks') IS NOT NULL
        AND to_regclass('public.verification_record_events') IS NOT NULL AS ready`,
  );
  return result.rows[0]?.ready === true;
}

/** orders.verification_record_id / verification_path gate columns (355). */
let orderVerificationColumnsCache: boolean | null = null;

export async function orderVerificationColumnsAvailable(
  client: DbQueryable,
): Promise<boolean> {
  if (orderVerificationColumnsCache !== null) {
    return orderVerificationColumnsCache;
  }
  const result = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'orders'
         AND column_name = 'verification_record_id'
     ) AS exists`,
  );
  orderVerificationColumnsCache = Boolean(result.rows[0]?.exists);
  return orderVerificationColumnsCache;
}

/** Test seam — the column probe caches process-wide. */
export function resetOrderVerificationColumnsCache(): void {
  orderVerificationColumnsCache = null;
}

// ─── Events ────────────────────────────────────────────────────────────────

/** Append a dedup-keyed audit row. Returns true when actually inserted. */
export async function appendVerificationRecordEvent(
  client: DbQueryable,
  input: {
    recordId: string;
    eventType: string;
    actorId?: string | null;
    actorKind?: 'buyer' | 'seller' | 'inspector' | 'system';
    deduplicationKey?: string;
    metadata?: Record<string, unknown>;
  },
): Promise<boolean> {
  const result = await client.query<{ id: number }>(
    `INSERT INTO verification_record_events (
       record_id, event_type, actor_id, actor_kind, deduplication_key, metadata
     )
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     ON CONFLICT (record_id, deduplication_key)
       WHERE deduplication_key IS NOT NULL
     DO NOTHING
     RETURNING id`,
    [
      input.recordId,
      input.eventType,
      input.actorId ?? null,
      input.actorKind ?? 'system',
      input.deduplicationKey ?? null,
      toJsonString(input.metadata ?? {}),
    ],
  );
  return (result.rowCount ?? 0) > 0;
}

/** order_events timeline row — same dedup discipline as checkout writes. */
export async function appendOrderVerificationEvent(
  client: DbQueryable,
  input: {
    orderId: string;
    eventType: string;
    actorId?: string | null;
    source?: string;
    deduplicationKey: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO order_events (
       order_id, event_type, actor_id, source, deduplication_key, metadata
     )
     VALUES ($1, $2, $3, 'verification', $4, $5::jsonb)
     ON CONFLICT (order_id, deduplication_key)
       WHERE deduplication_key IS NOT NULL
     DO NOTHING`,
    [
      input.orderId,
      input.eventType,
      input.actorId ?? null,
      input.deduplicationKey,
      toJsonString(input.metadata ?? {}),
    ],
  );
}

// ─── Checklist seeding ─────────────────────────────────────────────────────

/** Seed the versioned standard checklist — idempotent per record. */
export async function seedVerificationChecks(
  client: DbQueryable,
  recordId: string,
): Promise<void> {
  for (const check of STANDARD_VERIFICATION_CHECKS) {
    await client.query(
      `INSERT INTO verification_record_checks (
         record_id, check_code, label, required
       )
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (record_id, check_code) DO NOTHING`,
      [recordId, check.checkCode, check.label, check.required],
    );
  }
}

// ─── Record creation / rebinding ────────────────────────────────────────────

/**
 * Create the remote_check record for an order — intended to run INSIDE the
 * order's transaction so the artefact is part of the order contract, never
 * best-effort. Idempotent: the partial unique index on order_id makes a
 * concurrent/duplicate create a no-op returning the existing record.
 *
 * `sla_due_at` stays NULL here — the 2-business-day clock starts at order
 * `paid` (markVerificationSlaStarted), not at checkout.
 */
export async function createVerificationRecordForOrder(
  client: DbQueryable,
  input: {
    orderId: string;
    listingId: string;
    buyerId: string;
    sellerId: string;
    actorId?: string | null;
    /** true when the server threshold auto-included verification. */
    autoIncluded?: boolean;
    /** auth_order_{orderId} — set once the Redis pipeline request exists. */
    pipelineRequestId?: string | null;
  },
): Promise<{ record: VerificationRecordRow | null; created: boolean }> {
  const recordId = `vr_${crypto.randomUUID()}`;
  const inserted = await client.query<VerificationRecordRow>(
    `INSERT INTO verification_records (
       id, order_id, listing_id, buyer_id, seller_id,
       path, status, method_detail, pipeline_request_id
     )
     VALUES (
       $1, $2, $3, $4, $5,
       'remote_check', 'requested', $6::jsonb, $7
     )
     ON CONFLICT (order_id) WHERE order_id IS NOT NULL DO NOTHING
     RETURNING *`,
    [
      recordId,
      input.orderId,
      input.listingId,
      input.buyerId,
      input.sellerId,
      toJsonString({
        checksVersion: VERIFICATION_CHECKS_VERSION,
        autoIncluded: input.autoIncluded === true,
      }),
      input.pipelineRequestId ?? null,
    ],
  );

  const record = inserted.rows[0] ?? null;
  if (record) {
    await appendVerificationRecordEvent(client, {
      recordId: record.id,
      eventType: 'created',
      actorId: input.actorId ?? null,
      actorKind: 'buyer',
      deduplicationKey: `created:${input.orderId}`,
      metadata: {
        path: 'remote_check',
        autoIncluded: input.autoIncluded === true,
      },
    });
    await client.query(
      `UPDATE orders
       SET verification_record_id = $2,
           verification_path = 'remote_check',
           updated_at = NOW()
       WHERE id = $1`,
      [input.orderId, record.id],
    );
    await appendOrderVerificationEvent(client, {
      orderId: input.orderId,
      eventType: 'order.verification_requested',
      actorId: input.actorId ?? null,
      deduplicationKey: `order.verification_requested:${input.orderId}`,
      metadata: {
        verificationRecordId: record.id,
        path: 'remote_check',
        autoIncluded: input.autoIncluded === true,
      },
    });
    return { record, created: true };
  }

  // Idempotent replay — return the existing record bound to this order.
  const existing = await client.query<VerificationRecordRow>(
    `SELECT * FROM verification_records WHERE order_id = $1 LIMIT 1`,
    [input.orderId],
  );
  if (existing.rows[0]) {
    await client.query(
      `UPDATE orders
       SET verification_record_id = $2,
           verification_path = 'remote_check',
           updated_at = NOW()
       WHERE id = $1 AND verification_record_id IS NULL`,
      [input.orderId, existing.rows[0].id],
    );
  }
  return { record: existing.rows[0] ?? null, created: false };
}

/**
 * The pre_verified path: find a live listing-level verified record the
 * checkout can consume — a `verified` record still unbound to an order,
 * issued within the badge-validity window (the 1-year cert TTL).
 */
export async function findLivePreVerifiedRecord(
  client: DbQueryable,
  input: { listingId: string; badgeValidityDays: number },
): Promise<VerificationRecordRow | null> {
  const result = await client.query<VerificationRecordRow>(
    `SELECT *
     FROM verification_records
     WHERE listing_id = $1
       AND order_id IS NULL
       AND status = 'verified'
       AND created_at >= NOW() - ($2 || ' days')::interval
     ORDER BY created_at DESC
     LIMIT 1
     FOR UPDATE`,
    [input.listingId, String(input.badgeValidityDays)],
  );
  return result.rows[0] ?? null;
}

/**
 * Rebind a listing-level verified record to the order that consumed it.
 * Already terminal `verified`; dispatch releases immediately — the check
 * predates the sale, so "ships immediately" is the truthful contract.
 */
export async function rebindPreVerifiedRecordToOrder(
  client: DbQueryable,
  input: {
    recordId: string;
    orderId: string;
    buyerId: string;
    actorId?: string | null;
  },
): Promise<VerificationRecordRow | null> {
  const rebound = await client.query<VerificationRecordRow>(
    `UPDATE verification_records
     SET order_id = $2,
         buyer_id = $3,
         dispatch_released_at = COALESCE(dispatch_released_at, NOW()),
         version = version + 1,
         updated_at = NOW()
     WHERE id = $1
       AND order_id IS NULL
       AND status = 'verified'
     RETURNING *`,
    [input.recordId, input.orderId, input.buyerId],
  );
  const record = rebound.rows[0];
  if (!record) {
    return null;
  }
  await appendVerificationRecordEvent(client, {
    recordId: record.id,
    eventType: 'rebound_to_order',
    actorId: input.actorId ?? null,
    actorKind: 'system',
    deduplicationKey: `rebound_to_order:${input.orderId}`,
    metadata: { orderId: input.orderId },
  });
  await appendVerificationRecordEvent(client, {
    recordId: record.id,
    eventType: 'dispatch_released',
    actorKind: 'system',
    deduplicationKey: `dispatch_released:${record.id}`,
    metadata: { reason: 'pre_verified_path' },
  });
  await client.query(
    `UPDATE orders
     SET verification_record_id = $2,
         verification_path = 'pre_verified',
         updated_at = NOW()
     WHERE id = $1`,
    [input.orderId, record.id],
  );
  await appendOrderVerificationEvent(client, {
    orderId: input.orderId,
    eventType: 'order.verification_requested',
    actorId: input.actorId ?? null,
    deduplicationKey: `order.verification_requested:${input.orderId}`,
    metadata: {
      verificationRecordId: record.id,
      path: 'pre_verified',
      certificateId: record.certificate_id,
    },
  });
  return record;
}

// ─── SLA ───────────────────────────────────────────────────────────────────

/**
 * Start the remote_check verdict clock at order `paid`. Called from every
 * status→'paid' transition; the WHERE clause makes repeats no-ops and keeps
 * the deadline anchored to paid_at — never reset by later review activity.
 */
export async function markVerificationSlaStarted(
  client: DbQueryable,
  input: { orderId: string; slaBusinessDays: number },
): Promise<void> {
  const due = await client.query<{ paid_at: string | null }>(
    `SELECT paid_at::text FROM orders WHERE id = $1 LIMIT 1`,
    [input.orderId],
  );
  const anchor = due.rows[0]?.paid_at
    ? new Date(due.rows[0].paid_at)
    : new Date();
  const dueAt = addBusinessDays(anchor, input.slaBusinessDays);
  await client.query(
    `UPDATE verification_records
     SET sla_due_at = $2, updated_at = NOW()
     WHERE order_id = $1
       AND path = 'remote_check'
       AND sla_due_at IS NULL
       AND status IN ('requested', 'in_triage', 'in_review')`,
    [input.orderId, dueAt.toISOString()],
  );
}

// ─── Gate predicates ────────────────────────────────────────────────────────

/**
 * remote_check dispatch gate: seller dispatch is blocked until
 * dispatch_released_at is set (record verified, or buyer accepted a
 * differs_* verdict). A rejected/cancelled record never releases — the item
 * never ships.
 */
export function verificationBlocksDispatch(
  record: Pick<VerificationRecordRow, 'path' | 'status' | 'dispatch_released_at'>,
): boolean {
  return (
    record.path === 'remote_check' && record.dispatch_released_at === null
  );
}

/**
 * Escrow gate: a non-terminal record, a verdict_recorded record with an
 * open buyer window, or a rejected record all block release — verified and
 * cancelled are the only states that let escrow flow normally (verified) or
 * are moot because the order itself is dead (cancelled). `rejected` blocks
 * forever: the money routes to the refund path, never to the seller.
 */
export function verificationBlocksEscrowRelease(
  record: Pick<VerificationRecordRow, 'status' | 'buyer_decision' | 'buyer_decision_due_at'>,
  now: Date = new Date(),
): boolean {
  if (record.status === 'verified' || record.status === 'cancelled') {
    return false;
  }
  if (record.status === 'rejected') {
    return true;
  }
  if (record.status === 'verdict_recorded') {
    // Open buyer decision window (or a closed one the sweep has not yet
    // processed) blocks; a decided window resolves the record to a
    // terminal status, so reaching here means the window is still live.
    if (record.buyer_decision === null) {
      return true;
    }
    return false;
  }
  // requested / in_triage / in_review
  return true;
}

/** Read the record bound to an order (via the denormalised gate column). */
export async function getVerificationRecordForOrder(
  client: DbQueryable,
  orderId: string,
): Promise<VerificationRecordRow | null> {
  const result = await client.query<VerificationRecordRow>(
    `SELECT * FROM verification_records WHERE order_id = $1 LIMIT 1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

export async function getVerificationRecordById(
  client: DbQueryable,
  recordId: string,
): Promise<VerificationRecordRow | null> {
  const result = await client.query<VerificationRecordRow>(
    `SELECT * FROM verification_records WHERE id = $1 LIMIT 1`,
    [recordId],
  );
  return result.rows[0] ?? null;
}

export async function listVerificationChecks(
  client: DbQueryable,
  recordId: string,
): Promise<VerificationCheckRow[]> {
  const result = await client.query<VerificationCheckRow>(
    `SELECT * FROM verification_record_checks
     WHERE record_id = $1
     ORDER BY id ASC`,
    [recordId],
  );
  return result.rows;
}

export async function listVerificationEvents(
  client: DbQueryable,
  recordId: string,
): Promise<VerificationRecordEventRow[]> {
  const result = await client.query<VerificationRecordEventRow>(
    `SELECT * FROM verification_record_events
     WHERE record_id = $1
     ORDER BY id ASC`,
    [recordId],
  );
  return result.rows;
}

// ─── Cancellation ──────────────────────────────────────────────────────────

/**
 * Order cancelled/refunded before the check completed — the record goes to
 * its 'cancelled' terminal state, check rows freeze as-is, the inspector
 * queue skips it. Idempotent per order.
 */
export async function cancelVerificationRecordForOrder(
  client: DbQueryable,
  input: { orderId: string; actorId?: string | null; reason?: string },
): Promise<boolean> {
  if (!(await verificationTablesAvailable(client))) {
    return false;
  }
  const cancelled = await client.query<{ id: string }>(
    `UPDATE verification_records
     SET status = 'cancelled', updated_at = NOW(), version = version + 1
     WHERE order_id = $1
       AND status NOT IN ('verified', 'rejected', 'cancelled')
     RETURNING id`,
    [input.orderId],
  );
  const recordId = cancelled.rows[0]?.id;
  if (!recordId) {
    return false;
  }
  await appendVerificationRecordEvent(client, {
    recordId,
    eventType: 'cancelled',
    actorId: input.actorId ?? null,
    actorKind: 'system',
    deduplicationKey: `cancelled:${input.orderId}`,
    metadata: { reason: input.reason ?? 'order_cancelled' },
  });
  return true;
}

// ─── Refund path integration ────────────────────────────────────────────────

export interface VerificationRefundInitiation {
  refundExecutionId: string;
  supportTicketId: string;
}

function verificationRequestHash(payload: Record<string, unknown>): string {
  const canonical = JSON.stringify(payload, Object.keys(payload).sort());
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * Engage the EXISTING refund machinery for a rejected verification — never
 * a parallel flow:
 *
 *   1. a support_tickets row (topic 'buyer_protection') — the same ticket
 *      the deliver path and escrow release-sweep already block on, so
 *      escrow is held for free while the refund is pending;
 *   2. a refund_executions row in 'pending' + maker_check 'pending_check' —
 *      the ops checker queue drives POST /refund-executions/:id/check,
 *      which moves real money (provider refund or internal credit) through
 *      the same rails as every other refund. The order stays in its live
 *      status so the checker's allowed-status gate still passes.
 *
 * Both writes are deduped: a replayed request-refund or a second sweep run
 * returns the existing execution rather than double-reserving the refund.
 */
export async function initiateVerificationRefund(
  client: DbQueryable,
  input: {
    orderId: string;
    recordId: string;
    buyerId: string;
    sellerId: string;
    amountGbp: number;
    decision: 'refund_requested' | 'auto_refund';
    verdict?: VerificationVerdict | null;
  },
): Promise<VerificationRefundInitiation> {
  const reason = 'verification_failed';
  const dedupKey = `verification.${input.decision}:${input.recordId}`;

  // Support ticket — deterministic id dedupes; an open buyer_protection
  // ticket is already a hard escrow block on both release paths.
  const ticketId = `stv_${crypto.createHash('sha256').update(dedupKey).digest('hex').slice(0, 24)}`;
  await client.query(
    `INSERT INTO support_tickets (id, user_id, order_id, topic_id, topic_label, details, status)
     VALUES ($1, $2, $3, 'buyer_protection', 'Verification failed', $4, 'open')
     ON CONFLICT (id) DO NOTHING`,
    [
      ticketId,
      input.buyerId,
      input.orderId,
      `Verification record ${input.recordId} ended in a refund decision (${input.decision})${
        input.verdict ? ` — verdict ${input.verdict}` : ''
      }.`,
    ],
  );

  // Refund execution on the maker-checker queue. request_hash is the idem
  // potence anchor — replaying the same decision resolves to the same row.
  const requestHash = verificationRequestHash({
    orderId: input.orderId,
    amountGbp: input.amountGbp,
    initiatorId: input.buyerId,
    reason,
    source: dedupKey,
  });
  const existing = await client.query<{ id: string }>(
    `SELECT id FROM refund_executions WHERE request_hash = $1 LIMIT 1`,
    [requestHash],
  );
  if (existing.rows[0]) {
    return { refundExecutionId: existing.rows[0].id, supportTicketId: ticketId };
  }

  const refundExecutionId = `rex_${crypto.randomUUID().replace(/-/g, '')}`;
  await client.query(
    `INSERT INTO refund_executions (
       id, order_id, request_hash, amount_gbp,
       initiator_id, initiator_role, status,
       maker_id, maker_check_status, maker_check_threshold_gbp,
       provider_response
     )
     VALUES ($1, $2, $3, $4, $5, 'system', 'pending', $5, 'pending_check', $6, $7::jsonb)`,
    [
      refundExecutionId,
      input.orderId,
      requestHash,
      input.amountGbp,
      input.buyerId,
      100,
      toJsonString({
        source: 'verification_record',
        verificationRecordId: input.recordId,
        decision: input.decision,
        verdict: input.verdict ?? null,
      }),
    ],
  );
  await client.query(
    `INSERT INTO operator_override_audit (
       entity_type, entity_id, action,
       operator_id, operator_role, reason,
       maker_id, maker_check_status, amount_gbp
     )
     VALUES ('order', $1, 'refund_execute', $2, 'system', $3, $4, 'pending_check', $5)`,
    [
      input.orderId,
      input.buyerId,
      `${reason} (${input.decision}, record ${input.recordId})`,
      input.buyerId,
      input.amountGbp,
    ],
  );

  return { refundExecutionId, supportTicketId: ticketId };
}

// ─── Seller trust evidence (migration 205, code widened in 355) ─────────────

/**
 * A counterfeit authenticity result or a differs_drastically verdict is
 * durable negative evidence against the seller — recorded under the
 * evidence-backed claim table so the trust projection reads it rather than
 * the verdict floating free. Upserted per (seller, code); the verdict label
 * lands in `tier` (the row is never rendered as a badge — the projection
 * only maps the positive codes).
 */
export async function recordVerificationTrustEvidence(
  client: DbQueryable,
  input: {
    sellerId: string;
    recordId: string;
    outcome: 'counterfeit' | 'differs_drastically';
  },
): Promise<void> {
  await client.query(
    `INSERT INTO seller_trust_evidence (
       id, seller_id, code, tier, computed_at, policy_version, state
     )
     VALUES ($1, $2, 'verification_failed', $3, NOW(), 'verification_record_v1', 'active')
     ON CONFLICT (seller_id, code) DO UPDATE SET
       tier = EXCLUDED.tier,
       computed_at = NOW(),
       updated_at = NOW()`,
    [
      `vte_${crypto.createHash('sha256').update(`verification_failed:${input.sellerId}`).digest('hex').slice(0, 24)}`,
      input.sellerId,
      `${input.outcome}:${input.recordId}`,
    ],
  );
}

// ─── SLA sweep ───────────────────────────────────────────────────────────────

export interface VerificationSlaSweepResult {
  breachedRecordIds: string[];
  autoRefundedRecordIds: string[];
  healedOrderIds: string[];
  /** Party-facing notification work for post-commit fan-out. */
  notifications: Array<{
    userId: string;
    eventType: string;
    orderId: string;
    recordId: string;
    kind: 'sla_breached' | 'refund_initiated';
  }>;
}

/**
 * The periodic sweep (worker handler + POST /ops/verification/sla-sweep):
 *
 *  1. mark sla_breached_at where due — breach is MARKED, never auto-failed
 *     (same posture as slaEscalationHandler);
 *  2. close expired buyer-decision windows → buyer_decision='auto_refund',
 *     status='rejected', refund engaged via initiateVerificationRefund in a
 *     per-order dedup key ('verification.auto_refund:{recordId}');
 *  3. heal orphan flags — orders.verification_requested with no record
 *     older than 1h get their remote_check record created (self-heals the
 *     pre-355 Redis-only failure mode).
 *
 * Idempotent: SKIP LOCKED claims, dedup-keyed events, ON CONFLICT writes.
 */
export async function runVerificationSlaSweep(
  pool: Pool,
  input: { batchSize: number; slaBusinessDays: number },
): Promise<VerificationSlaSweepResult | null> {
  const client = await pool.connect();
  const result: VerificationSlaSweepResult = {
    breachedRecordIds: [],
    autoRefundedRecordIds: [],
    healedOrderIds: [],
    notifications: [],
  };
  try {
    await client.query('BEGIN');

    if (!(await verificationTablesAvailable(client))) {
      await client.query('ROLLBACK');
      return null;
    }

    // ── Step 1: mark SLA breaches ─────────────────────────────────────────
    const breached = await client.query<{
      id: string;
      order_id: string | null;
      buyer_id: string | null;
      seller_id: string;
    }>(
      `SELECT id, order_id, buyer_id, seller_id
       FROM verification_records
       WHERE status IN ('requested', 'in_triage', 'in_review')
         AND sla_due_at IS NOT NULL
         AND sla_due_at <= NOW()
         AND sla_breached_at IS NULL
       ORDER BY sla_due_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [input.batchSize],
    );
    for (const record of breached.rows) {
      await client.query(
        `UPDATE verification_records
         SET sla_breached_at = NOW(),
             sla_breach_notified_at = NOW(),
             version = version + 1,
             updated_at = NOW()
         WHERE id = $1`,
        [record.id],
      );
      await appendVerificationRecordEvent(client, {
        recordId: record.id,
        eventType: 'sla_breached',
        actorKind: 'system',
        deduplicationKey: `sla_breached:${record.id}`,
      });
      if (record.order_id) {
        await appendOrderVerificationEvent(client, {
          orderId: record.order_id,
          eventType: 'order.verification_sla_breached',
          deduplicationKey: `order.verification_sla_breached:${record.id}`,
          metadata: { verificationRecordId: record.id },
        });
        result.notifications.push(
          ...(record.buyer_id
            ? [{
                userId: record.buyer_id,
                eventType: 'order_verification_sla_breached',
                orderId: record.order_id,
                recordId: record.id,
                kind: 'sla_breached' as const,
              }]
            : []),
          {
            userId: record.seller_id,
            eventType: 'order_verification_sla_breached',
            orderId: record.order_id,
            recordId: record.id,
            kind: 'sla_breached' as const,
          },
        );
      }
      result.breachedRecordIds.push(record.id);
    }

    // ── Step 2: close expired buyer-decision windows → auto-refund ────────
    const expiredWindows = await client.query<{
      id: string;
      order_id: string | null;
      buyer_id: string | null;
      seller_id: string;
      verdict: VerificationVerdict | null;
      total_gbp: string | number | null;
      order_status: string | null;
    }>(
      `SELECT vr.id, vr.order_id, vr.buyer_id, vr.seller_id, vr.verdict,
              o.total_gbp::text AS total_gbp, o.status AS order_status
       FROM verification_records vr
       LEFT JOIN orders o ON o.id = vr.order_id
       WHERE vr.status = 'verdict_recorded'
         AND vr.buyer_decision IS NULL
         AND vr.buyer_decision_due_at IS NOT NULL
         AND vr.buyer_decision_due_at <= NOW()
       ORDER BY vr.buyer_decision_due_at ASC
       LIMIT $1
       FOR UPDATE OF vr SKIP LOCKED`,
      [input.batchSize],
    );
    for (const record of expiredWindows.rows) {
      if (!record.order_id || !record.buyer_id) {
        continue;
      }
      const updated = await client.query(
        `UPDATE verification_records
         SET buyer_decision = 'auto_refund',
             buyer_decided_at = NOW(),
             status = 'rejected',
             version = version + 1,
             updated_at = NOW()
         WHERE id = $1 AND buyer_decision IS NULL AND status = 'verdict_recorded'`,
        [record.id],
      );
      if (!updated.rowCount) {
        continue;
      }
      await appendVerificationRecordEvent(client, {
        recordId: record.id,
        eventType: 'auto_refund',
        actorKind: 'system',
        deduplicationKey: `verification.auto_refund:${record.id}`,
        metadata: { orderId: record.order_id, verdict: record.verdict },
      });
      await appendOrderVerificationEvent(client, {
        orderId: record.order_id,
        eventType: 'order.verification_rejected',
        deduplicationKey: `order.verification_rejected:${record.id}`,
        metadata: {
          verificationRecordId: record.id,
          verdict: record.verdict,
          buyerDecision: 'auto_refund',
        },
      });
      // Engage the existing refund machinery only for orders still in a
      // refundable state — a refunded/cancelled order is already resolved.
      if (
        record.order_status
        && ['paid', 'shipped', 'delivered', 'completed'].includes(record.order_status)
      ) {
        await initiateVerificationRefund(client, {
          orderId: record.order_id,
          recordId: record.id,
          buyerId: record.buyer_id,
          sellerId: record.seller_id,
          amountGbp: Number(record.total_gbp ?? 0),
          decision: 'auto_refund',
          verdict: record.verdict,
        });
      }
      await appendDomainEvent(client, {
        aggregateType: 'verification_record',
        aggregateId: record.id,
        eventType: 'order.verification.completed',
        payload: {
          orderId: record.order_id,
          verificationRecordId: record.id,
          status: 'rejected',
          verdict: record.verdict,
          buyerDecision: 'auto_refund',
        },
        deduplicationKey: `order.verification.completed:${record.id}`,
      });
      result.notifications.push(
        {
          userId: record.buyer_id,
          eventType: 'order_verification_refund_initiated',
          orderId: record.order_id,
          recordId: record.id,
          kind: 'refund_initiated' as const,
        },
        {
          userId: record.seller_id,
          eventType: 'order_verification_refund_initiated',
          orderId: record.order_id,
          recordId: record.id,
          kind: 'refund_initiated' as const,
        },
      );
      result.autoRefundedRecordIds.push(record.id);
    }

    // ── Step 3: heal orphan verification_requested flags ──────────────────
    if (await orderVerificationColumnsAvailable(client)) {
      const orphans = await client.query<{
        id: string;
        buyer_id: string;
        seller_id: string;
        listing_id: string;
      }>(
        `SELECT id, buyer_id, seller_id, listing_id
         FROM orders
         WHERE verification_requested = TRUE
           AND verification_record_id IS NULL
           AND created_at < NOW() - INTERVAL '1 hour'
           AND status NOT IN ('cancelled', 'refunded')
         ORDER BY created_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED`,
        [input.batchSize],
      );
      for (const order of orphans.rows) {
        const { created } = await createVerificationRecordForOrder(client, {
          orderId: order.id,
          listingId: order.listing_id,
          buyerId: order.buyer_id,
          sellerId: order.seller_id,
          actorId: null,
          autoIncluded: false,
        });
        if (created) {
          result.healedOrderIds.push(order.id);
        }
        // A healed record on an already-paid order starts its SLA clock now.
        await markVerificationSlaStarted(client, {
          orderId: order.id,
          slaBusinessDays: input.slaBusinessDays,
        });
      }
    }

    await client.query('COMMIT');
    return result;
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

// ─── Serialisation ──────────────────────────────────────────────────────────

const METHOD_LABELS: Record<VerificationMethod, string> = {
  ai_photo_triage: 'AI photo triage',
  remote_expert: 'Remote expert review',
  lab: 'Lab certification',
};

/**
 * The dual-visible party view — identical payload for buyer and seller.
 * Inspector identity reduces to a role label, never a user id.
 */
export function toPartyVerificationView(input: {
  record: VerificationRecordRow;
  checks: VerificationCheckRow[];
  events: VerificationRecordEventRow[];
  evidenceMedia?: Map<string, { id: string; url: string | null }>;
}) {
  const { record } = input;
  const knownCheckCodes = new Set(input.checks.map((c) => c.check_code));
  // Catalogue checks not yet seeded render as 'unchecked' — the checklist
  // skeleton is the real check list, never a fabricated progress bar.
  const checks = [
    ...input.checks.map((check) => ({
      checkCode: check.check_code,
      label: check.label,
      required: check.required,
      state: check.state,
      note: check.note,
      checkedAt: check.checked_at,
      evidenceMedia: check.evidence_media_ids
        .map((id) => input.evidenceMedia?.get(id))
        .filter((m): m is { id: string; url: string | null } => Boolean(m)),
    })),
    ...STANDARD_VERIFICATION_CHECKS.filter(
      (c) => !knownCheckCodes.has(c.checkCode),
    ).map((c) => ({
      checkCode: c.checkCode,
      label: c.label,
      required: c.required,
      state: 'unchecked' as VerificationCheckState,
      note: null,
      checkedAt: null,
      evidenceMedia: [] as Array<{ id: string; url: string | null }>,
    })),
  ];

  return {
    recordId: record.id,
    orderId: record.order_id,
    listingId: record.listing_id,
    path: record.path,
    status: record.status,
    method: record.method,
    methodLabel: record.method ? METHOD_LABELS[record.method] : null,
    methodDetail: record.method_detail ?? {},
    verdict: record.verdict,
    verdictNotes: record.verdict_notes,
    verdictRecordedAt: record.verdict_recorded_at,
    authenticityResult: record.authenticity_result,
    inspector: record.inspector_id ? { role: 'inspector' } : null,
    certificateId: record.certificate_id,
    slaDueAt: record.sla_due_at,
    slaBreachedAt: record.sla_breached_at,
    buyerDecisionDueAt: record.buyer_decision_due_at,
    buyerDecision: record.buyer_decision,
    dispatchReleasedAt: record.dispatch_released_at,
    checks,
    timeline: input.events.map((event) => ({
      type: event.event_type,
      actorKind: event.actor_kind,
      metadata: event.metadata,
      at: event.created_at,
    })),
    createdAt: record.created_at,
    updatedAt: record.updated_at,
    version: record.version,
  };
}
