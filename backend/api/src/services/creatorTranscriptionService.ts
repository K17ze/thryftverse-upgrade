/**
 * creatorTranscriptionService — request/read orchestration for creator
 * document speech-to-text.
 *
 * Responsibilities:
 *   - authorize against the draft-access contract (`requireDraftRole`);
 *   - discover the document's transcribable video clips
 *     (`findTranscribableClips` — the same "page primary media" rule the
 *     export renderer uses);
 *   - resolve each clip's media source through the SAME finalized-receipt
 *     binding the video export enforces (upload_finalizations +
 *     media_assets lifecycle + owner/scope/content-type/URL checks) —
 *     transcription fetches the identical bytes the export would;
 *   - persist `creator_transcriptions` rows and serialize them to the wire
 *     contract in packages/contracts/creatorTranscriptions.d.ts.
 *
 * The BullMQ enqueue itself lives in the route layer (routes import
 * `enqueueCreatorTranscriptionJob` from lib/queues.js directly, matching
 * every other enqueue call site) — this module stays queue-free so it is
 * unit-testable without Redis.
 */

import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { config } from '../config.js';
import {
  requireDraftRole,
  type DraftAccessQueryable,
} from '../lib/creatorDocumentAccess.js';
import { isMediaAssetPublishable } from '../lib/mediaLifecycle.js';
import { extractMediaReferences } from './creatorPublicationService.js';
import { isLocalCreatorMediaUri } from './creatorMediaUri.js';
import {
  findTranscribableClips,
  type TranscribableClip,
} from '../lib/media/creatorTranscriptionTiming.js';

// ── Wire-facing types (mirror packages/contracts/creatorTranscriptions.d.ts) ──

export type CreatorTranscriptionStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface CreatorTranscriptionCueWire {
  id: string;
  transcriptionId: string;
  cueIndex: number;
  pageId: string | null;
  layerId: string | null;
  startMs: number;
  endMs: number;
  text: string;
  confidence: number | null;
  speaker: string | null;
}

export interface CreatorTranscriptionWire {
  id: string;
  documentId: string;
  pageId: string | null;
  status: CreatorTranscriptionStatus;
  language: string | null;
  provider: string;
  model: string | null;
  error: string | null;
  cueCount: number;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  cues?: CreatorTranscriptionCueWire[];
}

export type ServiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; error: string; code: string };

// ── Row shapes ─────────────────────────────────────────────────────────

interface TranscriptionRow {
  id: string;
  document_id: string;
  page_id: string | null;
  requested_by_user_id: string;
  status: CreatorTranscriptionStatus;
  language: string | null;
  provider: string;
  model: string | null;
  error: string | null;
  cue_count: number;
  created_at: Date | string;
  updated_at: Date | string;
  started_at: Date | string | null;
  completed_at: Date | string | null;
}

interface CueRow {
  id: string;
  transcription_id: string;
  cue_index: number;
  page_id: string | null;
  layer_id: string | null;
  start_ms: number;
  end_ms: number;
  text: string;
  confidence: string | number | null;
  speaker: string | null;
}

// ── Serializers ────────────────────────────────────────────────────────

function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function serializeTranscription(row: TranscriptionRow): CreatorTranscriptionWire {
  return {
    id: row.id,
    documentId: row.document_id,
    pageId: row.page_id,
    status: row.status,
    language: row.language,
    provider: row.provider,
    model: row.model,
    error: row.error,
    cueCount: row.cue_count,
    createdAt: iso(row.created_at) ?? '',
    updatedAt: iso(row.updated_at) ?? '',
    startedAt: iso(row.started_at),
    completedAt: iso(row.completed_at),
  };
}

function serializeCue(row: CueRow): CreatorTranscriptionCueWire {
  return {
    id: row.id,
    transcriptionId: row.transcription_id,
    cueIndex: row.cue_index,
    pageId: row.page_id,
    layerId: row.layer_id,
    startMs: row.start_ms,
    endMs: row.end_ms,
    text: row.text,
    // NUMERIC arrives as string from pg — coerce defensively.
    confidence: row.confidence === null ? null : Number(row.confidence),
    speaker: row.speaker,
  };
}

// ── Document loading ───────────────────────────────────────────────────

async function loadDocument(
  db: DraftAccessQueryable,
  documentId: string,
): Promise<ServiceResult<{ document: Record<string, unknown>; creatorId: string }>> {
  // Authorization already happened in the caller via requireDraftRole —
  // this is a pure read of the stored document for clip discovery.
  const result = await db.query<{ document_json: string; creator_id: string }>(
    `SELECT document_json::text AS document_json, creator_id
       FROM creator_documents WHERE id = $1 LIMIT 1`,
    [documentId],
  );
  const row = result.rows[0];
  if (!row) {
    return { ok: false, status: 404, error: 'Document not found', code: 'CREATOR_DOCUMENT_NOT_FOUND' };
  }
  let document: unknown;
  try {
    document = JSON.parse(row.document_json);
  } catch {
    return { ok: false, status: 422, error: 'The saved draft is not valid JSON', code: 'CREATOR_DOCUMENT_INVALID' };
  }
  if (!document || typeof document !== 'object' || Array.isArray(document)
    || !Array.isArray((document as Record<string, unknown>)['pages'])
    || ((document as Record<string, unknown>)['pages'] as unknown[]).length === 0) {
    return { ok: false, status: 422, error: 'The saved draft has no renderable pages', code: 'CREATOR_DOCUMENT_INVALID' };
  }
  return { ok: true, value: { document: document as Record<string, unknown>, creatorId: row.creator_id } };
}

// ── Media source resolution (mirrors creatorDocumentVideoExport) ───────

interface FinalizedSourceRow {
  id: string;
  owner_id: string;
  public_url: string;
  canonical_url: string | null;
  content_type: string;
  status: string;
  scope_ref_id: string | null;
  media_asset_id: string | null;
  media_asset_status: string | null;
  media_asset_processing_status: string | null;
  media_asset_scan_status: string | null;
  media_asset_moderation_status: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function resolveDocumentUri(doc: unknown, value: string | undefined): string | undefined {
  if (!value) return undefined;
  const registry = isRecord(doc) && isRecord(doc['assetRegistry']) ? doc['assetRegistry'] : undefined;
  const entry = registry && isRecord(registry[value]) ? registry[value] : undefined;
  return entry && typeof entry['uri'] === 'string' ? entry['uri'] : value;
}

export interface ResolvedClipSource {
  clip: TranscribableClip;
  /** Canonical URL the worker may fetch (receipt-verified). */
  sourceUrl: string;
  /** Exact URL set the pinned fetch transport will accept. */
  allowedSourceUrls: ReadonlySet<string>;
}

export type ClipSourceResolution =
  | { ok: true; sources: ResolvedClipSource[] }
  | { ok: false; status: number; error: string; code: string; layerId?: string };

/**
 * Resolve every clip's media source through the finalized-upload receipt
 * binding — the same checks `renderCreatorDocumentVideoExport` applies,
 * scoped to the clips' primary video refs only:
 *
 *   - the layer's `primary` MediaReference must carry a finalizationId and
 *     a resolvable URI;
 *   - the upload_finalizations row must exist, be owned by the document
 *     creator / requester / an active owner-or-editor collaborator, be
 *     'finalized', be scoped to this document (or unscoped), carry a
 *     media_asset_id, and match the document's stored URL;
 *   - the media asset must be publishable (clean scan, approved
 *     moderation, completed processing);
 *   - the stored document URI must equal the receipt's public or canonical
 *     URL — a locally-hosted or hand-edited URI can never resolve.
 *
 * Any failure rejects the WHOLE resolution (a transcription over partially
 * fetched clips would silently drop speech — fail closed like the export).
 */
export async function resolveClipMediaSources(params: {
  db: DraftAccessQueryable;
  document: Record<string, unknown>;
  clips: TranscribableClip[];
  documentId: string;
  actorUserId: string;
  creatorId: string;
  isAdmin?: boolean;
}): Promise<ClipSourceResolution> {
  const { db, document, clips, documentId, actorUserId, creatorId, isAdmin } = params;
  if (clips.length === 0) {
    return { ok: true, sources: [] };
  }

  const refs = extractMediaReferences(document);
  const clipLayerIds = new Set(clips.map((clip) => clip.layerId));
  const primaryRefs = refs.filter(
    (ref) => ref.role === 'primary' && clipLayerIds.has(ref.layerId),
  );
  const refByLayerId = new Map(primaryRefs.map((ref) => [ref.layerId, ref]));

  // Every clip needs a receipt-bound primary ref before any fetch is allowed.
  for (const clip of clips) {
    const ref = refByLayerId.get(clip.layerId);
    const storedUrl = ref ? resolveDocumentUri(document, ref.uri) : undefined;
    if (!ref || !ref.finalizationId || !storedUrl || isLocalCreatorMediaUri(storedUrl)) {
      return {
        ok: false,
        status: 422,
        error: `Media ${clip.layerId} is not bound to a finalized upload receipt`,
        code: 'MEDIA_RECEIPT_MISSING',
        layerId: clip.layerId,
      };
    }
  }

  const finalizationIds = [...new Set(
    clips.map((clip) => refByLayerId.get(clip.layerId)!.finalizationId!),
  )];
  const sourceRows = await db.query<FinalizedSourceRow>(
    `SELECT f.id, f.owner_id, f.public_url, a.canonical_url, f.content_type, f.status,
            f.scope_ref_id, f.media_asset_id, a.status AS media_asset_status,
            a.processing_status AS media_asset_processing_status,
            a.scan_status AS media_asset_scan_status,
            a.moderation_status AS media_asset_moderation_status
       FROM upload_finalizations f
       LEFT JOIN media_assets a ON a.id = f.media_asset_id
      WHERE f.id = ANY($1::text[])`,
    [finalizationIds],
  );
  const activeCollaborators = await db.query<{ user_id: string }>(
    `SELECT user_id FROM creator_collaborators
      WHERE document_id = $1 AND state = 'active' AND role IN ('owner', 'editor')`,
    [documentId],
  );
  const authorizedUploadOwners = new Set([
    creatorId,
    actorUserId,
    ...activeCollaborators.rows.map((row) => row.user_id),
  ]);
  if (isAdmin) authorizedUploadOwners.add(actorUserId);

  const byId = new Map(sourceRows.rows.map((row) => [row.id, row]));
  const sources: ResolvedClipSource[] = [];

  for (const clip of clips) {
    const ref = refByLayerId.get(clip.layerId)!;
    const row = byId.get(ref.finalizationId!);
    const storedUrl = resolveDocumentUri(document, ref.uri)!;
    const canonicalUrl = row?.canonical_url ?? row?.public_url ?? null;

    const mismatch =
      !row
      || !authorizedUploadOwners.has(row.owner_id)
      || row.status !== 'finalized'
      || (row.scope_ref_id !== null && row.scope_ref_id !== documentId)
      || !row.media_asset_id
      || !row.media_asset_status
      || (ref.mediaAssetId !== undefined && ref.mediaAssetId !== row.media_asset_id)
      || !row.content_type.toLowerCase().startsWith('video/')
      || !canonicalUrl
      || (storedUrl !== row.public_url && storedUrl !== row.canonical_url);
    if (mismatch) {
      return {
        ok: false,
        status: 422,
        error: `Media ${clip.layerId} is not bound to a finalized video upload`,
        code: 'MEDIA_RECEIPT_MISMATCH',
        layerId: clip.layerId,
      };
    }

    if (!isMediaAssetPublishable({
      status: row.media_asset_status!,
      scanStatus: row.media_asset_scan_status!,
      moderationStatus: row.media_asset_moderation_status!,
      processingStatus: row.media_asset_processing_status!,
    })) {
      const pending = [
        'created', 'upload_authorised', 'object_received', 'integrity_verified',
        'scan_pending', 'processing', 'moderation_pending',
      ].includes(row.media_asset_status!);
      return pending
        ? {
            ok: false,
            status: 425,
            error: 'Your media is still processing or awaiting review. Your draft is saved — try again when processing completes.',
            code: 'MEDIA_NOT_READY',
            layerId: clip.layerId,
          }
        : {
            ok: false,
            status: 422,
            error: 'A media source is unavailable or failed review. Check its upload status before transcribing.',
            code: 'MEDIA_UNAVAILABLE',
            layerId: clip.layerId,
          };
    }

    const allowed = new Set<string>([row.public_url]);
    if (row.canonical_url) allowed.add(row.canonical_url);
    sources.push({ clip, sourceUrl: canonicalUrl, allowedSourceUrls: allowed });
  }

  return { ok: true, sources };
}

// ── Public operations ──────────────────────────────────────────────────

const LIST_LIMIT = 50;

/**
 * An active (pending/processing) transcription older than this is treated
 * as crashed/lost and superseded by a new request. Sized well beyond the
 * worst-case job (≤12 clips × ~5 min of fetch+extract+provider timeouts)
 * so a legitimately running job is never superseded mid-flight.
 */
const STALE_ACTIVE_MS = 60 * 60 * 1000;

/**
 * POST /creator/documents/:documentId/transcriptions — validate scope,
 * dedupe against the active-scope unique index, insert the pending row.
 * The caller (route) enqueues `creator_transcription` after this returns
 * ok and handles enqueue failure by marking the row failed.
 */
export async function requestCreatorTranscription(params: {
  db: Pool;
  documentId: string;
  actorUserId: string;
  isAdmin?: boolean;
  pageId?: string;
  language?: string;
}): Promise<ServiceResult<{ transcription: CreatorTranscriptionWire; deduplicated: boolean }>> {
  const { db, documentId, actorUserId, isAdmin, pageId, language } = params;

  // Cost-bearing operation (provider spend) → editor minimum, matching the
  // publish gate. Viewers read transcriptions but cannot start new ones.
  const access = await requireDraftRole(db, documentId, actorUserId, 'editor', { isAdmin });
  if (access.status === 'not_found') {
    return { ok: false, status: 404, error: 'Document not found', code: 'CREATOR_DOCUMENT_NOT_FOUND' };
  }
  if (access.status !== 'ok') {
    return { ok: false, status: 403, error: 'Access denied — only the owner or editors can transcribe', code: 'CREATOR_DOCUMENT_FORBIDDEN' };
  }

  const docResult = await loadDocument(db, documentId);
  if (!docResult.ok) return docResult;
  const { document, creatorId } = docResult.value;

  // pageId scope: the named page must exist (a typo'd id is a client bug,
  // not "no video") — distinguish it from a page that simply has no clip.
  if (pageId !== undefined) {
    const pages = document['pages'] as unknown[];
    const pageExists = pages.some(
      (p) => isRecord(p) && (typeof p['id'] === 'string' ? p['id'] : '') === pageId,
    );
    if (!pageExists) {
      return { ok: false, status: 404, error: 'Page not found in this document', code: 'PAGE_NOT_FOUND' };
    }
  }

  const clips = findTranscribableClips(document, pageId);
  if (clips.length === 0) {
    return {
      ok: false,
      status: 422,
      error: pageId !== undefined
        ? 'The selected page has no transcribable video clip'
        : 'This document has no transcribable video clip',
      code: 'NO_TRANSCRIBABLE_VIDEO',
    };
  }

  // Fail fast when the deployment has no provider — an honest 503 beats a
  // row that can only end 'failed'.
  if (!config.openAiApiKey) {
    return {
      ok: false,
      status: 503,
      error: 'Speech-to-text is not configured on this deployment',
      code: 'TRANSCRIPTION_UNAVAILABLE',
    };
  }

  // Pre-flight the same receipt binding the worker re-checks at run time —
  // a clip whose media was never finalized fails the request synchronously
  // instead of enqueueing a job that can only fail.
  const resolved = await resolveClipMediaSources({
    db,
    document,
    clips,
    documentId,
    actorUserId,
    creatorId,
    isAdmin,
  });
  if (!resolved.ok) return resolved;

  // Dedupe against the active scope — the partial unique index is the real
  // arbiter; the SELECT gives the friendly "return the existing row" path.
  // Before deduping we supersede STALE active rows (pending/processing
  // older than STALE_ACTIVE_MS): a crashed worker or a lost BullMQ job must
  // never block re-runs forever. The UPDATE is timestamp-guarded in SQL so
  // a row that went fresh between our SELECT and UPDATE is untouched; the
  // superseded row's own job, if it still exists, no-ops on the 'failed'
  // status at run time.
  const provider = 'openai-whisper';
  const model = config.creatorTranscriptionModel;
  const staleBefore = new Date(Date.now() - STALE_ACTIVE_MS);

  for (let attempt = 0; attempt < 3; attempt++) {
    await db.query(
      `UPDATE creator_transcriptions
          SET status = 'failed', error = 'stale_active_superseded', completed_at = NOW()
        WHERE document_id = $1
          AND page_id IS NOT DISTINCT FROM $2
          AND status IN ('pending', 'processing')
          AND ((status = 'pending' AND created_at < $3)
            OR (status = 'processing' AND COALESCE(started_at, created_at) < $3))`,
      [documentId, pageId ?? null, staleBefore],
    );

    const active = await db.query<TranscriptionRow>(
      `SELECT * FROM creator_transcriptions
        WHERE document_id = $1
          AND page_id IS NOT DISTINCT FROM $2
          AND status IN ('pending', 'processing')
        ORDER BY created_at DESC
        LIMIT 1`,
      [documentId, pageId ?? null],
    );
    if (active.rows[0]) {
      return {
        ok: true,
        value: { transcription: serializeTranscription(active.rows[0]), deduplicated: true },
      };
    }

    try {
      const result = await db.query<TranscriptionRow>(
        `INSERT INTO creator_transcriptions
           (id, document_id, page_id, requested_by_user_id, status, language, provider, model)
         VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7)
         RETURNING *`,
        [`ctx_${crypto.randomUUID()}`, documentId, pageId ?? null, actorUserId, language ?? null, provider, model],
      );
      const inserted = result.rows[0];
      if (!inserted) {
        return { ok: false, status: 500, error: 'Failed to create transcription', code: 'INTERNAL_ERROR' };
      }
      return {
        ok: true,
        value: { transcription: serializeTranscription(inserted), deduplicated: false },
      };
    } catch (error) {
      // Concurrent double-submit: the partial unique index rejected this
      // insert — loop back, re-supersede, re-select, and return the winner
      // as the deduplicated result (or supersede it if it is stale).
      if ((error as { code?: string }).code !== '23505') throw error;
    }
  }

  // Pathological contention — surface an honest error rather than spinning.
  return { ok: false, status: 500, error: 'Failed to create transcription', code: 'INTERNAL_ERROR' };
}

/**
 * GET /creator/documents/:documentId/transcriptions/:transcriptionId —
 * detail with cues. The transcription must belong to the path document.
 */
export async function getCreatorTranscription(params: {
  db: Pool;
  documentId: string;
  transcriptionId: string;
  actorUserId: string;
  isAdmin?: boolean;
}): Promise<ServiceResult<{ transcription: CreatorTranscriptionWire }>> {
  const { db, documentId, transcriptionId, actorUserId, isAdmin } = params;

  const access = await requireDraftRole(db, documentId, actorUserId, 'viewer', { isAdmin });
  if (access.status === 'not_found') {
    return { ok: false, status: 404, error: 'Document not found', code: 'CREATOR_DOCUMENT_NOT_FOUND' };
  }
  if (access.status !== 'ok') {
    return { ok: false, status: 403, error: 'Access denied', code: 'CREATOR_DOCUMENT_FORBIDDEN' };
  }

  const row = await db.query<TranscriptionRow>(
    `SELECT * FROM creator_transcriptions WHERE id = $1 AND document_id = $2 LIMIT 1`,
    [transcriptionId, documentId],
  );
  const transcription = row.rows[0];
  if (!transcription) {
    return { ok: false, status: 404, error: 'Transcription not found', code: 'TRANSCRIPTION_NOT_FOUND' };
  }

  const cues = await db.query<CueRow>(
    `SELECT * FROM creator_transcription_cues
      WHERE transcription_id = $1
      ORDER BY cue_index ASC`,
    [transcriptionId],
  );

  return {
    ok: true,
    value: {
      transcription: {
        ...serializeTranscription(transcription),
        cues: cues.rows.map(serializeCue),
      },
    },
  };
}

/**
 * GET /creator/documents/:documentId/transcriptions — newest-first list,
 * bounded. Cues are never included on list rows.
 */
export async function listCreatorTranscriptions(params: {
  db: Pool;
  documentId: string;
  actorUserId: string;
  isAdmin?: boolean;
}): Promise<ServiceResult<{ transcriptions: CreatorTranscriptionWire[] }>> {
  const { db, documentId, actorUserId, isAdmin } = params;

  const access = await requireDraftRole(db, documentId, actorUserId, 'viewer', { isAdmin });
  if (access.status === 'not_found') {
    return { ok: false, status: 404, error: 'Document not found', code: 'CREATOR_DOCUMENT_NOT_FOUND' };
  }
  if (access.status !== 'ok') {
    return { ok: false, status: 403, error: 'Access denied', code: 'CREATOR_DOCUMENT_FORBIDDEN' };
  }

  const result = await db.query<TranscriptionRow>(
    `SELECT * FROM creator_transcriptions
      WHERE document_id = $1
      ORDER BY created_at DESC
      LIMIT $2`,
    [documentId, LIST_LIMIT],
  );
  return {
    ok: true,
    value: { transcriptions: result.rows.map(serializeTranscription) },
  };
}

/**
 * Mark a just-created row failed when the queue rejected the enqueue —
 * called by the route on enqueue failure so the row never pretends to be
 * runnable. Guarded to pending rows only.
 */
export async function markCreatorTranscriptionEnqueueFailed(
  db: DraftAccessQueryable,
  transcriptionId: string,
): Promise<void> {
  await db.query(
    `UPDATE creator_transcriptions
        SET status = 'failed', error = 'enqueue_failed', completed_at = NOW()
      WHERE id = $1 AND status = 'pending'`,
    [transcriptionId],
  );
}

