// ─────────────────────────────────────────────────────────────────────────────
// UGC report evidence — intake validation + durable persistence.
//
// Evidence attachments arrive from the client as media URIs (the
// `publicUrl`/`canonicalUrl` returned by the upload pipeline). Before a
// report is filed, every URI is resolved against `media_assets`:
//
//   - the asset must exist AND be owned by the reporter (a URI that resolves
//     to another user's asset is indistinguishable from unknown — no
//     cross-user enumeration),
//   - the asset must have durable, integrity-verified bytes — anything still
//     pre-verification is `not_ready` (retryable), anything terminally
//     failed/revoked/deleted is `unusable`.
//
// Rejections are explicit and per-attachment: the route returns them as a
// 422 list so the client can drop/replace attachments and resubmit — no
// evidence is ever silently dropped into a truncated details blob.
//
// Persisted rows live in `ugc_report_evidence` (migration 376) keyed to the
// report row. The write is idempotent on (report_id, uri) so a retried
// submission — including one that deduped to an earlier report — re-attaches
// evidence rather than duplicating or losing it.
// ─────────────────────────────────────────────────────────────────────────────

import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

/** Anything both `Pool` and `PoolClient` can do. */
type Queryable = Pick<PoolClient, 'query'>;

export type UgcEvidenceRejectionCode = 'unknown' | 'not_ready' | 'unusable';

export interface UgcEvidenceAttachment {
  uri: string;
  mediaAssetId: string;
}

export interface UgcEvidenceRejection {
  uri: string;
  code: UgcEvidenceRejectionCode;
}

export interface UgcEvidenceValidation {
  accepted: UgcEvidenceAttachment[];
  rejected: UgcEvidenceRejection[];
}

/**
 * Statuses whose bytes have passed integrity verification — safe to retain
 * as report evidence even while scan/moderation/processing is still in
 * flight (ops review reads the stored object, not the delivery pipeline).
 */
const EVIDENCE_READY_STATUSES = new Set([
  'integrity_verified',
  'scan_pending',
  'processing',
  'moderation_pending',
  'publishable',
  'published',
]);

/**
 * Bytes not durably verified yet — or a processing failure the pipeline may
 * still retry. The client can recover by resubmitting once the asset settles.
 */
const EVIDENCE_IN_FLIGHT_STATUSES = new Set([
  'created',
  'upload_authorised',
  'object_received',
  'processing_failed',
]);

interface MediaAssetLookupRow {
  id: string;
  owner_id: string;
  status: string;
  original_object_url: string;
  canonical_url: string | null;
}

/**
 * Resolves each URI to a media asset and classifies it. URIs are matched
 * against both `original_object_url` (pre-publication uploads) and
 * `canonical_url` (gated/published assets) — the client sends whichever the
 * upload flow returned.
 */
export async function validateUgcReportEvidence(
  db: Queryable,
  reporterId: string,
  uris: string[],
): Promise<UgcEvidenceValidation> {
  const uniqueUris = [...new Set(uris)];
  if (uniqueUris.length === 0) {
    return { accepted: [], rejected: [] };
  }

  const result = await db.query<MediaAssetLookupRow>(
    `SELECT id, owner_id, status, original_object_url, canonical_url
     FROM media_assets
     WHERE original_object_url = ANY($1::text[])
        OR canonical_url = ANY($1::text[])`,
    [uniqueUris],
  );

  const assetByUri = new Map<string, MediaAssetLookupRow>();
  for (const asset of result.rows) {
    for (const uri of [asset.original_object_url, asset.canonical_url]) {
      if (uri && !assetByUri.has(uri)) {
        assetByUri.set(uri, asset);
      }
    }
  }

  const accepted: UgcEvidenceAttachment[] = [];
  const rejected: UgcEvidenceRejection[] = [];

  for (const uri of uniqueUris) {
    const asset = assetByUri.get(uri);
    // Not resolvable, or owned by someone else — deliberately the same code:
    // the existence of another user's asset is not the reporter's business.
    if (!asset || asset.owner_id !== reporterId) {
      rejected.push({ uri, code: 'unknown' });
    } else if (EVIDENCE_READY_STATUSES.has(asset.status)) {
      accepted.push({ uri, mediaAssetId: asset.id });
    } else if (EVIDENCE_IN_FLIGHT_STATUSES.has(asset.status)) {
      rejected.push({ uri, code: 'not_ready' });
    } else {
      // Terminal lifecycle states (quarantined, rejected, revoked, deleted,
      // integrity_failed, upload_expired) — plus forward-version states the
      // service doesn't recognise, which fail closed.
      rejected.push({ uri, code: 'unusable' });
    }
  }

  return { accepted, rejected };
}

/**
 * Persists accepted evidence as `ugc_report_evidence` rows in a single
 * transaction. Idempotent on (report_id, uri): safe to call on both fresh
 * reports and deduplicated replays (which re-attach rows a crashed first
 * attempt may have missed).
 */
export async function persistUgcReportEvidence(
  db: Pool,
  reportId: string,
  evidence: UgcEvidenceAttachment[],
): Promise<number> {
  if (evidence.length === 0) {
    return 0;
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    let persisted = 0;
    for (const [position, item] of evidence.entries()) {
      const inserted = await client.query(
        `INSERT INTO ugc_report_evidence
           (id, report_id, position, uri, media_asset_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (report_id, uri) DO NOTHING`,
        [`ugev_${crypto.randomUUID()}`, reportId, position, item.uri, item.mediaAssetId],
      );
      persisted += inserted.rowCount ?? 0;
    }
    await client.query('COMMIT');
    return persisted;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
