/**
 * Builders for the layers and documents a creator entry is seeded with.
 *
 * This module was `creator/studio/context/mediaBuilders.ts`, inside the editor's
 * context directory. What it does is construct records: the canonical full-bleed
 * media layer, the aspect-preserving box an imported image gets on a 9:16 canvas,
 * a Look product-tag layer, and a whole poster document from a batch of captured
 * clips. Its consumers are the editor context (`creator/studio/context`), the Look
 * entry transition (`creator/look/composer`) and the persistence test in this layer;
 * its inputs are a media intent and the record layer's own defaults. A thing that
 * builds documents belongs with the documents, and here it builds them from
 * `baseLayer()` and `createEmptyDocument()` instead of restating their field sets.
 *
 * The capture-intent fields (`speed`, `reversed`, `gridLayout`, `cameraEffect`,
 * `greenScreen`) are preserved onto the payload through one grammar so a capture
 * recipe survives into the document and into the media walker that uploads it.
 */
import { createStableId } from '../../../../utils/createStableId';
import { cameraEffectNodes } from '../../camera/cameraEffects';
import type { CreatorInitialMedia } from './entryMedia';
import type { CreatorLayer, MediaLayer } from './layers';
import type { CreatorDocument } from './document';
import { baseLayer } from './baseLayer';
import { POSTER_DEFAULT_ASPECT_RATIO } from './constants';
import { createEmptyDocument } from './operations';

export interface CreateMediaLayerOptions {
  /** Reuse an existing layer id (e.g. when replacing frame media). */
  id?: string;
  zIndex?: number;
  width?: number;
  height?: number;
  contentFit?: 'cover' | 'contain' | 'fill';
  /** Carry capture-time metadata (speed multiplier, camera effect) onto the
      payload so the timeline/export engine can reproduce the capture. */
  preserveCaptureMeta?: boolean;
  /** Sequential timeline window for multi-clip compositions. */
  timeRange?: { startMs: number; endMs: number };
}

/**
 * Builds a media layer in the canonical centered, full-bleed default pose.
 * Shared by entry seeding, poster frame methods and clip compositions so the
 * layer shape (defaults, payload, capture metadata) has a single source.
 */
export function createMediaLayer(
  media: Pick<CreatorInitialMedia, 'uri' | 'kind' | 'durationMs' | 'speed' | 'cameraEffect' | 'greenScreen' | 'reversed' | 'gridLayout'>,
  options: CreateMediaLayerOptions = {},
): MediaLayer {
  // The lens → effect-node bridge is the camera grammar's, the same call the live
  // viewfinder and the lens tiles compile. Writing the lens id here instead produced two
  // spellings of the same look, one for the preview and one for the document. A lens that
  // resolves no node ('none') writes no effect stack at all.
  const captureEffects = media.cameraEffect ? cameraEffectNodes(media.cameraEffect) : [];
  return {
    ...baseLayer(options.id ?? createStableId('media'), options.zIndex ?? 0),
    type: 'media',
    // A media layer fills its cell unless the caller sized it for an
    // aspect-preserving box; baseLayer's default 0.4 box is for a small object.
    width: options.width ?? 1,
    height: options.height ?? 1,
    ...(options.timeRange ? { timeRange: options.timeRange } : {}),
    payload: {
      mediaUri: media.uri,
      mediaType: media.kind,
      contentFit: options.contentFit ?? 'cover',
      videoDurationMs: media.kind === 'video' ? media.durationMs : undefined,
      opacity: 1,
      ...(options.preserveCaptureMeta && media.speed ? { speed: media.speed } : {}),
      // Boomerang's second leg — the reverse-half of a capture pair plays
      // through the existing payload.reversed pipeline end-to-end.
      ...(options.preserveCaptureMeta && media.reversed ? { reversed: true } : {}),
      // Camera layout mode — N×N collage tiling authored at capture. The
      // payload field is the same one the editor's Grid collage rail
      // writes; every renderer already evaluates it.
      ...(options.preserveCaptureMeta && media.gridLayout ? {
        gridLayout: { size: media.gridLayout.size, introMs: media.gridLayout.introMs ?? 0 },
      } : {}),
      ...(options.preserveCaptureMeta && captureEffects.length > 0 ? {
        effects: captureEffects,
      } : {}),
      // Chroma-key capture intent — same preservation grammar as
      // speed/cameraEffect so the composite recipe survives into the
      // document (and its backgroundUri uploads via the media walker).
      ...(options.preserveCaptureMeta && media.greenScreen ? {
        greenScreen: { ...media.greenScreen },
      } : {}),
    },
  };
}

/**
 * Natural source dims for aspect-preserving seeding. Returns dims only
 * when the asset was flagged `fitNatural` by a gallery picker AND carries
 * usable width/height — camera captures also carry dims but omit the flag,
 * so they keep their authored full-bleed framing. This is the gallery-vs-
 * capture gate: imported media letterboxes inside its cell/frame, captures
 * fill it.
 */
export function naturalMediaDims(
  media: Pick<CreatorInitialMedia, 'width' | 'height' | 'fitNatural'>,
): { width: number; height: number } | undefined {
  if (!media.fitNatural) return undefined;
  if (!media.width || !media.height || media.width <= 0 || media.height <= 0) return undefined;
  return { width: media.width, height: media.height };
}

/**
 * Aspect-preserving layer box for imported media on the poster (9:16)
 * canvas: the image's natural aspect fitted INSIDE the canvas, centered —
 * landscape media lands as a full-width letterboxed band, taller-than-9:16
 * media as a full-height pillarboxed column. Returns null when dims are
 * absent or the asset isn't `fitNatural` (caller keeps the default
 * full-bleed box). contentFit stays 'cover' — an aspect-matched box crops
 * nothing, and the user can still pinch/drag the layer.
 */
export function posterNaturalFitBox(
  media: Pick<CreatorInitialMedia, 'width' | 'height' | 'fitNatural'>,
): { width: number; height: number } | null {
  const dims = naturalMediaDims(media);
  if (!dims) return null;
  const imgAspect = dims.width / dims.height;
  if (imgAspect >= POSTER_DEFAULT_ASPECT_RATIO) {
    // Wider than the canvas — full width, letterboxed height.
    return { width: 1, height: POSTER_DEFAULT_ASPECT_RATIO / imgAspect };
  }
  // Taller than the canvas — full height, pillarboxed width.
  return { width: imgAspect / POSTER_DEFAULT_ASPECT_RATIO, height: 1 };
}

/** Default on-canvas size of a Look product tag authored from a listing. */
const PRODUCT_TAG_WIDTH = 0.08;
const PRODUCT_TAG_HEIGHT = 0.08;

export interface LookProductParams {
  listingId: string;
  snapshotTitle: string;
  snapshotImageUrl?: string;
  snapshotPriceGbp?: number;
  x?: number;
  y?: number;
}

/** Builds a Look product-tag layer at the requested (or centered) position. */
export function createLookProductLayer(params: LookProductParams, zIndex: number): CreatorLayer {
  return {
    ...baseLayer(createStableId('product'), zIndex),
    type: 'product',
    // baseLayer already centers the layer; only an explicit position overrides it.
    ...(params.x !== undefined ? { x: params.x } : {}),
    ...(params.y !== undefined ? { y: params.y } : {}),
    width: PRODUCT_TAG_WIDTH,
    height: PRODUCT_TAG_HEIGHT,
    payload: {
      listingId: params.listingId,
      snapshotTitle: params.snapshotTitle,
      snapshotImageUrl: params.snapshotImageUrl,
      snapshotPriceGbp: params.snapshotPriceGbp,
      availability: 'active',
      hotspotLabel: params.snapshotTitle,
    },
  };
}

/** Default clip duration an image gets in a multi-clip composition. */
const IMAGE_CLIP_DURATION_MS = 5000;

/**
 * Builds a poster composition document from a set of captured clips. Each
 * clip becomes a sequential timeline media layer on a single page; the page
 * duration is the sum of all clip durations. The document itself comes from
 * `createEmptyDocument('poster')` so a clip composition carries the same
 * canvas and metadata defaults as any other poster.
 */
export function buildClipComposition(clips: CreatorInitialMedia[]): CreatorDocument {
  let cumulativeMs = 0;

  const layers: CreatorLayer[] = clips.map((clip, i) => {
    const durationMs = clip.kind === 'video'
      ? (clip.durationMs ?? IMAGE_CLIP_DURATION_MS)
      : IMAGE_CLIP_DURATION_MS;
    const startMs = cumulativeMs;
    const endMs = cumulativeMs + durationMs;
    cumulativeMs = endMs;

    return createMediaLayer(clip, {
      zIndex: i,
      timeRange: { startMs, endMs },
      preserveCaptureMeta: true,
    });
  });

  const document = createEmptyDocument('poster');
  return {
    ...document,
    pages: [{ ...document.pages[0], durationMs: cumulativeMs, layers }],
  };
}
