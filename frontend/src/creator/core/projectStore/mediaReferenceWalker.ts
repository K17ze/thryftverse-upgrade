import type { CreatorDocument } from './composition';
import { backgroundImageUri, resolveAssetUri } from '../../../../modules/thryft-media-export/src/imageResources';

/**
 * A media-bearing field discovered while walking a composition document.
 * Each reference maps a (layerId, field) pair to a URI and its associated
 * finalization/asset evidence from the document payload.
 *
 * This is the client-side mirror of the server's `extractMediaReferences`
 * walker (backend/api/src/services/creatorPublicationService.ts). The two must
 * stay in lockstep — any media-bearing field the server walks must also
 * be walked here, or `validateMediaCoverage` rejects with
 * MEDIA_COVERAGE_MISMATCH.
 */
export interface MediaReference {
  layerId: string;
  /** The document field that carries the URI ('mediaUri', 'thumbnailUri', 'snapshotImageUrl'). */
  field: string;
  uri: string;
  finalizationId?: string;
  mediaAssetId?: string;
  mediaType: 'image' | 'video' | 'audio';
  /**
   * The expectedMedia role that corresponds to this field. Must match the
   * server's role string exactly — coverage is keyed on (layerId, role).
   */
  role: string;
}

/** Synthetic layer id for the document-scoped canvas background ref —
 *  must match the server walker's key exactly (coverage is (layerId, role)). */
export const CANVAS_LAYER_ID = '__canvas__';

const LOCAL_URI_PREFIXES = [
  'file://',
  'ph://',
  'asset://',
  'data:',
  // Browser file pickers expose session-scoped object URLs. They are valid
  // upload sources while the page is alive, but must be uploaded before
  // publication (and cannot be treated as remote media).
  'blob:',
  'content://',
  'assets-library://',
];

export function isLocalUri(uri: string): boolean {
  return LOCAL_URI_PREFIXES.some((prefix) => uri.slice(0, prefix.length).toLowerCase() === prefix);
}

/**
 * Walk every page and every layer in a composition document and extract
 * every media-bearing reference.
 *
 * Media-bearing fields by layer type (mirrors the server walker):
 *  - media:   mediaUri    (role: 'primary')    → mediaFinalizationId / mediaAssetId
 *             thumbnailUri (role: 'thumbnail') → thumbnailFinalizationId / thumbnailMediaAssetId
 *  - product: snapshotImageUrl (role: 'product-snapshot') → snapshotMediaFinalizationId / snapshotMediaAssetId
 *  - look:    snapshotImageUrl (role: 'look-snapshot')    → snapshotMediaFinalizationId / snapshotMediaAssetId
 *  - music:   previewUrl (role: 'music-audio')   → previewFinalizationId / previewMediaAssetId
 *             artworkUrl (role: 'music-artwork') → artworkFinalizationId / artworkMediaAssetId
 *
 * Non-media layers (text, mention, vote, quiz, etc.) produce no references.
 */
export function walkMediaReferences(doc: CreatorDocument): MediaReference[] {
  const refs: MediaReference[] = [];

  // Canvas background image — document-scoped, keyed under the fixed
  // '__canvas__' layer id. Mirrors the server walker's canvas entry.
  const bg = doc.canvas?.background;
  if (
    (bg?.type === 'image' || bg?.type === 'blur')
    && (typeof bg.value === 'string' || bg.mediaFinalizationId || bg.mediaAssetId)
  ) {
    refs.push({
      layerId: CANVAS_LAYER_ID,
      field: 'backgroundValue',
      uri: backgroundImageUri(doc) ?? '',
      finalizationId: bg.mediaFinalizationId,
      mediaAssetId: bg.mediaAssetId,
      mediaType: 'image',
      role: 'canvas-background',
    });
  }

  for (const page of doc.pages) {
    for (const layer of page.layers) {
      // Alpha mask (cutout) — a base-level ref on ANY layer type. The
      // mask PNG is a media-bearing asset that must upload + render
      // with the layer. Mirrors the server walker's 'mask' entry.
      if (layer.maskRef || layer.maskFinalizationId || layer.maskMediaAssetId) {
        refs.push({
          layerId: layer.id,
          field: 'maskRef',
          uri: layer.maskRef ? resolveAssetUri(layer.maskRef, doc.assetRegistry) : '',
          finalizationId: layer.maskFinalizationId,
          mediaAssetId: layer.maskMediaAssetId,
          mediaType: 'image',
          role: 'mask',
        });
      }
      if (layer.type === 'media') {
        // Primary media
        if (layer.payload.mediaUri || layer.payload.mediaFinalizationId || layer.payload.mediaAssetId) {
          refs.push({
            layerId: layer.id,
            field: 'mediaUri',
            uri: layer.payload.mediaUri ?? '',
            finalizationId: layer.payload.mediaFinalizationId,
            mediaAssetId: layer.payload.mediaAssetId,
            mediaType: layer.payload.mediaType ?? 'image',
            role: 'primary',
          });
        }
        // Thumbnail (video poster image)
        if (layer.payload.thumbnailUri || layer.payload.thumbnailFinalizationId || layer.payload.thumbnailMediaAssetId) {
          refs.push({
            layerId: layer.id,
            field: 'thumbnailUri',
            uri: layer.payload.thumbnailUri ?? '',
            finalizationId: layer.payload.thumbnailFinalizationId,
            mediaAssetId: layer.payload.thumbnailMediaAssetId,
            mediaType: 'image',
            role: 'thumbnail',
          });
        }
        // Green-screen background — the chroma-key backdrop image is a
        // separate media-bearing asset that must upload + bind a receipt
        // like the primary media. Mirrors the server walker's
        // 'green-screen-background' entry (coverage is (layerId, role)).
        if (
          layer.payload.greenScreen?.backgroundUri
          || layer.payload.greenScreenBackgroundFinalizationId
          || layer.payload.greenScreenBackgroundMediaAssetId
        ) {
          refs.push({
            layerId: layer.id,
            field: 'greenScreenBackgroundUri',
            uri: layer.payload.greenScreen?.backgroundUri ?? '',
            finalizationId: layer.payload.greenScreenBackgroundFinalizationId,
            mediaAssetId: layer.payload.greenScreenBackgroundMediaAssetId,
            mediaType: 'image',
            role: 'green-screen-background',
          });
        }
      } else if (layer.type === 'gif') {
        if (layer.payload.stillUrl || layer.payload.stillFinalizationId || layer.payload.stillMediaAssetId) {
          refs.push({ layerId: layer.id, field: 'stillUrl', role: 'gif-still',
            uri: layer.payload.stillUrl ?? '', mediaType: 'image',
            finalizationId: layer.payload.stillFinalizationId,
            mediaAssetId: layer.payload.stillMediaAssetId });
        }
      } else if (layer.type === 'music') {
        // Track audio — the file the viewer plays for the music sticker.
        // Mirrors the server walker's 'music-audio' entry.
        if (layer.payload.previewUrl || layer.payload.previewFinalizationId || layer.payload.previewMediaAssetId) {
          refs.push({
            layerId: layer.id,
            field: 'previewUrl',
            uri: layer.payload.previewUrl ?? '',
            finalizationId: layer.payload.previewFinalizationId,
            mediaAssetId: layer.payload.previewMediaAssetId,
            mediaType: 'audio',
            role: 'music-audio',
          });
        }
        // Cover art on the music chip. Mirrors 'music-artwork'.
        if (layer.payload.artworkUrl || layer.payload.artworkFinalizationId || layer.payload.artworkMediaAssetId) {
          refs.push({
            layerId: layer.id,
            field: 'artworkUrl',
            uri: layer.payload.artworkUrl ?? '',
            finalizationId: layer.payload.artworkFinalizationId,
            mediaAssetId: layer.payload.artworkMediaAssetId,
            mediaType: 'image',
            role: 'music-artwork',
          });
        }
      } else if (layer.type === 'product') {
        if (layer.payload.snapshotImageUrl || layer.payload.snapshotMediaFinalizationId || layer.payload.snapshotMediaAssetId) {
          refs.push({
            layerId: layer.id,
            field: 'snapshotImageUrl',
            uri: layer.payload.snapshotImageUrl ?? '',
            finalizationId: layer.payload.snapshotMediaFinalizationId,
            mediaAssetId: layer.payload.snapshotMediaAssetId,
            mediaType: 'image',
            role: 'product-snapshot',
          });
        }
      } else if (layer.type === 'look') {
        if (layer.payload.snapshotImageUrl || layer.payload.snapshotMediaFinalizationId || layer.payload.snapshotMediaAssetId) {
          refs.push({
            layerId: layer.id,
            field: 'snapshotImageUrl',
            uri: layer.payload.snapshotImageUrl ?? '',
            finalizationId: layer.payload.snapshotMediaFinalizationId,
            mediaAssetId: layer.payload.snapshotMediaAssetId,
            mediaType: 'image',
            role: 'look-snapshot',
          });
        }
      }
    }
  }

  return refs;
}

// ── Recovery media identity ─────────────────────────────────────────
// Snapchat's snap_editor_recovery validates the saved document against
// the session's incoming media before restoring ("Recovery media
// doesn't match incoming media") so a stale model can never hijack a
// session built from different source media.

/**
 * The media identity of a recovery candidate — the set of source-media
 * URIs the document was built against. Only acquisition-level refs
 * identify a session: primary media layers and the canvas background.
 * Derived artifacts (thumbnails, masks, gif stills) and catalog
 * snapshots (product/look) are not session media.
 */
export function documentRecoveryMediaUris(doc: CreatorDocument): Set<string> {
  const uris = new Set<string>();
  for (const ref of walkMediaReferences(doc)) {
    if ((ref.role === 'primary' || ref.role === 'canvas-background') && ref.uri) {
      uris.add(ref.uri);
    }
  }
  return uris;
}

/**
 * Media-identity validation: a recovery model is restored only onto a
 * session built from the same source media. Every incoming URI must be
 * represented in the recovered document's media identity — media added
 * during editing is allowed (the model still belongs to this session's
 * source media), but any incoming URI the model never saw proves it was
 * captured from a different acquisition.
 *
 * `resolveSourceUri` maps a project-owned URI back to its acquisition
 * URI (`ProjectAssetEntry.sourceUri`): persisted drafts rewrite layer
 * URIs into project storage, so both the owned path and its source are
 * valid identities for the same media.
 *
 * With no incoming media there is nothing to mismatch — the check is
 * vacuously true (draft-list opens, template sessions).
 */
export function recoveryMediaMatches(
  recovered: CreatorDocument,
  incomingUris: readonly string[],
  resolveSourceUri?: (ownedUri: string) => string | undefined,
): boolean {
  if (incomingUris.length === 0) return true;
  const identity = documentRecoveryMediaUris(recovered);
  const expanded = new Set<string>(identity);
  if (resolveSourceUri) {
    for (const uri of identity) {
      const source = resolveSourceUri(uri);
      if (source) expanded.add(source);
    }
  }
  return incomingUris.every((uri) => expanded.has(uri));
}
