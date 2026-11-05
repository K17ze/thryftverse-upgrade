import type { Pool } from 'pg';
import { requireDraftRole } from '../lib/creatorDocumentAccess.js';
import { isMediaAssetPublishable } from '../lib/mediaLifecycle.js';
import { extractMediaReferences } from './creatorPublicationService.js';
import { renderCompositionVideoSequence } from '../lib/media/compositionVideoSequence.js';

export type CreatorDocumentVideoExportResult =
  | { ok: true; buffer: Buffer; contentType: 'video/mp4'; durationMs: number }
  | { ok: false; status: number; error: string; code: string };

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

function normalizeRegistryRefs(doc: unknown): unknown {
  if (!isRecord(doc)) return doc;
  const registry = isRecord(doc['assetRegistry']) ? doc['assetRegistry'] : {};
  const visit = (value: unknown): unknown => {
    if (typeof value === 'string' && isRecord(registry[value]) && typeof registry[value]!['uri'] === 'string') {
      return registry[value]!['uri'];
    }
    if (Array.isArray(value)) return value.map(visit);
    if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, visit(child)]));
    return value;
  };
  return visit(doc);
}

function expectedContentPrefix(doc: unknown, layerId: string, role: string): string {
  if (role === 'music-audio') return 'audio/';
  if (role !== 'primary') return 'image/';
  if (!isRecord(doc) || !Array.isArray(doc['pages'])) return 'image/';
  for (const page of doc['pages']) {
    if (!isRecord(page) || !Array.isArray(page['layers'])) continue;
    const layer = page['layers'].find((item) => isRecord(item) && item['id'] === layerId);
    if (!isRecord(layer)) continue;
    const payload = isRecord(layer['payload']) ? layer['payload'] : {};
    return payload['mediaType'] === 'video' ? 'video/' : 'image/';
  }
  return 'image/';
}

/**
 * Authorize and render one canonical saved creator document as a stitched MP4.
 * The request supplies no document payload, source URL, or receipt list: all
 * inputs come from the owner-scoped server document and finalized media rows.
 */
export async function renderCreatorDocumentVideoExport(params: {
  db: Pool;
  documentId: string;
  actorUserId: string;
  isAdmin?: boolean;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}): Promise<CreatorDocumentVideoExportResult> {
  const { db, documentId, actorUserId } = params;
  const access = await requireDraftRole(db, documentId, actorUserId, 'viewer', { isAdmin: params.isAdmin });
  if (access.status === 'not_found') return { ok: false, status: 404, error: 'Document not found', code: 'CREATOR_DOCUMENT_NOT_FOUND' };
  if (access.status !== 'ok') return { ok: false, status: 403, error: 'Access denied', code: 'CREATOR_DOCUMENT_FORBIDDEN' };

  const documentResult = await db.query<{ document_json: string }>(
    `SELECT document_json::text AS document_json FROM creator_documents WHERE id = $1 LIMIT 1`,
    [documentId],
  );
  if (!documentResult.rows[0]) return { ok: false, status: 404, error: 'Document not found', code: 'CREATOR_DOCUMENT_NOT_FOUND' };
  let document: unknown;
  try { document = JSON.parse(documentResult.rows[0].document_json); }
  catch { return { ok: false, status: 422, error: 'The saved draft is not valid JSON', code: 'CREATOR_DOCUMENT_INVALID' }; }
  if (!isRecord(document) || !Array.isArray(document['pages']) || document['pages'].length === 0) {
    return { ok: false, status: 422, error: 'The saved draft has no renderable pages', code: 'CREATOR_DOCUMENT_INVALID' };
  }

  const refs = extractMediaReferences(document);
  if (refs.some((ref) => !ref.finalizationId || !resolveDocumentUri(document, ref.uri))) {
    return { ok: false, status: 422, error: 'Every export media source must have a finalized upload receipt', code: 'MEDIA_RECEIPT_MISSING' };
  }
  const finalizationIds = [...new Set(refs.map((ref) => ref.finalizationId!))];
  const sourceRows = finalizationIds.length
    ? await db.query<FinalizedSourceRow>(
      `SELECT f.id, f.owner_id, f.public_url, a.canonical_url, f.content_type, f.status,
              f.scope_ref_id, f.media_asset_id, a.status AS media_asset_status,
              a.processing_status AS media_asset_processing_status,
              a.scan_status AS media_asset_scan_status,
              a.moderation_status AS media_asset_moderation_status
         FROM upload_finalizations f
         LEFT JOIN media_assets a ON a.id = f.media_asset_id
        WHERE f.id = ANY($1::text[])`,
      [finalizationIds],
    )
    : { rows: [] as FinalizedSourceRow[] };
  const activeCollaborators = finalizationIds.length
    ? await db.query<{ user_id: string }>(
      `SELECT user_id FROM creator_collaborators
        WHERE document_id = $1 AND state = 'active' AND role IN ('owner', 'editor')`,
      [documentId],
    )
    : { rows: [] as Array<{ user_id: string }> };
  const authorizedUploadOwners = new Set([access.creatorId, actorUserId, ...activeCollaborators.rows.map((row) => row.user_id)]);
  const byId = new Map(sourceRows.rows.map((row) => [row.id, row]));
  const mediaUrlsByLayerId = new Map<string, string>();
  const allowedSourceUrls = new Set<string>();
  for (const ref of refs) {
    const row = byId.get(ref.finalizationId!);
    const storedUrl = resolveDocumentUri(document, ref.uri);
    const canonicalUrl = row?.canonical_url ?? row?.public_url;
    const expectedPrefix = expectedContentPrefix(document, ref.layerId, ref.role);
    if (!row || !authorizedUploadOwners.has(row.owner_id) || row.status !== 'finalized'
      || (row.scope_ref_id !== null && row.scope_ref_id !== documentId)
      || !row.media_asset_id || !row.media_asset_status
      || (ref.mediaAssetId && ref.mediaAssetId !== row.media_asset_id)
      || !row.content_type.toLowerCase().startsWith(expectedPrefix)
      || !canonicalUrl
      || (storedUrl !== row.public_url && storedUrl !== row.canonical_url)) {
      return { ok: false, status: 422, error: `Media ${ref.layerId} is not bound to a finalized upload`, code: 'MEDIA_RECEIPT_MISMATCH' };
    }
    if (!isMediaAssetPublishable({
        status: row.media_asset_status,
        scanStatus: row.media_asset_scan_status,
        moderationStatus: row.media_asset_moderation_status,
        processingStatus: row.media_asset_processing_status,
      })) {
      const pending = ['created', 'upload_authorised', 'object_received', 'integrity_verified', 'scan_pending', 'processing', 'moderation_pending'].includes(row.media_asset_status);
      return pending
        ? { ok: false, status: 425, error: 'Your media is still processing or awaiting review. Your draft is saved. Try exporting again when processing completes.', code: 'MEDIA_NOT_READY' }
        : { ok: false, status: 422, error: 'A media source is unavailable or failed review. Check its upload status before exporting again.', code: 'MEDIA_UNAVAILABLE' };
    }
    allowedSourceUrls.add(row.public_url);
    if (row.canonical_url) allowedSourceUrls.add(row.canonical_url);
    if (ref.role === 'primary' || ref.role === 'music-audio') mediaUrlsByLayerId.set(ref.layerId, canonicalUrl);
  }

  const rendered = await renderCompositionVideoSequence(normalizeRegistryRefs(document), {
    mediaUrlsByLayerId,
    allowedSourceUrls,
    onProgress: params.onProgress,
    signal: params.signal,
  });
  if (!rendered?.buffer || rendered.contentType !== 'video/mp4' || !rendered.durationMs) {
    return { ok: false, status: 422, error: 'The saved draft could not be rendered as a complete video', code: 'CREATOR_VIDEO_EXPORT_FAILED' };
  }
  return { ok: true, buffer: rendered.buffer, contentType: 'video/mp4', durationMs: rendered.durationMs };
}
