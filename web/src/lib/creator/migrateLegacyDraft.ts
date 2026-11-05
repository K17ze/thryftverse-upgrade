import type { CreatorDocument, CreatorDocumentInput, CreatorDraft } from '@/lib/api/services/creator';
import { readDraftReceipt } from '@/lib/creator/draftReceipts';

/** Lift a legacy look/poster draft into the canonical document without
 * changing its ID or discarding authoring data. Legacy rows remain intact as
 * a recovery source until their canonical publication succeeds. */
export function canonicalDocumentFromLegacyDraft(draft: CreatorDraft): CreatorDocumentInput {
  const idPart = draft.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const posterReceipt = draft.kind === 'poster' ? readDraftReceipt(draft.id) : null;
  const finalizationId = draft.kind === 'poster'
    ? posterReceipt?.finalizationId ?? draft.mediaFinalizationId
    : draft.mediaFinalizationId;
  const assetId = draft.kind === 'poster'
    ? posterReceipt?.mediaAssetId ?? draft.mediaAssetId
    : draft.mediaAssetId;
  const mediaType = posterReceipt?.mediaType ?? draft.mediaType;
  const layers: CreatorDocument['pages'][number]['layers'] = [];
  if (draft.mediaUrl) {
    layers.push({
      id: `${idPart}_media`, type: 'media', x: 0.5, y: 0.5, width: 1, height: 1,
      scale: 1, rotation: 0, zIndex: 0, opacity: 1,
      payload: { mediaUri: draft.mediaUrl, mediaType, contentFit: 'cover',
        ...(finalizationId ? { mediaFinalizationId: finalizationId } : {}),
        ...(assetId ? { mediaAssetId: assetId } : {}),
        ...(!finalizationId ? { legacyDraftNeedsReupload: true } : {}),
      },
    });
  }
  if (draft.kind === 'poster') {
    if (draft.caption) layers.push({ id: `${idPart}_caption`, type: 'text', x: 0.5, y: 0.82, width: 0.88, height: 0.16, scale: 1, rotation: 0, zIndex: 2, opacity: 1,
      payload: { text: draft.caption, textStyle: 'clean', alignment: 'left', fontSize: 28, color: '#ffffff', isCaption: true, legacyDraftCaption: true } });
  } else {
    for (const tag of draft.tags) {
      // Legacy look tags were allowed to be visual pins without a linked
      // listing. Preserve those as an ordinary text layer instead of
      // emitting an invalid product layer with an empty listing ID.
      if (tag.listingId) layers.push({ id: `${idPart}_tag_${tag.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`, type: 'product', x: tag.x, y: tag.y, width: 0.12, height: 0.12, scale: 1, rotation: 0, zIndex: 4, opacity: 1,
        payload: { listingId: tag.listingId, snapshotTitle: tag.label ?? '', availability: 'active', legacyTagId: tag.id } });
      else if (tag.label) layers.push({ id: `${idPart}_tag_${tag.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`, type: 'text', x: tag.x, y: tag.y, width: 0.24, height: 0.12, scale: 1, rotation: 0, zIndex: 4, opacity: 1,
        payload: { text: tag.label, textStyle: 'clean', alignment: 'center', legacyTagId: tag.id } });
    }
  }
  const document: Record<string, unknown> = {
    id: draft.id, type: draft.kind, version: 1,
    canvas: { aspectRatio: draft.kind === 'poster' ? 9 / 16 : 4 / 5, background: { type: 'color', value: draft.kind === 'poster' ? '#1a1a1a' : '#000000' } },
    pages: [{ id: `${idPart}_page_1`, durationMs: 5000, layers }],
    metadata: draft.kind === 'poster'
      ? { title: '', caption: '', visibility: 'public', expiresInHours: draft.expiryHours, allowReplies: true, allowReactions: true }
      : { title: draft.title, caption: draft.caption, visibility: draft.visibility },
    // Deterministic migration metadata keeps the request fingerprint stable
    // across a lost create response and a later resume attempt.
    legacyDraft: { kind: draft.kind, id: draft.id, createdAt: draft.createdAt ?? null, migrationVersion: 1 },
  };
  return document as unknown as CreatorDocumentInput;
}
