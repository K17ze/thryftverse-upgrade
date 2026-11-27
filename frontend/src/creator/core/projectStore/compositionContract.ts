import {
  CreatorDocument,
  CreatorLayer,
  safeValidateDocument,
  hasFullBleedMedia,
  isDefaultBackground,
  LATEST_DOCUMENT_VERSION,
} from './composition';
import type { LookCreateBody, LookCreateTag, LookMediaEntry } from '../../../services/looksApi';
import type { PosterStoryCreateBody, PosterStoryCreateFrame, PosterStickerType } from '../../../services/postersApi';

// ── Schema version strategy ───────────────────────────────────────
export const COMPOSITION_SCHEMA_VERSION = LATEST_DOCUMENT_VERSION;

export const MIN_SUPPORTED_SCHEMA_VERSION = 1;
export const MAX_SUPPORTED_SCHEMA_VERSION = LATEST_DOCUMENT_VERSION;

import { walkMediaReferences, isLocalUri } from './mediaReferenceWalker';
import { compilePinsToKeyframes } from '../../engine/pinResolver';
import { namespaceT } from '../../../i18n/i18n';

// ── Contract validation result ────────────────────────────────────
export interface ContractValidationResult {
  valid: boolean;
  errors: string[];
  // Non-blocking warnings — the document is still publishable, but the
  // developer should be alerted to potential issues (e.g. orphaned clip
  // anchors that fall back to page-level timing).
  warnings: string[];
  sanitizedDoc?: CreatorDocument;
}

// ── Core contract validation ──────────────────────────────────────

/**
 * Validates document structure, schema, pages, layers, and supported types.
 * Does NOT reject local URIs — this is the pre-upload check used before
 * media has been uploaded to the server. Local device URIs are expected
 * at this stage (camera capture, gallery selection).
 *
 * Use this before the upload step. Use validateForPublish after upload
 * to ensure no local URIs remain.
 */
export function validateDocumentStructure(doc: CreatorDocument): ContractValidationResult {
  const errors: string[] = [];

  // 1. Schema validation via Zod
  const schemaResult = safeValidateDocument(doc);
  if (!schemaResult.success || !schemaResult.data) {
    errors.push(namespaceT('creator')('publish.validation.schemaFailed', { error: schemaResult.error ?? '' }));
    return { valid: false, errors, warnings: [] };
  }

  const validated = schemaResult.data;

  // 2. Schema version check
  if (
    validated.version < MIN_SUPPORTED_SCHEMA_VERSION ||
    validated.version > MAX_SUPPORTED_SCHEMA_VERSION
  ) {
    errors.push(namespaceT('creator')('publish.validation.unsupportedVersion', { version: validated.version, min: MIN_SUPPORTED_SCHEMA_VERSION, max: MAX_SUPPORTED_SCHEMA_VERSION }));
  }

  // 3. Document type check
  if (validated.type !== 'look' && validated.type !== 'poster') {
    errors.push(namespaceT('creator')('publish.validation.invalidType', { type: validated.type }));
  }

  // 4. Pages check
  if (validated.pages.length === 0) {
    errors.push(namespaceT('creator')('publish.validation.emptyPages'));
  }

  if (validated.type === 'look' && validated.pages.length !== 1) {
    errors.push(namespaceT('creator')('publish.validation.lookSinglePage'));
  }

  if (validated.pages.length > 10) {
    errors.push(namespaceT('creator')('publish.validation.tooManyPages'));
  }

  // 5. Look-specific: must have at least one media layer
  if (validated.type === 'look') {
    const hasMedia = validated.pages[0].layers.some((l) => l.type === 'media');
    if (!hasMedia) {
      errors.push(namespaceT('creator')('publish.validation.lookNeedsMedia'));
    }
  }

  // 6. Poster-specific: each page must have media or text content
  if (validated.type === 'poster') {
    for (const page of validated.pages) {
      const hasContent = page.layers.some(
        (l) => l.type === 'media' || l.type === 'text',
      );
      if (!hasContent) {
        errors.push(namespaceT('creator')('publish.validation.pageNeedsContent', { page: page.id }));
      }
    }
  }

  // 7. Vote layer validation
  for (const page of validated.pages) {
    for (const layer of page.layers) {
      if (layer.type === 'vote') {
        if (layer.payload.options.length < 2 || layer.payload.options.length > 4) {
          errors.push(namespaceT('creator')('publish.validation.voteOptions', { layer: layer.id }));
        }
      }
    }
  }

  // 8. Interactive layer types — every interactive sticker now projects to a
  // poster_stickers wire type (PosterStickerType) and the server renderer
  // draws it: quiz / question / countdown / emojiSlider via their
  // interaction endpoints, and link / location / hashtag / music as chips
  // (poster_stickers rows + burned raster via migration 387).
  // Decorative/visual layers (decorative, draw, gif, time, weather,
  // adjustment) are permitted without a row — they live only in the
  // compositionDocument.

  // 9. Product tags must bind a real listing. An empty listingId
  // publishes a dead 'listing' sticker — viewers can tap it but it
  // resolves to nothing (shipped templates carry placeholder product
  // layers that must be bound or removed before publish).
  for (const page of validated.pages) {
    for (const layer of page.layers) {
      if (layer.type === 'product' && !layer.payload.listingId) {
        errors.push(namespaceT('creator')('publish.validation.productNoListing', { layer: layer.id }));
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings: [],
    sanitizedDoc: errors.length === 0 ? validated : undefined,
  };
}

/**
 * Validates that every non-media layer with a `clipId` anchor refers to a
 * media layer that exists on the SAME page. Orphaned anchors (the clip was
 * deleted, split, or moved to another page) are reported as WARNING-level
 * issues — the overlay still renders at page-level timing, so publishing is
 * not blocked, but the developer should be alerted.
 *
 * Returns a list of human-readable warning strings.
 */
function validateClipAnchors(doc: CreatorDocument): string[] {
  const warnings: string[] = [];
  for (const page of doc.pages) {
    // Collect all media layer IDs on this page — these are the only valid
    // clipId targets (a clipId binds an overlay to a media clip).
    const mediaIdsOnPage = new Set<string>();
    for (const layer of page.layers) {
      if (layer.type === 'media') {
        mediaIdsOnPage.add(layer.id);
      }
    }
    for (const layer of page.layers) {
      // Media layers themselves do not anchor to other clips.
      if (layer.type === 'media') continue;
      const clipId = (layer as { clipId?: string }).clipId;
      if (!clipId) continue;
      if (!mediaIdsOnPage.has(clipId)) {
        warnings.push(
          `Layer ${layer.id} on page ${page.id}: clipId '${clipId}' does not refer to a media layer on this page — overlay will fall back to page-level timing.`,
        );
      }
    }
  }
  return warnings;
}

/**
 * Strict publication validation. Rejects local device URIs — every media
 * reference must have been uploaded and replaced with a remote URL.
 *
 * Use this AFTER upload, not before. For the pre-upload structure check,
 * use validateDocumentStructure.
 */
export function validateForPublish(doc: CreatorDocument): ContractValidationResult {
  // First run the structure validation
  const structureResult = validateDocumentStructure(doc);
  if (!structureResult.valid) {
    return structureResult;
  }

  const validated = structureResult.sanitizedDoc!;
  const errors: string[] = [];

  // Use the same reference owner as upload and receipt coverage, including
  // registry-backed backgrounds, masks and GIF still frames.
  for (const ref of walkMediaReferences(validated)) {
    if (isLocalUri(ref.uri)) {
      errors.push(namespaceT('creator')('publish.validation.localUri', { layer: ref.layerId, field: ref.field }));
    }
  }

  // Clip anchor validation — orphaned anchors are WARNING-level (the
  // overlay falls back to page-level timing, so publish is not blocked).
  const anchorWarnings = validateClipAnchors(validated);
  if (anchorWarnings.length > 0) {
    // Surface to the developer during publish so orphaned anchors are
    // visible — the overlay still renders at page-level timing.
    console.warn(
      '[compositionContract] Orphaned clip anchors detected — overlays will fall back to page-level timing:',
      anchorWarnings,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings: anchorWarnings,
    sanitizedDoc: errors.length === 0 ? validated : undefined,
  };
}

/**
 * Returns a copy of the document with the canvas background set to
 * 'transparent' when a full-bleed media layer exists and the background
 * is still the factory default. This ensures the viewer renders the
 * media as the canvas surface (no card frame around it), matching the
 * editor's "media IS the canvas" architecture.
 *
 * User-customised backgrounds (gradient, image, non-default colors) are
 * preserved — the user chose them.
 */
function withMediaAsCanvasBackground(doc: CreatorDocument): CreatorDocument {
  const hasMedia = doc.pages.some((p) => hasFullBleedMedia(p));
  if (!hasMedia || !isDefaultBackground(doc.canvas.background, doc.type)) {
    return doc;
  }
  return {
    ...doc,
    canvas: {
      ...doc.canvas,
      background: { ...doc.canvas.background, value: 'transparent' },
    },
  };
}

// ── Serialisation: CreatorDocument → Look API payload ─────────────
export function serialiseToLookPayload(doc: CreatorDocument): {
  payload: LookCreateBody;
  remixAttribution: { sourceDocumentId?: string; sourceCreatorId?: string };
} {
  if (doc.type !== 'look') {
    throw new Error(namespaceT('creator')('publish.validation.serialiseNonLook'));
  }

  const page = doc.pages[0];
  // Hidden layers are not rendered by the editor or viewer — publishing
  // them as frame media would ship content the canvas explicitly hides.
  const mediaLayers = page.layers.filter((l) => l.type === 'media' && !l.hidden);

  if (mediaLayers.length === 0) {
    throw new Error(namespaceT('creator')('publish.validation.lookMediaRequired'));
  }

  // For collage looks with multiple media layers, use the largest as primary
  const mediaLayer = mediaLayers.reduce((largest, current) => {
    const currentArea = current.width * current.height;
    const largestArea = largest.width * largest.height;
    return currentArea > largestArea ? current : largest;
  });

  // Additional media layers become carousel slides in mediaUrls. The
  // primary media layer is excluded; remaining media layers are mapped in
  // their original layer order.
  const mediaUrls: LookMediaEntry[] = mediaLayers
    .filter((l) => l.id !== mediaLayer.id)
    .map((l) => ({
      url: l.type === 'media' ? l.payload.mediaUri : '',
      mediaType: l.type === 'media' && l.payload.mediaType === 'video' ? 'video' : 'image',
      ...(l.type === 'media' && l.payload.mediaFinalizationId
        ? { mediaFinalizationId: l.payload.mediaFinalizationId }
        : {}),
      ...(l.type === 'media' && l.payload.mediaAssetId
        ? { mediaAssetId: l.payload.mediaAssetId }
        : {}),
    }));

  const tags: LookCreateTag[] = page.layers
    .filter((l) => l.type === 'product')
    .map((l) => ({
      id: l.id,
      listingId: l.type === 'product' ? l.payload.listingId : undefined,
      label: l.type === 'product' ? l.payload.snapshotTitle : '',
      x: l.x,
      y: l.y,
    }));

  const includeComposition = lookNeedsCompositionDocument(doc, page, mediaLayer);

  return {
    payload: {
      id: doc.id,
      title: doc.metadata.title || 'Untitled Look',
      caption: doc.metadata.caption,
      mediaUrl: mediaLayer.type === 'media' ? mediaLayer.payload.mediaUri : '',
      mediaFinalizationId: mediaLayer.type === 'media'
        ? mediaLayer.payload.mediaFinalizationId
        : undefined,
      mediaAssetId: mediaLayer.type === 'media'
        ? mediaLayer.payload.mediaAssetId
        : undefined,
      mediaType: mediaLayer.type === 'media' && mediaLayer.payload.mediaType === 'video'
        ? 'video'
        : 'image',
      ...(mediaUrls.length > 0 ? { mediaUrls } : {}),
      // Close Friends is not a supported audience — no graph, delivery
      // filter, or authorization exists. Old drafts using that value
      // fail closed to private rather than widening the audience.
      visibility: doc.metadata.visibility === 'closeFriends'
        ? 'private'
        : doc.metadata.visibility,
      tags,
      status: 'published',
      ...(includeComposition
        ? { compositionDocument: withMediaAsCanvasBackground(doc) }
        : {}),
    },
    remixAttribution: {
      sourceDocumentId: doc.metadata.sourceDocumentId,
      sourceCreatorId: doc.metadata.sourceCreatorId,
    },
  };
}

/**
 * Whether a look document must carry its compositionDocument: any visible
 * non-primary layer (text, shape, decorative, additional media, product,
 * mention, etc.), an authored background, or authored state on the primary
 * media. A single bare media layer with no other authored content does not
 * need the document.
 *
 * Extracted from serialiseToLookPayload so the publish command can request
 * the composition document without computing the dead frames/tags half of
 * the API payload — the server projection rebuilds those from the document.
 */
function lookNeedsCompositionDocument(
  doc: CreatorDocument,
  page: CreatorDocument['pages'][number],
  mediaLayer: CreatorLayer,
): boolean {
  const hasComposableLayers = page.layers.some(
    (l) => !l.hidden && l.id !== mediaLayer.id,
  );
  const hasAuthoredBackground = !isDefaultBackground(doc.canvas.background, doc.type)
    && doc.canvas.background.value !== 'transparent';
  const primaryMediaHasAuthoredState = mediaLayer.type === 'media' && (
    Boolean(mediaLayer.maskRef)
    || mediaLayer.opacity < 1
    || (mediaLayer.payload.opacity ?? 1) < 1
    || mediaLayer.rotation % 360 !== 0
    || mediaLayer.scale !== 1
    || mediaLayer.x !== 0.5 || mediaLayer.y !== 0.5
    || mediaLayer.width !== 1 || mediaLayer.height !== 1
    // Any non-default fit — 'contain' letterboxes and 'fill' stretches; only
    // 'cover' is the schema default a bare media layer can omit.
    || mediaLayer.payload.contentFit !== 'cover'
    || mediaLayer.payload.focalPoint !== undefined
    || mediaLayer.payload.filterId != null
    || (mediaLayer.payload.effects?.length ?? 0) > 0
    || mediaLayer.payload.speed !== undefined
    || mediaLayer.payload.speedCurve !== undefined
    || mediaLayer.payload.trimStartMs !== undefined
    || mediaLayer.payload.trimEndMs !== undefined
    || mediaLayer.payload.reversed === true
    || mediaLayer.payload.freezeFrameMs !== undefined
    || mediaLayer.payload.freezeDurationMs !== undefined
    || mediaLayer.payload.fadeInMs !== undefined
    || mediaLayer.payload.fadeOutMs !== undefined
    || mediaLayer.payload.volume !== undefined
    // Render-level recipes that only exist in the composition document —
    // without it the publish keeps the bare mediaUrl and silently drops
    // the authored tiling / motion / chroma-key.
    || mediaLayer.payload.motionEffect !== undefined
    || mediaLayer.payload.gridLayout !== undefined
    || mediaLayer.payload.greenScreen !== undefined
    || mediaLayer.payload.thumbnailUri !== undefined
    // Layer-level authored state: timeline window, keyframes, pin, clip anchor.
    || mediaLayer.timeRange !== undefined
    || (mediaLayer.keyframes?.length ?? 0) > 0
    || mediaLayer.pin !== undefined
    || mediaLayer.clipId !== undefined
  );

  return hasComposableLayers || primaryMediaHasAuthoredState || hasAuthoredBackground;
}

/**
 * The compositionDocument half of the publish serializers — nothing else.
 *
 * The publish command (buildPublishCommand) only carries
 * `compositionDocument`: the frames/stickers/tags side of
 * serialiseToPosterPayload / serialiseToLookPayload is rebuilt by the
 * server projection (createPosterProjection / createLookProjection) from
 * the stored document, so computing it client-side was dead work that
 * could drift from the server projection. This is the single source the
 * command path uses; the full payload serializers remain for the legacy
 * createPosterStory path and tests.
 */
export function serialiseCompositionDocument(
  doc: CreatorDocument,
): CreatorDocument | undefined {
  // Object pins compile to dense transform keyframes for the publish
  // payload: the backend composition renderer honors keyframes but does
  // not know `layer.pin` — the derived copy renders the glued pose
  // honestly instead of silently dropping the pin. The stored draft
  // keeps `pin` untouched (compile returns a new document).
  if (doc.type === 'poster') {
    return compilePinsToKeyframes(withMediaAsCanvasBackground(doc));
  }
  if (doc.type === 'look') {
    const page = doc.pages[0];
    const mediaLayers = page.layers.filter((l) => l.type === 'media' && !l.hidden);
    if (mediaLayers.length === 0) return undefined;
    const mediaLayer = mediaLayers.reduce((largest, current) => {
      const currentArea = current.width * current.height;
      const largestArea = largest.width * largest.height;
      return currentArea > largestArea ? current : largest;
    });
    return lookNeedsCompositionDocument(doc, page, mediaLayer)
      ? compilePinsToKeyframes(withMediaAsCanvasBackground(doc))
      : undefined;
  }
  return undefined;
}

// ── Serialisation: CreatorDocument → Poster Story API payload ─────
export function serialiseToPosterPayload(doc: CreatorDocument): {
  payload: PosterStoryCreateBody;
  remixAttribution: { sourceDocumentId?: string; sourceCreatorId?: string };
} {
  if (doc.type !== 'poster') {
    throw new Error(namespaceT('creator')('publish.validation.serialiseNonPoster'));
  }

  // The frames array is the transport record, declared once in services/postersApi.ts.
  // (A second copy of this record lived in creator/publish/publishTypes.ts with thirteen
  // optional fields the only producer never filled; nothing imported it. If per-frame timeline
  // operations are ever sent through the create body, extend PosterStoryCreateFrame there and
  // check the endpoint accepts them - not here.)
  const frames: PosterStoryCreateFrame[] = doc.pages.map((page, i) => {
    const mediaLayer = page.layers.find((l) => l.type === 'media' && !l.hidden);
    const isCaptionLayer = (l: CreatorLayer) =>
      l.type === 'text' && (l.payload.isCaption === true || l.id.startsWith('caption_'));
    const textLayer = page.layers.find(isCaptionLayer);

    return {
      id: page.id,
      mediaType: mediaLayer?.type === 'media'
        ? mediaLayer.payload.mediaType
        : 'text',
      mediaUrl: mediaLayer?.type === 'media'
        ? mediaLayer.payload.mediaUri
        : undefined,
      mediaFinalizationId: mediaLayer?.type === 'media'
        ? mediaLayer.payload.mediaFinalizationId
        : undefined,
      mediaAssetId: mediaLayer?.type === 'media'
        ? mediaLayer.payload.mediaAssetId
        : undefined,
      caption: textLayer?.type === 'text'
        ? textLayer.payload.text
        : '',
      durationMs: page.durationMs ?? 5000,
      sortOrder: i,
      stickers: page.layers
        .filter((l) => l.type !== 'media' && !l.hidden && !isCaptionLayer(l))
        .map((l, si) => {
          const stickerType = mapLayerTypeToStickerType(l.type);
          if (stickerType === null) return null; // no backend projection — lives only in compositionDocument
          return {
            id: l.id,
            type: stickerType,
            x: l.x,
            y: l.y,
            scale: l.scale,
            rotation: l.rotation,
            payload: extractStickerPayload(l),
            sortOrder: si,
          };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null),
    };
  });

  return {
    payload: {
      id: doc.id,
      // The Poster API currently has no close-friends graph projection. Old
      // drafts using that value fail closed to private rather than widening
      // their audience or sending a contract-invalid value.
      audience: doc.metadata.visibility === 'closeFriends'
        ? 'private'
        : doc.metadata.visibility,
      allowReplies: doc.metadata.allowReplies,
      allowReactions: doc.metadata.allowReactions,
      expiresInHours: doc.metadata.expiresInHours ?? 24,
      posterMode: doc.type,
      frames,
      // Persist the full versioned composition document so the viewer can
      // render the exact authored result (WYSIWYG) instead of reconstructing
      // from the narrowed frame/sticker contract.
      compositionDocument: withMediaAsCanvasBackground(doc),
    },
    remixAttribution: {
      sourceDocumentId: doc.metadata.sourceDocumentId,
      sourceCreatorId: doc.metadata.sourceCreatorId,
    },
  };
}

// ── Helpers ───────────────────────────────────────────────────────
function mapLayerTypeToStickerType(
  type: string,
): PosterStickerType | null {
  switch (type) {
    case 'text': return 'text';
    case 'mention': return 'mention';
    case 'product': return 'listing';
    case 'look': return 'look';
    case 'vote': return 'style_vote';
    // Interactive stickers with a backend projection — the poster_stickers
    // rows these emit back the poll-vote / quiz-vote / answer endpoints and
    // the viewers' tap targets. Mirrors the server's
    // posterStickerTypeForLayer (creatorPublicationService.ts).
    case 'quiz': return 'quiz';
    case 'question': return 'question';
    case 'countdown': return 'countdown';
    case 'emojiSlider': return 'emojiSlider';
    // Chip stickers — the backend renderer draws all four (migration 387
    // admits the poster_stickers types) and the rows carry the payload the
    // viewer needs: url/ctaText, placeName, tag, and the music track +
    // audio previewUrl.
    case 'link': return 'link';
    case 'location': return 'location';
    case 'hashtag': return 'hashtag';
    case 'music': return 'music';
    // Layer types with no backend sticker projection return null:
    // decorative/visual (decorative, draw, gif, time, weather, adjustment)
    // — permitted at publish, live only in compositionDocument for
    // WYSIWYG rendering.
    default: return null;
  }
}

function extractStickerPayload(layer: CreatorLayer): Record<string, unknown> {
  const p = layer.payload as Record<string, unknown>;
  switch (layer.type) {
    case 'vote': {
      return {
        question: p.question,
        options: p.options,
      };
    }
    case 'question': {
      // The editor stores the prompt under `prompt`; the wire contract
      // (viewers, /poster-stickers/:id/answer) reads `question`. Emit both
      // so the sticker row round-trips through the document adapter.
      return { ...p, question: p.question ?? p.prompt };
    }
    case 'countdown': {
      // The editor stores the target under `endDateTime`; the wire
      // contract (PosterStickerLayer, viewerAdapters) reads `targetDate`.
      return { ...p, targetDate: p.targetDate ?? p.endDateTime };
    }
    default:
      return p;
  }
}

// ── Duplicate submission guard ─────────────────────────────────────
export class PublishGuard {
  private inFlight = false;
  private completedId: string | null = null;

  begin(documentId: string): boolean {
    if (this.inFlight) return false;
    if (this.completedId === documentId) return false;
    this.inFlight = true;
    return true;
  }

  complete(documentId: string): void {
    this.inFlight = false;
    this.completedId = documentId;
  }

  fail(): void {
    this.inFlight = false;
  }

  reset(): void {
    this.inFlight = false;
    this.completedId = null;
  }

  get isInFlight(): boolean {
    return this.inFlight;
  }
}
