/**
 * Media Embedding Worker Handler
 *
 * Offline, versioned embedding generation for approved media assets.
 *
 * Pipeline:
 *   1. Receive a job with (media_asset_id, image_url, model_id,
 *      model_version, preprocessing_version).
 *   2. Download the image with a bounded timeout.
 *   3. Compute the SHA-256 checksum of the downloaded bytes.
 *   4. Check if an embedding already exists for this
 *      (media_asset_id, model_id, model_version, preprocessing_version,
 *      checksum) — skip if so (idempotency).
 *   5. Call the registered image encoder (W28-E: resolveImageEncoder from
 *      lib/mediaEmbeddings.ts — an in-process adapter registered via
 *      registerImageEncoder, or the env-configured HTTP service activated
 *      by VISUAL_EMBEDDING_SERVICE_URL + model identity env vars). When no
 *      encoder is registered, the job no-ops with an honest log line — the
 *      previous zero-vector placeholder writer was removed (W28-E): fake
 *      rows obscured the capability gap and polluted the lineage. The
 *      encoder's declared lineage must equal the job's (model_id,
 *      model_version, preprocessing_version) tuple — a mismatch means the
 *      job was queued for a model the active encoder cannot produce, so it
 *      is skipped rather than written under a false identity.
 *   6. Store the embedding in media_embeddings.
 *   7. Log the result.
 *
 * Idempotency:
 * - The primary key is (media_asset_id, model_id, model_version,
 *   preprocessing_version). A replayed job with the same key and checksum
 *   is a no-op. If the checksum differs (asset was re-encoded), the old
 *   row is preserved and a new one is not written — the job logs a
 *   checksum_mismatch and returns, because the image_url may have changed
 *   out from under us. A future migration may add checksum to the PK if
 *   multi-checksum lineage is needed.
 *
 * Anti-AI policy:
 * - This is infrastructure, not a user-facing surface. No "AI-powered
 *   visual search" claims are made. The existing colour-histogram
 *   heuristic (visualSimilarity.ts) remains the user-facing visual search
 *   method until a real model is benchmarked and promoted via the model
 *   artifact registry. A misbehaving encoder still cannot leak a bad
 *   vector into serving: embeddingServingStatus forces any
 *   placeholder-flagged or zero-norm output to status='placeholder', and
 *   every serving query filters status='ready' AND norm>0.
 *
 * @packageDocumentation
 */

import crypto from 'node:crypto';
import sharp from 'sharp';

import { db } from '../../db/pool.js';
import { logger } from '../../lib/logger.js';
import type { MediaEmbeddingJobData } from '../../lib/queues.js';
import { safeFetchMediaBuffer } from '../../lib/safeRemoteMediaFetch.js';
import {
  EMBEDDING_VECTOR_DIMENSIONS,
  hasMediaEmbeddingVectorColumn,
  resolveImageEncoder,
  validateEncoderEmbedding,
  type ImageEncoderLineage,
} from '../../lib/mediaEmbeddings.js';
import {
  computeL2Norm,
  embeddingServingStatus,
  embeddingToVectorLiteral,
  serialiseEmbedding,
} from './mediaEmbeddingUtils.js';

// Re-exported for callers / tests. The pure helpers live in
// mediaEmbeddingUtils.ts so they can be unit-tested without importing
// this handler (which pulls in `sharp` and the DB pool).
export { computeL2Norm, embeddingServingStatus, serialiseEmbedding } from './mediaEmbeddingUtils.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Per-image download timeout (ms). */
const DOWNLOAD_TIMEOUT_MS = 15_000;
/** Maximum image size we will download (50 MB). */
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Result from the embedding service. */
interface EmbeddingResult {
  /** The embedding vector (float32 values). */
  vector: number[];
  /** Dimensionality of the vector. */
  dimensions: number;
  /** Quality flags from preprocessing + inference. */
  qualityFlags: Record<string, unknown>;
  /**
   * True only if the producing path cannot vouch for a real vector (e.g. a
   * degenerate/mocked encoder output). The write-side guard
   * `embeddingServingStatus` re-derives this anyway — a zero-norm or
   * placeholder-flagged result never reaches status='ready'.
   */
  placeholder: boolean;
}

// ---------------------------------------------------------------------------
// Image download
// ---------------------------------------------------------------------------

/**
 * Download an image from a URL using the SSRF-safe fetcher.
 * Returns the raw buffer or null on any failure.
 *
 * Security: delegates to `safeFetchMediaBuffer` for HTTPS enforcement,
 * DNS/IP validation (SSRF prevention), redirect controls, byte caps, and
 * content-type/magic-bytes validation. The previous implementation called
 * `fetch(url, { redirect: 'follow' })` directly — a textbook SSRF vector.
 */
async function downloadImage(url: string): Promise<Buffer | null> {
  const result = await safeFetchMediaBuffer(url, {
    maxBytes: MAX_IMAGE_BYTES,
  });
  return result?.buffer ?? null;
}

// ---------------------------------------------------------------------------
// Quality assessment
// ---------------------------------------------------------------------------

/**
 * Lightweight quality assessment of the downloaded image using sharp.
 * Returns flags that are stored alongside the embedding for filtering.
 */
async function assessImageQuality(
  buffer: Buffer,
): Promise<Record<string, unknown>> {
  try {
    const metadata = await sharp(buffer, { failOn: 'none' }).metadata();
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;

    return {
      width,
      height,
      format: metadata.format ?? null,
      // Minimum resolution for a usable embedding (256px on the short side).
      min_resolution_met: Math.min(width, height) >= 256,
      // Space for future quality checks: blur, exposure, occlusion.
      // These require a dedicated model or heuristic and are not yet
      // implemented — the flags are present so the schema is ready.
      blur_score: null,
      exposure: null,
      occlusion_detected: null,
    };
  } catch {
    return {
      width: 0,
      height: 0,
      format: null,
      min_resolution_met: false,
      blur_score: null,
      exposure: null,
      occlusion_detected: null,
      decode_failed: true,
    };
  }
}

// ---------------------------------------------------------------------------
// Encoder dispatch
// ---------------------------------------------------------------------------

function lineageMatchesJob(
  lineage: ImageEncoderLineage,
  job: { modelId: string; modelVersion: string; preprocessingVersion: string },
): boolean {
  return (
    lineage.modelId === job.modelId &&
    lineage.modelVersion === job.modelVersion &&
    lineage.preprocessingVersion === job.preprocessingVersion
  );
}

// ---------------------------------------------------------------------------
// Serialisation & vector maths live in mediaEmbeddingUtils.ts and are
// re-exported above. See migration 181 for why the L2 norm is stored.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Idempotency check
// ---------------------------------------------------------------------------

interface ExistingEmbeddingRow {
  checksum_sha256: string;
}

/**
 * Check whether an embedding already exists for this
 * (media_asset_id, model_id, model_version, preprocessing_version).
 * Returns the existing checksum if found, null otherwise.
 */
async function findExistingEmbedding(
  mediaAssetId: string,
  modelId: string,
  modelVersion: string,
  preprocessingVersion: string,
): Promise<string | null> {
  const result = await db.query<ExistingEmbeddingRow>(
    `SELECT checksum_sha256
     FROM media_embeddings
     WHERE media_asset_id = $1
       AND model_id = $2
       AND model_version = $3
       AND preprocessing_version = $4
     LIMIT 1`,
    [mediaAssetId, modelId, modelVersion, preprocessingVersion],
  );
  return result.rows[0]?.checksum_sha256 ?? null;
}

// ---------------------------------------------------------------------------
// Main handler
// ---------------------------------------------------------------------------

/**
 * Processes a media embedding BullMQ job.
 *
 * Downloads the image, computes a checksum, checks for an existing
 * embedding, calls the (placeholder) embedding service, and stores the
 * result. The handler is idempotent: re-running with the same input
 * produces the same result without duplicating rows.
 */
export async function processMediaEmbeddingJob(
  data: MediaEmbeddingJobData,
): Promise<void> {
  const { mediaAssetId, imageUrl, modelId, modelVersion, preprocessingVersion } =
    data;

  logger.info(
    { mediaAssetId, modelId, modelVersion, preprocessingVersion },
    'mediaEmbedding.job_started',
  );

  // ── 1. Download the image ────────────────────────────────────────────
  const imageBuffer = await downloadImage(imageUrl);
  if (!imageBuffer) {
    logger.warn(
      { mediaAssetId, modelId, modelVersion },
      'mediaEmbedding.download_failed',
    );
    return;
  }

  // ── 2. Compute SHA-256 checksum ──────────────────────────────────────
  const checksum = crypto.createHash('sha256').update(imageBuffer).digest('hex');

  // ── 3. Idempotency check ─────────────────────────────────────────────
  const existingChecksum = await findExistingEmbedding(
    mediaAssetId,
    modelId,
    modelVersion,
    preprocessingVersion,
  );

  if (existingChecksum !== null) {
    if (existingChecksum === checksum) {
      logger.info(
        { mediaAssetId, modelId, modelVersion, checksumPrefix: checksum.slice(0, 12) },
        'mediaEmbedding.skipped_already_exists',
      );
      return;
    }
    // The asset bytes changed since the last embedding was stored. The old
    // row is preserved (lineage). We do not overwrite — a new model version
    // or explicit re-queue with a different key is required to produce a
    // new row. This prevents silent drift.
    logger.warn(
      {
        mediaAssetId,
        modelId,
        modelVersion,
        existingChecksumPrefix: existingChecksum.slice(0, 12),
        newChecksumPrefix: checksum.slice(0, 12),
      },
      'mediaEmbedding.checksum_mismatch_skipped',
    );
    return;
  }

  // ── 4. Assess image quality ──────────────────────────────────────────
  const qualityFlags = await assessImageQuality(imageBuffer);

  // ── 5. Generate embedding via the registered encoder (W28-E) ─────────
  // No encoder registered → honest no-op. The previous placeholder writer
  // emitted zero vectors parked at status='placeholder' — rows that could
  // never serve but padded the corpus counts. Coverage telemetry
  // (mediaEmbeddingCoverageReport) now reports the gap truthfully instead.
  const encoder = resolveImageEncoder();
  if (!encoder) {
    logger.warn(
      { mediaAssetId, modelId, modelVersion, preprocessingVersion },
      'mediaEmbedding.no_encoder_registered',
    );
    return;
  }
  if (
    !lineageMatchesJob(encoder.lineage, {
      modelId,
      modelVersion,
      preprocessingVersion,
    })
  ) {
    // The job names a model the active encoder cannot produce. Writing the
    // encoder's output under the job's tuple would store a vector under a
    // false lineage — skip honestly instead.
    logger.warn(
      {
        mediaAssetId,
        modelId,
        modelVersion,
        preprocessingVersion,
        encoder: encoder.name,
        encoderLineage: encoder.lineage,
      },
      'mediaEmbedding.encoder_lineage_mismatch',
    );
    return;
  }

  // Encoder failures propagate → BullMQ retries → DLQ. A malformed vector
  // (wrong dims / non-finite) is a provider malfunction and throws via
  // validateEncoderEmbedding before anything is written.
  const vector = await encoder.embedImage(imageBuffer);
  validateEncoderEmbedding(vector, encoder.lineage);

  const embeddingResult: EmbeddingResult = {
    vector,
    dimensions: encoder.lineage.dimensions,
    qualityFlags: {
      ...qualityFlags,
      placeholder: false,
      model_loaded: true,
      encoder: encoder.name,
    },
    placeholder: false,
  };

  // ── 6. Serialise and store ───────────────────────────────────────────
  const embeddingBytes = serialiseEmbedding(embeddingResult.vector);
  const norm = computeL2Norm(embeddingResult.vector);
  // Serving-view guard: the view and every serving query filter on
  // status='ready' AND norm>0. A placeholder or zero-norm vector must
  // never be 'ready' — it is an unrankable point at the origin of the
  // embedding space. embeddingServingStatus enforces both conditions so a
  // future real encoder that forgets the placeholder flag still cannot
  // leak a zero vector into serving.
  const embeddingStatus = embeddingServingStatus(embeddingResult.placeholder, norm);
  if (!embeddingResult.placeholder && embeddingStatus === 'placeholder') {
    logger.warn(
      { mediaAssetId, modelId, modelVersion, norm },
      'mediaEmbedding.zero_norm_forced_placeholder',
    );
  }
  if (embeddingStatus === 'placeholder') {
    embeddingResult.qualityFlags = {
      ...embeddingResult.qualityFlags,
      placeholder: true,
      zero_norm: norm <= 0,
    };
  }

  // Dual-write: when migration 326 has provisioned the pgvector column AND
  // this vector fits vector(512), populate embedding_vec alongside the BYTEA
  // payload. BYTEA remains the canonical write target so every existing
  // reader keeps working; non-512-dimensional vectors stay BYTEA-only
  // (embedding_vec NULL) rather than being truncated to fit the column.
  const vectorLiteral =
    embeddingResult.dimensions === EMBEDDING_VECTOR_DIMENSIONS
      ? embeddingToVectorLiteral(embeddingResult.vector)
      : null;
  const writeVectorColumn =
    vectorLiteral !== null && (await hasMediaEmbeddingVectorColumn(db));

  try {
    if (writeVectorColumn && vectorLiteral) {
      await db.query(
        `INSERT INTO media_embeddings (
           media_asset_id, model_id, model_version, preprocessing_version,
           checksum_sha256, dimensions, embedding, generated_at, quality_flags, status, norm,
           embedding_vec
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8::jsonb, $9, $10, $11::vector)
         ON CONFLICT (media_asset_id, model_id, model_version, preprocessing_version)
         DO NOTHING`,
        [
          mediaAssetId,
          modelId,
          modelVersion,
          preprocessingVersion,
          checksum,
          embeddingResult.dimensions,
          embeddingBytes,
          JSON.stringify(embeddingResult.qualityFlags),
          embeddingStatus,
          norm,
          vectorLiteral,
        ],
      );
    } else {
      await db.query(
        `INSERT INTO media_embeddings (
           media_asset_id, model_id, model_version, preprocessing_version,
           checksum_sha256, dimensions, embedding, generated_at, quality_flags, status, norm
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8::jsonb, $9, $10)
         ON CONFLICT (media_asset_id, model_id, model_version, preprocessing_version)
         DO NOTHING`,
        [
          mediaAssetId,
          modelId,
          modelVersion,
          preprocessingVersion,
          checksum,
          embeddingResult.dimensions,
          embeddingBytes,
          JSON.stringify(embeddingResult.qualityFlags),
          embeddingStatus,
          norm,
        ],
      );
    }

    logger.info(
      {
        mediaAssetId,
        modelId,
        modelVersion,
        preprocessingVersion,
        dimensions: embeddingResult.dimensions,
        checksumPrefix: checksum.slice(0, 12),
        placeholder: embeddingResult.placeholder,
        status: embeddingStatus,
        norm,
        vectorColumnWritten: writeVectorColumn,
        byteSize: imageBuffer.length,
      },
      'mediaEmbedding.stored',
    );
  } catch (err) {
    logger.error(
      {
        mediaAssetId,
        modelId,
        modelVersion,
        err: err instanceof Error ? err.message : String(err),
      },
      'mediaEmbedding.storage_failed',
    );
    throw err;
  }
}
