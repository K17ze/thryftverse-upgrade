import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { config } from '../config.js';
import {
  abortMultipartUpload,
  assertObjectMatchesUploadPolicy,
  UploadedObjectPolicyError,
  assertUploadPolicy,
  completeMultipartUpload,
  createMultipartUpload,
  createUploadUrl,
  presignPartUpload,
} from '../lib/s3.js';
import { mediaAssetDelivery, mediaKindForContentType } from '../lib/mediaLifecycle.js';
import { createModerationProvider } from '../lib/moderation/index.js';
import { moderateImageAsset } from '../lib/moderation/moderationService.js';
import { enqueueMediaIngestJob } from '../lib/queues.js';
import { LISTING_UPLOAD_SCOPES, listingMediaPolicy } from '../lib/media/uploadPolicy.js';

const MULTIPART_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type UploadMediaAssetRow = {
  id: string;
  status: string;
  media_kind: 'image' | 'video' | 'audio' | 'document';
  canonical_url: string | null;
  scan_status: string;
  moderation_status: string;
  processing_status: string;
};

function uploadMediaAssetReceipt(asset: UploadMediaAssetRow) {
  return { id: asset.id, status: asset.status, mediaKind: asset.media_kind,
    ...mediaAssetDelivery({ status: asset.status, canonicalUrl: asset.canonical_url,
      scanStatus: asset.scan_status, moderationStatus: asset.moderation_status,
      processingStatus: asset.processing_status }) };
}

function multipartSessionExpiry(session: { initiated_at: Date | string; expires_at: Date | string }): number {
  return Math.max(
    new Date(session.expires_at).getTime(),
    new Date(session.initiated_at).getTime() + MULTIPART_SESSION_TTL_MS,
  );
}

type UploadRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  createApiError: (code: string, message: string) => Error;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
  verifyUploadedObject?: (
    key: string,
    expectedContentType: string,
    expectedSizeBytes: number,
  ) => Promise<void>;
  /** Durable-queue dispatch — injectable so tests stay off Redis. */
  enqueueMediaIngest?: (input: { assetId: string; reason: string }) => Promise<void>;
};

const uploadRequestSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  contentType: z.string().trim().min(3).max(120),
  sizeBytes: z.number().int().positive().max(500 * 1024 * 1024),
  folder: z
    .enum([
      'uploads',
      'listings',
      'avatars',
      'covers',
      'posters',
      'looks',
      'moodboards',
      'evidence',
      'review',
      'smoke',
      'voice',
    ])
    .default('uploads'),
});

// GET /uploads/policy takes a scope, not a body. An absent scope is the one the
// app asks for; an unknown one is answered with "no policy stated here", not
// with the listing caps.
const uploadPolicyQuerySchema = z.object({
  scope: z.string().trim().toLowerCase().max(40).default('listing'),
});

const finalizeScopeEnum = z.enum([
  'general',
  'chat_attachment',
  'listing_media',
  'avatar',
  'cover',
  'poster',
  'look',
  'evidence',
  'review',
  'voice',
]);

const finalizeRequestSchema = z.object({
  objectKey: z.string().trim().min(1).max(512),
  bucket: z.string().trim().min(1).max(128).optional(),
  fileName: z.string().trim().min(1).max(180),
  contentType: z.string().trim().min(3).max(120),
  sizeBytes: z.number().int().positive().max(500 * 1024 * 1024),
  publicUrl: z.string().trim().min(1).max(1024),
  folder: z
    .enum([
      'uploads',
      'listings',
      'avatars',
      'covers',
      'posters',
      'looks',
      'moodboards',
      'evidence',
      'review',
      'smoke',
      'voice',
    ])
    .default('uploads'),
  scope: finalizeScopeEnum.default('general'),
  scopeRefId: z.string().trim().min(1).max(120).optional(),
  metadata: z.record(z.unknown()).default({}),
  // Retained for backwards-compatible request parsing. A caller can no
  // longer bypass storage verification; only an already-finalized server
  // record avoids another HEAD request.
  verifyObject: z.boolean().default(true),
});

type FinalizationRow = {
  id: string;
  object_key: string;
  bucket: string;
  owner_id: string;
  folder: string;
  file_name: string;
  content_type: string;
  size_bytes: string;
  public_url: string;
  status: string;
  scope: string;
  scope_ref_id: string | null;
  head_checked_at: string | null;
  failure_reason: string | null;
  metadata: unknown;
  upload_intent_id?: string | null;
  media_asset_id?: string | null;
  created_at: string;
  updated_at: string;
};

// Deterministic CompleteMultipartUpload rejections driven by the caller's
// part manifest — retrying with the same manifest can never succeed.
const S3_MANIFEST_ERRORS = new Set([
  'InvalidPart',
  'InvalidPartOrder',
  'EntityTooSmall',
  'EntityTooLarge',
  'InvalidRequest',
]);

export const registerUploadRoutes = ({
  app,
  db,
  createApiError,
  resolveAuthenticatedUserId,
  verifyUploadedObject = assertObjectMatchesUploadPolicy,
  enqueueMediaIngest = enqueueMediaIngestJob,
}: UploadRouteDependencies) => {
  // GET /uploads/policy?scope=listing - what this server accepts for a listing
  // photo or clip, stated by the server. The app's sell flow is written to read
  // this contract and, with no route answering it, has had to fall back to a
  // spec pinned in its own bundle; that is why a seller's limits come from the
  // installed build rather than from the API. The numbers returned here are the
  // ones `assertUploadPolicy` already enforces at presign and at multipart
  // completion, so nothing about what a person may upload changes - what changes
  // is who says it. The client half of the contract is landing in the app lane;
  // until it does, this is the server half of something the app is built to ask
  // for, and it is tested against the policy the server actually applies.
  //
  // Carries no user-specific data and reads no database, which is why it is
  // listed in index.ts `isPublicRoute`: requiring a token here would put a
  // signed-out seller straight back on the fallback this route exists to remove.
  app.get('/uploads/policy', {
    config: {
      rateLimit: {
        max: 60,
        timeWindow: '1 minute',
      },
    },
  }, async (request, reply) => {
    const { scope } = uploadPolicyQuerySchema.parse(request.query);
    const policy = listingMediaPolicy(scope);
    if (!policy) {
      throw createApiError(
        'UPLOAD_INVALID',
        `No upload policy is stated for the "${scope}" scope. Stated scopes: ${LISTING_UPLOAD_SCOPES.join(', ')}.`,
      );
    }
    // Matches the client's own spec cache window so a session does not re-read
    // a policy that cannot change under it.
    reply.header('cache-control', 'public, max-age=300');
    return { policy };
  });

  app.post('/uploads/presign', {
    config: {
      rateLimit: {
        max: 30,
        timeWindow: '1 minute',
      },
    },
  }, async (request) => {
    // Explicit file-size guard before Zod parsing so that oversized files
    // receive a semantically correct 413 (FILE_TOO_LARGE) instead of the
    // generic 400 that Zod's .max() constraint would produce.
    const rawBody = request.body as Record<string, unknown> | null;
    if (
      rawBody
      && typeof rawBody.sizeBytes === 'number'
      && rawBody.sizeBytes > 500 * 1024 * 1024
    ) {
      throw createApiError('FILE_TOO_LARGE', 'File exceeds maximum size of 500MB');
    }

    const payload = uploadRequestSchema.parse(request.body);
    const actorUserId = resolveAuthenticatedUserId(request);
    if (payload.folder === 'smoke' && config.nodeEnv === 'production') {
      throw createApiError(
        'UPLOAD_INVALID',
        'The smoke upload namespace is unavailable in production'
      );
    }

    try {
      assertUploadPolicy(payload.contentType, payload.sizeBytes);
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      if (reason === 'UPLOAD_CONTENT_TYPE_NOT_ALLOWED') {
        throw createApiError('UPLOAD_INVALID', 'This media type is not allowed');
      }
      if (reason === 'UPLOAD_SIZE_NOT_ALLOWED') {
        throw createApiError(
          'UPLOAD_INVALID',
          'This file exceeds the upload limit for its media type'
        );
      }
      throw error;
    }

    const safeName = payload.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = `${payload.folder}/${actorUserId}/${crypto.randomUUID()}_${safeName}`;
    const upload = await createUploadUrl(key, payload.contentType, payload.sizeBytes);
    const uploadIntentId = `uint_${crypto.randomUUID()}`;
    const expiresAt = new Date(Date.now() + upload.expiresInSeconds * 1000).toISOString();

    await db.query(
      `INSERT INTO upload_intents (
         id, object_key, bucket, owner_id, folder, file_name,
         content_type, size_bytes, public_url, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        uploadIntentId,
        upload.key,
        upload.bucket,
        actorUserId,
        payload.folder,
        safeName,
        upload.contentType,
        upload.sizeBytes,
        upload.publicUrl,
        expiresAt,
      ],
    );

    return {
      ...upload,
      uploadIntentId,
      expiresAt,
    };
  });

  /**
   * POST /uploads/finalize — confirm that a presigned upload actually landed
   * in S3 and record durable metadata. Chat attachments, listing media and
   * creator assets should reference the returned `finalizationId` so other
   * surfaces can trust the object is durable.
   *
   * The endpoint is idempotent on (bucket, objectKey): repeated finalize calls
   * for the same object return the existing row, optionally re-running the
   * head check if `verifyObject` is true and the prior status was `failed`.
   */
  app.post('/uploads/finalize', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const payload = finalizeRequestSchema.parse(request.body);

    if (payload.folder === 'smoke' && config.nodeEnv === 'production') {
      throw createApiError(
        'UPLOAD_INVALID',
        'The smoke upload namespace is unavailable in production'
      );
    }

    // ── Pre-transaction phase ───────────────────────────────────────
    // The S3 HEAD verification is a network call that can take hundreds
    // of milliseconds. Performing it inside the DB transaction held the
    // FOR UPDATE row locks open across that call, causing lock contention
    // under concurrent finalize traffic. The intent and any existing
    // finalization row are read here (without locks), validated, and the
    // HEAD check is run before the transaction is opened. The transaction
    // below re-fetches the finalization row with FOR UPDATE for write
    // serialization but only holds the lock for the duration of the DB
    // writes themselves.
    const intentResult = await db.query<{
      id: string;
      object_key: string;
      bucket: string;
      owner_id: string;
      folder: string;
      file_name: string;
      content_type: string;
      size_bytes: string;
      public_url: string;
      expires_at: string;
      finalized_at: string | null;
    }>(
      `SELECT id, object_key, bucket, owner_id, folder, file_name,
              content_type, size_bytes::text, public_url,
              expires_at::text, finalized_at::text
       FROM upload_intents
       WHERE object_key = $1
       LIMIT 1`,
      [payload.objectKey],
    );

    if (!intentResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Upload intent not found or no longer valid' };
    }

    const intent = intentResult.rows[0];
    if (intent.owner_id !== actorUserId) {
      reply.code(403);
      return { ok: false, error: 'Upload intent belongs to another user' };
    }
    if (Date.parse(intent.expires_at) <= Date.now() && !intent.finalized_at) {
      reply.code(410);
      return { ok: false, error: 'Upload intent has expired' };
    }
    if (payload.bucket && payload.bucket !== intent.bucket) {
      reply.code(422);
      return { ok: false, error: 'Upload bucket does not match the presigned intent' };
    }

    const bucket = intent.bucket;
    const existing = await db.query<FinalizationRow>(
      `SELECT id, object_key, bucket, owner_id, folder, file_name, content_type,
              size_bytes::text, public_url, status, scope, scope_ref_id,
              head_checked_at::text, failure_reason, metadata,
              upload_intent_id, media_asset_id,
              created_at::text, updated_at::text
       FROM upload_finalizations
       WHERE bucket = $1 AND object_key = $2
       LIMIT 1`,
      [bucket, payload.objectKey],
    );

    let row = existing.rows[0];
    if (row && row.owner_id !== actorUserId) {
      reply.code(403);
      return { ok: false, error: 'Finalization belongs to another user' };
    }

    const shouldVerify =
      !row
      || row.status !== 'finalized'
      || row.upload_intent_id !== intent.id;

    let status: 'pending' | 'finalized' | 'failed' = 'pending';
    let failureReason: string | null = null;
    let headCheckedAt: string | null = null;

    if (shouldVerify) {
      try {
        await verifyUploadedObject(
          intent.object_key,
          intent.content_type,
          Number(intent.size_bytes),
        );
        status = 'finalized';
        headCheckedAt = new Date().toISOString();
      } catch (error) {
        status = 'failed';
        failureReason = error instanceof Error ? error.message : 'HEAD_FAILED';
        headCheckedAt = new Date().toISOString();
      }
    } else if (row?.status === 'finalized') {
      status = 'finalized';
    }

    // ── Transaction phase: DB writes only ───────────────────────────
    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Re-fetch the finalization row with FOR UPDATE to serialize
      // concurrent finalize calls writing the same object. The intent
      // data and HEAD result are already in hand from the pre-transaction
      // phase, so the lock is held only for the writes below.
      const lockedExisting = await client.query<FinalizationRow>(
        `SELECT id, object_key, bucket, owner_id, folder, file_name, content_type,
                size_bytes::text, public_url, status, scope, scope_ref_id,
                head_checked_at::text, failure_reason, metadata,
                upload_intent_id, media_asset_id,
                created_at::text, updated_at::text
         FROM upload_finalizations
         WHERE bucket = $1 AND object_key = $2
         LIMIT 1
         FOR UPDATE`,
        [bucket, payload.objectKey],
      );
      row = lockedExisting.rows[0] ?? row;

      // Reconcile: if another concurrent request already finalized this
      // object for the same intent while we ran the HEAD check, honour
      // that result instead of overwriting it with ours.
      if (
        row
        && row.status === 'finalized'
        && row.upload_intent_id === intent.id
      ) {
        status = 'finalized';
        failureReason = null;
      }

      const finalizationId = row?.id ?? `fin_${crypto.randomUUID()}`;
      const created = !row;

      if (row) {
        const updateResult = await client.query<FinalizationRow>(
          `UPDATE upload_finalizations
           SET status = $2,
               failure_reason = $3,
               head_checked_at = $4,
               scope = COALESCE($5, scope),
               scope_ref_id = COALESCE($6, scope_ref_id),
               metadata = $7::jsonb,
               upload_intent_id = $8,
               folder = $9,
               file_name = $10,
               content_type = $11,
               size_bytes = $12,
               public_url = $13,
               updated_at = NOW()
           WHERE id = $1
           RETURNING id, object_key, bucket, owner_id, folder, file_name, content_type,
                     size_bytes::text, public_url, status, scope, scope_ref_id,
                     head_checked_at::text, failure_reason, metadata,
                     upload_intent_id, media_asset_id,
                     created_at::text, updated_at::text`,
          [
            row.id,
            status,
            failureReason,
            headCheckedAt,
            payload.scope,
            payload.scopeRefId ?? null,
            JSON.stringify(payload.metadata ?? {}),
            intent.id,
            intent.folder,
            intent.file_name,
            intent.content_type,
            Number(intent.size_bytes),
            intent.public_url,
          ],
        );
        row = updateResult.rows[0];
      } else {
        const insertResult = await client.query<FinalizationRow>(
          `INSERT INTO upload_finalizations (
             id, object_key, bucket, owner_id, folder,
             file_name, content_type, size_bytes, public_url,
             status, scope, scope_ref_id,
             head_checked_at, failure_reason, metadata
             , upload_intent_id
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16)
           RETURNING id, object_key, bucket, owner_id, folder, file_name, content_type,
                     size_bytes::text, public_url, status, scope, scope_ref_id,
                     head_checked_at::text, failure_reason, metadata,
                     upload_intent_id, media_asset_id,
                     created_at::text, updated_at::text`,
          [
            finalizationId,
            intent.object_key,
            bucket,
            actorUserId,
            intent.folder,
            intent.file_name,
            intent.content_type,
            Number(intent.size_bytes),
            intent.public_url,
            status,
            payload.scope,
            payload.scopeRefId ?? null,
            headCheckedAt,
            failureReason,
            JSON.stringify(payload.metadata ?? {}),
            intent.id,
          ],
        );
        row = insertResult.rows[0];
      }

      let mediaAsset: {
        id: string;
        status: string;
        mediaKind: 'image' | 'video' | 'audio' | 'document';
        canonicalUrl: string | null;
        publishable: boolean;
      } | null = null;

      if (status === 'finalized') {
        await client.query(
          `UPDATE upload_intents
           SET finalized_at = COALESCE(finalized_at, NOW())
           WHERE id = $1`,
          [intent.id],
        );

        const mediaAssetId = row.media_asset_id ?? `masset_${crypto.randomUUID()}`;
        const mediaKind = mediaKindForContentType(row.content_type);
        const assetResult = await client.query<UploadMediaAssetRow>(
          `INSERT INTO media_assets (
             id, upload_finalization_id, owner_id, bucket, object_key,
             file_name, intended_purpose, media_kind,
             declared_content_type, declared_size_bytes,
             original_object_url, status, scan_status,
             moderation_status, processing_status, metadata
           )
           VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8,
             $9, $10, $11, 'integrity_verified', 'pending',
             'pending', 'pending', $12::jsonb
           )
           ON CONFLICT (upload_finalization_id)
           DO UPDATE SET
             intended_purpose = EXCLUDED.intended_purpose,
             metadata = media_assets.metadata || EXCLUDED.metadata
           RETURNING id, status, media_kind::text, canonical_url,
                     scan_status, moderation_status, processing_status`,
          [
            mediaAssetId,
            row.id,
            actorUserId,
            row.bucket,
            row.object_key,
            row.file_name,
            row.scope,
            mediaKind,
            row.content_type,
            Number(row.size_bytes),
            row.public_url,
            JSON.stringify(row.metadata ?? {}),
          ],
        );
        const asset = assetResult.rows[0];
        await client.query(
          `UPDATE upload_finalizations
           SET media_asset_id = $2
           WHERE id = $1 AND media_asset_id IS DISTINCT FROM $2`,
          [row.id, asset.id],
        );
        row.media_asset_id = asset.id;

        await client.query(
          `INSERT INTO media_processing_jobs (
             id, media_asset_id, job_type, status
           )
           VALUES ($1, $2, 'inspect_scan_process_moderate', 'pending')
           ON CONFLICT DO NOTHING`,
          [`mjob_${crypto.randomUUID()}`, asset.id],
        );

        mediaAsset = uploadMediaAssetReceipt(asset);
      }

      await client.query('COMMIT');

      // Dispatch media ingest to the durable queue instead of fire-and-forget.
      // The worker handles probe → derivatives → moderation → status update
      // with retries and a DLQ.  This ensures moderation always runs and the
      // asset never stays in an intermediate state if the API process crashes.
      if (mediaAsset) {
        try {
          await enqueueMediaIngest({
            assetId: mediaAsset.id,
            reason: 'finalize',
          });
        } catch (queueError) {
          app.log.error(
            { err: queueError, assetId: mediaAsset.id },
            'Failed to enqueue media ingest job — falling back to inline moderation',
          );
          // The committed media_processing_jobs row remains the durable
          // record — the media_ingest_reconcile sweep re-drives it within
          // ~2 minutes, so non-image kinds recover without the inline path.
          if (mediaAsset.mediaKind === 'image' && createModerationProvider().name !== 'mock') {
            void moderateImageAsset(mediaAsset.id, row.public_url)
              .then((outcome) => {
                if (outcome.status === 'integrity_verified' || outcome.status === 'processing') {
                  return;
                }
                db.query(
                  `UPDATE media_assets
                   SET moderation_status = $2,
                       status = CASE WHEN $3 IN ('publishable', 'quarantined', 'processing_failed') THEN $3 ELSE status END
                   WHERE id = $1
                     AND status IN ('integrity_verified', 'processing', 'moderation_pending')`,
                  [mediaAsset.id, outcome.moderationStatus, outcome.status],
                ).catch((dbError) => {
                  app.log.error(
                    { err: dbError, assetId: mediaAsset.id },
                    'Failed to persist background moderation outcome',
                  );
                });
              })
              .catch((moderationError) => {
                app.log.error(
                  { err: moderationError, assetId: mediaAsset.id },
                  'Background image moderation failed',
                );
              });
          }
        }
      }

      if (status === 'failed') {
        reply.code(422);
        return {
          ok: false,
          error: 'Upload could not be verified in object storage',
          finalization: {
            id: row.id,
            status: row.status,
            failureReason: row.failure_reason,
          },
        };
      }

      reply.code(created ? 201 : 200);
      return {
        ok: true,
        finalization: {
          id: row.id,
          objectKey: row.object_key,
          bucket: row.bucket,
          folder: row.folder,
          fileName: row.file_name,
          contentType: row.content_type,
          sizeBytes: Number(row.size_bytes),
          publicUrl: row.public_url,
          deliveryStatus: 'unmoderated_source_object',
          publicationGateRequired: config.mediaPublicationGateEnabled,
          status: row.status,
          scope: row.scope,
          scopeRefId: row.scope_ref_id,
          headCheckedAt: row.head_checked_at,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          mediaAsset,
        },
        mediaAsset: mediaAsset
          ? {
            ...mediaAsset,
            processingRequired: mediaAsset.status === 'integrity_verified'
              || mediaAsset.status === 'processing'
              || mediaAsset.status === 'moderation_pending'
              || mediaAsset.status === 'processing_failed',
          }
          : null,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      app.log.error({ err: error }, 'Failed to finalize upload');
      reply.code(500);
      return { ok: false, error: 'Failed to finalize upload' };
    } finally {
      client.release();
    }
  });

  app.get('/uploads/finalizations/:id', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { id } = z.object({ id: z.string().min(2).max(120) }).parse(request.params);

    const result = await db.query<FinalizationRow>(
      `SELECT id, object_key, bucket, owner_id, folder, file_name, content_type,
              size_bytes::text, public_url, status, scope, scope_ref_id,
              head_checked_at::text, failure_reason, metadata, media_asset_id,
              created_at::text, updated_at::text
       FROM upload_finalizations
       WHERE id = $1 LIMIT 1`,
      [id],
    );

    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Finalization not found' };
    }
    if (result.rows[0].owner_id !== actorUserId) {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    const row = result.rows[0];
    const mediaAssetResult = row.media_asset_id
      ? await db.query<UploadMediaAssetRow>(
        `SELECT id, status, media_kind, canonical_url, scan_status, moderation_status, processing_status
         FROM media_assets
         WHERE id = $1 AND owner_id = $2
         LIMIT 1`,
        [row.media_asset_id, actorUserId],
      )
      : null;
    const mediaAsset = mediaAssetResult?.rows[0] ?? null;
    return {
      ok: true,
      finalization: {
        id: row.id,
        objectKey: row.object_key,
        bucket: row.bucket,
        folder: row.folder,
        fileName: row.file_name,
        contentType: row.content_type,
        sizeBytes: Number(row.size_bytes),
        publicUrl: row.public_url,
        deliveryStatus: 'unmoderated_source_object',
        publicationGateRequired: config.mediaPublicationGateEnabled,
        status: row.status,
        scope: row.scope,
        scopeRefId: row.scope_ref_id,
        headCheckedAt: row.head_checked_at,
        failureReason: row.failure_reason,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        mediaAsset: mediaAsset ? uploadMediaAssetReceipt(mediaAsset) : null,
      },
      mediaAsset: mediaAsset ? uploadMediaAssetReceipt(mediaAsset) : null,
    };
  });

  // ── Multipart upload endpoints ──────────────────────────────────────
  //
  // S3 multipart uploads allow large files (video) to be uploaded in
  // independent parts. The flow is:
  //   1. POST /uploads/multipart/initiate — creates the S3 multipart upload
  //      session and returns the uploadId + presigned URLs for the first
  //      batch of parts.
  //   2. PUT (to S3 presigned URL) — client uploads each part directly.
  //   3. POST /uploads/multipart/:id/parts — requests presigned URLs for
  //      additional parts (for resumable uploads after app restart).
  //   4. POST /uploads/multipart/:id/complete — submits part ETags, S3
  //      assembles the final object, then the backend finalises the upload
  //      via the same `upload_finalizations` table used by single-PUT.
  //   5. POST /uploads/multipart/:id/abort — cancels the session and frees
  //      S3 storage.

  const multipartInitiateSchema = z.object({
    fileName: z.string().trim().min(1).max(180),
    contentType: z.string().trim().min(3).max(120),
    sizeBytes: z.number().int().positive().max(500 * 1024 * 1024),
    partSize: z.number().int().positive().min(5 * 1024 * 1024).max(50 * 1024 * 1024).default(8 * 1024 * 1024),
    folder: z
      .enum([
        'uploads',
        'listings',
        'avatars',
        'covers',
        'posters',
        'looks',
        'evidence',
        'review',
        'smoke',
        'voice',
      ])
      .default('uploads'),
  });

  const multipartCompleteSchema = z.object({
    parts: z.array(
      z.object({
        partNumber: z.number().int().min(1).max(10000),
        etag: z.string().min(1).max(256),
      }),
    ).min(1).max(10000),
  });

  const partNumbersSchema = z.object({
    partNumbers: z.array(z.number().int().min(1).max(10000)).min(1).max(10000),
  });

  // POST /uploads/multipart/initiate
  app.post('/uploads/multipart/initiate', {
    config: {
      rateLimit: {
        max: 20,
        timeWindow: '1 minute',
      },
    },
  }, async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const payload = multipartInitiateSchema.parse(request.body);

    if (payload.folder === 'smoke' && config.nodeEnv === 'production') {
      throw createApiError('UPLOAD_INVALID', 'The smoke upload namespace is unavailable in production');
    }

    try {
      assertUploadPolicy(payload.contentType, payload.sizeBytes);
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      if (reason === 'UPLOAD_CONTENT_TYPE_NOT_ALLOWED') {
        throw createApiError('UPLOAD_INVALID', 'This media type is not allowed');
      }
      if (reason === 'UPLOAD_SIZE_NOT_ALLOWED') {
        throw createApiError('UPLOAD_INVALID', 'This file exceeds the upload limit for its media type');
      }
      throw error;
    }

    const safeName = payload.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = `${payload.folder}/${actorUserId}/${crypto.randomUUID()}_${safeName}`;
    const partCount = Math.ceil(payload.sizeBytes / payload.partSize);

    const { uploadId, bucket } = await createMultipartUpload(key, payload.contentType, {
      sizeBytes: payload.sizeBytes,
    });

    const sessionId = `ump_${crypto.randomUUID()}`;
    const expiresAt = new Date(Date.now() + MULTIPART_SESSION_TTL_MS).toISOString();

    // Persist the session so it can be resumed after an app restart.
    await db.query(
      `INSERT INTO upload_multipart_sessions
         (id, upload_id, object_key, bucket, owner_id, folder, content_type,
          size_bytes, part_count, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active', $10)
       ON CONFLICT (bucket, object_key, owner_id) DO UPDATE
       SET upload_id = EXCLUDED.upload_id,
           status = 'active',
           expires_at = EXCLUDED.expires_at,
           initiated_at = NOW()`,
      [
        sessionId,
        uploadId,
        key,
        bucket,
        actorUserId,
        payload.folder,
        payload.contentType,
        payload.sizeBytes,
        partCount,
        expiresAt,
      ],
    );

    // Presign the first batch of part URLs (up to 100) so the client can
    // start uploading immediately without a second round-trip.
    const firstBatchSize = Math.min(partCount, 100);
    const presignedParts: Array<{ url: string; partNumber: number; expiresInSeconds: number }> = [];
    for (let i = 1; i <= firstBatchSize; i++) {
      const part = await presignPartUpload(key, uploadId, i);
      presignedParts.push(part);
    }

    return {
      ok: true,
      sessionId,
      uploadId,
      objectKey: key,
      bucket,
      publicUrl: `${config.s3CdnBaseUrl.replace(/\/$/, '')}/${bucket}/${key}`,
      partSize: payload.partSize,
      partCount,
      presignedParts,
      expiresAt,
    };
  });

  // POST /uploads/multipart/:id/parts — request presigned URLs for
  // additional parts (resumable uploads).
  app.post('/uploads/multipart/:id/parts', {
    config: {
      rateLimit: {
        max: 60,
        timeWindow: '1 minute',
      },
    },
  }, async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { id } = z.object({ id: z.string().min(2).max(120) }).parse(request.params);
    const { partNumbers } = partNumbersSchema.parse(request.body);

    const sessionResult = await db.query<{
      upload_id: string;
      object_key: string;
      bucket: string;
      owner_id: string;
      status: string;
      part_count: number;
      initiated_at: Date | string;
      expires_at: Date | string;
    }>(
      `SELECT upload_id, object_key, bucket, owner_id, status, part_count, initiated_at, expires_at
       FROM upload_multipart_sessions
       WHERE id = $1 LIMIT 1`,
      [id],
    );

    if (!sessionResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Multipart session not found' };
    }
    const session = sessionResult.rows[0];
    if (session.owner_id !== actorUserId) {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }
    if (session.status !== 'active') {
      reply.code(409);
      return { ok: false, error: `Session is ${session.status}, not active` };
    }
    const expiresAt = multipartSessionExpiry(session);
    if (expiresAt <= Date.now()) {
      reply.code(410);
      return { ok: false, error: 'Session has expired' };
    }
    if (partNumbers.some((partNumber) => partNumber > session.part_count)) {
      reply.code(400);
      return { ok: false, error: 'Part number exceeds the declared upload' };
    }

    const presignedParts: Array<{ url: string; partNumber: number; expiresInSeconds: number }> = [];
    for (const partNumber of partNumbers) {
      const part = await presignPartUpload(session.object_key, session.upload_id, partNumber);
      presignedParts.push(part);
    }

    return { ok: true, presignedParts, expiresAt: new Date(expiresAt).toISOString() };
  });

  // POST /uploads/multipart/:id/complete — assemble the final object and
  // create an upload finalization record.
  app.post('/uploads/multipart/:id/complete', {
    config: {
      rateLimit: {
        max: 20,
        timeWindow: '1 minute',
      },
    },
  }, async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { id } = z.object({ id: z.string().min(2).max(120) }).parse(request.params);
    const { parts } = multipartCompleteSchema.parse(request.body);

    const sessionResult = await db.query<{
      upload_id: string;
      object_key: string;
      bucket: string;
      owner_id: string;
      folder: string;
      content_type: string;
      size_bytes: string;
      part_count: number;
      status: string;
      initiated_at: Date | string;
      expires_at: Date | string;
    }>(
      `SELECT upload_id, object_key, bucket, owner_id, folder, content_type,
              size_bytes::text, part_count, status, initiated_at, expires_at
       FROM upload_multipart_sessions
       WHERE id = $1 LIMIT 1`,
      [id],
    );

    if (!sessionResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Multipart session not found' };
    }
    const session = sessionResult.rows[0];
    if (session.owner_id !== actorUserId) {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }
    if (session.status === 'completed') {
      // Idempotent — return the existing finalization if one exists.
      const existingFinalization = await db.query<{
        id: string;
        object_key: string;
        public_url: string;
        content_type: string;
        size_bytes: string;
        media_asset_id: string;
        asset_status: string;
        media_kind: 'image' | 'video' | 'audio' | 'document';
        canonical_url: string | null;
        scan_status: string;
        moderation_status: string;
        processing_status: string;
      }>(
        `SELECT f.id, f.object_key, f.public_url, f.content_type, f.size_bytes::text,
                a.id AS media_asset_id, a.status AS asset_status,
                a.media_kind::text, a.canonical_url, a.scan_status, a.moderation_status, a.processing_status
         FROM upload_finalizations f
         JOIN media_assets a ON a.upload_finalization_id = f.id AND a.owner_id = f.owner_id
         WHERE f.object_key = $1 AND f.owner_id = $2 AND f.bucket = $3 AND f.status = 'finalized'
         LIMIT 1`,
        [session.object_key, actorUserId, session.bucket],
      );
      if (existingFinalization.rowCount) {
        const existing = existingFinalization.rows[0];
        return {
          ok: true,
          finalizationId: existing.id,
          duplicate: true,
          objectKey: existing.object_key,
          publicUrl: existing.public_url,
          sizeBytes: Number(existing.size_bytes),
          contentType: existing.content_type,
          mediaAsset: {
            id: existing.media_asset_id,
            status: existing.asset_status,
            mediaKind: existing.media_kind,
            ...mediaAssetDelivery({ status: existing.asset_status, canonicalUrl: existing.canonical_url,
              scanStatus: existing.scan_status, moderationStatus: existing.moderation_status,
              processingStatus: existing.processing_status }),
            processingRequired: ['integrity_verified', 'processing', 'moderation_pending', 'processing_failed'].includes(existing.asset_status),
          },
        };
      }
    }
    if (session.status !== 'active' && session.status !== 'completed') {
      reply.code(409);
      return { ok: false, error: `Session is ${session.status}` };
    }
    if (session.status === 'active' && multipartSessionExpiry(session) <= Date.now()) {
      reply.code(410);
      return { ok: false, error: 'Session has expired' };
    }

    // Complete the S3 multipart upload.
    const sortedParts = [...parts].sort((a, b) => a.partNumber - b.partNumber);
    if (sortedParts.length !== session.part_count
      || sortedParts.some((part, index) => part.partNumber !== index + 1)) {
      reply.code(400);
      return { ok: false, error: 'A complete, unique part manifest is required' };
    }
    let location = `${config.s3CdnBaseUrl.replace(/\/$/, '')}/${session.bucket}/${session.object_key}`;
    if (session.status === 'active') {
      try {
        const completed = await completeMultipartUpload(
          session.object_key,
          session.upload_id,
          sortedParts,
        );
        location = completed.location;
      } catch (error) {
        const errorName = error instanceof Error ? error.name : '';
        if (errorName === 'NoSuchUpload') {
          // A prior complete may have succeeded while its response was lost;
          // fall through to object verification to recover the receipt.
        } else if (S3_MANIFEST_ERRORS.has(errorName)) {
          // Deterministic manifest rejection — retrying is futile.
          reply.code(400);
          return { ok: false, error: 'S3 rejected the part manifest' };
        } else {
          throw error;
        }
      }
    }

    // Verify the assembled object exists in S3 and matches the declared size.
    const sizeBytes = Number(session.size_bytes);
    try {
      await assertObjectMatchesUploadPolicy(session.object_key, session.content_type, sizeBytes);
    } catch (verifyError) {
      request.log.error(
        { err: verifyError, objectKey: session.object_key },
        'Multipart upload verification failed',
      );
      // Policy mismatches are permanent; transient HEAD failures rethrow so
      // the request stays retryable and the session remains active.
      if (!(verifyError instanceof UploadedObjectPolicyError)) throw verifyError;
      reply.code(422);
      return { ok: false, error: 'Assembled object verification failed' };
    }

    // Mark the session as completed — guarded on 'active' so a concurrent
    // abort cannot be overwritten back to completed. A repair pass on an
    // already-completed session skips this write.
    if (session.status === 'active') {
      const completedResult = await db.query(
        `UPDATE upload_multipart_sessions
         SET status = 'completed', completed_at = NOW()
         WHERE id = $1 AND status = 'active'`,
        [id],
      );
      if (!completedResult.rowCount) {
        reply.code(409);
        return { ok: false, error: 'Multipart session was concurrently aborted' };
      }
    }

    // Create the finalization record — same table as single-PUT uploads so
    // downstream consumers (listing publication, media assets) work
    // identically regardless of transport. Then create the media_asset +
    // media_processing_job rows and enqueue the ingest job, mirroring the
    // single-PUT finalize path so multipart uploads flow through the same
    // moderation/derivative pipeline.
    const finalizationId = `fin_${crypto.randomUUID()}`;
    const safeName = session.object_key.split('/').pop() ?? 'multipart_upload';
    // Multipart sessions use a constrained folder rather than a caller
    // supplied finalize scope. Preserve creator/listing intent in the same
    // finalization contract as presign → PUT → finalize.
    const multipartScope = session.folder === 'looks' ? 'look'
      : session.folder === 'posters' ? 'poster'
        : session.folder === 'listings' ? 'listing_media'
          : session.folder === 'avatars' ? 'avatar'
            : session.folder === 'covers' ? 'cover'
              : session.folder === 'evidence' ? 'evidence'
                : session.folder === 'review' ? 'review'
                  : session.folder === 'voice' ? 'voice'
                    : 'general';
    const client = await db.connect();
    let mediaAsset: {
      id: string;
      status: string;
      mediaKind: 'image' | 'video' | 'audio' | 'document';
      canonicalUrl: string | null;
      publishable: boolean;
    } | null = null;
    let finalizedRowId = finalizationId;
    try {
      await client.query('BEGIN');
      const finalizationResult = await client.query<{
        id: string;
        object_key: string;
        bucket: string;
        folder: string;
        file_name: string;
        content_type: string;
        size_bytes: string;
        public_url: string;
        scope: string;
        metadata: unknown;
      }>(
        `INSERT INTO upload_finalizations
           (id, object_key, bucket, owner_id, folder, file_name,
            content_type, size_bytes, public_url, status, scope,
            head_checked_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'finalized',
                 $10, NOW())
         ON CONFLICT (object_key, bucket) DO UPDATE
         SET status = 'finalized', head_checked_at = NOW(),
             updated_at = NOW()
         RETURNING id, object_key, bucket, folder, file_name, content_type,
                   size_bytes::text, public_url, scope, metadata`,
        [
          finalizationId,
          session.object_key,
          session.bucket,
          actorUserId,
          session.folder,
          safeName,
          session.content_type,
          sizeBytes,
          location,
          multipartScope,
        ],
      );
      const finRow = finalizationResult.rows[0];
      finalizedRowId = finRow.id;

      // Create the media_asset row — same INSERT pattern as the single-PUT
      // finalize path so downstream moderation/derivatives run identically.
      const mediaAssetId = `masset_${crypto.randomUUID()}`;
      const mediaKind = mediaKindForContentType(finRow.content_type);
      const assetResult = await client.query<UploadMediaAssetRow>(
        `INSERT INTO media_assets (
           id, upload_finalization_id, owner_id, bucket, object_key,
           file_name, intended_purpose, media_kind,
           declared_content_type, declared_size_bytes,
           original_object_url, status, scan_status,
           moderation_status, processing_status, metadata
         )
         VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8,
           $9, $10, $11, 'integrity_verified', 'pending',
           'pending', 'pending', $12::jsonb
         )
         ON CONFLICT (upload_finalization_id)
         DO UPDATE SET
           intended_purpose = EXCLUDED.intended_purpose,
           metadata = media_assets.metadata || EXCLUDED.metadata
         RETURNING id, status, media_kind::text, canonical_url,
                   scan_status, moderation_status, processing_status`,
        [
          mediaAssetId,
          finRow.id,
          actorUserId,
          finRow.bucket,
          finRow.object_key,
          finRow.file_name,
          finRow.scope,
          mediaKind,
          finRow.content_type,
          Number(finRow.size_bytes),
          finRow.public_url,
          JSON.stringify(finRow.metadata ?? {}),
        ],
      );
      const asset = assetResult.rows[0];
      await client.query(
        `UPDATE upload_finalizations
         SET media_asset_id = $2
         WHERE id = $1 AND media_asset_id IS DISTINCT FROM $2`,
        [finRow.id, asset.id],
      );

      await client.query(
        `INSERT INTO media_processing_jobs (
           id, media_asset_id, job_type, status
         )
         VALUES ($1, $2, 'inspect_scan_process_moderate', 'pending')
         ON CONFLICT DO NOTHING`,
        [`mjob_${crypto.randomUUID()}`, asset.id],
      );

      mediaAsset = uploadMediaAssetReceipt(asset);

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      request.log.error({ err: error }, 'Failed to create multipart finalization');
      reply.code(500);
      return { ok: false, error: 'Failed to finalize multipart upload' };
    } finally {
      client.release();
    }

    // Dispatch media ingest to the durable queue — same fallback-to-inline
    // moderation behaviour as the single-PUT finalize path.
    if (mediaAsset) {
      try {
        await enqueueMediaIngest({
          assetId: mediaAsset.id,
          reason: 'multipart_complete',
        });
      } catch (queueError) {
        app.log.error(
          { err: queueError, assetId: mediaAsset.id },
          'Failed to enqueue media ingest job — falling back to inline moderation',
        );
        // The committed media_processing_jobs row remains the durable
        // record — the media_ingest_reconcile sweep re-drives it within
        // ~2 minutes, so non-image kinds recover without the inline path.
        if (mediaAsset.mediaKind === 'image' && createModerationProvider().name !== 'mock') {
          void moderateImageAsset(mediaAsset.id, location)
            .then((outcome) => {
              if (outcome.status === 'integrity_verified' || outcome.status === 'processing') {
                return;
              }
              db.query(
                `UPDATE media_assets
                 SET moderation_status = $2,
                     status = CASE WHEN $3 IN ('publishable', 'quarantined', 'processing_failed') THEN $3 ELSE status END
                 WHERE id = $1
                   AND status IN ('integrity_verified', 'processing', 'moderation_pending')`,
                [mediaAsset.id, outcome.moderationStatus, outcome.status],
              ).catch((dbError) => {
                app.log.error(
                  { err: dbError, assetId: mediaAsset.id },
                  'Failed to persist background moderation outcome',
                );
              });
            })
            .catch((moderationError) => {
              app.log.error(
                { err: moderationError, assetId: mediaAsset.id },
                'Background image moderation failed',
              );
            });
        }
      }
    }

    return {
      ok: true,
      finalizationId: finalizedRowId,
      objectKey: session.object_key,
      publicUrl: location,
      sizeBytes,
      contentType: session.content_type,
      // Same gate flag the single-PUT finalize returns — a completed
      // multipart upload is not deliverable until the pipeline publishes
      // the asset when the gate is on. The client polls the media-asset
      // status endpoint instead of treating the 200 as success.
      publicationGateRequired: config.mediaPublicationGateEnabled,
      mediaAsset: mediaAsset
        ? {
          ...mediaAsset,
          processingRequired: mediaAsset.status === 'integrity_verified'
            || mediaAsset.status === 'processing'
            || mediaAsset.status === 'moderation_pending'
            || mediaAsset.status === 'processing_failed',
        }
        : null,
    };
  });

  // POST /uploads/multipart/:id/abort — cancel the session and free S3
  // storage consumed by uploaded parts.
  app.post('/uploads/multipart/:id/abort', {
    config: {
      rateLimit: {
        max: 20,
        timeWindow: '1 minute',
      },
    },
  }, async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { id } = z.object({ id: z.string().min(2).max(120) }).parse(request.params);

    const sessionResult = await db.query<{
      upload_id: string;
      object_key: string;
      owner_id: string;
      status: string;
      bucket: string;
    }>(
      `SELECT upload_id, object_key, owner_id, status, bucket
       FROM upload_multipart_sessions
       WHERE id = $1 LIMIT 1`,
      [id],
    );

    if (!sessionResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Multipart session not found' };
    }
    const session = sessionResult.rows[0];
    if (session.owner_id !== actorUserId) {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }
    if (session.status === 'completed' || session.status === 'aborted') {
      return { ok: true, duplicate: true, status: session.status };
    }

    try {
      await abortMultipartUpload(session.object_key, session.upload_id, session.bucket);
    } catch (error) {
      // NoSuchUpload means S3 already terminated the session — completed or
      // previously aborted. The caller asked to cancel; record the terminal
      // state and report success rather than a transient 500.
      if (!(error instanceof Error) || error.name !== 'NoSuchUpload') throw error;
    }
    // Guard on 'active' so a concurrent complete cannot be overwritten back
    // to aborted after winning the S3 race.
    const aborted = await db.query(
      `UPDATE upload_multipart_sessions
       SET status = 'aborted'
       WHERE id = $1 AND status = 'active'`,
      [id],
    );
    if (!aborted.rowCount) {
      reply.code(409);
      return { ok: false, error: 'Multipart session was concurrently completed' };
    }

    return { ok: true };
  });
};
