/**
 * Creator transcription routes — async speech-to-text for creator
 * document video clips.
 *
 *   POST /creator/documents/:documentId/transcriptions
 *   GET  /creator/documents/:documentId/transcriptions
 *   GET  /creator/documents/:documentId/transcriptions/:transcriptionId
 *
 * The POST validates scope + media receipts synchronously (via
 * creatorTranscriptionService), inserts the pending row, and enqueues the
 * `creator_transcription` BullMQ job. GETs are viewer-readable; POST is
 * editor-gated inside the service (provider spend is cost-bearing).
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { enqueueCreatorTranscriptionJob } from '../lib/queues.js';
import {
  getCreatorTranscription,
  listCreatorTranscriptions,
  markCreatorTranscriptionEnqueueFailed,
  requestCreatorTranscription,
} from '../services/creatorTranscriptionService.js';

type CreatorTranscriptionsRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
};

const documentIdParamsSchema = z.object({
  documentId: z.string().min(2).max(120),
});

const transcriptionParamsSchema = z.object({
  documentId: z.string().min(2).max(120),
  transcriptionId: z.string().min(2).max(120),
});

const createBodySchema = z.object({
  pageId: z.string().min(1).max(120).optional(),
  language: z.string().trim().min(2).max(16).optional(),
});

export const registerCreatorTranscriptionRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
}: CreatorTranscriptionsRouteDependencies) => {
  app.post('/creator/documents/:documentId/transcriptions', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);
    const body = createBodySchema.parse(request.body ?? {});

    const result = await requestCreatorTranscription({
      db,
      documentId,
      actorUserId,
      isAdmin: request.authUser?.role === 'admin',
      pageId: body.pageId,
      language: body.language,
    });
    if (!result.ok) {
      reply.code(result.status);
      return { ok: false, error: result.error, code: result.code };
    }

    // Deduped rows already have a live job — only fresh rows enqueue.
    if (!result.value.deduplicated) {
      try {
        await enqueueCreatorTranscriptionJob({ transcriptionId: result.value.transcription.id });
      } catch (error) {
        app.log.error({ err: error, transcriptionId: result.value.transcription.id }, 'creator transcription enqueue failed');
        await markCreatorTranscriptionEnqueueFailed(db, result.value.transcription.id).catch(() => undefined);
        reply.code(500);
        return { ok: false, error: 'Failed to queue transcription', code: 'ENQUEUE_FAILED' };
      }
    }

    return reply
      .code(result.value.deduplicated ? 200 : 201)
      .send({
        ok: true,
        transcription: result.value.transcription,
        deduplicated: result.value.deduplicated || undefined,
      });
  });

  app.get('/creator/documents/:documentId/transcriptions', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);

    const result = await listCreatorTranscriptions({
      db,
      documentId,
      actorUserId,
      isAdmin: request.authUser?.role === 'admin',
    });
    if (!result.ok) {
      reply.code(result.status);
      return { ok: false, error: result.error, code: result.code };
    }
    return { ok: true, transcriptions: result.value.transcriptions };
  });

  app.get('/creator/documents/:documentId/transcriptions/:transcriptionId', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId, transcriptionId } = transcriptionParamsSchema.parse(request.params);

    const result = await getCreatorTranscription({
      db,
      documentId,
      transcriptionId,
      actorUserId,
      isAdmin: request.authUser?.role === 'admin',
    });
    if (!result.ok) {
      reply.code(result.status);
      return { ok: false, error: result.error, code: result.code };
    }
    return { ok: true, transcription: result.value.transcription };
  });
};
