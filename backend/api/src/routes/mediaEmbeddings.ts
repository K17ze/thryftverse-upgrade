/**
 * Media Embeddings — Admin REST Routes
 *
 * Admin-only endpoints for the offline embedding pipeline:
 *   POST /admin/media-embeddings/queue  — queue embedding jobs for media
 *                                          assets that don't have embeddings
 *                                          yet.
 *   GET  /admin/media-embeddings/status — coverage telemetry: per-lineage
 *                                          ready/placeholder counts and
 *                                          coverage %, the elected serving
 *                                          lineage, and the W28-E encoder-
 *                                          seam state (registered / source /
 *                                          lineage).
 *
 * These are infrastructure endpoints. They do not expose any user-facing
 * "AI visual search" capability. The existing colour-histogram heuristic
 * (visualSimilarity.ts) remains the user-facing visual search method until
 * a real model is benchmarked and promoted via the model artifact registry.
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { enqueueMediaEmbeddingJob } from '../lib/queues.js';
import {
  describeImageEncoder,
  mediaEmbeddingCoverageReport,
} from '../lib/mediaEmbeddings.js';

type MediaEmbeddingRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  createApiError: (code: string, message: string, details?: Record<string, unknown>) => Error;
};

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

const queueBodySchema = z.object({
  modelId: z.string().trim().min(2).max(120),
  modelVersion: z.string().trim().min(1).max(120),
  preprocessingVersion: z.string().trim().min(1).max(120).default('v1'),
  /** Maximum number of assets to queue in a single call. */
  limit: z.coerce.number().int().min(1).max(5000).default(500),
});

const statusQuerySchema = z.object({
  modelId: z.string().trim().min(2).max(120).optional(),
});

// ---------------------------------------------------------------------------
// Row types
// ---------------------------------------------------------------------------

type MediaAssetRow = {
  id: string;
  canonical_url: string;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function ensureAdmin(
  request: FastifyRequest,
  createApiError: MediaEmbeddingRouteDependencies['createApiError'],
): void {
  if (!request.authUser || request.authUser.role !== 'admin') {
    throw createApiError('FORBIDDEN', 'Admin access required');
  }
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export const registerMediaEmbeddingRoutes = ({
  app,
  db,
  createApiError,
}: MediaEmbeddingRouteDependencies) => {
  // POST /admin/media-embeddings/queue
  //
  // Queues embedding jobs for published image media assets that do not yet
  // have an embedding for the specified (model_id, model_version,
  // preprocessing_version). This is the backfill trigger — call it after
  // registering a model in model_artifacts AND activating an encoder whose
  // lineage matches the tuple (W28-E: the response's encoder* fields show
  // whether queued jobs will actually produce embeddings — without an
  // encoder the worker logs a no-op and writes nothing).
  app.post('/admin/media-embeddings/queue', async (request, reply) => {
    ensureAdmin(request, createApiError);

    const payload = queueBodySchema.parse(request.body ?? {});

    // Select published image assets that do not yet have an embedding for
    // this (model_id, model_version, preprocessing_version) tuple.
    const assetsResult = await db.query<MediaAssetRow>(
      `SELECT ma.id, ma.canonical_url
       FROM media_assets ma
       WHERE ma.media_kind = 'image'
         AND ma.status = 'published'
         AND ma.canonical_url IS NOT NULL
         AND NOT EXISTS (
           SELECT 1
           FROM media_embeddings me
           WHERE me.media_asset_id = ma.id
             AND me.model_id = $1
             AND me.model_version = $2
             AND me.preprocessing_version = $3
         )
       ORDER BY ma.created_at DESC
       LIMIT $4`,
      [payload.modelId, payload.modelVersion, payload.preprocessingVersion, payload.limit],
    );

    const assets = assetsResult.rows;
    let enqueued = 0;

    for (const asset of assets) {
      if (!asset.canonical_url) continue;
      await enqueueMediaEmbeddingJob({
        mediaAssetId: asset.id,
        imageUrl: asset.canonical_url,
        modelId: payload.modelId,
        modelVersion: payload.modelVersion,
        preprocessingVersion: payload.preprocessingVersion,
      });
      enqueued++;
    }

    // W28-E: disclose whether an encoder is actually registered and
    // whether its lineage matches the requested tuple — without one the
    // queued jobs no-op honestly (the worker writes nothing rather than
    // placeholder rows), so the caller must see that up front.
    const encoder = describeImageEncoder();
    const encoderLineageMatch =
      encoder.registered &&
      encoder.lineage !== null &&
      encoder.lineage.modelId === payload.modelId &&
      encoder.lineage.modelVersion === payload.modelVersion &&
      encoder.lineage.preprocessingVersion === payload.preprocessingVersion;

    reply.code(202);
    return {
      ok: true,
      modelId: payload.modelId,
      modelVersion: payload.modelVersion,
      preprocessingVersion: payload.preprocessingVersion,
      candidatesFound: assets.length,
      enqueued,
      encoderRegistered: encoder.registered,
      encoderSource: encoder.source,
      encoderLineageMatch,
      ...(encoder.lineage ? { encoderLineage: encoder.lineage } : {}),
    };
  });

  // GET /admin/media-embeddings/status
  //
  // W28-E: backed by mediaEmbeddingCoverageReport — per-lineage row counts
  // split into ready vs placeholder, coverage % against the published
  // image corpus, the elected serving lineage, and the encoder-seam state.
  // `coverage` keeps its pre-existing semantics (all rows / assets) for
  // wire compat; `readyCoverage`/`readyCoveragePct` is the honest serving
  // figure — 0 while only placeholder rows exist.
  app.get('/admin/media-embeddings/status', async (request, reply) => {
    ensureAdmin(request, createApiError);

    const query = statusQuerySchema.parse(request.query ?? {});

    const report = await mediaEmbeddingCoverageReport(db);
    const totalAssets = report.totalPublishedImageAssets;

    const byModel = report.lineages
      .filter((l) => !query.modelId || l.modelId === query.modelId)
      .map((l) => ({
        modelId: l.modelId,
        modelVersion: l.modelVersion,
        preprocessingVersion: l.preprocessingVersion,
        dimensions: l.dimensions,
        embeddingCount: l.embeddingCount,
        readyCount: l.readyCount,
        placeholderCount: l.placeholderCount,
        coverage:
          totalAssets > 0
            ? parseFloat((l.embeddingCount / totalAssets).toFixed(4))
            : 0,
        coveragePct: l.coveragePct,
        readyCoverage:
          totalAssets > 0
            ? parseFloat((l.readyCount / totalAssets).toFixed(4))
            : 0,
        readyCoveragePct: l.readyCoveragePct,
      }));

    reply.code(200);
    return {
      ok: true,
      totalPublishedImageAssets: totalAssets,
      models: byModel,
      servingLineage: report.servingLineage,
      encoder: report.encoder,
    };
  });
};
