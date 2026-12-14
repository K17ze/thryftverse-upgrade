import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  publishCommandSchema,
  publishCreatorDocumentTransaction,
} from '../services/creatorPublicationService.js';
import { appendDomainEvent } from '../lib/domainOutbox.js';
import { canonicalizeJson } from '../lib/canonicalJson.js';
import {
  requireDraftRole,
  type CreatorDocumentRole,
} from '../lib/creatorDocumentAccess.js';

/**
 * Creator publication routes.
 *
 * The publication orchestration transaction lives in
 * `services/creatorPublicationService.ts` so that both this HTTP route and
 * the scheduled publication worker can call the same canonical function
 * without an HTTP dependency. This file is a thin route adapter: it parses
 * the request, resolves the actor, calls the service, and maps the result
 * to an HTTP response.
 *
 * `POST /creator/documents/:id/publications` is the canonical publish command.
 * Same idempotency key + same payload hash → replays the original result.
 * Same key + different hash → 409 conflict (fails closed).
 * No response after commit → discoverable by key via GET lookup.
 */

type CreatorPublicationsRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
};

// ── Schemas ────────────────────────────────────────────────────────────

const documentIdParamsSchema = z.object({
  documentId: z.string().min(2).max(120),
});

const idempotencyKeyParamsSchema = z.object({
  documentId: z.string().min(2).max(120),
  idempotencyKey: z.string().min(8).max(160),
});

// ── Route registration ─────────────────────────────────────────────────

export const registerCreatorPublicationRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
}: CreatorPublicationsRouteDependencies) => {

  // POST /creator/documents/:documentId/publications
  // The canonical publish command. Creates the public projection transactionally.
  // The orchestration transaction lives in creatorPublicationService.ts and is
  // shared with the scheduled publication worker.
  app.post('/creator/documents/:documentId/publications', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);
    const command = publishCommandSchema.parse(request.body ?? {});

    // Idempotency key: header takes precedence, then body, then derived.
    const rawHeaderKey = Array.isArray(request.headers['idempotency-key'])
      ? request.headers['idempotency-key'][0]
      : request.headers['idempotency-key'];
    const headerKey = rawHeaderKey
      ? z.string().trim().min(8).max(160).parse(rawHeaderKey)
      : undefined;
    const idempotencyKey = headerKey ?? `pub_${documentId}_${command.revision}`;

    try {
      const result = await publishCreatorDocumentTransaction({
        db,
        documentId,
        actorUserId,
        command,
        idempotencyKey,
      });

      reply.code(result.status);
      return result;
    } catch (error) {
      app.log.error({ err: error }, 'Failed to publish creator document');
      reply.code(500);
      return { ok: false, error: 'Failed to publish document' };
    }
  });

  // GET /creator/documents/:documentId/publications/:idempotencyKey
  // Unknown-outcome recovery: the client lost the response but remembers the
  // idempotency key it sent. Resolve the authoritative outcome.
  app.get('/creator/documents/:documentId/publications/:idempotencyKey', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId, idempotencyKey } = idempotencyKeyParamsSchema.parse(request.params);

    // Read path — any active collaborator (owner, editor, viewer).
    const access = await requireDraftRole(db, documentId, actorUserId, 'viewer', {
      isAdmin: request.authUser?.role === 'admin',
    });
    if (access.status === 'not_found') {
      reply.code(404);
      return { ok: false, error: 'Document not found' };
    }
    if (access.status === 'denied') {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    const pubResult = await db.query<{
      id: string;
      revision_number: number;
      destination: string;
      target_id: string;
      state: string;
      payload_hash: string;
      created_at: string;
    }>(
      `SELECT id, revision_number, destination, target_id, state, payload_hash, created_at
       FROM creator_publications
       WHERE document_id = $1 AND idempotency_key = $2
       LIMIT 1`,
      [documentId, idempotencyKey],
    );

    if (!pubResult.rowCount) {
      // No publication found for this key — the publish may not have reached
      // the server. This is an honest "unknown" result, not a success.
      reply.code(404);
      return {
        ok: false,
        error: 'No publication found for this idempotency key',
        code: 'PUBLICATION_NOT_FOUND',
      };
    }

    const pub = pubResult.rows[0];
    return {
      ok: true,
      documentId,
      publicationId: pub.id,
      targetId: pub.target_id,
      destination: pub.destination,
      revisionNumber: pub.revision_number,
      state: pub.state,
      publishedAt: pub.created_at,
    };
  });

  // GET /creator/documents/:documentId/publications
  // List all publications for a document (revision history as publication timeline).
  app.get('/creator/documents/:documentId/publications', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);

    // Read path — any active collaborator (owner, editor, viewer).
    const access = await requireDraftRole(db, documentId, actorUserId, 'viewer', {
      isAdmin: request.authUser?.role === 'admin',
    });
    if (access.status === 'not_found') {
      reply.code(404);
      return { ok: false, error: 'Document not found' };
    }
    if (access.status === 'denied') {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    const result = await db.query<{
      id: string;
      revision_number: number;
      destination: string;
      target_id: string;
      state: string;
      created_at: string;
    }>(
      `SELECT id, revision_number, destination, target_id, state, created_at
       FROM creator_publications
       WHERE document_id = $1
       ORDER BY revision_number DESC`,
      [documentId],
    );

    return {
      ok: true,
      publications: result.rows.map((row) => ({
        id: row.id,
        revisionNumber: row.revision_number,
        destination: row.destination,
        targetId: row.target_id,
        state: row.state,
        publishedAt: row.created_at,
      })),
    };
  });

  // ── Scheduling ──────────────────────────────────────────────────────

  // POST /creator/documents/:documentId/schedule
  // Create a server-owned scheduled publication. The publish command is
  // frozen at schedule time and executed by the scheduled-publication
  // worker at due_at. This replaces the old PATCH /schedule that merely
  // set a timestamp on a row the native flow never created.
  const scheduleBodySchema = z.object({
    dueAt: z.string().datetime(),
    timezone: z.string().max(60).default('UTC'),
    // When true, the schedule row is due immediately (due_at = NOW()) and the
    // publication sweep is triggered right after commit. This is the async
    // "publish now" path: the request returns instantly instead of blocking
    // on the server-side media render, and the client polls schedule state.
    immediate: z.boolean().default(false),
    publishCommand: z.object({
      revision: z.number().int().min(0),
      destination: z.enum(['look', 'poster', 'moodboard']),
      audience: z.enum(['public', 'private', 'closeFriends']).default('public'),
      expiresInHours: z.number().int().min(1).max(168).default(24),
      expectedMedia: z.array(z.object({
        layerId: z.string().min(1).max(120),
        finalizationId: z.string().min(2).max(160),
        assetId: z.string().min(2).max(160).optional(),
        mediaType: z.enum(['image', 'video', 'audio']).default('image'),
        suppliedUrl: z.string().min(3).max(2048),
        role: z.string().min(1).max(60).default('primary'),
      })).default([]),
      compositionDocument: z.unknown().optional(),
      rightsSnapshotId: z.string().min(2).max(160).optional(),
      expectedLockVersion: z.number().int().min(0).optional(),
      expectedDocumentHash: z.string().min(8).max(160).optional(),
    }),
  });

  app.post('/creator/documents/:documentId/schedule', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);
    const body = scheduleBodySchema.parse(request.body);

    // P0.3b: Reject closeFriends audience at schedule time too — fail fast
    // so the creator gets immediate feedback rather than a failure at
    // execution time.
    if (body.publishCommand.audience === 'closeFriends') {
      reply.code(400);
      return {
        ok: false,
        error: 'The closeFriends audience is not supported for publication. Use public or private.',
        code: 'AUDIENCE_UNSUPPORTED',
      };
    }

    // Idempotency key: header takes precedence, then derived default.
    // Stored on the schedule row so unknown-outcome reconciliation can
    // look up the schedule by key (GET /creator/documents/:id/schedule/:key).
    // Same-key replay is safe only after every API instance has this handler
    // and migration 403. During a rolling deployment, old instances do not
    // persist request hashes and must not be treated as replay-safe.
    const rawHeaderKey = Array.isArray(request.headers['idempotency-key'])
      ? request.headers['idempotency-key'][0]
      : request.headers['idempotency-key'];
    const headerKey = rawHeaderKey
      ? z.string().trim().min(8).max(160).parse(rawHeaderKey)
      : undefined;
    const idempotencyKey = headerKey ?? `sched_${documentId}_${body.publishCommand.revision}`;

    // Hash the complete normalized request, including the caller's original
    // dueAt and immediate flag. `due_at` alone cannot distinguish an immediate
    // retry because that value is replaced with server NOW() below.
    const requestHash = crypto
      .createHash('sha256')
      .update(canonicalizeJson({
        dueAt: new Date(body.dueAt).toISOString(),
        timezone: body.timezone,
        immediate: body.immediate,
        publishCommand: body.publishCommand,
      }))
      .digest('hex');

    // Due time must be in the future — unless this is an immediate
    // (async publish-now) request, where due_at is NOW(). Check after
    // idempotency lookup so a committed request still replays after its dueAt.
    const dueAt = body.immediate ? new Date() : new Date(body.dueAt);

    // ── Atomic schedule creation ──
    // All three operations (cancel existing, insert new, update document
    // status) run inside a single transaction with a FOR UPDATE lock on
    // the document row. This prevents concurrent schedule requests from
    // racing: the lock serializes them, and the transaction ensures the
    // schedule row and document status can never diverge.
    const client = await db.connect();
    let scheduleId: string;
    try {
      await client.query('BEGIN');

      // 1. Lock the document row (FOR UPDATE serializes concurrent schedules).
      const docResult = await client.query<{ creator_id: string; status: string; lock_version: number; document_hash: string; document_json: string; head_revision: number; updated_at: string }>(
        `SELECT creator_id, status, lock_version, document_hash, document_json::text AS document_json, head_revision, updated_at
         FROM creator_documents
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [documentId],
      );

      if (!docResult.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Document not found' };
      }

      const docRow = docResult.rows[0];

      // 2. Validate capability inside the transaction (P2.12).
      //    Owner and active editors can schedule; viewers and
      //    non-collaborators are denied.
      if (docRow.creator_id !== actorUserId) {
        const access = await requireDraftRole(client, documentId, actorUserId, 'editor', {
          isAdmin: request.authUser?.role === 'admin',
        });
        if (access.status !== 'ok') {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Access denied — only the owner or editors can schedule' };
        }
      }

      // The document lock serializes schedule creation for this document.
      // Fail closed on legacy duplicate rows or rows without a fingerprint:
      // they predate the replay contract and cannot prove request identity.
      const existingSchedules = await client.query<{
        id: string;
        due_at: string;
        timezone: string;
        request_hash: string | null;
      }>(
        `SELECT id, due_at::text AS due_at, timezone, request_hash
         FROM creator_schedules
         WHERE document_id = $1 AND idempotency_key = $2
         LIMIT 2`,
        [documentId, idempotencyKey],
      );
      if (existingSchedules.rowCount) {
        const existing = existingSchedules.rows[0];
        if (
          existingSchedules.rowCount !== 1
          || !existing.request_hash
          || existing.request_hash !== requestHash
        ) {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: existing.request_hash
              ? 'This idempotency key was already used with a different schedule request'
              : 'This idempotency key belongs to a legacy schedule whose request cannot be verified',
            code: existing.request_hash ? 'IDEMPOTENCY_CONFLICT' : 'IDEMPOTENCY_REPLAY_UNVERIFIABLE',
          };
        }

        await client.query('COMMIT');
        return {
          ok: true,
          scheduleId: existing.id,
          documentId,
          dueAt: new Date(existing.due_at).toISOString(),
          timezone: existing.timezone,
          immediate: body.immediate,
          idempotencyKey,
          idempotentReplay: true,
        };
      }

      if (!body.immediate && dueAt.getTime() <= Date.now()) {
        await client.query('ROLLBACK');
        reply.code(422);
        return { ok: false, error: 'Scheduled time must be in the future', code: 'PAST_DUE_TIME' };
      }

      // 3. Validate document is not deleted.
      if (docRow.status === 'deleted') {
        await client.query('ROLLBACK');
        reply.code(409);
        return { ok: false, error: 'Document is deleted', code: 'DOCUMENT_DELETED' };
      }

      // 4. Validate command evidence — media receipts are required only
      //    for destinations that require a primary media layer ('look'),
      //    matching the sync publish path. Poster/moodboard documents may
      //    legitimately be text-only (document validation allows pages
      //    with media OR text), so an empty expectedMedia is valid there.
      if (
        body.publishCommand.expectedMedia.length === 0
        && body.publishCommand.destination === 'look'
      ) {
        await client.query('ROLLBACK');
        reply.code(422);
        return { ok: false, error: 'Schedule command must include media evidence', code: 'NO_MEDIA_EVIDENCE' };
      }

      // 5. Stale-document check — the command's expectedLockVersion and
      //    expectedDocumentHash (if provided) must match the locked row.
      //    The response includes the current server metadata so the client
      //    can offer reload / compare / duplicate-draft recovery.
      if (
        body.publishCommand.expectedLockVersion !== undefined
        && body.publishCommand.expectedLockVersion !== docRow.lock_version
      ) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'Document was modified by another session',
          code: 'DOCUMENT_VERSION_CONFLICT',
          serverLockVersion: docRow.lock_version,
          serverDocumentHash: docRow.document_hash
            ?? crypto.createHash('sha256')
              .update(canonicalizeJson(JSON.parse(docRow.document_json)))
              .digest('hex'),
          serverUpdatedAt: docRow.updated_at,
          serverHeadRevision: docRow.head_revision,
        };
      }

      if (
        body.publishCommand.expectedDocumentHash !== undefined
        && body.publishCommand.expectedDocumentHash !== (
          docRow.document_hash
          ?? crypto.createHash('sha256')
            .update(canonicalizeJson(JSON.parse(docRow.document_json)))
            .digest('hex')
        )
      ) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'Document content hash mismatch — the document was modified since the client last saved.',
          code: 'DOCUMENT_HASH_CONFLICT',
          serverLockVersion: docRow.lock_version,
          serverDocumentHash: docRow.document_hash
            ?? crypto.createHash('sha256')
              .update(canonicalizeJson(JSON.parse(docRow.document_json)))
              .digest('hex'),
          serverUpdatedAt: docRow.updated_at,
          serverHeadRevision: docRow.head_revision,
        };
      }

      // 6. Cancel any existing pending schedule for this document.
      await client.query(
        `UPDATE creator_schedules
         SET state = 'cancelled',
             version = version + 1,
             updated_at = NOW()
         WHERE document_id = $1 AND state IN ('pending', 'claimed')`,
        [documentId],
      );

      // 7. Create the new schedule row (with idempotency key).
      scheduleId = `sched_${crypto.randomUUID()}`;
      await client.query(
        `INSERT INTO creator_schedules (
           id, document_id, creator_id, due_at, timezone,
           version, publish_command, state, idempotency_key, request_hash
         )
         VALUES ($1, $2, $3, $4, $5, 1, $6::jsonb, 'pending', $7, $8)`,
        [
          scheduleId,
          documentId,
          actorUserId,
          dueAt,
          body.timezone,
          JSON.stringify(body.publishCommand),
          idempotencyKey,
          requestHash,
        ],
      );

      // 8. Update document status. Immediate publishes move straight to
      //    'publishing' (the work starts within seconds — 'scheduled' would
      //    be a lie, and it keeps the cancel endpoint from pretending an
      //    in-flight render is cancellable).
      await client.query(
        `UPDATE creator_documents
         SET status = $2, updated_at = NOW()
         WHERE id = $1`,
        [documentId, body.immediate ? 'publishing' : 'scheduled'],
      );

      // 9. Append schedule-created domain outbox event (inside the tx).
      await appendDomainEvent(client, {
        aggregateType: 'creator_document',
        aggregateId: documentId,
        eventType: 'schedule.created',
        payload: {
          documentId,
          scheduleId,
          creatorId: actorUserId,
          dueAt: dueAt.toISOString(),
          timezone: body.timezone,
          destination: body.publishCommand.destination,
          immediate: body.immediate,
        },
        actorId: actorUserId,
        idempotencyKey,
        deduplicationKey: `schedule.created:${documentId}:${idempotencyKey}`,
      });

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      app.log.error({ err: error }, 'Failed to create schedule');
      reply.code(500);
      return { ok: false, error: 'Failed to create schedule' };
    } finally {
      client.release();
    }

    // Immediate publishes trigger the sweep right away — without this the
    // row would wait for the 30s interval tick, which is the exact latency
    // this path exists to remove. Fire-and-forget: the interval sweep is
    // the durable fallback if the queue call fails.
    if (body.immediate) {
      void import('../lib/queues.js')
        .then(({ enqueueScheduledPublicationSweepJob }) => enqueueScheduledPublicationSweepJob('manual'))
        .catch((err) => {
          app.log.warn({ err, scheduleId }, 'Failed to trigger immediate publication sweep');
        });
    }

    return {
      ok: true,
      scheduleId,
      documentId,
      dueAt: dueAt.toISOString(),
      timezone: body.timezone,
      immediate: body.immediate,
      idempotencyKey,
      idempotentReplay: false,
    };
  });

  // DELETE /creator/documents/:documentId/schedule
  // Cancel a pending scheduled publication. Increments version so an
  // already-leased stale job cannot publish.
  app.delete('/creator/documents/:documentId/schedule', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);

    // Editor+ — whoever can schedule must also be able to cancel it.
    const access = await requireDraftRole(db, documentId, actorUserId, 'editor', {
      isAdmin: request.authUser?.role === 'admin',
    });
    if (access.status === 'not_found') {
      reply.code(404);
      return { ok: false, error: 'Document not found' };
    }
    if (access.status === 'denied') {
      reply.code(403);
      return { ok: false, error: 'Access denied — only the owner or editors can cancel a schedule' };
    }

    const result = await db.query<{ id: string }>(
      `UPDATE creator_schedules
       SET state = 'cancelled',
           version = version + 1,
           updated_at = NOW()
       WHERE document_id = $1 AND state IN ('pending', 'claimed')
       RETURNING id`,
      [documentId],
    );

    // Reset document status to draft.
    await db.query(
      `UPDATE creator_documents
       SET status = 'draft', updated_at = NOW()
       WHERE id = $1 AND status = 'scheduled'`,
      [documentId],
    );

    return {
      ok: true,
      cancelled: result.rowCount ?? 0,
    };
  });

  // GET /creator/documents/:documentId/schedule
  // Get the current schedule for a document (if any).
  app.get('/creator/documents/:documentId/schedule', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);

    // Read path — any active collaborator (owner, editor, viewer).
    const access = await requireDraftRole(db, documentId, actorUserId, 'viewer', {
      isAdmin: request.authUser?.role === 'admin',
    });
    if (access.status === 'not_found') {
      reply.code(404);
      return { ok: false, error: 'Document not found' };
    }
    if (access.status === 'denied') {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    const result = await db.query<{
      id: string;
      due_at: string;
      timezone: string;
      version: number;
      state: string;
      attempts: number;
      publication_id: string | null;
      failure_reason: string | null;
      target_id: string | null;
    }>(
      `SELECT s.id, s.due_at, s.timezone, s.version, s.state, s.attempts,
              s.publication_id, s.failure_reason, p.target_id
       FROM creator_schedules s
       LEFT JOIN creator_publications p ON p.id = s.publication_id
       WHERE s.document_id = $1 AND s.state IN ('pending', 'claimed', 'published', 'failed')
       ORDER BY s.created_at DESC
       LIMIT 1`,
      [documentId],
    );

    if (!result.rowCount) {
      return { ok: true, schedule: null };
    }

    const row = result.rows[0];
    return {
      ok: true,
      schedule: {
        id: row.id,
        dueAt: row.due_at,
        timezone: row.timezone,
        version: row.version,
        state: row.state,
        attempts: row.attempts,
        publicationId: row.publication_id,
        targetId: row.target_id,
        failureReason: row.failure_reason,
      },
    };
  });

  // GET /creator/documents/:documentId/schedule/:idempotencyKey
  // Schedule unknown-outcome reconciliation: the client lost the response
  // to POST /schedule but remembers the idempotency key it sent. Resolve
  // the authoritative schedule state by key.
  app.get('/creator/documents/:documentId/schedule/:idempotencyKey', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId, idempotencyKey } = idempotencyKeyParamsSchema.parse(request.params);

    // Read path — any active collaborator (owner, editor, viewer).
    const access = await requireDraftRole(db, documentId, actorUserId, 'viewer', {
      isAdmin: request.authUser?.role === 'admin',
    });
    if (access.status === 'not_found') {
      reply.code(404);
      return { ok: false, error: 'Document not found' };
    }
    if (access.status === 'denied') {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    const result = await db.query<{
      id: string;
      due_at: string;
      timezone: string;
      version: number;
      state: string;
      attempts: number;
      publication_id: string | null;
      failure_reason: string | null;
      target_id: string | null;
    }>(
      `SELECT s.id, s.due_at, s.timezone, s.version, s.state, s.attempts,
              s.publication_id, s.failure_reason, p.target_id
       FROM creator_schedules s
       LEFT JOIN creator_publications p ON p.id = s.publication_id
       WHERE s.document_id = $1 AND s.idempotency_key = $2
       LIMIT 2`,
      [documentId, idempotencyKey],
    );

    if (!result.rowCount) {
      // No schedule found for this key — the schedule command may not
      // have reached the server. This is an honest "unknown" result.
      reply.code(404);
      return {
        ok: false,
        error: 'No schedule found for this idempotency key',
        code: 'SCHEDULE_NOT_FOUND',
      };
    }

    if (result.rowCount > 1) {
      reply.code(409);
      return {
        ok: false,
        error: 'Multiple schedules exist for this idempotency key; the result cannot be resolved safely',
        code: 'SCHEDULE_LOOKUP_AMBIGUOUS',
      };
    }

    const row = result.rows[0];
    return {
      ok: true,
      documentId,
      scheduleId: row.id,
      dueAt: row.due_at,
      timezone: row.timezone,
      version: row.version,
      state: row.state,
      attempts: row.attempts,
      publicationId: row.publication_id,
      targetId: row.target_id,
      failureReason: row.failure_reason,
    };
  });

  // ── Collaborators (P2.12) ───────────────────────────────────────────

  // Permission helper: resolve the actor's role on a document.
  // Returns 'owner', 'editor', 'viewer', or null (no access).
  //
  // Ownership resolves from creator_documents.creator_id (the capability
  // root) inside requireDraftRole — NOT solely from the collaborator row —
  // so the owner is never locked out when the owner row was never
  // provisioned (documents created between migrations 206 and 326).
  // Fail-closed: missing/inactive/unknown collaborator rows deny.
  async function resolveCollaboratorRole(
    documentId: string,
    userId: string,
    isAdmin = false,
  ): Promise<CreatorDocumentRole | null> {
    const access = await requireDraftRole(db, documentId, userId, 'viewer', { isAdmin });
    return access.status === 'ok' ? access.role : null;
  }

  // Log an auditable operation.
  async function logCreatorOperation(
    documentId: string,
    actorId: string,
    operation: string,
    targetUserId?: string | null,
    detail?: Record<string, unknown>,
  ): Promise<void> {
    try {
      await db.query(
        `INSERT INTO creator_operation_log (id, document_id, actor_id, operation, target_user_id, detail)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
          `op_${crypto.randomUUID()}`,
          documentId,
          actorId,
          operation,
          targetUserId ?? null,
          JSON.stringify(detail ?? {}),
        ],
      );
    } catch {
      // Non-fatal — audit log is a projection, not a gate.
    }
  }

  // GET /creator/documents/:documentId/collaborators
  // List all collaborators on a document. Owner or active collaborators can view.
  app.get('/creator/documents/:documentId/collaborators', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);

    const role = await resolveCollaboratorRole(documentId, actorUserId, request.authUser?.role === 'admin');
    if (!role) {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    const result = await db.query<{
      user_id: string;
      role: string;
      state: string;
      joined_at: string;
      username: string | null;
      display_name: string | null;
      avatar: string | null;
    }>(
      `SELECT cc.user_id, cc.role, cc.state, cc.joined_at,
              u.username, u.display_name, u.avatar
       FROM creator_collaborators cc
       LEFT JOIN users u ON u.id = cc.user_id
       WHERE cc.document_id = $1 AND cc.state IN ('active', 'invited')
       ORDER BY
         CASE cc.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END,
         cc.joined_at ASC`,
      [documentId],
    );

    return {
      ok: true,
      collaborators: result.rows.map((row) => ({
        userId: row.user_id,
        username: row.username,
        displayName: row.display_name,
        avatar: row.avatar,
        role: row.role,
        state: row.state,
        joinedAt: row.joined_at,
      })),
    };
  });

  // POST /creator/documents/:documentId/collaborators
  // Invite a collaborator. Only the owner can invite.
  const inviteBodySchema = z.object({
    userId: z.string().min(2).max(120),
    role: z.enum(['editor', 'viewer']).default('viewer'),
  });

  app.post('/creator/documents/:documentId/collaborators', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);
    const body = inviteBodySchema.parse(request.body);

    const actorRole = await resolveCollaboratorRole(documentId, actorUserId, request.authUser?.role === 'admin');
    if (actorRole !== 'owner') {
      reply.code(403);
      return { ok: false, error: 'Only the owner can invite collaborators' };
    }

    // Check if the user is already a collaborator.
    const existing = await db.query<{ state: string }>(
      `SELECT state FROM creator_collaborators
       WHERE document_id = $1 AND user_id = $2
       LIMIT 1`,
      [documentId, body.userId],
    );

    if (existing.rowCount && existing.rows[0].state === 'active') {
      reply.code(409);
      return { ok: false, error: 'User is already an active collaborator' };
    }

    // Upsert the collaborator row (re-activate if previously removed).
    await db.query(
      `INSERT INTO creator_collaborators (document_id, user_id, role, state, invited_by, joined_at)
       VALUES ($1, $2, $3, 'invited', $4, NOW())
       ON CONFLICT (document_id, user_id)
       DO UPDATE SET role = EXCLUDED.role, state = 'invited',
                      invited_by = EXCLUDED.invited_by,
                      removed_at = NULL, joined_at = NOW()`,
      [documentId, body.userId, body.role, actorUserId],
    );

    await logCreatorOperation(documentId, actorUserId, 'invite', body.userId, { role: body.role });

    return { ok: true, documentId, userId: body.userId, role: body.role, state: 'invited' };
  });

  // POST /creator/documents/:documentId/collaborators/:userId/accept
  // Accept an invitation. The invited user accepts their own invitation.
  app.post('/creator/documents/:documentId/collaborators/:userId/accept', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId, userId } = z.object({
      documentId: z.string().min(2).max(120),
      userId: z.string().min(2).max(120),
    }).parse(request.params);

    if (actorUserId !== userId) {
      reply.code(403);
      return { ok: false, error: 'You can only accept your own invitation' };
    }

    const result = await db.query<{ role: string }>(
      `UPDATE creator_collaborators
       SET state = 'active', joined_at = NOW()
       WHERE document_id = $1 AND user_id = $2 AND state = 'invited'
       RETURNING role`,
      [documentId, userId],
    );

    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'No pending invitation found' };
    }

    await logCreatorOperation(documentId, actorUserId, 'accept_invite', userId);

    return { ok: true, documentId, userId, role: result.rows[0].role, state: 'active' };
  });

  // DELETE /creator/documents/:documentId/collaborators/:userId
  // Remove a collaborator. Only the owner can remove.
  app.delete('/creator/documents/:documentId/collaborators/:userId', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId, userId } = z.object({
      documentId: z.string().min(2).max(120),
      userId: z.string().min(2).max(120),
    }).parse(request.params);

    const actorRole = await resolveCollaboratorRole(documentId, actorUserId, request.authUser?.role === 'admin');
    if (actorRole !== 'owner') {
      reply.code(403);
      return { ok: false, error: 'Only the owner can remove collaborators' };
    }

    // Cannot remove an owner — mirrors moodboards ("Cannot remove owner").
    // Covers both the document creator and any owner-role collaborator row.
    const target = await db.query<{ role: string }>(
      `SELECT role FROM creator_collaborators
       WHERE document_id = $1 AND user_id = $2 AND state IN ('active', 'invited')
       LIMIT 1`,
      [documentId, userId],
    );
    if (target.rows[0]?.role === 'owner' || userId === actorUserId) {
      reply.code(422);
      return { ok: false, error: 'Cannot remove the document owner' };
    }

    const result = await db.query(
      `UPDATE creator_collaborators
       SET state = 'removed', removed_at = NOW()
       WHERE document_id = $1 AND user_id = $2 AND role != 'owner' AND state IN ('active', 'invited')`,
      [documentId, userId],
    );

    await logCreatorOperation(documentId, actorUserId, 'remove_collaborator', userId);

    return { ok: true, removed: result.rowCount ?? 0 };
  });

  // PATCH /creator/documents/:documentId/collaborators/:userId
  // Change a collaborator's role. Only the owner can change roles.
  const roleChangeSchema = z.object({
    role: z.enum(['editor', 'viewer']),
  });

  app.patch('/creator/documents/:documentId/collaborators/:userId', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId, userId } = z.object({
      documentId: z.string().min(2).max(120),
      userId: z.string().min(2).max(120),
    }).parse(request.params);
    const body = roleChangeSchema.parse(request.body);

    const actorRole = await resolveCollaboratorRole(documentId, actorUserId, request.authUser?.role === 'admin');
    if (actorRole !== 'owner') {
      reply.code(403);
      return { ok: false, error: 'Only the owner can change collaborator roles' };
    }

    // Cannot change an owner's role — mirrors moodboards
    // ("Cannot change owner role").
    const target = await db.query<{ role: string }>(
      `SELECT role FROM creator_collaborators
       WHERE document_id = $1 AND user_id = $2 AND state = 'active'
       LIMIT 1`,
      [documentId, userId],
    );
    if (!target.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Active collaborator not found' };
    }
    if (target.rows[0].role === 'owner') {
      reply.code(400);
      return { ok: false, error: 'Cannot change owner role' };
    }

    const result = await db.query<{ role: string }>(
      `UPDATE creator_collaborators
       SET role = $3
       WHERE document_id = $1 AND user_id = $2 AND role != 'owner' AND state = 'active'
       RETURNING role`,
      [documentId, userId, body.role],
    );

    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Active collaborator not found' };
    }

    await logCreatorOperation(documentId, actorUserId, 'role_change', userId, { newRole: body.role });

    return { ok: true, documentId, userId, role: result.rows[0].role };
  });

  // GET /creator/documents/:documentId/operations
  // Get the auditable operation log for a document. Owner or active collaborators can view.
  app.get('/creator/documents/:documentId/operations', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);

    const role = await resolveCollaboratorRole(documentId, actorUserId, request.authUser?.role === 'admin');
    if (!role) {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    const result = await db.query<{
      id: string;
      actor_id: string;
      operation: string;
      target_user_id: string | null;
      detail: string;
      created_at: string;
    }>(
      `SELECT id, actor_id, operation, target_user_id, detail::text, created_at
       FROM creator_operation_log
       WHERE document_id = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [documentId],
    );

    return {
      ok: true,
      operations: result.rows.map((row) => ({
        id: row.id,
        actorId: row.actor_id,
        operation: row.operation,
        targetUserId: row.target_user_id,
        detail: JSON.parse(row.detail),
        createdAt: row.created_at,
      })),
    };
  });

  // ── Live presence (P2.13) ───────────────────────────────────────────
  // Presence is ephemeral — it is never saved as an edit. The realtime
  // infrastructure broadcasts presence events on the document's topic.
  // This endpoint lets clients heartbeat their presence and query who is
  // currently active on a document.

  // POST /creator/documents/:documentId/presence
  // Heartbeat presence on a document. The client sends this every 10-15
  // seconds while viewing/editing. The server broadcasts a presence event
  // on the document's realtime topic.
  const presenceBodySchema = z.object({
    activity: z.enum(['viewing', 'editing', 'idle']).default('viewing'),
    socketId: z.string().min(2).max(120),
  });

  app.post('/creator/documents/:documentId/presence', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);
    const body = presenceBodySchema.parse(request.body);

    // Verify access — owner or active collaborator.
    const role = await resolveCollaboratorRole(documentId, actorUserId, request.authUser?.role === 'admin');
    if (!role) {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    // Upsert presence row.
    await db.query(
      `INSERT INTO creator_document_presence (document_id, user_id, socket_id, activity, last_seen_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (document_id, user_id, socket_id)
       DO UPDATE SET activity = EXCLUDED.activity, last_seen_at = NOW()`,
      [documentId, actorUserId, body.socketId, body.activity],
    );

    // Broadcast presence event on the document's realtime topic.
    // Presence is ephemeral — clients use it to show collaborator avatars
    // but it never counts as a saved edit.
    try {
      const { publishRealtimeEvent } = await import('../lib/realtime.js');
      await publishRealtimeEvent({
        topic: `creator.document:${documentId}`,
        type: 'presence.update',
        payload: {
          userId: actorUserId,
          activity: body.activity,
          timestamp: new Date().toISOString(),
        },
        version: 1,
      });
    } catch {
      // Realtime is non-fatal — presence still works via polling.
    }

    return { ok: true };
  });

  // GET /creator/documents/:documentId/presence
  // Get all active collaborators currently present on the document.
  app.get('/creator/documents/:documentId/presence', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);

    const role = await resolveCollaboratorRole(documentId, actorUserId, request.authUser?.role === 'admin');
    if (!role) {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    // Only return presence from the last 30 seconds (active presence).
    const result = await db.query<{
      user_id: string;
      activity: string;
      last_seen_at: string;
    }>(
      `SELECT user_id, activity, last_seen_at
       FROM creator_document_presence
       WHERE document_id = $1 AND last_seen_at > NOW() - INTERVAL '30 seconds'
       ORDER BY last_seen_at DESC`,
      [documentId],
    );

    // Deduplicate by user_id (keep most recent socket).
    const seen = new Set<string>();
    const presence = result.rows.filter((row) => {
      if (seen.has(row.user_id)) return false;
      seen.add(row.user_id);
      return true;
    });

    return {
      ok: true,
      presence: presence.map((row) => ({
        userId: row.user_id,
        activity: row.activity,
        lastSeenAt: row.last_seen_at,
      })),
    };
  });

  // DELETE /creator/documents/:documentId/presence
  // Clear presence when leaving the document.
  app.delete('/creator/documents/:documentId/presence', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);
    const socketId = z.string().min(2).max(120).optional().parse((request.query as Record<string, unknown>).socketId);

    if (socketId) {
      await db.query(
        `DELETE FROM creator_document_presence
         WHERE document_id = $1 AND user_id = $2 AND socket_id = $3`,
        [documentId, actorUserId, socketId],
      );
    } else {
      await db.query(
        `DELETE FROM creator_document_presence
         WHERE document_id = $1 AND user_id = $2`,
        [documentId, actorUserId],
      );
    }

    // Broadcast departure.
    try {
      const { publishRealtimeEvent } = await import('../lib/realtime.js');
      await publishRealtimeEvent({
        topic: `creator.document:${documentId}`,
        type: 'presence.leave',
        payload: {
          userId: actorUserId,
          timestamp: new Date().toISOString(),
        },
        version: 1,
      });
    } catch {
      // Non-fatal.
    }

    return { ok: true };
  });

  // ── C2PA content credentials (P2.14) ────────────────────────────────
  //
  // REA 2026-12-14 (Instagram 454.0.0.54.77, com.meta.genai.c2pa.*):
  // Instagram's C2PA path is a native signed write — ProvenanceSigner /
  // AndroidKeystoreProvenanceSigner feeding a JNI writer whose
  // ProvenanceWriteStatus enum carries an explicit failure taxonomy
  // (NO_SIGNER, SIGNING_ERROR, SOURCE_MANIFEST_INVALID, …). The client
  // never posts an arbitrary JSON blob and has it accepted as a credential.
  // ThryftVerse ships no signer and no verifier here, so the honest
  // contract is: validate the manifest STRUCTURE server-side with specific
  // 400 reasons, store it as recorded-and-unverified, and never let a
  // response or a badge imply verification no code path performs —
  // migration 207's verified/verified_at columns are set by nobody today.

  // POST /media/:assetId/content-credentials
  // Record a C2PA-format content credential manifest for a media asset.
  // The manifest is stored as client-asserted, unverified data: the server
  // checks its structure and bounds, not its signature.
  const c2paBodySchema = z.object({
    manifest: z.unknown(),
    specVersion: z.string().default('2.4'),
    claimGenerator: z.string().default('Thryftverse'),
    source: z.enum(['platform', 'imported', 'third_party']).default('platform'),
    assertionTypes: z.array(z.string()).default([]),
    hasAiDisclosure: z.boolean().default(false),
    signatureFingerprint: z.string().optional(),
  });

  const C2PA_MANIFEST_MAX_BYTES = 64 * 1024;
  const C2PA_SPEC_VERSION_PATTERN = /^\d{1,2}\.\d{1,2}$/;
  const C2PA_FINGERPRINT_PATTERN = /^[0-9a-fA-F][0-9a-fA-F:.-]{7,199}$/;

  /** Validate the credential body's structure. Returns the first honest
   *  reason the manifest is not storable, or null when it is. Known keys
   *  are type- and length-checked; unknown manifest keys are tolerated
   *  (manifest formats evolve) but the serialised size is bounded so the
   *  table cannot be filled with junk. */
  const validateC2paCredentialBody = (body: {
    manifest?: unknown;
    specVersion: string;
    claimGenerator: string;
    assertionTypes: string[];
    signatureFingerprint?: string;
  }): string | null => {
    const { manifest, specVersion, claimGenerator, assertionTypes, signatureFingerprint } = body;

    // `z.unknown()` types the parsed field as optional; a missing manifest
    // is rejected here with the same specific reason as a non-object one.
    if (manifest === null || manifest === undefined || typeof manifest !== 'object' || Array.isArray(manifest)) {
      return 'manifest must be a JSON object describing the credential';
    }
    const manifestRecord = manifest as Record<string, unknown>;

    let serialized: string;
    try {
      serialized = JSON.stringify(manifestRecord);
    } catch {
      return 'manifest must be JSON-serializable';
    }
    if (serialized.length > C2PA_MANIFEST_MAX_BYTES) {
      return `manifest exceeds the ${C2PA_MANIFEST_MAX_BYTES}-byte limit`;
    }

    const title = manifestRecord.title;
    if (title !== undefined && (typeof title !== 'string' || title.trim().length === 0 || title.length > 200)) {
      return 'manifest.title must be a non-empty string of at most 200 characters';
    }

    const actions = manifestRecord.actions;
    if (actions !== undefined) {
      if (!Array.isArray(actions)) {
        return 'manifest.actions must be an array of action entries';
      }
      if (actions.length > 32) {
        return 'manifest.actions accepts at most 32 entries';
      }
      for (const entry of actions) {
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
          return 'each manifest.actions entry must be an object';
        }
        const action = (entry as Record<string, unknown>).action;
        if (typeof action !== 'string' || action.trim().length === 0 || action.length > 100) {
          return 'each manifest.actions entry needs a non-empty action of at most 100 characters';
        }
        const softwareAgent = (entry as Record<string, unknown>).softwareAgent;
        if (softwareAgent !== undefined && (typeof softwareAgent !== 'string' || softwareAgent.length > 200)) {
          return 'manifest.actions softwareAgent must be a string of at most 200 characters';
        }
      }
    }

    if (!C2PA_SPEC_VERSION_PATTERN.test(specVersion)) {
      return "specVersion must look like '2.4' (major.minor)";
    }
    if (claimGenerator.trim().length === 0 || claimGenerator.length > 200) {
      return 'claimGenerator must be a non-empty string of at most 200 characters';
    }
    if (assertionTypes.length > 32) {
      return 'assertionTypes accepts at most 32 entries';
    }
    for (const assertionType of assertionTypes) {
      if (assertionType.trim().length === 0 || assertionType.length > 100) {
        return 'each assertionTypes entry must be a non-empty string of at most 100 characters';
      }
    }
    if (signatureFingerprint !== undefined && !C2PA_FINGERPRINT_PATTERN.test(signatureFingerprint)) {
      return 'signatureFingerprint must be a hex fingerprint of 8–200 characters';
    }
    return null;
  };

  app.post('/media/:assetId/content-credentials', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { assetId } = z.object({ assetId: z.string().min(2).max(200) }).parse(request.params);
    const parsed = c2paBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Credential body is not a valid object with the expected fields' };
    }
    const body = parsed.data;

    const rejection = validateC2paCredentialBody(body);
    if (rejection) {
      reply.code(400);
      return { ok: false, error: rejection };
    }

    // Verify the asset belongs to the actor.
    const assetResult = await db.query<{ owner_id: string }>(
      `SELECT owner_id FROM media_assets WHERE id = $1 LIMIT 1`,
      [assetId],
    );
    if (!assetResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Media asset not found' };
    }
    if (assetResult.rows[0].owner_id !== actorUserId) {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    const credentialId = `c2pa_${crypto.randomUUID()}`;
    await db.query(
      `INSERT INTO media_content_credentials (
         id, media_asset_id, manifest, spec_version, claim_generator,
         source, assertion_types, has_ai_disclosure, signature_fingerprint
       )
       VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (media_asset_id, spec_version)
       DO UPDATE SET manifest = EXCLUDED.manifest,
                      claim_generator = EXCLUDED.claim_generator,
                      assertion_types = EXCLUDED.assertion_types,
                      has_ai_disclosure = EXCLUDED.has_ai_disclosure,
                      signature_fingerprint = EXCLUDED.signature_fingerprint,
                      -- Honest storage semantics: a replaced manifest is a
                      -- new client-asserted record. Any verification state
                      -- a future path may have set belongs to the OLD
                      -- manifest and must not survive the swap.
                      verified = FALSE,
                      verified_at = NULL`,
      [
        credentialId,
        assetId,
        JSON.stringify(body.manifest),
        body.specVersion,
        body.claimGenerator,
        body.source,
        body.assertionTypes,
        body.hasAiDisclosure,
        body.signatureFingerprint ?? null,
      ],
    );

    return {
      ok: true,
      credentialId,
      mediaAssetId: assetId,
      specVersion: body.specVersion,
      hasAiDisclosure: body.hasAiDisclosure,
      // Fail-closed honesty: nothing in this codebase verifies a manifest,
      // so the receipt says so instead of leaving `verified` implicit.
      verified: false,
    };
  });

  // GET /media/:assetId/content-credentials
  // Get the recorded C2PA-format credential manifests for a media asset.
  // `verified`/`verifiedAt` report stored state only: no code path in this
  // server verifies a manifest (no signer, no verifier), so every row reads
  // back unverified until a real verification path exists and writes it.
  // The frontend must not render the word "verified" from anything else.
  app.get('/media/:assetId/content-credentials', async (request, reply) => {
    const { assetId } = z.object({ assetId: z.string().min(2).max(200) }).parse(request.params);

    const result = await db.query<{
      id: string;
      manifest: string;
      spec_version: string;
      claim_generator: string;
      source: string;
      assertion_types: string[];
      has_ai_disclosure: boolean;
      verified: boolean;
      verified_at: string | null;
      signature_fingerprint: string | null;
      created_at: string;
    }>(
      `SELECT id, manifest::text, spec_version, claim_generator, source,
              assertion_types, has_ai_disclosure, verified, verified_at,
              signature_fingerprint, created_at
       FROM media_content_credentials
       WHERE media_asset_id = $1
       ORDER BY created_at DESC`,
      [assetId],
    );

    if (!result.rowCount) {
      return { ok: true, credentials: [] };
    }

    return {
      ok: true,
      credentials: result.rows.map((row) => ({
        id: row.id,
        manifest: JSON.parse(row.manifest),
        specVersion: row.spec_version,
        claimGenerator: row.claim_generator,
        source: row.source,
        assertionTypes: row.assertion_types,
        hasAiDisclosure: row.has_ai_disclosure,
        verified: row.verified,
        verifiedAt: row.verified_at,
        signatureFingerprint: row.signature_fingerprint,
        createdAt: row.created_at,
      })),
    };
  });
};
