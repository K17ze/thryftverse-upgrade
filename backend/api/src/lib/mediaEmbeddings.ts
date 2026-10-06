/**
 * Media embedding serving — feature-detected pgvector path (audit R20).
 *
 * `media_embeddings.embedding` is stored as BYTEA (little-endian float32)
 * because pgvector is not guaranteed to be installed (migration 145). When
 * migration 326 detects the `vector` extension it provisions
 * `media_embeddings.embedding_vec vector(512)`, backfills it from BYTEA, and
 * builds an ANN index — this module then serves nearest-neighbour queries
 * through `ORDER BY embedding_vec <=> $1::vector`.
 *
 * Honesty contract (same rule as lib/retrievalMeta.ts — never claim a method
 * that was not used):
 *   - When `embedding_vec` exists, `method: 'pgvector_ann'` and Postgres
 *     performs the cosine-distance ordering.
 *   - When it does not, the result reports `degraded: true` +
 *     `degradedReason: 'pgvector_not_installed'` and falls back to the
 *     current documented path (migration 145 header): fetch bounded serving
 *     rows, decode BYTEA in application code, and compute exact cosine
 *     similarity. It never fabricates ANN results.
 *
 * Consumers (W26-G/W28-E): routes/visualSearch.ts ranks candidates through
 * `nearestMediaEmbeddings` + `resolveServingEmbeddingLineage` via the
 * query leg in lib/visualQueryEmbeddings.ts, routes/mediaEmbeddings.ts
 * serves `mediaEmbeddingCoverageReport` for admin/ops, and the
 * media_embedding worker resolves its encoder through this module. The
 * final section holds the W28-E registered-encoder seam — the single
 * place a real image→vector model plugs in (in-process registration or an
 * env-configured HTTP service) without touching the ranking pipeline.
 */

import {
  computeL2Norm,
  deserialiseEmbedding,
  dotProduct,
  embeddingToVectorLiteral,
} from '../workers/handlers/mediaEmbeddingUtils.js';
import type { Queryable } from './autoFeedback.js';

/**
 * The pgvector column provisioned by migration 326 is `vector(512)` — the
 * declared output size of the embedding pipeline (PLACEHOLDER_DIMENSIONS in
 * mediaEmbeddingHandler.ts). Embeddings with a different dimensionality
 * stay BYTEA-only; `embedding_vec` remains NULL for them rather than
 * silently truncating into a wrong-dimension vector.
 */
export const EMBEDDING_VECTOR_DIMENSIONS = 512;

/**
 * Upper bound on rows fetched for the degraded in-application scan. The
 * BYTEA path is an exact scan over a bounded candidate set — acceptable for
 * backfill evaluation and small corpora, not a production-scale ANN
 * substitute (migration 145 header).
 */
const BYTEA_SCAN_CAP = 5000;

const MIN_LIMIT = 1;
const MAX_LIMIT = 500;
const DEFAULT_LIMIT = 20;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface NearestMediaEmbeddingsFilter {
  /** Restrict to a single model lineage tuple. */
  modelId?: string;
  modelVersion?: string;
  preprocessingVersion?: string;
  /**
   * Restrict to a declared dimensionality. Always constrain this to the
   * query vector's length — embeddings from different dimensionalities are
   * incomparable vector spaces and must never be ranked together.
   */
  dimensions?: number;
  /** Restrict to an explicit candidate set of media assets. */
  mediaAssetIds?: string[];
}

export interface NearestMediaEmbeddingsQuery {
  /** Query vector — raw float32 values, not the BYTEA payload. */
  queryEmbedding: number[];
  /** Maximum hits returned (default 20, hard cap 500). */
  limit?: number;
  filter?: NearestMediaEmbeddingsFilter;
}

export interface NearestMediaEmbeddingHit {
  mediaAssetId: string;
  modelId: string;
  modelVersion: string;
  preprocessingVersion: string;
  checksumSha256: string;
  /** Cosine similarity in [-1, 1]; higher is more similar. */
  similarity: number;
  /** Cosine distance (pgvector `<=>` semantics): 1 - similarity. */
  distance: number;
}

export interface NearestMediaEmbeddingsResult {
  hits: NearestMediaEmbeddingHit[];
  /**
   * The method that actually produced `hits`:
   *   - 'pgvector_ann'      — `embedding_vec <=>` ordering inside Postgres
   *                         backed by an HNSW/IVFFlat index.
   *   - 'pgvector_exact'    — same `embedding_vec <=>` ordering but WITHOUT
   *                         an ANN index (migration 326 treats index
   *                         failure as a notice, so a no-index deployment
   *                         must not claim ANN — the column still answers
   *                         correct exact scans).
   *   - 'bytea_exact_scan'  — in-application cosine scan over decoded BYTEA.
   */
  method: 'pgvector_ann' | 'pgvector_exact' | 'bytea_exact_scan';
  /** true when the pgvector fast path was unavailable and the degraded scan ran. */
  degraded: boolean;
  /**
   * Why the degraded scan ran:
   *   - 'pgvector_not_installed' — no `embedding_vec` column on this deploy.
   *   - 'dimension_mismatch'     — the column exists but is vector(512) and
   *     the query vector is a different length; the BYTEA path's per-row
   *     dimensions check enforces comparability instead of letting Postgres
   *     raise a vector-dimension error.
   */
  degradedReason?: 'pgvector_not_installed' | 'dimension_mismatch';
  /** Rows examined by the degraded scan. */
  scannedRows?: number;
  /** true when BYTEA_SCAN_CAP truncated the degraded scan's candidate set. */
  scanTruncated?: boolean;
  /** Rows skipped because the BYTEA payload length did not match `dimensions`. */
  skippedRows?: number;
}

type VectorExistsRow = {
  exists: boolean;
};

type AnnRow = {
  media_asset_id: string;
  model_id: string;
  model_version: string;
  preprocessing_version: string;
  checksum_sha256: string;
  distance: number | string;
};

type ScanRow = {
  media_asset_id: string;
  model_id: string;
  model_version: string;
  preprocessing_version: string;
  checksum_sha256: string;
  dimensions: number;
  norm: number | string;
  embedding: Buffer | Uint8Array | null;
};

// ---------------------------------------------------------------------------
// Feature detection
// ---------------------------------------------------------------------------

/**
 * Probe whether migration 326 provisioned `media_embeddings.embedding_vec`.
 * Feature-detected (not cached): if pgvector is installed and the migration
 * re-runs, the next call sees the column without a process restart. A failed
 * probe (missing table, permission error) is treated as "column absent" so
 * the degraded path engages rather than throwing.
 */
export async function hasMediaEmbeddingVectorColumn(
  db: Queryable,
): Promise<boolean> {
  try {
    const res = await db.query(
      `SELECT EXISTS (
         SELECT 1
         FROM pg_attribute
         WHERE attrelid = 'public.media_embeddings'::regclass
           AND attname = 'embedding_vec'
           AND NOT attisdropped
       ) AS exists`,
    );
    const row = res.rows[0] as VectorExistsRow | undefined;
    return row?.exists === true;
  } catch {
    return false;
  }
}

/**
 * Probed pgvector capability on this deployment (audit N5). Migration 326
 * treats ANN-index creation failure as a NOTICE — not a hard failure — so
 * `embedding_vec` can exist with no HNSW/IVFFlat index behind it. Reporting
 * 'ann' in that state would be a fabricated capability claim; 'exact' is
 * the honest label for a column that serves correct-but-unindexed scans.
 * Fails closed to 'none' on any probe error.
 */
export type MediaEmbeddingVectorCapability = 'ann' | 'exact' | 'none';

export async function mediaEmbeddingVectorCapability(
  db: Queryable,
): Promise<MediaEmbeddingVectorCapability> {
  try {
    const res = await db.query(
      `SELECT
         EXISTS (
           SELECT 1
           FROM pg_attribute
           WHERE attrelid = 'public.media_embeddings'::regclass
             AND attname = 'embedding_vec'
             AND NOT attisdropped
         ) AS has_column,
         EXISTS (
           SELECT 1
           FROM pg_indexes
           WHERE schemaname = 'public'
             AND tablename = 'media_embeddings'
             AND indexdef ILIKE '%embedding_vec%'
             AND (indexdef ILIKE '%USING hnsw%' OR indexdef ILIKE '%USING ivfflat%')
         ) AS has_ann_index`,
    );
    const row = res.rows[0] as
      | { has_column: boolean; has_ann_index: boolean }
      | undefined;
    if (row?.has_column !== true) {
      return 'none';
    }
    return row.has_ann_index === true ? 'ann' : 'exact';
  } catch {
    return 'none';
  }
}

/**
 * The serving embedding lineage — the (model_id, model_version,
 * preprocessing_version, dimensions) tuple that currently holds the most
 * ready embeddings. Anchors and neighbour queries must agree on ONE lineage:
 * vectors from different model lineages or dimensionalities are points in
 * incomparable spaces, and a cross-space "similarity" is a fabricated rank.
 *
 * Dominant-by-coverage is deliberate: during a model rollover the new
 * lineage is mid-backfill, so ranking on the lineage with the most ready
 * rows keeps serving on the complete corpus until the new model's coverage
 * overtakes it. `latest_at` breaks ties toward the newest lineage.
 *
 * Promotion governance (audit: model_artifacts is the promotion registry —
 * migration 144): coverage alone must never elect the serving lineage.
 *   - A lineage whose registry row is 'blocked' or 'retired' is excluded
 *     outright — its embeddings exist on disk but the model is held or
 *     superseded, so serving it would be an unapproved capability.
 *   - A lineage backed by an 'active' registry row is the promoted
 *     champion and outranks every unapproved lineage regardless of
 *     coverage — a mid-backfill promoted model wins over a larger but
 *     never-approved one.
 *   - 'candidate'/'shadow' artifacts and lineages with no registry row
 *     are ungoverned: eligible, but strictly below a promoted champion.
 * The join includes preprocessing_version so a promotion of one
 * preprocessing pipeline cannot bless embeddings produced by another.
 */
export interface ServingEmbeddingLineage {
  modelId: string;
  modelVersion: string;
  preprocessingVersion: string;
  dimensions: number;
}

export async function resolveServingEmbeddingLineage(
  db: Queryable,
  opts?: { throwOnError?: boolean },
): Promise<ServingEmbeddingLineage | null> {
  try {
    const res = await db.query(
      `SELECT
         me.model_id, me.model_version, me.preprocessing_version, me.dimensions,
         COUNT(*)::int AS ready_rows,
         MAX(me.generated_at) AS latest_at
       FROM media_embeddings me
       LEFT JOIN model_artifacts ma
         ON ma.model_id = me.model_id
        AND ma.model_version = me.model_version
        AND ma.preprocessing_version = me.preprocessing_version
        -- Scope governance to the task these embeddings serve: an
        -- artifact registered for a different task (fraud_scoring etc.)
        -- under a colliding model_id must neither promote nor block a
        -- visual-search lineage.
        AND ma.task = 'visual_search'
       WHERE me.status = 'ready' AND me.norm > 0
         AND (ma.status IS NULL OR ma.status NOT IN ('blocked', 'retired'))
       GROUP BY me.model_id, me.model_version, me.preprocessing_version, me.dimensions, ma.status
       ORDER BY
         CASE WHEN ma.status = 'active' THEN 0 ELSE 1 END,
         ready_rows DESC,
         latest_at DESC
       LIMIT 1`,
    );
    const row = res.rows[0] as
      | {
          model_id: string;
          model_version: string;
          preprocessing_version: string;
          dimensions: number;
        }
      | undefined;
    if (!row) {
      return null;
    }
    return {
      modelId: row.model_id,
      modelVersion: row.model_version,
      preprocessingVersion: row.preprocessing_version,
      dimensions: Number(row.dimensions),
    };
  } catch (err) {
    // The default contract stays null-on-error for callers that only ask
    // "is there a serving lineage". `throwOnError` lets consumers that
    // disclose outcomes (POST /visual-search) distinguish a failed lookup
    // from genuinely empty coverage — a query that threw must not be
    // reported as 'no_serving_lineage'.
    if (opts?.throwOnError) throw err;
    return null;
  }
}

/**
 * Map nearest-neighbour media assets back to their bound listings while
 * preserving ANN rank (audit N4). `assetDistances` carries the
 * (media_asset_id → best cosine distance) pairs produced by
 * `nearestMediaEmbeddings`; the VALUES join keeps each asset's rank and the
 * GROUP BY aggregates a listing bound to several assets down to its best
 * distance. Returns listing ids ordered by ascending best distance — the
 * order the caller must feed to `array_position` for a truthful source_rank.
 */
export async function mapNeighbourAssetsToListings(
  db: Queryable,
  assetDistances: ReadonlyMap<string, number>,
  limit?: number,
): Promise<Array<{ listingId: string; distance: number }>> {
  if (assetDistances.size === 0) {
    return [];
  }
  const assetIds = [...assetDistances.keys()];
  const distances = assetIds.map((id) => assetDistances.get(id)!);
  const cap =
    limit === undefined ? null : Math.max(1, Math.trunc(limit));
  const res = await db.query(
    `SELECT mb.target_ref_id AS listing_id,
            MIN(n.distance) AS best_distance
     FROM media_bindings mb
     JOIN unnest($1::text[], $2::float8[]) WITH ORDINALITY
       AS n(media_asset_id, distance, ann_rank)
       ON n.media_asset_id = mb.media_asset_id
     WHERE mb.target_type = 'listing'
       AND mb.removed_at IS NULL
     GROUP BY mb.target_ref_id
     ORDER BY best_distance ASC, MIN(n.ann_rank) ASC
     ${cap === null ? '' : 'LIMIT $3'}`,
    cap === null ? [assetIds, distances] : [assetIds, distances, cap],
  );
  return (res.rows as Array<{ listing_id: string; best_distance: number | string }>).map(
    (row) => ({
      listingId: row.listing_id,
      distance: Number(row.best_distance),
    }),
  );
}

// ---------------------------------------------------------------------------
// Nearest-neighbour serving
// ---------------------------------------------------------------------------

/**
 * Return the `limit` serving embeddings nearest to `queryEmbedding` by
 * cosine distance, scoped to `status = 'ready' AND norm > 0` (the same
 * predicate as the media_embeddings_serving view) and any `filter`
 * constraints.
 *
 * Uses the pgvector column when present; otherwise degrades honestly to a
 * bounded exact scan over decoded BYTEA rows. See the module header for the
 * honesty contract.
 */
export async function nearestMediaEmbeddings(
  db: Queryable,
  query: NearestMediaEmbeddingsQuery,
): Promise<NearestMediaEmbeddingsResult> {
  const limit = Math.min(
    MAX_LIMIT,
    Math.max(MIN_LIMIT, Math.trunc(query.limit ?? DEFAULT_LIMIT)),
  );
  const filter = query.filter ?? {};

  // A zero, empty, or non-finite query vector has undefined cosine
  // similarity on both paths (pgvector `<=>` returns NaN for zero-norm
  // vectors and rejects NaN/Infinity literals; the BYTEA scan would report
  // all-zero similarity). Return an honest empty result rather than a
  // meaningless ranking — `method`/`degraded` still report which path is
  // provisioned on this environment.
  const queryVectorUsable =
    query.queryEmbedding.length > 0 &&
    query.queryEmbedding.every((value) => Number.isFinite(value)) &&
    computeL2Norm(query.queryEmbedding) > 0;
  if (!queryVectorUsable) {
    const capability = await mediaEmbeddingVectorCapability(db);
    return {
      hits: [],
      method:
        capability === 'ann'
          ? 'pgvector_ann'
          : capability === 'exact'
            ? 'pgvector_exact'
            : 'bytea_exact_scan',
      degraded: capability === 'none',
      degradedReason:
        capability === 'none' ? 'pgvector_not_installed' : undefined,
      scannedRows: 0,
      skippedRows: 0,
    };
  }

  // Filter predicates occupy $1..$k; the vector literal / scan cap and the
  // LIMIT parameter are appended after them.
  const conditions: string[] = [`status = 'ready'`, `norm > 0`];
  const args: unknown[] = [];
  if (filter.modelId) {
    args.push(filter.modelId);
    conditions.push(`model_id = $${args.length}`);
  }
  if (filter.modelVersion) {
    args.push(filter.modelVersion);
    conditions.push(`model_version = $${args.length}`);
  }
  if (filter.preprocessingVersion) {
    args.push(filter.preprocessingVersion);
    conditions.push(`preprocessing_version = $${args.length}`);
  }
  if (filter.dimensions !== undefined) {
    args.push(Math.trunc(filter.dimensions));
    conditions.push(`dimensions = $${args.length}`);
  }
  if (filter.mediaAssetIds && filter.mediaAssetIds.length > 0) {
    args.push(filter.mediaAssetIds);
    conditions.push(`media_asset_id = ANY($${args.length})`);
  }

  // The vector(512) column can only serve a 512-dim query — any other
  // length is a different vector space, so route it to the BYTEA scan where
  // the per-row dimensions check enforces comparability instead of letting
  // Postgres raise a dimension-mismatch error.
  const capability = await mediaEmbeddingVectorCapability(db);
  const vectorPathUsable =
    capability !== 'none' &&
    query.queryEmbedding.length === EMBEDDING_VECTOR_DIMENSIONS;

  if (vectorPathUsable) {
    const vectorParam = args.length + 1;
    const limitParam = args.length + 2;
    const res = await db.query(
      `SELECT
         media_asset_id, model_id, model_version, preprocessing_version,
         checksum_sha256,
         (embedding_vec <=> $${vectorParam}::vector) AS distance
       FROM media_embeddings
       WHERE embedding_vec IS NOT NULL
         AND ${conditions.join(' AND ')}
       ORDER BY embedding_vec <=> $${vectorParam}::vector
       LIMIT $${limitParam}`,
      [...args, embeddingToVectorLiteral(query.queryEmbedding), limit],
    );

    const hits = (res.rows as AnnRow[]).map((row) => {
      const distance = Number(row.distance);
      return {
        mediaAssetId: row.media_asset_id,
        modelId: row.model_id,
        modelVersion: row.model_version,
        preprocessingVersion: row.preprocessing_version,
        checksumSha256: row.checksum_sha256,
        distance,
        similarity: 1 - distance,
      };
    });
    // Report the probed index capability, not just the column's presence:
    // 'pgvector_exact' when migration 326's index creation was skipped.
    return {
      hits,
      method: capability === 'ann' ? 'pgvector_ann' : 'pgvector_exact',
      degraded: false,
    };
  }

  // ── Degraded path: bounded exact scan over decoded BYTEA payloads ──────
  const capParam = args.length + 1;
  const res = await db.query(
    `SELECT
       media_asset_id, model_id, model_version, preprocessing_version,
       checksum_sha256, dimensions, norm, embedding
     FROM media_embeddings
     WHERE ${conditions.join(' AND ')}
     ORDER BY generated_at DESC
     LIMIT $${capParam}`,
    [...args, BYTEA_SCAN_CAP],
  );

  const queryNorm = computeL2Norm(query.queryEmbedding);
  let skippedRows = 0;
  const scored: NearestMediaEmbeddingHit[] = [];

  for (const row of res.rows as ScanRow[]) {
    if (!row.embedding) {
      skippedRows++;
      continue;
    }
    const buffer = Buffer.isBuffer(row.embedding)
      ? row.embedding
      : Buffer.from(row.embedding);
    // A payload that disagrees with its declared dimensions is corrupt —
    // skip it rather than decode a wrong-length vector. Rows whose declared
    // dimensionality differs from the query vector's are an incomparable
    // vector space — never score a shared-prefix dot product across spaces.
    if (
      row.dimensions !== query.queryEmbedding.length ||
      buffer.length !== row.dimensions * 4
    ) {
      skippedRows++;
      continue;
    }
    const candidate = deserialiseEmbedding(buffer);
    const candidateNorm = Number(row.norm);
    const similarity =
      queryNorm > 0 && candidateNorm > 0
        ? dotProduct(query.queryEmbedding, candidate) / (queryNorm * candidateNorm)
        : 0;
    scored.push({
      mediaAssetId: row.media_asset_id,
      modelId: row.model_id,
      modelVersion: row.model_version,
      preprocessingVersion: row.preprocessing_version,
      checksumSha256: row.checksum_sha256,
      similarity,
      distance: 1 - similarity,
    });
  }

  scored.sort((a, b) => b.similarity - a.similarity);

  return {
    hits: scored.slice(0, limit),
    method: 'bytea_exact_scan',
    degraded: true,
    degradedReason:
      capability === 'none' ? 'pgvector_not_installed' : 'dimension_mismatch',
    scannedRows: res.rows.length,
    scanTruncated: res.rows.length >= BYTEA_SCAN_CAP,
    skippedRows,
  };
}

// ---------------------------------------------------------------------------
// W28-E — Registered image-encoder seam
// ---------------------------------------------------------------------------
//
// The one missing capability in the visual-search stack is a callable
// image→vector encoder. Everything downstream of it — storage, serving
// lineage election, ANN/exact/BYTEA nearest-neighbour ranking, the
// checksum-anchor query leg, and the `status='ready' AND norm>0` honesty
// guards — is already wired. This section is the single seam an encoder
// plugs into; both write paths (the media_embedding worker) and the
// request-time path (lib/visualQueryEmbeddings.ts) resolve through it.
//
// Two ways an encoder becomes active, in precedence order:
//   1. `registerImageEncoder(enc)` — an in-process adapter registered by
//      composition code (tests, or a future embedded model runtime).
//   2. Environment config — a compliant HTTP embedding service. Setting
//      VISUAL_EMBEDDING_SERVICE_URL + VISUAL_EMBEDDING_MODEL_ID +
//      VISUAL_EMBEDDING_MODEL_VERSION + VISUAL_EMBEDDING_DIMENSIONS (and
//      optionally VISUAL_EMBEDDING_SERVICE_TOKEN /
//      VISUAL_EMBEDDING_PREPROCESSING_VERSION / VISUAL_EMBEDDING_TIMEOUT_MS)
//      activates the seam with zero code changes. The env vars are read
//      here (not config.ts) following the mediaEnhancementProvider.ts
//      precedent — provider env lives next to its adapter.
//
// Honesty contract: this module NEVER fabricates a vector. When no encoder
// resolves, `resolveImageEncoder()` returns null and every caller fails
// closed — the worker writes nothing, the query leg falls back to the
// byte-identical checksum anchor, and coverage telemetry reports 0%.

/** The model lineage an encoder's output vectors belong to. Vectors are
 *  only comparable within one lineage tuple — this is the identity under
 *  which the worker writes `media_embeddings` rows. */
export interface ImageEncoderLineage {
  modelId: string;
  modelVersion: string;
  preprocessingVersion: string;
  /** Declared output dimensionality — validated on every returned vector. */
  dimensions: number;
}

export interface ImageEmbeddingEncoder {
  /** Adapter identifier for logs/telemetry (e.g. 'http', 'test-encoder'). */
  readonly name: string;
  readonly lineage: ImageEncoderLineage;
  /**
   * Embed one image's raw bytes into a float32 vector of
   * `lineage.dimensions` length. Implementations must throw on failure —
   * callers fail closed and never substitute a synthetic vector.
   */
  embedImage(imageBytes: Buffer): Promise<number[]>;
}

function isValidEncoderLineage(lineage: ImageEncoderLineage): boolean {
  return (
    typeof lineage.modelId === 'string' &&
    lineage.modelId.trim().length >= 2 &&
    typeof lineage.modelVersion === 'string' &&
    lineage.modelVersion.trim().length > 0 &&
    typeof lineage.preprocessingVersion === 'string' &&
    lineage.preprocessingVersion.trim().length > 0 &&
    Number.isInteger(lineage.dimensions) &&
    lineage.dimensions > 0
  );
}

/**
 * Validate an encoder-returned vector against its declared lineage. A
 * wrong-length or non-finite vector is a provider malfunction — throwing
 * here keeps it out of both the store (worker) and the query path rather
 * than letting a malformed vector produce a fabricated ranking. Zero-norm
 * vectors are NOT rejected here: the write path's `embeddingServingStatus`
 * guard already forces them to 'placeholder', and `nearestMediaEmbeddings`
 * returns an honest empty result for a zero-norm query.
 */
export function validateEncoderEmbedding(
  vector: number[],
  lineage: ImageEncoderLineage,
): void {
  if (!Array.isArray(vector) || vector.length !== lineage.dimensions) {
    throw new Error(
      `EMBEDDING_ENCODER_BAD_DIMENSIONS: expected ${lineage.dimensions}, got ${
        Array.isArray(vector) ? vector.length : 'non-array'
      }`,
    );
  }
  if (!vector.every((v) => Number.isFinite(v))) {
    throw new Error('EMBEDDING_ENCODER_NON_FINITE_VECTOR');
  }
}

// ---------------------------------------------------------------------------
// Registered (in-process) encoder
// ---------------------------------------------------------------------------

let registeredEncoder: ImageEmbeddingEncoder | null = null;

/**
 * Register the process-wide image encoder. Returns an unregister function.
 * Throws on an invalid lineage — a misdeclared encoder must fail at
 * registration, not mid-request.
 */
export function registerImageEncoder(
  encoder: ImageEmbeddingEncoder,
): () => void {
  if (!isValidEncoderLineage(encoder.lineage)) {
    throw new Error('EMBEDDING_ENCODER_INVALID_LINEAGE');
  }
  registeredEncoder = encoder;
  return () => {
    if (registeredEncoder === encoder) {
      registeredEncoder = null;
    }
  };
}

// ---------------------------------------------------------------------------
// Env-configured HTTP encoder
// ---------------------------------------------------------------------------
//
// Wire contract for a compliant embedding service (any provider that can
// satisfy it — an ml-service route, a dedicated encoder sidecar, a hosted
// inference endpoint):
//
//   POST <VISUAL_EMBEDDING_SERVICE_URL>
//   headers: content-type: application/json
//            authorization: Bearer <VISUAL_EMBEDDING_SERVICE_TOKEN>  (if set)
//   body: {
//     image_base64: string,
//     model_id, model_version, preprocessing_version: string
//   }
//   → 200 { "embedding": number[], "dimensions"?: number }
//
// The response is validated strictly: `embedding` must be an array of
// finite numbers whose length equals VISUAL_EMBEDDING_DIMENSIONS (and
// `dimensions`, when present, must agree). Anything else throws — a bad
// response is a provider outage, never a vector.

const ENV_ENCODER_URL = 'VISUAL_EMBEDDING_SERVICE_URL';
const ENV_ENCODER_TOKEN = 'VISUAL_EMBEDDING_SERVICE_TOKEN';
const ENV_ENCODER_MODEL_ID = 'VISUAL_EMBEDDING_MODEL_ID';
const ENV_ENCODER_MODEL_VERSION = 'VISUAL_EMBEDDING_MODEL_VERSION';
const ENV_ENCODER_PREPROCESSING = 'VISUAL_EMBEDDING_PREPROCESSING_VERSION';
const ENV_ENCODER_DIMENSIONS = 'VISUAL_EMBEDDING_DIMENSIONS';
const ENV_ENCODER_TIMEOUT_MS = 'VISUAL_EMBEDDING_TIMEOUT_MS';

const DEFAULT_ENCODER_TIMEOUT_MS = 5_000;
const MIN_ENCODER_TIMEOUT_MS = 100;
const MAX_ENCODER_TIMEOUT_MS = 30_000;

export class HttpImageEmbeddingEncoder implements ImageEmbeddingEncoder {
  readonly name = 'http';
  readonly lineage: ImageEncoderLineage;

  private readonly endpointUrl: string;
  private readonly token: string | null;
  private readonly timeoutMs: number;

  constructor(opts: {
    endpointUrl: string;
    token?: string | null;
    lineage: ImageEncoderLineage;
    timeoutMs?: number;
  }) {
    if (!isValidEncoderLineage(opts.lineage)) {
      throw new Error('EMBEDDING_ENCODER_INVALID_LINEAGE');
    }
    const parsed = new URL(opts.endpointUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('EMBEDDING_ENCODER_BAD_URL');
    }
    this.endpointUrl = opts.endpointUrl;
    this.token = opts.token?.trim() || null;
    this.lineage = opts.lineage;
    this.timeoutMs = Math.min(
      MAX_ENCODER_TIMEOUT_MS,
      Math.max(
        MIN_ENCODER_TIMEOUT_MS,
        Math.trunc(opts.timeoutMs ?? DEFAULT_ENCODER_TIMEOUT_MS),
      ),
    );
  }

  async embedImage(imageBytes: Buffer): Promise<number[]> {
    // Operator-configured service URL (not user input) — a plain fetch is
    // the established pattern for internal service calls
    // (lib/fraudShadowScoring.ts calls the ml-service the same way).
    const response = await fetch(this.endpointUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      signal: AbortSignal.timeout(this.timeoutMs),
      body: JSON.stringify({
        image_base64: imageBytes.toString('base64'),
        model_id: this.lineage.modelId,
        model_version: this.lineage.modelVersion,
        preprocessing_version: this.lineage.preprocessingVersion,
      }),
    });
    if (!response.ok) {
      throw new Error(`EMBEDDING_SERVICE_HTTP_${response.status}`);
    }
    const json: unknown = await response.json();
    const obj = (json ?? {}) as Record<string, unknown>;
    const embedding = obj['embedding'];
    if (obj['dimensions'] !== undefined && obj['dimensions'] !== this.lineage.dimensions) {
      throw new Error('EMBEDDING_SERVICE_DIMENSION_MISMATCH');
    }
    if (!Array.isArray(embedding)) {
      throw new Error('EMBEDDING_SERVICE_INVALID_RESPONSE');
    }
    const vector = embedding.map((v) => Number(v));
    validateEncoderEmbedding(vector, this.lineage);
    return vector;
  }
}

/**
 * Build the env-configured encoder, or null when the required env vars are
 * absent/malformed. Every required field must be present — a partially
 * configured seam stays dormant rather than guessing a model identity,
 * because the lineage tuple is the storage identity of every vector.
 */
function envConfiguredImageEncoder(): ImageEmbeddingEncoder | null {
  const url = process.env[ENV_ENCODER_URL]?.trim();
  const modelId = process.env[ENV_ENCODER_MODEL_ID]?.trim();
  const modelVersion = process.env[ENV_ENCODER_MODEL_VERSION]?.trim();
  const dimensionsRaw = process.env[ENV_ENCODER_DIMENSIONS]?.trim();
  if (!url || !modelId || !modelVersion || !dimensionsRaw) {
    return null;
  }
  const dimensions = Number(dimensionsRaw);
  const timeoutRaw = Number(process.env[ENV_ENCODER_TIMEOUT_MS]?.trim());
  try {
    return new HttpImageEmbeddingEncoder({
      endpointUrl: url,
      token: process.env[ENV_ENCODER_TOKEN],
      lineage: {
        modelId,
        modelVersion,
        preprocessingVersion:
          process.env[ENV_ENCODER_PREPROCESSING]?.trim() || 'v1',
        dimensions,
      },
      timeoutMs: Number.isFinite(timeoutRaw) ? timeoutRaw : undefined,
    });
  } catch {
    return null;
  }
}

// Memoised on the env signature so a config change mid-process re-resolves
// without a restart, while steady-state calls don't re-parse env.
let envEncoderCache: { signature: string; encoder: ImageEmbeddingEncoder | null } | null =
  null;

function envEncoderSignature(): string {
  return [
    ENV_ENCODER_URL,
    ENV_ENCODER_TOKEN,
    ENV_ENCODER_MODEL_ID,
    ENV_ENCODER_MODEL_VERSION,
    ENV_ENCODER_PREPROCESSING,
    ENV_ENCODER_DIMENSIONS,
    ENV_ENCODER_TIMEOUT_MS,
  ]
    .map((name) => process.env[name] ?? '')
    .join('');
}

/**
 * Resolve the active image encoder: a registered in-process encoder wins;
 * otherwise an env-configured HTTP encoder; otherwise null (fail closed —
 * the honest "no encoder" state of this deployment today).
 */
export function resolveImageEncoder(): ImageEmbeddingEncoder | null {
  if (registeredEncoder) {
    return registeredEncoder;
  }
  const signature = envEncoderSignature();
  if (!envEncoderCache || envEncoderCache.signature !== signature) {
    envEncoderCache = { signature, encoder: envConfiguredImageEncoder() };
  }
  return envEncoderCache.encoder;
}

export interface ActiveImageEncoderDescription {
  registered: boolean;
  source: 'registered' | 'env' | null;
  name: string | null;
  lineage: ImageEncoderLineage | null;
}

/** Non-throwing description of the encoder seam for ops/route disclosure. */
export function describeImageEncoder(): ActiveImageEncoderDescription {
  if (registeredEncoder) {
    return {
      registered: true,
      source: 'registered',
      name: registeredEncoder.name,
      lineage: registeredEncoder.lineage,
    };
  }
  const env = resolveImageEncoder();
  if (env) {
    return {
      registered: true,
      source: 'env',
      name: env.name,
      lineage: env.lineage,
    };
  }
  return { registered: false, source: null, name: null, lineage: null };
}

// ---------------------------------------------------------------------------
// W28-E — Embedding coverage telemetry
// ---------------------------------------------------------------------------

export interface MediaEmbeddingLineageCoverage {
  modelId: string;
  modelVersion: string;
  preprocessingVersion: string;
  dimensions: number;
  /** All stored rows for the lineage (including placeholder rows). */
  embeddingCount: number;
  /** Rows that actually serve: status='ready' AND norm>0. */
  readyCount: number;
  /** Rows parked at status='placeholder' (zero-vector / not servable). */
  placeholderCount: number;
  /** embeddingCount / totalPublishedImageAssets — kept for wire compat. */
  coveragePct: number;
  /**
   * readyCount / totalPublishedImageAssets — the coverage figure that
   * describes real serving capability. This is 0 whenever only placeholder
   * rows exist, which is the honest picture of the dormant leg.
   */
  readyCoveragePct: number;
}

export interface MediaEmbeddingCoverageReport {
  totalPublishedImageAssets: number;
  lineages: MediaEmbeddingLineageCoverage[];
  /** The lineage serving queries would elect today (null = nothing serves). */
  servingLineage: ServingEmbeddingLineage | null;
  /** Whether an image encoder is registered/configured on this deploy. */
  encoder: ActiveImageEncoderDescription;
}

/**
 * Admin/ops visibility for the embedding leg: per-lineage row counts split
 * into ready vs placeholder, coverage percentages against the published
 * image corpus, the currently elected serving lineage, and whether a
 * request-time/backfill encoder is even plugged in. Answers "how close is
 * visual search to real embeddings" in one call.
 */
export async function mediaEmbeddingCoverageReport(
  db: Queryable,
): Promise<MediaEmbeddingCoverageReport> {
  const [statusRes, totalRes, servingLineage] = await Promise.all([
    db.query(
      `SELECT
         me.model_id,
         me.model_version,
         me.preprocessing_version,
         me.dimensions,
         COUNT(*)::int AS embedding_count,
         COUNT(*) FILTER (
           WHERE me.status = 'ready' AND me.norm > 0
         )::int AS ready_count,
         COUNT(*) FILTER (
           WHERE me.status = 'placeholder'
         )::int AS placeholder_count
       FROM media_embeddings me
       GROUP BY me.model_id, me.model_version, me.preprocessing_version, me.dimensions
       ORDER BY me.model_id, me.model_version, me.preprocessing_version`,
    ),
    db.query(
      `SELECT COUNT(*)::int AS total_assets
       FROM media_assets
       WHERE media_kind = 'image'
         AND status = 'published'`,
    ),
    resolveServingEmbeddingLineage(db),
  ]);

  const totalAssets = Number(
    (totalRes.rows[0] as { total_assets: number | string } | undefined)
      ?.total_assets ?? 0,
  );

  const lineages = (
    statusRes.rows as {
      model_id: string;
      model_version: string;
      preprocessing_version: string;
      dimensions: number;
      embedding_count: number | string;
      ready_count: number | string;
      placeholder_count: number | string;
    }[]
  ).map((row) => {
    const embeddingCount = Number(row.embedding_count);
    const readyCount = Number(row.ready_count);
    return {
      modelId: row.model_id,
      modelVersion: row.model_version,
      preprocessingVersion: row.preprocessing_version,
      dimensions: Number(row.dimensions),
      embeddingCount,
      readyCount,
      placeholderCount: Number(row.placeholder_count),
      coveragePct:
        totalAssets > 0
          ? Number(((embeddingCount / totalAssets) * 100).toFixed(2))
          : 0,
      readyCoveragePct:
        totalAssets > 0
          ? Number(((readyCount / totalAssets) * 100).toFixed(2))
          : 0,
    };
  });

  return {
    totalPublishedImageAssets: totalAssets,
    lineages,
    servingLineage,
    encoder: describeImageEncoder(),
  };
}
