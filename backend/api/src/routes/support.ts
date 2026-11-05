import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  createConversation,
  getConversationForUser,
  listConversationsForUser,
  appendMessage,
  listMessages,
  resolveConversation,
  updateOwnershipState,
} from '../support/conversationService.js';
import {
  createCase,
  getCase,
  getCaseForUser,
  listCasesForUser,
  appendCaseEvent,
  listCaseEvents,
  updateCaseState,
} from '../support/caseService.js';
import { assertTransition } from '../support/caseStateMachine.js';
import { createSlaRecord } from '../support/slaService.js';
import { projectContext } from '../support/contextProjectionService.js';
import { searchKnowledge, getArticleBySlug } from '../support/knowledgeService.js';
import { createHandoff } from '../support/handoffService.js';
import { createFeedback } from '../support/feedbackService.js';
import {
  getActionProposal,
  confirmActionProposal,
  rejectActionProposal,
  executeActionProposal,
  listActionExecutions,
  listActionProposalsForConversation,
  type ActionBrokerErrorCode,
} from '../support/actionBroker.js';
import { resolveActionExecutor } from '../support/actionExecutors.js';
import type { ProjectedSupportContext, SupportEntryContext } from '../support/contracts.js';
import { supportAgentTurnQueue } from '../lib/queues.js';

type NotificationInput = {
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
};

export type SupportRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  createApiError: (code: string, message: string) => Error;
  queueUserNotification: (input: NotificationInput) => Promise<string | null>;
};

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

const CONTEXT_KINDS = [
  'general',
  'order',
  'listing',
  'payout',
  'report',
  'auction',
  'coown_asset',
  'catalog_import',
  'media_job',
] as const;

const bootstrapQuerySchema = z.object({
  contextType: z.enum(CONTEXT_KINDS).optional(),
  contextId: z.string().min(1).max(120).optional(),
});

const createConversationBodySchema = z.object({
  contextKind: z.enum(CONTEXT_KINDS),
  contextId: z.string().min(1).max(120).optional(),
  locale: z.string().min(2).max(10).optional(),
});

const conversationIdParamsSchema = z.object({
  id: z.string().min(4).max(120),
});

const messageListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().optional(),
});

const appendMessageBodySchema = z.object({
  body: z.string().min(1).max(8000),
  attachments: z.array(z.string().url()).max(10).optional(),
});

const handoffBodySchema = z.object({
  reason: z.string().min(1).max(1000).optional(),
});

const resolveConfirmationBodySchema = z.object({
  resolved: z.boolean(),
});

const feedbackBodySchema = z.object({
  rating: z.enum(['helpful', 'unhelpful']),
  reason: z.string().min(1).max(2000).optional(),
  messageId: z.string().min(4).max(120).optional(),
});

const caseListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().optional(),
});

const caseIdParamsSchema = z.object({
  id: z.string().min(4).max(120),
});

const caseMessageBodySchema = z.object({
  body: z.string().min(1).max(8000),
});

const caseAppealBodySchema = z.object({
  reason: z.string().min(1).max(5000),
});

/**
 * POST /orders/:orderId/cases — buyer-facing order disputes. Only
 * 'item_not_received' is supported today; new dispute kinds extend the
 * union rather than the schema shape.
 */
const orderCaseBodySchema = z.object({
  type: z.literal('item_not_received'),
  requestedOutcome: z.enum(['refund', 'still_want_item']).optional(),
  note: z.string().min(1).max(8000).optional(),
});

const orderIdParamsSchema = z.object({
  orderId: z.string().min(4).max(120),
});

/**
 * Order statuses on which an item-not-received case can be opened: the
 * order must be paid and not yet final. 'delivered' stays eligible —
 * eBay-parity: a buyer may claim non-receipt even when the carrier marked
 * the parcel delivered. 'completed' (receipt confirmed / escrow released),
 * 'created' (unpaid) and the refund/cancel statuses route to their own
 * remedies instead.
 */
const INR_ELIGIBLE_ORDER_STATUSES: ReadonlySet<string> = new Set([
  'paid',
  'shipped',
  'delivered',
  'delivery_failed',
  'returned',
]);

const actionIdParamsSchema = z.object({
  id: z.string().min(4).max(120),
});

/**
 * Confirm is a compare-and-approve: `resourceVersion` is the target version
 * the customer reviewed in the confirmation UI. The broker checks it
 * atomically against the proposal's recorded version — a resource that
 * changed under the dialog can never be approved as if it hadn't.
 */
const confirmActionBodySchema = z.object({
  resourceVersion: z.string().trim().min(1).max(200).optional(),
});

const executeActionBodySchema = z.object({
  resourceVersion: z.string().trim().min(1).max(200).optional(),
  idempotencyKey: z.string().trim().min(2).max(200).optional(),
});

/** Broker error codes → HTTP status, shared by the action routes. */
const ACTION_ERROR_STATUS: Partial<Record<ActionBrokerErrorCode, number>> = {
  ACTION_NOT_FOUND: 404,
  ACTION_NOT_PROPOSED: 409,
  ACTION_NOT_CONFIRMED: 409,
  ACTION_NOT_EXECUTING: 409,
  ACTION_EXPIRED: 410,
  ACTION_RESOURCE_VERSION_MISMATCH: 409,
  ACTION_IDEMPOTENCY_CONFLICT: 409,
};

function replyWithActionError(
  reply: FastifyReply,
  error: unknown,
  fallbackMessage: string,
): { ok: false; error: string; code: string } {
  const code =
    typeof (error as { code?: unknown })?.code === 'string'
      ? ((error as { code: string }).code as ActionBrokerErrorCode)
      : undefined;
  const status = (code && ACTION_ERROR_STATUS[code]) ?? 409;
  reply.code(status);
  return {
    ok: false,
    error: error instanceof Error ? error.message : fallbackMessage,
    code: code ?? 'ACTION_REJECTED',
  };
}

const knowledgeSearchQuerySchema = z.object({
  q: z.string().min(1).max(500),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

const knowledgeArticleParamsSchema = z.object({
  slug: z.string().min(1).max(200),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Builds a SupportEntryContext discriminated union value from a contextKind
 * and optional contextId. For 'general', no contextId is needed.
 */
function buildEntryContext(
  contextKind: string,
  contextId: string | undefined,
): SupportEntryContext {
  if (contextKind === 'general') {
    return { kind: 'general' };
  }

  const id = contextId ?? '';
  switch (contextKind) {
    case 'order':
      return { kind: 'order', orderId: id };
    case 'listing':
      return { kind: 'listing', listingId: id };
    case 'payout':
      return { kind: 'payout', payoutId: id };
    case 'report':
      return { kind: 'report', reportId: id };
    case 'auction':
      return { kind: 'auction', auctionId: id };
    case 'coown_asset':
      return { kind: 'coown_asset', assetId: id };
    case 'catalog_import':
      return { kind: 'catalog_import', importJobId: id };
    case 'media_job':
      return { kind: 'media_job', mediaJobId: id };
    default:
      return { kind: 'general' };
  }
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export const registerSupportRoutes = ({
  app,
  db,
  createApiError,
  queueUserNotification,
}: SupportRouteDependencies) => {
  // ── 1. GET /support/bootstrap ─────────────────────────────────────────
  app.get('/support/bootstrap', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const query = bootstrapQuerySchema.parse(request.query);
    const contextType = query.contextType;
    const contextId = query.contextId;

    let context: ProjectedSupportContext = null;
    if (contextType && contextId && contextType !== 'general') {
      context = await projectContext(db, contextType, contextId, userId);
    }

    const recentConversations = await listConversationsForUser(db, userId, 5);
    const recentCases = await listCasesForUser(db, userId, 5);

    return {
      ok: true,
      context,
      recentConversations,
      recentCases,
    };
  });

  // ── 2. POST /support/conversations ───────────────────────────────────
  app.post('/support/conversations', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const body = createConversationBodySchema.parse(request.body);

    if (body.contextKind !== 'general' && !body.contextId) {
      reply.code(400);
      return {
        ok: false,
        error: 'contextId is required when contextKind is not "general"',
        code: 'CONTEXT_ID_REQUIRED',
      };
    }

    const context = buildEntryContext(body.contextKind, body.contextId);
    const conversation = await createConversation(
      db,
      userId,
      context,
      body.locale ?? 'en',
    );

    reply.code(201);
    return { ok: true, conversation };
  });

  // ── 3. GET /support/conversations/:id ────────────────────────────────
  app.get('/support/conversations/:id', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = conversationIdParamsSchema.parse(request.params);

    const conversation = await getConversationForUser(db, id, userId);

    if (!conversation) {
      reply.code(404);
      return { ok: false, error: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' };
    }

    return { ok: true, conversation };
  });

  // ── 4. GET /support/conversations/:id/messages ───────────────────────
  app.get('/support/conversations/:id/messages', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = conversationIdParamsSchema.parse(request.params);
    const query = messageListQuerySchema.parse(request.query);

    const conversation = await getConversationForUser(db, id, userId);

    if (!conversation) {
      reply.code(404);
      return { ok: false, error: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' };
    }

    const messages = await listMessages(db, id, query.limit, query.cursor);

    return {
      ok: true,
      messages,
    };
  });

  // ── 5. POST /support/conversations/:id/messages ──────────────────────
  app.post('/support/conversations/:id/messages', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = conversationIdParamsSchema.parse(request.params);
    const body = appendMessageBodySchema.parse(request.body);

    const conversation = await getConversationForUser(db, id, userId);

    if (!conversation) {
      reply.code(404);
      return { ok: false, error: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' };
    }

    if (conversation.ownershipState === 'closed') {
      reply.code(409);
      return {
        ok: false,
        error: 'This conversation is closed and cannot receive new messages',
        code: 'CONVERSATION_CLOSED',
      };
    }

    const message = await appendMessage(
      db,
      id,
      userId,
      'customer',
      body.body,
      [],
      body.attachments ? { attachments: body.attachments } : {},
    );

    // Trigger an AI support turn when the assistant still owns the
    // conversation. The job is idempotent (jobId = message id) and the
    // handler re-checks ownership_state, so a concurrent human takeover
    // is safe. Enqueue failure must not fail the message write — the
    // thread is already durable; the sweep/human desk is the backstop.
    if (conversation.ownershipState === 'ai_active') {
      supportAgentTurnQueue
        .add(
          'support-agent-turn',
          { conversationId: id, customerMessageId: message.id },
          { jobId: `support-turn-${message.id}` },
        )
        .catch((err) => {
          request.log.warn(
            { conversationId: id, messageId: message.id, err },
            'support agent turn enqueue failed',
          );
        });
    }

    reply.code(201);
    return { ok: true, message };
  });

  // ── 6. POST /support/conversations/:id/handoff ───────────────────────
  app.post('/support/conversations/:id/handoff', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = conversationIdParamsSchema.parse(request.params);
    const body = handoffBodySchema.parse(request.body);

    const conversation = await getConversationForUser(db, id, userId);

    if (!conversation) {
      reply.code(404);
      return { ok: false, error: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' };
    }

    if (conversation.ownershipState === 'closed') {
      reply.code(409);
      return {
        ok: false,
        error: 'Cannot hand off a closed conversation',
        code: 'CONVERSATION_CLOSED',
      };
    }

    const reason = body.reason ?? 'Customer requested human agent';
    const handoff = await createHandoff(db, id, reason, 'user_request');

    return { ok: true, handoff };
  });

  // ── 7. POST /support/conversations/:id/resolve-confirmation ──────────
  // Native calls the same contract at /resolution — both paths mount the
  // identical handler (resolveConfirmationBodySchema + ownership check).
  const resolveConfirmationHandler = async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = conversationIdParamsSchema.parse(request.params);
    const body = resolveConfirmationBodySchema.parse(request.body);

    const conversation = await getConversationForUser(db, id, userId);

    if (!conversation) {
      reply.code(404);
      return { ok: false, error: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' };
    }

    if (body.resolved) {
      await resolveConversation(db, id);

      const updated = await getConversationForUser(db, id, userId);
      return { ok: true, conversation: updated };
    }

    // Customer indicated the issue is not resolved — append a system
    // message and keep the current ownership state.
    await appendMessage(
      db,
      id,
      null,
      'system',
      'Customer indicated the issue is not resolved.',
    );

    const updated = await getConversationForUser(db, id, userId);
    return { ok: true, conversation: updated };
  };
  app.post('/support/conversations/:id/resolve-confirmation', resolveConfirmationHandler);
  app.post('/support/conversations/:id/resolution', resolveConfirmationHandler);

  // ── 8. POST /support/conversations/:id/feedback ──────────────────────
  app.post('/support/conversations/:id/feedback', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = conversationIdParamsSchema.parse(request.params);
    const body = feedbackBodySchema.parse(request.body);

    const conversation = await getConversationForUser(db, id, userId);

    if (!conversation) {
      reply.code(404);
      return { ok: false, error: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' };
    }

    const feedback = await createFeedback(
      db,
      id,
      userId,
      body.rating,
      body.reason,
      body.messageId,
    );

    reply.code(201);
    return { ok: true, feedback };
  });

  // ── 9. GET /support/cases ────────────────────────────────────────────
  app.get('/support/cases', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const query = caseListQuerySchema.parse(request.query);

    const cases = await listCasesForUser(db, userId, query.limit, query.cursor);

    return {
      ok: true,
      cases,
    };
  });

  // ── 10. GET /support/cases/:id ───────────────────────────────────────
  app.get('/support/cases/:id', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = caseIdParamsSchema.parse(request.params);

    const caseRow = await getCaseForUser(db, id, userId);

    if (!caseRow) {
      reply.code(404);
      return { ok: false, error: 'Case not found', code: 'CASE_NOT_FOUND' };
    }

    const events = await listCaseEvents(db, id);

    return { ok: true, case: caseRow, events };
  });

  // ── 11. POST /support/cases/:id/messages ─────────────────────────────
  app.post('/support/cases/:id/messages', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = caseIdParamsSchema.parse(request.params);
    const body = caseMessageBodySchema.parse(request.body);

    const caseRow = await getCaseForUser(db, id, userId);

    if (!caseRow) {
      reply.code(404);
      return { ok: false, error: 'Case not found', code: 'CASE_NOT_FOUND' };
    }

    if (caseRow.operationalState === 'closed') {
      reply.code(409);
      return {
        ok: false,
        error: 'This case is closed and cannot receive new messages',
        code: 'CASE_CLOSED',
      };
    }

    const event = await appendCaseEvent(
      db,
      id,
      'customer_message',
      userId,
      'customer',
      { body: body.body },
    );

    reply.code(201);
    return { ok: true, event };
  });

  // ── 12. POST /support/cases/:id/appeal ───────────────────────────────
  app.post('/support/cases/:id/appeal', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = caseIdParamsSchema.parse(request.params);
    const body = caseAppealBodySchema.parse(request.body);

    const caseRow = await getCaseForUser(db, id, userId);

    if (!caseRow) {
      reply.code(404);
      return { ok: false, error: 'Case not found', code: 'CASE_NOT_FOUND' };
    }

    // An appeal is a reopen, not a note on the timeline. The ops desk lists
    // cases by `operational_state` (operatorSupport.ts), and the SLA breach
    // sweep skips `resolved`/`closed` (slaService.ts), so appending the event
    // alone left the case terminal and invisible to the only queue that exists
    // while the customer was already shown "Appeal submitted". The transition
    // this performs is the one the state machine declares for exactly this
    // reason: `closed: ['triaged', 'queued']` in caseStateMachine.ts.
    if (caseRow.operationalState !== 'resolved' && caseRow.operationalState !== 'closed') {
      reply.code(409);
      return {
        ok: false,
        error: 'Only a resolved or closed case can be appealed',
        code: 'CASE_NOT_APPEALABLE',
      };
    }

    // Guarded the same way the operator path and resolution-acceptance guard
    // their transitions, before any mutation.
    assertTransition(caseRow.operationalState, 'queued');

    const event = await appendCaseEvent(
      db,
      id,
      'appeal_requested',
      userId,
      'customer',
      { reason: body.reason },
    );

    // Back into the queue, with the response clock re-armed: createSlaRecord
    // upserts on case_id and clears paused/breached timestamps, so an appeal
    // starts a fresh deadline rather than inheriting a breached one.
    await updateCaseState(db, id, 'queued');
    await createSlaRecord(db, id);

    if (caseRow.assignedOperatorId) {
      await queueUserNotification({
        userId: caseRow.assignedOperatorId,
        title: 'Case appealed',
        body: 'The customer appealed the decision; the case is back in the queue.',
        eventType: 'support.appeal_requested',
        actorUserId: userId,
        payload: { caseId: id },
        route: { screen: 'SupportCaseDetail', params: { caseId: id } },
      });
    }

    reply.code(201);
    return { ok: true, event, operationalState: 'queued' };
  });

  // ── 12b. POST /orders/:orderId/cases ─────────────────────────────────
  //
  // eBay-style "item not received" (INR): the buyer paid but the item
  // never arrived. This does NOT map onto return_cases — that state
  // machine is a post-receipt remedy (it hard-gates on delivered/
  // completed status and drives a reverse-shipment lifecycle that cannot
  // apply to an item still in the seller's/carrier's hands). It maps onto
  // support_cases instead: issue_type carries the dispute kind,
  // support_case_links binds the order, and the event timeline is the
  // case record the ops desk already works (routes/operatorSupport.ts).
  //
  // The case opens in 'new' — platform-first, not seller-first: there is
  // no seller-facing case inbox today, so INR lands directly in the
  // support queue rather than pretending the seller can action it.
  app.post('/orders/:orderId/cases', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { orderId } = orderIdParamsSchema.parse(request.params);
    const body = orderCaseBodySchema.parse(request.body ?? {});

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Serialise concurrent opens per order — the duplicate check below
      // is only race-free while this advisory lock is held (there is no
      // unique index spanning support_case_links + issue_type).
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `order_case:${orderId}`,
      ]);

      const orderResult = await client.query<{
        buyer_id: string;
        seller_id: string;
        status: string;
        total_gbp: string;
      }>(
        `SELECT buyer_id, seller_id, status, total_gbp::text
         FROM orders WHERE id = $1 LIMIT 1 FOR UPDATE`,
        [orderId],
      );

      const order = orderResult.rows[0];
      if (!order) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Order not found', code: 'ORDER_NOT_FOUND' };
      }

      // INR is a buyer remedy — the seller is the party being claimed
      // against, never the filer.
      if (order.buyer_id !== userId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return {
          ok: false,
          error: 'Only the buyer can open a case for this order',
          code: 'CASE_NOT_PERMITTED',
        };
      }

      if (!INR_ELIGIBLE_ORDER_STATUSES.has(order.status)) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `An item-not-received case cannot be opened for an order in status '${order.status}'`,
          code: 'CASE_NOT_AVAILABLE',
        };
      }

      // One open INR case per order — a re-tap returns the existing case
      // id rather than stacking duplicates in the ops queue.
      const existingResult = await client.query<{
        id: string;
        operational_state: string;
      }>(
        `SELECT sc.id, sc.operational_state
         FROM support_cases sc
         JOIN support_case_links scl ON scl.case_id = sc.id
         WHERE scl.context_kind = 'order'
           AND scl.context_id = $1
           AND sc.issue_type = 'item_not_received'
           AND sc.operational_state NOT IN ('resolved', 'closed')
         ORDER BY sc.created_at DESC
         LIMIT 1`,
        [orderId],
      );

      const existing = existingResult.rows[0];
      if (existing) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'An open case already exists for this order',
          code: 'CASE_ALREADY_OPEN',
          caseId: existing.id,
          operationalState: existing.operational_state,
        };
      }

      const supportCase = await createCase(
        client,
        userId,
        'item_not_received',
        body.requestedOutcome,
        undefined,
        [{ kind: 'order', orderId }],
        // Funds are in escrow and the buyer claims non-delivery — the
        // dispute outranks general inquiries but stays below urgent
        // safety work.
        'high',
      );

      // Order snapshot on the private timeline so the ops desk sees the
      // parties and the money at stake without a follow-up join.
      await appendCaseEvent(
        client,
        supportCase.id,
        'order_context',
        userId,
        'customer',
        {
          orderId,
          sellerId: order.seller_id,
          orderStatus: order.status,
          orderTotalGbp: Number(order.total_gbp),
        },
        false,
      );

      if (body.note) {
        await appendCaseEvent(client, supportCase.id, 'customer_message', userId, 'customer', {
          body: body.note,
        });
      }

      await client.query('COMMIT');

      // The seller must hear the claim — eBay-parity. Their surface is
      // the order itself (no seller case inbox exists), so the
      // notification routes to OrderDetail.
      try {
        await queueUserNotification({
          userId: order.seller_id,
          title: 'Item not received case opened',
          body: 'The buyer reports the item for this order never arrived.',
          eventType: 'support_case_opened',
          actorUserId: userId,
          payload: {
            event: 'item_not_received_opened',
            caseId: supportCase.id,
            orderId,
          },
          route: { screen: 'OrderDetail', params: { orderId } },
          idempotencyKey: `inr_case_opened_seller_${supportCase.id}`,
        });
      } catch (error) {
        // The case is durable — a notification failure must not roll back
        // a committed dispute.
        request.log.warn({ err: error, caseId: supportCase.id }, 'INR seller notification failed');
      }

      reply.code(201);
      return { ok: true, case: supportCase };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  // ── 12c. POST /support/cases/:id/accept-resolution ───────────────────
  //
  // Customer-side counterpart to POST /ops/support/cases/:id/resolve: once
  // the ops desk has resolved a case, the owner can accept the outcome,
  // which closes the case. The event/transition/notification shape mirrors
  // the operator path in routes/operatorSupport.ts, scoped to the customer.
  app.post('/support/cases/:id/accept-resolution', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = caseIdParamsSchema.parse(request.params);

    // getCase (not getCaseForUser): a non-owner must see 403, which is
    // indistinguishable from 404 under the owner-scoped fetch.
    const caseRow = await getCase(db, id);

    if (!caseRow) {
      reply.code(404);
      return { ok: false, error: 'Case not found', code: 'CASE_NOT_FOUND' };
    }

    if (caseRow.userId !== userId) {
      reply.code(403);
      return {
        ok: false,
        error: 'Only the case owner can accept a resolution',
        code: 'CASE_NOT_PERMITTED',
      };
    }

    if (caseRow.operationalState === 'closed') {
      reply.code(409);
      return {
        ok: false,
        error: 'This case is already closed',
        code: 'CASE_CLOSED',
      };
    }

    if (caseRow.operationalState !== 'resolved') {
      reply.code(409);
      return {
        ok: false,
        error: 'This case can only be accepted after it has been resolved',
        code: 'CASE_NOT_RESOLVED',
      };
    }

    // Guard the resolved → closed transition the same way the operator
    // path does before mutating.
    assertTransition(caseRow.operationalState, 'closed');

    // Public timeline event so the customer-visible history records the
    // acceptance.
    await appendCaseEvent(
      db,
      id,
      'resolution_accepted',
      userId,
      'customer',
      {},
      true,
    );

    // Acceptance is final: the case closes.
    await updateCaseState(db, id, 'closed');

    // If the case has a linked conversation, mark it resolved too —
    // mirrors the operator resolve path.
    if (caseRow.conversationId) {
      await updateOwnershipState(db, caseRow.conversationId, 'resolved');
    }

    // The case event model has no queue target for the ops desk, so only
    // the assigned operator (when one exists) is notified.
    if (caseRow.assignedOperatorId) {
      await queueUserNotification({
        userId: caseRow.assignedOperatorId,
        title: 'Resolution accepted',
        body: 'The customer accepted the resolution; the case is now closed.',
        eventType: 'support.resolution_accepted',
        actorUserId: userId,
        payload: { caseId: id },
        route: { screen: 'SupportCaseDetail', params: { caseId: id } },
      });
    }

    return { ok: true, caseId: id, status: 'closed' };
  });

  // ── 13. GET /support/actions/:id ─────────────────────────────────────
  app.get('/support/conversations/:id/actions', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) { reply.code(401); return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' }; }
    const { id } = conversationIdParamsSchema.parse(request.params);
    const conversation = await getConversationForUser(db, id, userId);
    if (!conversation) { reply.code(404); return { ok: false, error: 'Conversation not found', code: 'CONVERSATION_NOT_FOUND' }; }
    const actions = await listActionProposalsForConversation(db, id);
    return { ok: true, actions };
  });

  app.get('/support/actions/:id', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = actionIdParamsSchema.parse(request.params);

    const proposal = await getActionProposal(db, id);

    if (!proposal) {
      reply.code(404);
      return { ok: false, error: 'Action proposal not found', code: 'ACTION_NOT_FOUND' };
    }

    // Verify conversation ownership
    const conversation = await getConversationForUser(
      db,
      proposal.conversationId,
      userId,
    );

    if (!conversation) {
      reply.code(404);
      return { ok: false, error: 'Action proposal not found', code: 'ACTION_NOT_FOUND' };
    }

    // Executions are part of the read contract: the client distinguishes
    // confirmed / executing / completed / failed / unresolved from state +
    // the recorded outcome, not from a synthetic projection.
    const executions = await listActionExecutions(db, id);

    return { ok: true, action: proposal, executions };
  });

  // ── 14. POST /support/actions/:id/confirm ────────────────────────────
  app.post('/support/actions/:id/confirm', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = actionIdParamsSchema.parse(request.params);
    const body = confirmActionBodySchema.parse(request.body ?? {});

    const proposal = await getActionProposal(db, id);

    if (!proposal) {
      reply.code(404);
      return { ok: false, error: 'Action proposal not found', code: 'ACTION_NOT_FOUND' };
    }

    // Verify conversation ownership
    const conversation = await getConversationForUser(
      db,
      proposal.conversationId,
      userId,
    );

    if (!conversation) {
      reply.code(404);
      return { ok: false, error: 'Action proposal not found', code: 'ACTION_NOT_FOUND' };
    }

    // State, expiry and resource-version checks run inside the broker's
    // atomic update — a proposal that expires mid-request or a resource
    // that changed under the dialog can never slip through a pre-check gap.
    try {
      const confirmed = await confirmActionProposal(db, id, {
        expectedResourceVersion: body.resourceVersion ?? null,
        actorId: userId,
        actorRole: 'customer',
      });
      return { ok: true, action: confirmed };
    } catch (error) {
      return replyWithActionError(reply, error, 'This action could not be confirmed');
    }
  });

  // ── 14b. POST /support/actions/:id/execute ───────────────────────────
  //
  // Drives the confirmed → executing → completed/failed lifecycle. A
  // duplicate execute replays the recorded outcome rather than re-running
  // the tool. Tools without a registered executor refuse outright — an
  // unexecutable approval is never recorded as an attempt.
  app.post('/support/actions/:id/execute', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = actionIdParamsSchema.parse(request.params);
    const body = executeActionBodySchema.parse(request.body ?? {});

    const proposal = await getActionProposal(db, id);

    if (!proposal) {
      reply.code(404);
      return { ok: false, error: 'Action proposal not found', code: 'ACTION_NOT_FOUND' };
    }

    // Verify conversation ownership
    const conversation = await getConversationForUser(
      db,
      proposal.conversationId,
      userId,
    );

    if (!conversation) {
      reply.code(404);
      return { ok: false, error: 'Action proposal not found', code: 'ACTION_NOT_FOUND' };
    }

    const executor = resolveActionExecutor(proposal.toolName);
    if (!executor) {
      reply.code(501);
      return {
        ok: false,
        error: `No executor is registered for tool '${proposal.toolName}'`,
        code: 'ACTION_EXECUTOR_UNAVAILABLE',
      };
    }

    try {
      const { proposal: executed, execution, replayed } =
        await executeActionProposal(db, id, {
          executor,
          executedBy: userId,
          actorRole: 'customer',
          idempotencyKey: body.idempotencyKey ?? null,
          expectedResourceVersion: body.resourceVersion ?? null,
        });
      return { ok: true, action: executed, execution, replayed };
    } catch (error) {
      return replyWithActionError(reply, error, 'This action could not be executed');
    }
  });

  // ── 15. POST /support/actions/:id/reject ─────────────────────────────
  app.post('/support/actions/:id/reject', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { id } = actionIdParamsSchema.parse(request.params);

    const proposal = await getActionProposal(db, id);

    if (!proposal) {
      reply.code(404);
      return { ok: false, error: 'Action proposal not found', code: 'ACTION_NOT_FOUND' };
    }

    // Verify conversation ownership
    const conversation = await getConversationForUser(
      db,
      proposal.conversationId,
      userId,
    );

    if (!conversation) {
      reply.code(404);
      return { ok: false, error: 'Action proposal not found', code: 'ACTION_NOT_FOUND' };
    }

    if (proposal.state !== 'proposed') {
      reply.code(409);
      return {
        ok: false,
        error: 'This action can only be rejected while in the proposed state',
        code: 'ACTION_NOT_PROPOSED',
      };
    }

    try {
      const rejected = await rejectActionProposal(db, id, {
        actorId: userId,
        actorRole: 'customer',
      });
      return { ok: true, action: rejected };
    } catch (error) {
      return replyWithActionError(reply, error, 'This action could not be rejected');
    }
  });

  // ── 16. GET /support/knowledge/search ────────────────────────────────
  app.get('/support/knowledge/search', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const query = knowledgeSearchQuerySchema.parse(request.query);

    const results = await searchKnowledge(db, query.q, { limit: query.limit });

    return { ok: true, results };
  });

  // ── 17. GET /support/knowledge/articles/:slug ────────────────────────
  app.get('/support/knowledge/articles/:slug', async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { slug } = knowledgeArticleParamsSchema.parse(request.params);

    const result = await getArticleBySlug(db, slug);

    if (!result) {
      reply.code(404);
      return { ok: false, error: 'Article not found', code: 'ARTICLE_NOT_FOUND' };
    }

    return { ok: true, article: result.article, version: result.version };
  });
};
