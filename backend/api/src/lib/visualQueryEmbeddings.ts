/**
 * Query-side media-embedding support for POST /visual-search (W26-G,
 * encoder seam W28-E).
 *
 * The offline pipeline (workers/handlers/mediaEmbeddingHandler.ts) embeds
 * approved catalogue media into `media_embeddings`, and
 * lib/mediaEmbeddings.ts serves nearest-neighbour lookups over the single
 * 'ready' serving lineage. W28-E added the request-time encoder seam
 * (resolveImageEncoder in lib/mediaEmbeddings.ts): when an encoder is
 * registered AND its declared lineage equals the elected serving lineage,
 * an uploaded image is embedded directly and its real vector is the query
 * anchor (queryVectorSource: 'encoder'). When no encoder resolves — the
 * state of this deployment today — the leg falls back to the original
 * honest derivation:
 *
 * What IS possible without an encoder: when the uploaded bytes are
 * byte-identical to a media asset that was already embedded
 * (`checksum_sha256` match within the serving lineage), the stored vector
 * is a truthful embedding of the query image — those exact bytes were
 * embedded. The query vector is therefore *derived*, never fabricated.
 * A registered encoder that throws or produces a vector for a different
 * lineage also fails closed into this checksum path.
 *
 * Coverage is partial by construction:
 *   - an upload that isn't byte-identical to embedded catalogue media
 *     gets no query vector (unless a lineage-matched encoder is
 *     registered, in which case it is embedded directly);
 *   - a candidate listing with no bound 'ready' embedding gets no
 *     embedding score.
 * Callers MUST keep the colour-histogram heuristic as the ranker for
 * uncovered items — nothing is silently dropped.
 *
 * Region-scoped queries cannot use this path: stored embeddings describe
 * whole asset images, and a cropped query has no stored vector. The route
 * only invokes the embedding leg for whole-image queries so a 'region'
 * queryScope is never backed by a whole-frame vector.
 */

import crypto from 'node:crypto';
import {
  computeL2Norm,
  deserialiseEmbedding,
} from '../workers/handlers/mediaEmbeddingUtils.js';
import {
  nearestMediaEmbeddings,
  resolveImageEncoder,
  resolveServingEmbeddingLineage,
  validateEncoderEmbedding,
  type NearestMediaEmbeddingsResult,
  type ServingEmbeddingLineage,
} from './mediaEmbeddings.js';
import type { Queryable } from './autoFeedback.js';
import logger from './logger.js';

/** A query vector derived from the upload plus the lineage it belongs to. */
export interface QueryEmbeddingAnchor {
  embedding: number[];
  lineage: ServingEmbeddingLineage;
}

/** Where the query vector came from — disclosed so the response never
 *  blurs a real request-time encoding with a byte-identical reuse. */
export type QueryVectorSource = 'encoder' | 'checksum_reuse';

/** What happened at the encoder seam during this ranking (W28-E):
 *   - 'used'              — a registered encoder produced the query vector.
 *   - 'failed'            — an encoder was registered and lineage-matched
 *                           but the embed call threw; checksum reuse was
 *                           attempted as the remaining truthful fallback.
 *   - 'lineage_mismatch'  — an encoder is registered but its declared
 *                           lineage differs from the serving lineage (e.g.
 *                           a new model mid-backfill); its vector space is
 *                           incomparable, so it was not called.
 *   - 'not_registered'    — no encoder resolved on this deployment.
 */
export type EncoderLegStatus =
  | 'used'
  | 'failed'
  | 'lineage_mismatch'
  | 'not_registered';

/**
 * The embedding leg's outcome, for honest disclosure on the response.
 *   - 'scored'              — ≥1 candidate received an embedding score.
 *   - 'no_serving_lineage'  — no 'ready' embeddings exist on this deploy
 *                            (placeholder-only corpus, or empty table).
 *   - 'no_query_embedding'  — the upload's bytes match no embedded asset;
 *                            there is no request-time encoder to derive one.
 *   - 'no_bound_media'      — a query vector was derived but none of the
 *                            candidate listings are bound to media assets.
 *   - 'unavailable'         — a lookup threw (missing tables, replica lag
 *                            surfaces, etc.); the histogram ranker is
 *                            unaffected either way.
 */
export type EmbeddingRankingStatus =
  | 'scored'
  | 'no_serving_lineage'
  | 'no_query_embedding'
  | 'no_bound_media'
  | 'unavailable';

export interface UploadEmbeddingRanking {
  status: EmbeddingRankingStatus;
  /** listingId → best cosine similarity across that listing's bound
   *  assets, clamped to [0,1]. Populated when status === 'scored'. */
  similarityByListing: Map<string, number>;
  /** Candidates that received an embedding score. */
  scoredCandidates: number;
  /** The method the serving helper actually used (ANN / exact / scan). */
  method?: NearestMediaEmbeddingsResult['method'];
  degraded?: boolean;
  degradedReason?: string;
  /** W28-E: how the query vector was obtained — set whenever one was. */
  queryVectorSource?: QueryVectorSource;
  /** W28-E: what happened at the encoder seam (see EncoderLegStatus). */
  encoderStatus?: EncoderLegStatus;
}

const EMPTY_RANKING = (
  status: EmbeddingRankingStatus,
  encoderStatus?: EncoderLegStatus,
): UploadEmbeddingRanking => ({
  status,
  similarityByListing: new Map(),
  scoredCandidates: 0,
  ...(encoderStatus ? { encoderStatus } : {}),
});

/**
 * Derive a query embedding for an uploaded image by reusing the stored
 * embedding of a byte-identical media asset, pinned to the serving
 * lineage (cross-lineage vectors are incomparable — never borrowed).
 *
 * Returns null when no serving lineage exists, when the bytes match no
 * embedded asset, or when the stored payload fails validation — the same
 * checks recommendations.ts applies to anchor vectors.
 */
async function deriveQueryEmbeddingFromUpload(
  db: Queryable,
  imageBytes: Buffer,
  lineage: ServingEmbeddingLineage,
): Promise<QueryEmbeddingAnchor | null> {
  const checksum = crypto.createHash('sha256').update(imageBytes).digest('hex');
  const res = await db.query(
    `SELECT embedding, dimensions
     FROM media_embeddings
     WHERE checksum_sha256 = $1
       AND model_id = $2
       AND model_version = $3
       AND preprocessing_version = $4
       AND dimensions = $5
       AND status = 'ready'
       AND norm > 0
     ORDER BY generated_at DESC
     LIMIT 1`,
    [
      checksum,
      lineage.modelId,
      lineage.modelVersion,
      lineage.preprocessingVersion,
      lineage.dimensions,
    ],
  );
  const row = res.rows[0] as
    | { embedding: Buffer | Uint8Array | null; dimensions: number }
    | undefined;
  if (!row?.embedding) return null;
  const vector = deserialiseEmbedding(
    Buffer.isBuffer(row.embedding) ? row.embedding : Buffer.from(row.embedding),
  );
  if (
    vector.length !== lineage.dimensions ||
    !vector.every((v) => Number.isFinite(v)) ||
    computeL2Norm(vector) <= 0
  ) {
    return null;
  }
  return { embedding: vector, lineage };
}

/**
 * Attempt a request-time embedding via the registered encoder (W28-E).
 *
 * Returns { anchor, encoderStatus } — 'used' with the anchor when the
 * encoder's declared lineage matches the serving lineage and the embed
 * call produced a valid vector; 'lineage_mismatch' or 'failed' otherwise.
 * A lineage-mismatched encoder is never called: its vectors live in a
 * different space than the serving corpus, so embedding with it would
 * produce a fabricated ranking. An encoder that throws is logged and
 * reported — the caller falls through to the checksum anchor, which
 * remains a truthful derivation path.
 */
async function tryEncoderAnchor(
  imageBytes: Buffer,
  servingLineage: ServingEmbeddingLineage,
): Promise<{ anchor: QueryEmbeddingAnchor | null; encoderStatus: EncoderLegStatus }> {
  const encoder = resolveImageEncoder();
  if (!encoder) {
    return { anchor: null, encoderStatus: 'not_registered' };
  }
  const enc = encoder.lineage;
  const lineageMatches =
    enc.modelId === servingLineage.modelId &&
    enc.modelVersion === servingLineage.modelVersion &&
    enc.preprocessingVersion === servingLineage.preprocessingVersion &&
    enc.dimensions === servingLineage.dimensions;
  if (!lineageMatches) {
    return { anchor: null, encoderStatus: 'lineage_mismatch' };
  }
  try {
    const vector = await encoder.embedImage(imageBytes);
    validateEncoderEmbedding(vector, enc);
    return {
      anchor: { embedding: vector, lineage: servingLineage },
      encoderStatus: 'used',
    };
  } catch (err) {
    logger.warn(
      {
        err: err instanceof Error ? err.message : String(err),
        encoder: encoder.name,
      },
      'visual_search.encoder_embed_failed',
    );
    return { anchor: null, encoderStatus: 'failed' };
  }
}

/**
 * Score candidate listings against the uploaded query image via the
 * media-embedding store.
 *
 * Steps: resolve the serving lineage → obtain a query vector — a real
 * request-time encoding when a lineage-matched encoder is registered
 * (W28-E), else the stored embedding of a byte-identical asset → map the
 * candidate listings to bound media assets (`media_bindings`) → rank just
 * those assets through nearestMediaEmbeddings (ANN/exact/BYTEA scan,
 * whichever the deployment actually supports) → each listing keeps its
 * best asset similarity.
 *
 * Every stage fails closed into an honest `status` — this leg never
 * throws and never produces a score it cannot justify.
 */
export async function rankCandidatesByUploadEmbedding(
  db: Queryable,
  imageBytes: Buffer,
  listingIds: readonly string[],
): Promise<UploadEmbeddingRanking> {
  if (listingIds.length === 0) {
    return EMPTY_RANKING('no_bound_media');
  }
  try {
    // Serving lineage first: no 'ready' embeddings means the checksum
    // lookup could never produce a comparable vector anyway — skip it.
    // throwOnError: a failed lineage query must surface as 'unavailable'
    // via the outer catch, not as the false claim 'no_serving_lineage'
    // (repair L6).
    const lineage = await resolveServingEmbeddingLineage(db, {
      throwOnError: true,
    });
    if (
      !lineage ||
      !Number.isFinite(lineage.dimensions) ||
      lineage.dimensions <= 0
    ) {
      return EMPTY_RANKING('no_serving_lineage');
    }

    // W28-E: request-time encoder first — a real embedding of this exact
    // upload when a lineage-matched encoder is registered. Failures and
    // lineage mismatches fail closed into the checksum anchor, which
    // remains truthful (byte-identical reuse) rather than fabricated.
    const encoderAttempt = await tryEncoderAnchor(imageBytes, lineage);
    let anchor = encoderAttempt.anchor;
    let queryVectorSource: QueryVectorSource | undefined =
      anchor ? 'encoder' : undefined;
    if (!anchor) {
      anchor = await deriveQueryEmbeddingFromUpload(db, imageBytes, lineage);
      if (anchor) {
        queryVectorSource = 'checksum_reuse';
      }
    }
    if (!anchor) {
      return {
        ...EMPTY_RANKING('no_query_embedding'),
        encoderStatus: encoderAttempt.encoderStatus,
      };
    }

    const bindings = await db.query(
      `SELECT media_asset_id, target_ref_id AS listing_id
       FROM media_bindings
       WHERE target_type = 'listing'
         AND target_ref_id = ANY($1::text[])
         AND removed_at IS NULL`,
      [[...listingIds]],
    );
    const listingsByAsset = new Map<string, string[]>();
    const assetIds: string[] = [];
    for (const row of bindings.rows as {
      media_asset_id: string;
      listing_id: string;
    }[]) {
      const existing = listingsByAsset.get(row.media_asset_id);
      if (existing) {
        existing.push(row.listing_id);
      } else {
        listingsByAsset.set(row.media_asset_id, [row.listing_id]);
        assetIds.push(row.media_asset_id);
      }
    }
    if (assetIds.length === 0) {
      // A query vector WAS obtained — disclose its provenance even though
      // no candidate was bindable to a media asset.
      return {
        ...EMPTY_RANKING('no_bound_media'),
        queryVectorSource,
        encoderStatus: encoderAttempt.encoderStatus,
      };
    }

    const nearest = await nearestMediaEmbeddings(db, {
      queryEmbedding: anchor.embedding,
      // Every bound asset is eligible to score its listing — the cap is
      // the pool's own asset count, not an arbitrary slice of it.
      limit: assetIds.length,
      filter: {
        modelId: anchor.lineage.modelId,
        modelVersion: anchor.lineage.modelVersion,
        preprocessingVersion: anchor.lineage.preprocessingVersion,
        dimensions: anchor.lineage.dimensions,
        mediaAssetIds: assetIds,
      },
    });

    const similarityByListing = new Map<string, number>();
    for (const hit of nearest.hits) {
      // Cosine similarity clamped to [0,1] — a negative value is a real
      // (dissimilar) signal, but flooring keeps the blend inside the
      // histogram score's range.
      const similarity = Math.max(0, Math.min(1, hit.similarity));
      for (const listingId of listingsByAsset.get(hit.mediaAssetId) ?? []) {
        const known = similarityByListing.get(listingId);
        if (known === undefined || similarity > known) {
          similarityByListing.set(listingId, similarity);
        }
      }
    }

    if (similarityByListing.size === 0) {
      return {
        ...EMPTY_RANKING('no_bound_media'),
        queryVectorSource,
        encoderStatus: encoderAttempt.encoderStatus,
      };
    }
    return {
      status: 'scored',
      similarityByListing,
      scoredCandidates: similarityByListing.size,
      method: nearest.method,
      degraded: nearest.degraded,
      degradedReason: nearest.degradedReason,
      queryVectorSource,
      encoderStatus: encoderAttempt.encoderStatus,
    };
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'visual_search.embedding_leg_failed',
    );
    return EMPTY_RANKING('unavailable');
  }
}
