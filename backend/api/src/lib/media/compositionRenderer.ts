/**
 * Server-side composition renderer (P0-8).
 *
 * Reads a `composition_document` (the CreatorDocument JSONB the frontend
 * already sends) and burns the authored layers — crop, focal point,
 * filters/adjustments, text, stickers — into a single flattened image using
 * the existing `sharp` pipeline. The rendered image replaces the source
 * upload as the canonical `media_url` so feed/carousel discovery surfaces
 * show the authored composition rather than the raw source.
 *
 * Image compositions are rendered fully. Video compositions burn authored
 * trim and speed edits into an MP4 via FFmpeg; a plain video with no edits
 * (or any render failure) falls back to the source URL.
 *
 * The renderer is defensive by contract: a malformed document, an
 * unreachable source, or any render error returns `null` so the
 * publication flow rejects non-trivial edits instead of publishing a
 * partial or unedited result.
 *
 * @packageDocumentation
 */

import { randomUUID } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { renderAuthoredText } from './creatorTextRenderer.js';
import { renderDrawingLayer } from './drawingRenderer.js';
import { svgSolidColor } from './svgSolidColor.js';
import { logger } from '../logger.js';
import { fetchPinnedRemoteMedia } from '../safeRemoteMediaFetch.js';
import { runFfmpeg, runFfmpegStreaming } from './ffmpeg.js';
import { StreamingMultipartUpload } from './streamingUpload.js';
import { probeMedia } from './ffprobe.js';
import {
  evaluateKeyframes,
  layerHasKeyframes,
  parseKeyframes,
  samplePropertyTrack,
  samplesToStaircaseExpr,
  type ParsedKeyframe,
} from './keyframeEvaluator.js';

/** The sharp pipeline instance type (avoids relying on the sharp namespace). */
type SharpPipeline = ReturnType<typeof sharp>;
/** The metadata object returned by `sharp#metadata()`. */
type SharpMetadata = Awaited<ReturnType<SharpPipeline['metadata']>>;

export interface RenderedComposition {
  /**
   * Rendered bytes. Absent when the render streamed straight to S3
   * (`streamOutput`) — in that case `url`/`sizeBytes` are set instead.
   */
  buffer?: Buffer;
  contentType: string;
  width: number;
  height: number;
  /** Canonical object URL when the render was streamed to storage. */
  url?: string;
  /** Delivered byte size when the render was streamed to storage. */
  sizeBytes?: number;
  /** Output duration of a rendered video, in ms (video paths only). */
  durationMs?: number;
}

export interface RenderCompositionOptions {
  /** Page index to render (defaults to the cover page). */
  pageIndex?: number;
  /**
   * Optional progress callback receiving a 0–1 fraction. Currently used by
   * the video render path (FFmpeg burn-in); the image path does not report
   * progress.
   */
  onProgress?: (fraction: number) => void;
  /**
   * Stream the video transcode's output into S3 multipart parts while
   * FFmpeg is still encoding (transcode-upload overlap). The output uses
   * fragmented MP4 (`frag_keyframe+empty_moov`) because a pipe output is
   * append-only — classic `+faststart` moov relocation can't stream.
   * Only applies to the video transcode path; remux/trivial and image
   * renders keep the buffered path.
   */
  streamOutput?: {
    objectKey: string;
    contentType: string;
    cacheControl?: string;
  };
  /**
   * Receipt-bound remote URLs the renderer may fetch. Every remote URL the
   * document references — primary/secondary mediaUri, maskRef, gif stillUrl,
   * canvas image background — must appear in this set or the fetch is
   * REFUSED (never fetched unpinned). The publication flow builds the set
   * from `expectedMedia[].suppliedUrl`, which the transaction later proves
   * equals a finalized upload's public/canonical URL (P0.6 coverage). When
   * omitted the set defaults to `{ sourceMediaUrl }` — fail closed.
   */
  allowedSourceUrls?: ReadonlySet<string>;
}

// ── Defensive document types ───────────────────────────────────────────
// The canonical CreatorDocument schema lives on the frontend (Zod
// discriminated union of 20 layer types). The backend does not import it;
// instead it parses defensively so an unknown/forward-compatible layer
// type degrades gracefully rather than failing the render.

interface EffectNode {
  type: string;
  exposure?: number;
  contrast?: number;
  saturation?: number;
  temperature?: number;
  tint?: number;
  fade?: number;
  vignette?: number;
  sharpness?: number;
  highlights?: number;
  shadows?: number;
  amount?: number;
  radius?: number;
  id?: string;
  /** Baked render recipe for registry (`ai:`) effects — matrix/adjust/
   *  blur/grain/vignette nodes authored at intensity 1. Present when the
   *  filter id is not one of the named preset matrices. */
  recipe?: unknown[];
  /** Raw 4×5 matrix for recipe `matrix` nodes. */
  matrix?: number[];
}

interface CompositionLayer {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  rotation: number;
  zIndex: number;
  hidden: boolean;
  opacity: number;
  /**
   * Timed overlay window (page-clip-relative ms) from BaseLayerSchema.
   * When present, the overlay is only visible while the output clock is
   * inside [startMs, endMs). Burned into video renders via FFmpeg
   * `enable='between(t,…)'` gating on drawtext/overlay filters.
   */
  timeRange?: { startMs: number; endMs: number };
  /**
   * Authored animation keyframes (position/scale/rotation/opacity) from
   * BaseLayerSchema. Burned into video renders via per-frame `between(t,…)`
   * staircase expressions sampled at the output frame rate — frame-exact
   * parity with the preview evaluator.
   */
  keyframes?: ParsedKeyframe[];
  /** URI of the alpha-mask PNG for true cutout (BaseLayerSchema.maskRef). */
  maskRef?: string;
  payload: Record<string, unknown>;
}

interface CompositionPage {
  id: string;
  layers: CompositionLayer[];
}

interface CompositionBackground {
  type: string;
  value: string;
  secondaryValue?: string;
  gradientStops?: Array<{ position: number; color: string }>;
  gradientAngle?: number;
  imageBlur?: number;
  blurAssetId?: string;
  blurRadius?: number;
}

interface CompositionDocument {
  type: string;
  canvas: {
    aspectRatio: number;
    background: CompositionBackground;
  };
  pages: CompositionPage[];
  metadata?: { coverPageIndex?: number };
}

// ── Render constants ───────────────────────────────────────────────────

const RENDER_WIDTH = 1080;
const MIN_DIMENSION = 200;
const MAX_DIMENSION = 4096;
const OUTPUT_QUALITY = 90;
/**
 * Hard deadline for a single video render (remux or transcode). The
 * publication endpoint's connection timeout is 60s; bounding each render
 * at 40s leaves headroom for source fetch, probe, S3 upload, and the
 * transaction. A stalled FFmpeg is SIGKILLed and classified transient so
 * the publication fails closed (non-trivial edits never publish raw).
 */
const VIDEO_RENDER_TIMEOUT_MS = 40_000;

/**
 * Per-source fetch bounds. Image sources (layer media, masks, gif stills,
 * canvas backgrounds) cap at the S3 image-upload ceiling; the primary
 * video source caps at the video-upload ceiling (S3_MAX_*_UPLOAD_BYTES
 * ranges in config.ts). The previous fetch was unbounded and followed
 * redirects without revalidation — the pinned transport streams into a
 * bounded buffer and aborts on overflow.
 */
const SOURCE_IMAGE_MAX_BYTES = 100 * 1024 * 1024;
const SOURCE_VIDEO_MAX_BYTES = 500 * 1024 * 1024;
/**
 * Whole-request deadline for a single source fetch — DNS validation,
 * redirect hops, the header wait and body streaming all share this budget.
 * The previous fetch had no timeout at all.
 */
const SOURCE_FETCH_TIMEOUT_MS = 30_000;

// ── Filter preset color matrices ───────────────────────────────────────
// IMPORTANT: These 10 flagship filter ColorMatrix definitions are EXACT
// copies of the `colorMatrix` field of each entry in the `FILTERS` array
// in `frontend/src/components/poster/filters/filterConfig.ts` and the
// inlined `FILTER_PRESET_MATRICES` in
// `frontend/modules/thryft-media-export/src/index.ts`. They are inlined
// here — rather than imported — because the backend must not depend on
// frontend modules. If the source filter definitions in filterConfig.ts
// change, these matrices MUST be updated to match exactly so the server
// render produces the same visual result as the live preview and the JS
// export fallback.
//
// Format: 4×5 row-major (20 floats). SVG feColorMatrix operates in the
// normalised 0–1 range, matching Skia's ColorMatrix semantics.
//   R' = R*m[0] + G*m[1] + B*m[2] + A*m[3] + m[4]
//   G' = R*m[5] + G*m[6] + B*m[7] + A*m[8] + m[9]
//   B' = R*m[10] + G*m[11] + B*m[12] + A*m[13] + m[14]
//   A' = R*m[15] + G*m[16] + B*m[17] + A*m[18] + m[19]

const IDENTITY_MATRIX: number[] = [
  1, 0, 0, 0, 0,
  0, 1, 0, 0, 0,
  0, 0, 1, 0, 0,
  0, 0, 0, 1, 0,
];

export const FILTER_PRESET_MATRICES: Record<string, number[]> = {
  normal: IDENTITY_MATRIX,
  warm: [
    1.12, 0, 0, 0, 0.02,
    0, 1.02, 0, 0, 0,
    0, 0, 0.88, 0, -0.02,
    0, 0, 0, 1, 0,
  ],
  cool: [
    0.88, 0, 0, 0, -0.02,
    0, 1.02, 0, 0, 0,
    0, 0, 1.12, 0, 0.02,
    0, 0, 0, 1, 0,
  ],
  vintage: [
    0.575, 0.538, 0.132, 0, 0,
    0.544, 0.480, 0.118, 0, 0,
    0.390, 0.374, 0.092, 0, 0,
    0, 0, 0, 1, 0,
  ],
  bw: [
    0.329, 0.646, 0.125, 0, -0.05,
    0.329, 0.646, 0.125, 0, -0.05,
    0.329, 0.646, 0.125, 0, -0.05,
    0, 0, 0, 1, 0,
  ],
  cinematic: [
    1.15, 0, 0, 0, -0.075,
    0, 1.15, 0, 0, -0.075,
    0, 0, 1.20, 0, -0.10,
    0, 0, 0, 1, 0,
  ],
  fade: [
    0.82, 0.08, 0.08, 0, 0.06,
    0.08, 0.82, 0.08, 0, 0.06,
    0.08, 0.08, 0.82, 0, 0.06,
    0, 0, 0, 1, 0,
  ],
  vivid: [
    1.331, -0.194, -0.038, 0, -0.05,
    -0.099, 1.236, -0.038, 0, -0.05,
    -0.099, -0.194, 1.392, 0, -0.05,
    0, 0, 0, 1, 0,
  ],
  noir: [
    0.389, 0.763, 0.148, 0, -0.15,
    0.389, 0.763, 0.148, 0, -0.15,
    0.389, 0.763, 0.148, 0, -0.15,
    0, 0, 0, 1, 0,
  ],
  golden: [
    1.15, 0.05, 0, 0, 0.03,
    0.05, 1.05, 0.02, 0, 0.01,
    0, 0.02, 0.82, 0, -0.02,
    0, 0, 0, 1, 0,
  ],
};

/**
 * Interpolate between the identity matrix and a filter's target matrix
 * by intensity (0..1). At intensity 0 the result is identity (original),
 * at intensity 1 the result is the full filter effect. Mirrors
 * `interpolateColorMatrix` in filterConfig.ts and `interpolateMatrix` in
 * the JS export module exactly.
 *
 * Formula: matrix[i] = identity[i] + (target[i] - identity[i]) * intensity
 */
export function interpolateMatrix(target: number[], intensity: number): number[] {
  const t = Math.max(0, Math.min(1, intensity));
  return IDENTITY_MATRIX.map((id, i) => id + (target[i] - id) * t);
}

/** Returns true when the matrix is effectively the identity (no-op). */
function isIdentityMatrix(m: number[]): boolean {
  return m.every((v, i) => Math.abs(v - IDENTITY_MATRIX[i]) < 1e-6);
}

/**
 * Multiply two 4×5 color matrices (row-major). Used to combine multiple
 * filter preset effects into a single matrix before applying via SVG.
 * Mirrors `multiplyMatrix` in the JS export module.
 */
function multiplyMatrix(a: readonly number[], b: readonly number[]): number[] {
  const result = new Array(20).fill(0);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 5; col++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += a[row * 5 + k] * b[k * 5 + col];
      }
      if (col === 4) sum += a[row * 5 + 4];
      result[row * 5 + col] = sum;
    }
  }
  return result;
}

/**
 * Apply a 4×5 color matrix to an image buffer via an SVG `feColorMatrix`
 * filter. The image is embedded as a base64 PNG data URI inside the SVG,
 * the filter is applied, and the SVG is rasterised back to a PNG buffer.
 * This is then composited over the original buffer with `blend: 'over'`
 * so the filtered result replaces the source pixels.
 *
 * SVG `feColorMatrix` operates in the normalised 0–1 range, matching the
 * Skia ColorMatrix semantics used by the frontend preview.
 */
async function applyColorMatrixViaSvg(
  buffer: Buffer,
  width: number,
  height: number,
  matrix: number[],
): Promise<Buffer> {
  const matrixStr = matrix.map((v) => v.toFixed(6)).join(' ');
  const base64 = buffer.toString('base64');
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <defs>
    <filter id="cm" x="0%" y="0%" width="100%" height="100%">
      <feColorMatrix type="matrix" values="${matrixStr}"/>
    </filter>
  </defs>
  <image x="0" y="0" width="${width}" height="${height}" xlink:href="data:image/png;base64,${base64}" filter="url(#cm)"/>
</svg>`;
  const filtered = await sharp(Buffer.from(svg)).png().toBuffer();
  // Composite the filtered result over the original so the filtered
  // pixels replace the source (blend: 'over' with an opaque overlay).
  return sharp(buffer)
    .composite([{ input: filtered, blend: 'over' }])
    .png()
    .toBuffer();
}

// ── Helpers ────────────────────────────────────────────────────────────

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function parseDocument(doc: unknown): CompositionDocument | null {
  if (!doc || typeof doc !== 'object') return null;
  const root = doc as Record<string, unknown>;
  const canvas = root['canvas'];
  const pages = root['pages'];
  if (!canvas || typeof canvas !== 'object' || !Array.isArray(pages)) return null;

  const c = canvas as Record<string, unknown>;
  const aspectRatio = num(c['aspectRatio'], 0.8);
  const rawBackground = (c['background'] ?? { type: 'color', value: '#1a1a1a' }) as CompositionBackground;
  const registry = root['assetRegistry'] as Record<string, { uri?: unknown }> | undefined;
  const resolveAsset = (reference: string): string => {
    const uri = registry?.[reference]?.uri;
    return typeof uri === 'string' ? uri : reference;
  };
  const background = rawBackground.type === 'blur' && rawBackground.blurAssetId
    ? { ...rawBackground, value: resolveAsset(rawBackground.blurAssetId) }
    : rawBackground;

  const parsedPages: CompositionPage[] = pages.map((raw) => {
    const page = raw as Record<string, unknown>;
    const layers = Array.isArray(page['layers']) ? page['layers'] : [];
    return {
      id: str(page['id'], 'page'),
      layers: foldAdjustmentLayers(
        layers.map(parseLayer).filter((l): l is CompositionLayer => l !== null)
          .map((layer) => layer.maskRef ? { ...layer, maskRef: resolveAsset(layer.maskRef) } : layer),
      ),
    };
  });

  return {
    type: str(root['type'], 'look'),
    canvas: { aspectRatio, background },
    pages: parsedPages,
    metadata: root['metadata'] as CompositionDocument['metadata'] | undefined,
  };
}

function parseLayer(raw: unknown): CompositionLayer | null {
  if (!raw || typeof raw !== 'object') return null;
  const l = raw as Record<string, unknown>;
  const payload = l['payload'];
  const tr = l['timeRange'];
  const timeRange =
    tr && typeof tr === 'object' &&
    Number.isFinite((tr as Record<string, unknown>)['startMs']) &&
    Number.isFinite((tr as Record<string, unknown>)['endMs'])
      ? {
          startMs: (tr as { startMs: number }).startMs,
          endMs: (tr as { endMs: number }).endMs,
        }
      : undefined;
  return {
    id: str(l['id'], 'layer'),
    type: str(l['type'], 'unknown'),
    x: num(l['x'], 0.5),
    y: num(l['y'], 0.5),
    width: num(l['width'], 0.4),
    height: num(l['height'], 0.4),
    scale: num(l['scale'], 1),
    rotation: num(l['rotation'], 0),
    zIndex: num(l['zIndex'], 0),
    hidden: bool(l['hidden'], false),
    opacity: num(l['opacity'], 1),
    timeRange,
    keyframes: parseKeyframes(l['keyframes']),
    maskRef: typeof l['maskRef'] === 'string' ? l['maskRef'] : undefined,
    payload: payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {},
  };
}

function parseEffects(payload: Record<string, unknown>): EffectNode[] {
  const raw = payload['effects'];
  if (!Array.isArray(raw)) return [];
  return raw.filter((e): e is EffectNode => e !== null && typeof e === 'object') as EffectNode[];
}

/**
 * Fold 'adjustment' layers into the media layers they target. Adjustment
 * layers are not rendered directly — their effect stack merges into each
 * targeted clip's own `payload.effects` (matching the preview's playback
 * semantics). The adjustment's `opacity` scales every numeric effect
 * parameter toward identity; `enabled:false` adjustments are dropped.
 * Runs inside parseDocument so classification AND both render paths see
 * the same merged effect stack from a single source of truth.
 */
function foldAdjustmentLayers(layers: CompositionLayer[]): CompositionLayer[] {
  const adjustments = layers.filter((l) => l.type === 'adjustment' && !l.hidden);
  if (adjustments.length === 0) return layers;

  const merged = layers.map((layer) => {
    if (layer.type !== 'media' || layer.hidden) return layer;
    let effects = parseEffects(layer.payload);
    for (const adj of adjustments) {
      const p = adj.payload;
      if (p['enabled'] === false) continue;
      // Temporal scope: the preview evaluator gates on timeRange at the
      // playback clock. A render bakes at t=0, so a time-ranged
      // adjustment only folds when its window covers the clip start —
      // matching the static-preview frame the author sees.
      if (adj.timeRange && (adj.timeRange.startMs > 0 || adj.timeRange.endMs <= 0)) continue;
      const scope = p['scope'];
      const targetsAll = scope === undefined || scope === 'all';
      const targetsClip =
        !targetsAll
        && scope !== null
        && typeof scope === 'object'
        && Array.isArray((scope as { clipIds?: unknown[] }).clipIds)
        && (scope as { clipIds: unknown[] }).clipIds.includes(layer.id);
      if (!targetsAll && !targetsClip) continue;
      const opacity = num(p['opacity'], 1);
      if (opacity <= 0) continue;
      const adjEffects = parseEffects(p).map((e) =>
        opacity >= 1
          ? e
          : Object.fromEntries(
              Object.entries(e).map(([k, v]) => [k, typeof v === 'number' ? v * opacity : v]),
            ) as EffectNode,
      );
      effects = [...effects, ...adjEffects];
    }
    if (effects.length === 0) return layer;
    return { ...layer, payload: { ...layer.payload, effects } };
  });

  // Adjustment layers are consumed by the fold — remove them so no
  // downstream path tries (and fails) to rasterize them.
  return merged.filter((l) => l.type !== 'adjustment');
}

/**
 * A composition is "non-trivial" when it carries authored edits that would
 * be lost if the source URL were served directly: overlay layers (text,
 * stickers, draw, gif), media adjustments (effects, non-center focal point,
 * non-cover fit, reduced opacity), multiple media layers, or a non-solid
 * background. The publication flow uses this to skip rendering for plain
 * single-image posts where burning would be a wasteful re-encode.
 */
/**
 * The client serializer (`withMediaAsCanvasBackground`) rewrites the
 * factory-default canvas background to the 'transparent' sentinel so the
 * viewer lets full-bleed media show through. For classification and
 * rendering it means "no authored background" — mp4 output has no alpha,
 * so compositing onto it is equivalent to the default dark base.
 */
function isDefaultCanvasColor(value: string): boolean {
  return value === '#1a1a1a' || value === '#000000' || value === 'transparent';
}

export function isCompositionNonTrivial(doc: unknown): boolean {
  const parsed = parseDocument(doc);
  if (!parsed) return false;

  const bg = parsed.canvas.background;
  if (bg.type !== 'color' || (bg.value && !isDefaultCanvasColor(bg.value))) {
    return true;
  }

  const mediaLayers = parsed.pages.flatMap((p) => p.layers.filter((l) => l.type === 'media'));
  if (mediaLayers.length !== 1) return mediaLayers.length > 1;

  const overlayTypes = new Set([
    'text', 'decorative', 'draw', 'gif', 'mention', 'vote', 'quiz',
    'question', 'emojiSlider', 'countdown', 'link', 'location', 'hashtag',
    'time', 'weather', 'product', 'look',
  ]);
  for (const page of parsed.pages) {
    for (const layer of page.layers) {
      if (layer.hidden) continue;
      if (overlayTypes.has(layer.type)) return true;
      // Authored keyframe animation must be burned into the render —
      // publishing the source would silently drop the animation.
      if (layerHasKeyframes(layer.keyframes)) return true;
    }
  }

  const media = mediaLayers[0];
  if (!media) return false;
  if (media.opacity < 1) return true;
  // A cutout mask is a visible authored edit — serving the raw source
  // would silently drop the cutout.
  if (media.maskRef) return true;
  // Static transforms on the media layer render in the preview and must be
  // burned into export — serving the source would silently drop them.
  if (media.rotation % 360 !== 0) return true;
  if (media.scale !== 1) return true;
  if (media.x !== 0.5 || media.y !== 0.5 || media.width !== 1 || media.height !== 1) return true;

  const focal = media.payload['focalPoint'];
  if (focal && typeof focal === 'object') {
    const f = focal as Record<string, unknown>;
    if (num(f['x'], 0.5) !== 0.5 || num(f['y'], 0.5) !== 0.5) return true;
  }
  if (str(media.payload['contentFit'], 'cover') !== 'cover') return true;
  if (parseEffects(media.payload).length > 0) return true;

  // Video timeline edits are non-trivial: they require an FFmpeg burn-in
  // to be reflected in the published media. Delegate to getVideoRenderPath
  // so every authored edit (trim, speed, reverse, freeze, speed curve,
  // volume, fades) is classified by a single source of truth — an edit the
  // path classifier knows about can never fall through here and publish
  // the unedited source.
  if (str(media.payload['mediaType'], 'image') === 'video') {
    if (getVideoRenderPath(doc) !== 'trivial') return true;
  }

  return false;
}

/**
 * The set of layer types that count as authored overlays (burn-in required).
 * Mirrors the set in {@link isCompositionNonTrivial} so the two checks stay
 * aligned on what constitutes a non-trivial visual edit.
 */
const OVERLAY_LAYER_TYPES = new Set([
  'text', 'decorative', 'draw', 'gif', 'mention', 'vote', 'quiz',
  'question', 'emojiSlider', 'countdown', 'link', 'location', 'hashtag',
  'time', 'weather', 'product', 'look',
]);

/**
 * Classify a composition document into the cheapest FFmpeg render path that
 * can faithfully reproduce the authored edits. This is a finer-grained
 * refinement of {@link isCompositionNonTrivial} (which the publication
 * service keeps using as its fail-closed "does this need rendering at all?"
 * gate): `trivial` corresponds to a non-non-trivial document, while `remux`
 * and `transcode` are both non-trivial.
 *
 * - `'trivial'` — a single full-frame video with no authored edits. The
 *   source URL can be served directly (no render at all).
 * - `'remux'` — a single video whose only edits are trim and/or mute. These
 *   can be applied with a stream copy (`-c copy`) remux: trim via input-seek
 *   (`-ss`/`-t`), mute via `-an`. No re-encode, ~10x faster, lossless.
 * - `'transcode'` — anything else (speed change, overlays, filters, reverse,
 *   freeze frame, variable speed curve, audio fades, partial volume,
 *   multi-clip). Requires a full re-encode.
 *
 * Defensive by contract: a malformed, unknown, or forward-compatible shape
 * degrades to `'transcode'` (fail safe, not fail open) so an unrecognised
 * edit never silently publishes the unedited source.
 */
export function getVideoRenderPath(doc: unknown): 'trivial' | 'remux' | 'transcode' {
  const parsed = parseDocument(doc);
  if (!parsed) return 'transcode';

  // A non-solid background is a visual edit (it can show around a contained
  // video) and is not remuxable.
  const bg = parsed.canvas.background;
  if (bg.type !== 'color' || (bg.value && !isDefaultCanvasColor(bg.value))) {
    return 'transcode';
  }

  const mediaLayers = parsed.pages.flatMap((p) => p.layers.filter((l) => l.type === 'media'));
  // Multi-clip compositions require compositing → transcode.
  if (mediaLayers.length !== 1) return 'transcode';

  // Any visible overlay layer (text, stickers, draw, gif, …) needs a
  // burn-in → transcode. Keyframe animation on ANY layer (including the
  // media layer itself) likewise requires the animated-overlay pipeline.
  for (const page of parsed.pages) {
    for (const layer of page.layers) {
      if (layer.hidden) continue;
      if (OVERLAY_LAYER_TYPES.has(layer.type)) return 'transcode';
      if (layerHasKeyframes(layer.keyframes)) return 'transcode';
    }
  }

  const media = mediaLayers[0];
  if (!media) return 'transcode';

  // A cutout mask must never take the raw-source path. The video
  // filtergraph does not yet burn alpha masks, but 'transcode' keeps the
  // composition on the render path rather than serving the uncut source.
  if (media.maskRef) return 'transcode';

  // Only video compositions are classified here; an image-only document has
  // no remux path (it is handled by the sharp image renderer).
  if (str(media.payload['mediaType'], 'image') !== 'video') return 'transcode';

  // Visual adjustments to the media layer itself require a re-encode:
  // opacity, and any static transform (rotation, scale, off-centre
  // position, non-full-bleed size) that the preview applies but a plain
  // stream copy would drop.
  if (media.opacity < 1) return 'transcode';
  if (media.rotation % 360 !== 0) return 'transcode';
  if (media.scale !== 1) return 'transcode';
  if (media.x !== 0.5 || media.y !== 0.5 || media.width !== 1 || media.height !== 1) {
    return 'transcode';
  }
  const focal = media.payload['focalPoint'];
  if (focal && typeof focal === 'object') {
    const f = focal as Record<string, unknown>;
    if (num(f['x'], 0.5) !== 0.5 || num(f['y'], 0.5) !== 0.5) return 'transcode';
  }
  if (str(media.payload['contentFit'], 'cover') !== 'cover') return 'transcode';
  if (parseEffects(media.payload).length > 0) return 'transcode';

  // Timeline edits that fundamentally alter the stream and cannot be done
  // with a stream copy.
  const speed = num(media.payload['speed'], 1);
  if (speed !== 1) return 'transcode';
  if (bool(media.payload['reversed'], false)) return 'transcode';
  if (media.payload['freezeFrameMs'] !== undefined || media.payload['freezeDurationMs'] !== undefined) {
    return 'transcode';
  }
  if (media.payload['speedCurve'] !== undefined) return 'transcode';
  // Audio fades and partial volume require an audio re-encode/filter.
  if (media.payload['fadeInMs'] !== undefined || media.payload['fadeOutMs'] !== undefined) {
    return 'transcode';
  }
  const volume = num(media.payload['volume'], 1);
  if (volume > 0 && volume < 1) return 'transcode';

  // Trim: a non-zero start, or an end earlier than the source duration.
  const trimStartMs = num(media.payload['trimStartMs'], 0);
  const trimEndMs = num(media.payload['trimEndMs'], 0);
  const durationMs = num(media.payload['videoDurationMs'], 0);
  const hasTrim = trimStartMs > 0
    || (durationMs > 0 && trimEndMs > 0 && trimEndMs < durationMs);

  // Mute is authored as `volume === 0` (the composition schema has no
  // dedicated mute flag; the timeline audio panel writes volume 0).
  const hasMute = volume === 0;

  if (!hasTrim && !hasMute) return 'trivial';
  return 'remux';
}

// ── Source fetching ────────────────────────────────────────────────────

/**
 * Fetch a remote source through the shared pinned transport
 * (`fetchPinnedRemoteMedia`): DNS is resolved once, blocklist-checked, and
 * the connection is pinned to the validated address set so re-resolution
 * at connect time cannot reopen the SSRF window. Redirects are revalidated
 * at every hop and one deadline covers the whole pipeline.
 *
 * Every URL must additionally be receipt-bound: `allowedUrls` carries the
 * caller's pinned media receipts (`expectedMedia[].suppliedUrl`). A
 * document URL with no matching receipt is REFUSED — it is never fetched,
 * pinned or otherwise. This closes the gap where document fields
 * (`maskRef`, secondary `mediaUri`, gif `stillUrl`, image `background`)
 * were fetched unpinned and unbound from upload evidence.
 */
async function fetchSourceBuffer(
  url: string,
  allowedUrls: ReadonlySet<string>,
  maxBytes: number = SOURCE_IMAGE_MAX_BYTES,
): Promise<Buffer> {
  if (!allowedUrls.has(url)) {
    throw new Error('fetch refused: document URL has no matching media receipt');
  }
  const result = await fetchPinnedRemoteMedia({
    url,
    maxBytes,
    timeoutMs: SOURCE_FETCH_TIMEOUT_MS,
  });
  if (!result.ok) {
    throw new Error(
      result.statusCode !== undefined
        ? `fetch failed: HTTP ${result.statusCode}`
        : `fetch failed: ${result.code} (${result.message})`,
    );
  }
  return result.buffer;
}

// ── Focal-point crop ───────────────────────────────────────────────────

/**
 * Compute the source crop region for an art-directed cover crop that keeps
 * the focal point in frame. Mirrors the frontend's focal-point crop logic:
 * the crop window matches the target aspect ratio and is centred on the
 * focal point, clamped to the source bounds.
 */
function computeFocalCrop(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  focalX: number,
  focalY: number,
): { left: number; top: number; width: number; height: number } {
  const srcAspect = srcW / srcH;
  const targetAspect = targetW / targetH;
  let cropW: number;
  let cropH: number;
  if (srcAspect > targetAspect) {
    cropH = srcH;
    cropW = cropH * targetAspect;
  } else {
    cropW = srcW;
    cropH = cropW / targetAspect;
  }
  // Normalized alignment across the available overflow matches the native
  // preview and Skia exporter (0 = start, 0.5 = center, 1 = end).
  let left = (srcW - cropW) * focalX;
  let top = (srcH - cropH) * focalY;
  left = clamp(left, 0, srcW - cropW);
  top = clamp(top, 0, srcH - cropH);
  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.round(cropW),
    height: Math.round(cropH),
  };
}

// ── Effect application ─────────────────────────────────────────────────

/**
 * Apply pixel-level effects (brightness/exposure, saturation, contrast,
 * blur, sharpen, filter presets) to a sharp pipeline. Vignette/
 * temperature/fade are applied as SVG overlays after compositing because
 * they are spatial or tonal blends that sharp cannot express as a single
 * pixel operation.
 *
 * Filter preset effects (`effect.type === 'filter'`) apply the 10 flagship
 * color matrices via an SVG `feColorMatrix` overlay. The matrices are
 * inlined from `filterConfig.ts` (see {@link FILTER_PRESET_MATRICES}).
 * Unknown or retired filter IDs fail closed to identity (no effect).
 *
 * The function is async because filter application requires rasterising
 * an intermediate buffer through an SVG pipeline.
 */
async function applyPixelEffects(
  image: SharpPipeline,
  effects: EffectNode[],
  width: number,
  height: number,
): Promise<SharpPipeline> {
  let result = image;
  let filterMatrix: number[] | undefined;

  for (const effect of effects) {
    if (effect.type === 'adjust') {
      const brightness = effect.exposure !== undefined
        ? clamp(1 + effect.exposure * 0.5, 0.1, 3)
        : undefined;
      const saturation = effect.saturation !== undefined
        ? clamp(1 + effect.saturation, 0, 3)
        : undefined;
      if (brightness !== undefined || saturation !== undefined) {
        result = result.modulate({ brightness, saturation });
      }
      if (effect.contrast !== undefined) {
        const c = clamp(effect.contrast, -1, 1);
        const slope = 1 + c;
        result = result.linear(slope, -128 * c);
      }
      if (effect.sharpness !== undefined && effect.sharpness > 0) {
        result = result.sharpen({ sigma: clamp(effect.sharpness * 2, 0.1, 5) });
      }
    } else if (effect.type === 'blur') {
      const radius = clamp(num(effect.radius, 1), 0.3, 100);
      result = result.blur(radius);
    } else if (effect.type === 'filter') {
      const intensity = clamp(num(effect.amount, 0), 0, 1);
      if (Array.isArray(effect.recipe) && effect.recipe.length > 0) {
        // Registry effects (`ai:` ids) persist their baked render(1)
        // recipe — fold it so unknown filter ids render their authored
        // result instead of failing closed to identity. `grain` nodes
        // have no Sharp equivalent and are skipped; `vignette`/`adjust`
        // recipe nodes are handled by the overlay pass below.
        for (const rawNode of effect.recipe) {
          const rn = rawNode as EffectNode;
          if (!rn || typeof rn !== 'object') continue;
          if (rn.type === 'matrix' && Array.isArray(rn.matrix) && rn.matrix.length === 20) {
            const m = interpolateMatrix(rn.matrix, intensity);
            filterMatrix = filterMatrix ? multiplyMatrix(filterMatrix, m) : m;
          } else if (rn.type === 'adjust') {
            const brightness = rn.exposure !== undefined
              ? clamp(1 + rn.exposure * 0.5, 0.1, 3)
              : undefined;
            const saturation = rn.saturation !== undefined
              ? clamp(1 + rn.saturation, 0, 3)
              : undefined;
            if (brightness !== undefined || saturation !== undefined) {
              result = result.modulate({ brightness, saturation });
            }
            if (rn.contrast !== undefined) {
              const c = clamp(rn.contrast, -1, 1);
              result = result.linear(1 + c, -128 * c);
            }
            if (rn.sharpness !== undefined && rn.sharpness > 0) {
              result = result.sharpen({ sigma: clamp(rn.sharpness * 2, 0.1, 5) });
            }
          } else if (rn.type === 'blur') {
            const radius = clamp(num(rn.radius, 1) * intensity, 0.3, 100);
            result = result.blur(radius);
          }
        }
        continue;
      }
      // Look up the inlined filter preset matrix by the effect's id (the
      // filter preset name). Interpolate by the effect's amount (clamped
      // 0..1) and multiply into the running color matrix. Unknown or
      // retired filter IDs fail closed to identity (no effect).
      const filterId = str(effect.id, '');
      const target = FILTER_PRESET_MATRICES[filterId];
      if (target) {
        const m = interpolateMatrix(target, intensity);
        filterMatrix = filterMatrix ? multiplyMatrix(filterMatrix, m) : m;
      }
    }
  }

  // Apply the accumulated filter color matrix via SVG feColorMatrix.
  // Sharp has no direct 4×5 color-matrix API, so we rasterise the pipeline
  // to a PNG buffer, embed it in an SVG with feColorMatrix, and composite
  // the filtered result back over the original.
  if (filterMatrix && !isIdentityMatrix(filterMatrix) && width > 0 && height > 0) {
    try {
      const buffer = await result.ensureAlpha().png().toBuffer();
      const filtered = await applyColorMatrixViaSvg(buffer, width, height, filterMatrix);
      result = sharp(filtered);
    } catch (error) {
      // A filter application failure must not blank the render — log and
      // fall through with the unfiltered pipeline so the rest of the
      // composition (crop, text, stickers) still publishes.
      logger.warn(
        { error: String(error) },
        '[compositionRenderer] filter color matrix application failed — skipping filter',
      );
    }
  }

  return result;
}

/**
 * Build an SVG overlay for spatial/tonal effects (vignette, temperature,
 * fade) that cannot be expressed as a single sharp pixel operation.
 * Returns null when no overlay effect is present.
 */
function buildEffectOverlay(
  width: number,
  height: number,
  effects: EffectNode[],
): Buffer | null {
  const overlays: string[] = [];

  // Registry filter recipes carry their own vignette/adjust nodes —
  // flatten them into the same overlay pass, scaled by the parent
  // filter's amount (matching the preview evaluator).
  const flattened: EffectNode[] = [];
  for (const effect of effects) {
    if (effect.type === 'filter' && Array.isArray(effect.recipe)) {
      const intensity = clamp(num(effect.amount, 0), 0, 1);
      for (const rawNode of effect.recipe) {
        const rn = rawNode as EffectNode;
        if (!rn || typeof rn !== 'object') continue;
        if (rn.type === 'vignette') {
          flattened.push({ type: 'vignette', amount: num(rn.amount, 0) * intensity });
        } else if (rn.type === 'adjust') {
          if (rn.temperature !== undefined || rn.fade !== undefined) {
            flattened.push({
              type: 'adjust',
              temperature: rn.temperature,
              fade: rn.fade,
            });
          }
          if (rn.vignette !== undefined && rn.vignette > 0) {
            flattened.push({ type: 'vignette', amount: rn.vignette * intensity });
          }
        }
      }
      continue;
    }
    flattened.push(effect);
  }

  for (const effect of flattened) {
    if (effect.type === 'vignette' && effect.amount !== undefined) {
      const amount = clamp(effect.amount, 0, 1);
      const cx = width / 2;
      const cy = height / 2;
      const r = Math.sqrt(cx * cx + cy * cy);
      overlays.push(
        `<radialGradient id="vig" cx="${cx}" cy="${cy}" r="${r}" gradientUnits="userSpaceOnUse">
          <stop offset="${Math.round((1 - amount) * 100)}%" stop-color="black" stop-opacity="0"/>
          <stop offset="100%" stop-color="black" stop-opacity="${amount.toFixed(3)}"/>
        </radialGradient>
        <rect width="${width}" height="${height}" fill="url(#vig)"/>`,
      );
    } else if (effect.type === 'adjust') {
      if (effect.temperature !== undefined && effect.temperature !== 0) {
        const t = clamp(effect.temperature, -1, 1);
        const color = t > 0 ? '255,140,0' : '0,140,255';
        const opacity = Math.abs(t) * 0.25;
        overlays.push(
          `<rect width="${width}" height="${height}" fill="rgb(${color})" opacity="${opacity.toFixed(3)}"/>`,
        );
      }
      if (effect.fade !== undefined && effect.fade > 0) {
        const opacity = clamp(effect.fade, 0, 1) * 0.4;
        overlays.push(
          `<rect width="${width}" height="${height}" fill="white" opacity="${opacity.toFixed(3)}"/>`,
        );
      }
    }
  }
  if (overlays.length === 0) return null;
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${overlays.join('')}</svg>`;
  return Buffer.from(svg);
}

/**
 * Escape a filesystem path for embedding in an FFmpeg filter option
 * (`lut3d=file=…`). Colons, backslashes and quotes are filtergraph
 * metacharacters and must be escaped — Windows temp paths contain all
 * three.
 */
function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

/**
 * Write a `.cube` 3D LUT that applies a 4×5 color matrix exactly.
 * `colorchannelmixer` can only express the 4×4 mixing part — the offset
 * column (m[4], m[9], m[14]) used by presets like `fade`, `vivid` and
 * `noir` would be dropped. A LUT encodes the full affine transform and
 * FFmpeg applies it via `lut3d` with hardware-grade speed.
 */
async function writeMatrixLutFile(matrix: number[]): Promise<string> {
  const size = 17;
  const max = size - 1;
  const lines: string[] = ['LUT_3D_SIZE 17'];
  // .cube ordering: red varies fastest, then green, then blue.
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const rf = r / max;
        const gf = g / max;
        const bf = b / max;
        const or = clamp(matrix[0]! * rf + matrix[1]! * gf + matrix[2]! * bf + matrix[3]! + matrix[4]!, 0, 1);
        const og = clamp(matrix[5]! * rf + matrix[6]! * gf + matrix[7]! * bf + matrix[8]! + matrix[9]!, 0, 1);
        const ob = clamp(matrix[10]! * rf + matrix[11]! * gf + matrix[12]! * bf + matrix[13]! + matrix[14]!, 0, 1);
        lines.push(`${or.toFixed(6)} ${og.toFixed(6)} ${ob.toFixed(6)}`);
      }
    }
  }
  const lutPath = path.join(tmpdir(), `comp-lut-${randomUUID()}.cube`);
  await writeFile(lutPath, lines.join('\n'));
  return lutPath;
}

/**
 * Translate authored pixel effects into an FFmpeg video filter chain.
 * The image path grades via Sharp ops + SVG overlays; for video the same
 * effect model maps to real FFmpeg filters:
 *
 * - `filter` (named preset or baked recipe) → accumulated 4×5 matrix,
 *   applied exactly via a generated `.cube` LUT (`lut3d`).
 * - `adjust` → `eq` (exposure/contrast/saturation), `colortemperature`,
 *   `unsharp` (sharpness), `colorlevels` (fade lift — mirrors the image
 *   path's white overlay).
 * - `blur` → `gblur`; `vignette` → `vignette`; `grain` → `noise`.
 *
 * Recipe nodes inside a `filter` effect fold the same way as the image
 * path and the preview evaluator. LUT file paths are pushed into
 * `tempPaths` so the caller's cleanup removes them.
 */
async function buildVideoEffectFilters(
  effects: EffectNode[],
  tempPaths: string[],
): Promise<string[]> {
  const chain: string[] = [];
  let colorMatrix: number[] | undefined;
  let vignetteAmount = 0;
  let grainAmount = 0;

  // `scale` applies only to the vignette fold — matching the preview
  // evaluator, where an adjust node's matrix contribution is unscaled
  // but its vignette scales by the owning filter's amount.
  const emitAdjust = (e: EffectNode, vignetteScale: number): void => {
    const brightness = e.exposure !== undefined
      ? clamp(e.exposure * 0.25, -1, 1)
      : 0;
    const contrast = e.contrast !== undefined
      ? clamp(1 + e.contrast, 0, 3)
      : 1;
    const saturation = e.saturation !== undefined
      ? clamp(1 + e.saturation, 0, 3)
      : 1;
    if (brightness !== 0 || contrast !== 1 || saturation !== 1) {
      chain.push(
        `eq=brightness=${brightness.toFixed(4)}` +
        `:contrast=${contrast.toFixed(4)}:saturation=${saturation.toFixed(4)}`,
      );
    }
    if (e.temperature !== undefined && e.temperature !== 0) {
      // Warmer = lower Kelvin. Map [-1,1] onto [10500K, 2500K].
      const k = Math.round(clamp(6500 - e.temperature * 4000, 1000, 40000));
      chain.push(`colortemperature=temperature=${k}`);
    }
    if (e.sharpness !== undefined && e.sharpness > 0) {
      chain.push(`unsharp=5:5:${clamp(e.sharpness, 0, 1).toFixed(3)}`);
    }
    if (e.fade !== undefined && e.fade > 0) {
      // White-overlay lift approximated by raising each channel's black
      // point (matches the image path's fade overlay semantics).
      const lift = clamp(e.fade, 0, 1) * 0.4;
      chain.push(
        `colorlevels=rimin=${lift.toFixed(3)}:gimin=${lift.toFixed(3)}:bimin=${lift.toFixed(3)}`,
      );
    }
    if (e.vignette !== undefined && e.vignette > 0) {
      vignetteAmount += e.vignette * vignetteScale;
    }
  };

  for (const effect of effects) {
    if (effect.type === 'filter') {
      const intensity = clamp(num(effect.amount, 0), 0, 1);
      if (Array.isArray(effect.recipe) && effect.recipe.length > 0) {
        for (const rawNode of effect.recipe) {
          const rn = rawNode as EffectNode;
          if (!rn || typeof rn !== 'object') continue;
          if (rn.type === 'matrix' && Array.isArray(rn.matrix) && rn.matrix.length === 20) {
            const m = interpolateMatrix(rn.matrix, intensity);
            colorMatrix = colorMatrix ? multiplyMatrix(colorMatrix, m) : m;
          } else if (rn.type === 'adjust') {
            emitAdjust(rn, intensity);
          } else if (rn.type === 'blur') {
            chain.push(`gblur=sigma=${clamp(num(rn.radius, 1) * intensity, 0.3, 100).toFixed(2)}`);
          } else if (rn.type === 'vignette') {
            vignetteAmount += num(rn.amount, 0) * intensity;
          } else if (rn.type === 'grain') {
            grainAmount += num(rn.amount, 0) * intensity;
          }
        }
      } else {
        const target = FILTER_PRESET_MATRICES[str(effect.id, '')];
        if (target) {
          const m = interpolateMatrix(target, intensity);
          colorMatrix = colorMatrix ? multiplyMatrix(colorMatrix, m) : m;
        }
      }
    } else if (effect.type === 'adjust') {
      emitAdjust(effect, 1);
    } else if (effect.type === 'blur') {
      chain.push(`gblur=sigma=${clamp(num(effect.radius, 1), 0.3, 100).toFixed(2)}`);
    } else if (effect.type === 'vignette') {
      vignetteAmount += num(effect.amount, 0);
    }
  }

  // The accumulated matrix applies first so later tonal ops grade the
  // already-filtered pixels (matches the image path ordering).
  if (colorMatrix && !isIdentityMatrix(colorMatrix)) {
    const lutPath = await writeMatrixLutFile(colorMatrix);
    tempPaths.push(lutPath);
    chain.unshift(`lut3d=file='${escapeFilterPath(lutPath)}'`);
  }
  if (vignetteAmount > 0) {
    chain.push(`vignette=a=${(Math.min(1, vignetteAmount) * Math.PI / 4).toFixed(4)}`);
  }
  if (grainAmount > 0) {
    chain.push(`noise=alls=${Math.round(Math.min(1, grainAmount) * 40)}:allf=t`);
  }
  return chain;
}

// ── Colour helpers ─────────────────────────────────────────────────────

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]+$/.test(cleaned)) return { r: 26, g: 26, b: 26 };
  if (cleaned.length === 3) {
    return {
      r: parseInt(cleaned[0]! + cleaned[0]!, 16),
      g: parseInt(cleaned[1]! + cleaned[1]!, 16),
      b: parseInt(cleaned[2]! + cleaned[2]!, 16),
    };
  }
  if (cleaned.length >= 6) {
    return {
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16),
    };
  }
  return { r: 26, g: 26, b: 26 };
}

function creatorColorToRgba(color: unknown, fallback = 'rgba(255,255,255,1)'): string {
  if (!color || typeof color !== 'object') return fallback;
  const c = color as Record<string, unknown>;
  const r = Math.round(num(c['r'], 1) * 255);
  const g = Math.round(num(c['g'], 1) * 255);
  const b = Math.round(num(c['b'], 1) * 255);
  const a = num(c['a'], 1);
  return `rgba(${r},${g},${b},${a})`;
}

// ── Background ─────────────────────────────────────────────────────────

function buildBackgroundSvg(width: number, height: number, bg: CompositionBackground): Buffer {
  const value = svgSolidColor(bg.value, '#1a1a1a');
  let defs = '';
  let body = '';
  if (bg.type === 'gradient') {
    const stops = bg.gradientStops && bg.gradientStops.length >= 2
      ? bg.gradientStops
      : [
        { position: 0, color: value },
        { position: 1, color: bg.secondaryValue ?? value },
      ];
    const angle = num(bg.gradientAngle, 90);
    const rad = (angle * Math.PI) / 180;
    const x2 = (Math.cos(rad) * 0.5 + 0.5) * 100;
    const y2 = (Math.sin(rad) * 0.5 + 0.5) * 100;
    const stopSvg = stops
      .map((s) => `<stop offset="${(clamp(s.position, 0, 1) * 100).toFixed(2)}%" stop-color="${svgSolidColor(s.color, value)}"/>`)
      .join('');
    defs = `<linearGradient id="bg" x1="0%" y1="0%" x2="${x2}%" y2="${y2}%">${stopSvg}</linearGradient>`;
    body = `<rect width="${width}" height="${height}" fill="url(#bg)"/>`;
  } else {
    body = `<rect width="${width}" height="${height}" fill="${value}"/>`;
  }
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${defs}${body}</svg>`;
  return Buffer.from(svg);
}

// ── Media layer rendering ──────────────────────────────────────────────

async function renderMediaLayer(
  layer: CompositionLayer,
  canvasWidth: number,
  canvasHeight: number,
  sourceUrl: string,
  allowedUrls: ReadonlySet<string>,
): Promise<{ buffer: Buffer; width: number; height: number } | null> {
  const mediaType = str(layer.payload['mediaType'], 'image');
  if (mediaType === 'video') return null;

  const layerW = Math.max(1, Math.round(layer.width * canvasWidth * layer.scale));
  const layerH = Math.max(1, Math.round(layer.height * canvasHeight * layer.scale));

  let sourceBuffer: Buffer;
  try {
    sourceBuffer = await fetchSourceBuffer(sourceUrl, allowedUrls);
  } catch (error) {
    logger.warn({ sourceUrl, error: String(error) }, '[compositionRenderer] media fetch failed');
    return null;
  }

  let image = sharp(sourceBuffer, { failOn: 'none' });
  let meta: SharpMetadata;
  try {
    meta = await image.metadata();
  } catch (error) {
    logger.warn({ sourceUrl, error: String(error) }, '[compositionRenderer] media decode failed');
    return null;
  }
  const srcW = meta.width ?? 0;
  const srcH = meta.height ?? 0;
  if (srcW === 0 || srcH === 0) return null;

  const contentFit = str(layer.payload['contentFit'], 'cover');
  const focal = layer.payload['focalPoint'];
  const focalX = focal && typeof focal === 'object' ? num((focal as Record<string, unknown>)['x'], 0.5) : 0.5;
  const focalY = focal && typeof focal === 'object' ? num((focal as Record<string, unknown>)['y'], 0.5) : 0.5;

  // Crop/resize to the layer's target dimensions.
  if (contentFit === 'cover') {
    const crop = computeFocalCrop(srcW, srcH, layerW, layerH, focalX, focalY);
    image = image.extract(crop).resize(layerW, layerH, { fit: 'fill' });
  } else if (contentFit === 'contain') {
    image = image.resize(layerW, layerH, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    });
  } else {
    image = image.resize(layerW, layerH, { fit: 'fill' });
  }

  // Apply pixel-level effects.
  const effects = parseEffects(layer.payload);
  image = await applyPixelEffects(image, effects, layerW, layerH);

  // Flatten to a compositable buffer (with alpha for opacity/contain).
  const hasOpacity = layer.opacity < 1;
  const buffer = await image
    .ensureAlpha()
    .png({ quality: 90 })
    .toBuffer();

  // Apply spatial/tonal effect overlays (vignette, temperature, fade).
  const effectOverlay = buildEffectOverlay(layerW, layerH, effects);
  let finalBuffer = buffer;
  if (effectOverlay) {
    finalBuffer = await sharp(buffer)
      .composite([{ input: effectOverlay, blend: 'over' }])
      .png()
      .toBuffer();
  }

  // Alpha mask (cutout) — the mask PNG's alpha channel defines which
  // layer pixels survive (feather/invert are baked into the PNG by the
  // device's mask builder). dest-in multiplies destination alpha by the
  // mask's alpha — same op as the Skia DstIn used by the preview.
  if (layer.maskRef) {
    try {
      const maskBuffer = await fetchSourceBuffer(layer.maskRef, allowedUrls);
      let maskImage = sharp(maskBuffer, { failOn: 'none' });
      if (contentFit === 'cover') {
        const maskMeta = await maskImage.metadata();
        if (!maskMeta.width || !maskMeta.height) throw new Error('Mask has no dimensions');
        maskImage = maskImage.extract(computeFocalCrop(maskMeta.width, maskMeta.height, layerW, layerH, focalX, focalY))
          .resize(layerW, layerH, { fit: 'fill' });
      } else {
        maskImage = maskImage.resize(layerW, layerH, { fit: contentFit === 'contain' ? 'contain' : 'fill',
          background: { r: 0, g: 0, b: 0, alpha: 0 } });
      }
      const mask = await maskImage.ensureAlpha().png().toBuffer();
      finalBuffer = await sharp(finalBuffer)
        .composite([{ input: mask, blend: 'dest-in' }])
        .png()
        .toBuffer();
    } catch (error) {
      throw new Error('Required composition mask could not be rendered', { cause: error });
    }
  }

  // Apply layer opacity by scaling alpha.
  if (hasOpacity) {
    finalBuffer = await sharp(finalBuffer)
      .composite([{
        input: Buffer.from(
          `<svg width="${layerW}" height="${layerH}" xmlns="http://www.w3.org/2000/svg"><rect width="${layerW}" height="${layerH}" fill="black" opacity="${layer.opacity}"/></svg>`,
        ),
        blend: 'dest-in',
      }])
      .png()
      .toBuffer();
  }

  return { buffer: finalBuffer, width: layerW, height: layerH };
}

// ── Text layer rendering ───────────────────────────────────────────────

function escapeXml(text: string): string {
  // Build XML entities from char codes to avoid the editor decoding the
  // literal entity strings (e.g. & -> &).
  const amp = String.fromCharCode(38); // &
  return text
    .replace(/&/g, amp + 'amp;')
    .replace(/</g, amp + 'lt;')
    .replace(/>/g, amp + 'gt;')
    .replace(/"/g, amp + 'quot;')
    .replace(/'/g, amp + '#39;');
}

function buildTextLayerSvg(
  layer: CompositionLayer,
  canvasWidth: number,
  canvasHeight: number,
): Buffer | null {
  const p = layer.payload;
  const text = str(p['text'], '');
  if (!text) return null;

  const layerW = Math.max(1, Math.round(layer.width * canvasWidth * layer.scale));
  const layerH = Math.max(1, Math.round(layer.height * canvasHeight * layer.scale));

  const fontSizeRaw = num(p['fontSize'], 0);
  const fontPx = fontSizeRaw > 0
    ? Math.min(Math.round(fontSizeRaw * (canvasWidth / 1080)), Math.round(layerH * 0.95))
    : Math.round(layerH * 0.7);

  const fill = p['fill'] !== undefined
    ? creatorColorToRgba(p['fill'], 'rgba(255,255,255,1)')
    : svgSolidColor(p['textColor'], '#ffffff');

  const bold = bool(p['bold'], false);
  const italic = bool(p['italic'], false);
  const fontWeight = p['fontWeight'] !== undefined ? String(p['fontWeight']) : (bold ? 'bold' : 'normal');
  const fontStyle = italic ? 'italic' : 'normal';
  const fontFamily = str(p['fontFamilyId'], 'sans-serif') || 'sans-serif';
  const alignment = str(p['alignment'], 'center');
  const textAnchor = alignment === 'left' ? 'start' : alignment === 'right' ? 'end' : 'middle';
  const x = alignment === 'left' ? 0 : alignment === 'right' ? layerW : layerW / 2;

  const lineHeight = num(p['lineHeight'], 1.2);
  const letterSpacing = num(p['letterSpacing'], 0);
  const opacity = num(p['opacity'], 1);

  // Split into lines for multi-line text.
  const lines = text.split('\n');
  const totalTextHeight = lines.length * fontPx * lineHeight;
  const startY = (layerH - totalTextHeight) / 2 + fontPx * 0.85;

  const stroke = p['stroke'];
  const strokeSvg = stroke && typeof stroke === 'object'
    ? ` stroke="${creatorColorToRgba((stroke as Record<string, unknown>)['color'], 'rgba(0,0,0,1)')}" stroke-width="${num((stroke as Record<string, unknown>)['width'], 2)}" paint-order="stroke"`
    : '';

  const shadow = p['shadow'];
  const shadowFilter = shadow && typeof shadow === 'object'
    ? `<filter id="sh" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur in="SourceAlpha" stdDeviation="${num((shadow as Record<string, unknown>)['blur'], 4)}"/><feOffset dx="${num((shadow as Record<string, unknown>)['offsetX'], 0)}" dy="${num((shadow as Record<string, unknown>)['offsetY'], 2)}" result="off"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>`
    : '';

  const background = p['background'];
  let bgRect = '';
  if (background && typeof background === 'object') {
    const bgC = background as Record<string, unknown>;
    const bgRadius = num(bgC['radius'], 4);
    const padX = num(bgC['paddingX'], 8);
    const padY = num(bgC['paddingY'], 4);
    bgRect = `<rect x="${-padX}" y="${startY - fontPx - padY}" width="${layerW + padX * 2}" height="${totalTextHeight + padY * 2}" rx="${bgRadius}" fill="${creatorColorToRgba(bgC['color'], 'rgba(0,0,0,0)')}" opacity="${num((bgC['color'] as Record<string, unknown> | undefined)?.['a'] ?? 1, 1)}"/>`;
  } else if (p['backgroundColor'] !== undefined) {
    bgRect = `<rect x="0" y="${startY - fontPx}" width="${layerW}" height="${totalTextHeight + 8}" rx="4" fill="${svgSolidColor(p['backgroundColor'], 'transparent')}"/>`;
  }

  const textLines = lines.map((line, i) => {
    const y = startY + i * fontPx * lineHeight;
    return `<text x="${x}" y="${y}" font-family="${escapeXml(fontFamily)}" font-size="${fontPx}" font-weight="${escapeXml(fontWeight)}" font-style="${fontStyle}" fill="${fill}" text-anchor="${textAnchor}" letter-spacing="${letterSpacing}"${strokeSvg}${shadowFilter ? ' filter="url(#sh)"' : ''}>${escapeXml(line)}</text>`;
  }).join('');

  const svg = `<svg width="${layerW}" height="${layerH}" xmlns="http://www.w3.org/2000/svg">${shadowFilter}${bgRect}${textLines}</svg>`;
  return Buffer.from(svg);
}

// ── Sticker layer rendering ─────────────────────────────────────────────

function buildStickerLayerSvg(
  layer: CompositionLayer,
  canvasWidth: number,
  canvasHeight: number,
): Buffer | null {
  const layerW = Math.max(1, Math.round(layer.width * canvasWidth * layer.scale));
  const layerH = Math.max(1, Math.round(layer.height * canvasHeight * layer.scale));
  const p = layer.payload;
  const opacity = num(p['opacity'], layer.opacity);

  let content = '';
  switch (layer.type) {
    case 'mention': {
      const username = '@' + str(p['username'], 'user');
      content = `<rect width="${layerW}" height="${layerH}" rx="${layerH / 2}" fill="rgba(0,0,0,0.45)"/><text x="${layerW / 2}" y="${layerH * 0.68}" font-family="sans-serif" font-size="${Math.round(layerH * 0.5)}" font-weight="600" fill="white" text-anchor="middle">${escapeXml(username)}</text>`;
      break;
    }
    case 'vote': {
      const question = str(p['question'], 'Vote');
      content = `<rect width="${layerW}" height="${layerH}" rx="12" fill="rgba(155,2,2,0.85)"/><text x="${layerW / 2}" y="${layerH * 0.6}" font-family="sans-serif" font-size="${Math.round(layerH * 0.32)}" font-weight="700" fill="white" text-anchor="middle">${escapeXml(question)}</text>`;
      break;
    }
    case 'quiz': {
      const question = str(p['question'], 'Quiz');
      content = `<rect width="${layerW}" height="${layerH}" rx="12" fill="rgba(0,0,0,0.6)"/><text x="${layerW / 2}" y="${layerH * 0.6}" font-family="sans-serif" font-size="${Math.round(layerH * 0.3)}" font-weight="700" fill="white" text-anchor="middle">${escapeXml(question)}</text>`;
      break;
    }
    case 'question': {
      const prompt = str(p['prompt'], 'Ask me');
      content = `<rect width="${layerW}" height="${layerH}" rx="12" fill="${svgSolidColor(p['backgroundColor'], '#9b0202')}"/><text x="${layerW / 2}" y="${layerH * 0.6}" font-family="sans-serif" font-size="${Math.round(layerH * 0.3)}" fill="${svgSolidColor(p['textColor'], '#ffffff')}" text-anchor="middle">${escapeXml(prompt)}</text>`;
      break;
    }
    case 'countdown': {
      const label = str(p['label'], 'Countdown');
      content = `<rect width="${layerW}" height="${layerH}" rx="12" fill="${svgSolidColor(p['color'], '#C9A46A')}"/><text x="${layerW / 2}" y="${layerH * 0.6}" font-family="sans-serif" font-size="${Math.round(layerH * 0.32)}" font-weight="700" fill="${svgSolidColor(p['textColor'], '#ffffff')}" text-anchor="middle">${escapeXml(label)}</text>`;
      break;
    }
    case 'link': {
      const cta = str(p['ctaText'], 'Link');
      content = `<rect width="${layerW}" height="${layerH}" rx="${layerH / 2}" fill="${svgSolidColor(p['backgroundColor'], '#C9A46A')}"/><text x="${layerW / 2}" y="${layerH * 0.68}" font-family="sans-serif" font-size="${Math.round(layerH * 0.45)}" font-weight="600" fill="${svgSolidColor(p['textColor'], '#ffffff')}" text-anchor="middle">${escapeXml(cta)}</text>`;
      break;
    }
    case 'location': {
      const place = str(p['placeName'], 'Location');
      content = `<rect width="${layerW}" height="${layerH}" rx="${layerH / 2}" fill="rgba(0,0,0,0.45)"/><text x="${layerW / 2}" y="${layerH * 0.68}" font-family="sans-serif" font-size="${Math.round(layerH * 0.42)}" fill="white" text-anchor="middle">${escapeXml(place)}</text>`;
      break;
    }
    case 'hashtag': {
      const tag = '#' + str(p['tag'], 'tag');
      content = `<rect width="${layerW}" height="${layerH}" rx="${layerH / 2}" fill="${svgSolidColor(p['backgroundColor'], '#C9A46A')}"/><text x="${layerW / 2}" y="${layerH * 0.68}" font-family="sans-serif" font-size="${Math.round(layerH * 0.42)}" font-weight="600" fill="${svgSolidColor(p['textColor'], '#ffffff')}" text-anchor="middle">${escapeXml(tag)}</text>`;
      break;
    }
    case 'emojiSlider': {
      const emoji = str(p['emoji'], '😍');
      const question = str(p['question'], '');
      content = `<text x="${layerH * 0.5}" y="${layerH * 0.75}" font-size="${Math.round(layerH * 0.6)}">${escapeXml(emoji)}</text><text x="${layerH + 4}" y="${layerH * 0.6}" font-family="sans-serif" font-size="${Math.round(layerH * 0.3)}" fill="white">${escapeXml(question)}</text>`;
      break;
    }
    case 'decorative': {
      const shape = str(p['shape'], 'circle');
      const color = svgSolidColor(p['color'], '#ffffff');
      const fillColor = svgSolidColor(p['fillColor'], 'none', true);
      if (shape === 'circle') {
        content = `<circle cx="${layerW / 2}" cy="${layerH / 2}" r="${Math.min(layerW, layerH) / 2}" fill="${fillColor}" stroke="${color}" stroke-width="3"/>`;
      } else if (shape === 'square') {
        content = `<rect width="${layerW}" height="${layerH}" fill="${fillColor}" stroke="${color}" stroke-width="3"/>`;
      } else if (shape === 'line') {
        content = `<line x1="0" y1="${layerH / 2}" x2="${layerW}" y2="${layerH / 2}" stroke="${color}" stroke-width="3"/>`;
      } else if (shape === 'arrow') {
        content = `<line x1="0" y1="${layerH / 2}" x2="${layerW - 10}" y2="${layerH / 2}" stroke="${color}" stroke-width="3"/><polyline points="${layerW - 14},${layerH / 2 - 8} ${layerW - 4},${layerH / 2} ${layerW - 14},${layerH / 2 + 8}" fill="none" stroke="${color}" stroke-width="3"/>`;
      } else {
        content = `<rect width="${layerW}" height="${layerH}" fill="${color}"/>`;
      }
      break;
    }
    case 'product':
    case 'look': {
      const label = str(p['snapshotTitle'] ?? p['snapshotCaption'] ?? p['hotspotLabel'], layer.type === 'product' ? 'Product' : 'Look');
      content = `<circle cx="${layerW / 2}" cy="${layerH / 2}" r="${Math.min(layerW, layerH) / 2}" fill="rgba(201,164,106,0.9)"/><text x="${layerW / 2}" y="${layerH * 0.68}" font-family="sans-serif" font-size="${Math.round(layerH * 0.35)}" font-weight="600" fill="white" text-anchor="middle">${escapeXml(label)}</text>`;
      break;
    }
    default:
      return null;
  }

  const svg = `<svg width="${layerW}" height="${layerH}" xmlns="http://www.w3.org/2000/svg" opacity="${opacity}">${content}</svg>`;
  return Buffer.from(svg);
}

async function renderOverlayPng(layer: CompositionLayer, width: number, height: number): Promise<Buffer | null> {
  if (layer.type === 'draw') return renderDrawingLayer(layer, width, height);
  if (layer.type === 'text' && layer.payload['fontReferenceWidth'] !== undefined) {
    if (!str(layer.payload['text'], '')) return null;
    return renderAuthoredText(layer, width, height);
  }
  const svg = layer.type === 'text' ? buildTextLayerSvg(layer, width, height) : buildStickerLayerSvg(layer, width, height);
  return svg ? sharp(svg).png().toBuffer() : null;
}

// ── Layer compositing ──────────────────────────────────────────────────

interface CompositeLayer {
  input: Buffer;
  /** Top-left position in canvas pixels. */
  left: number;
  top: number;
}

/**
 * Build a composite entry for a rasterised layer PNG, honouring the
 * layer's static rotation. Rotation grows the layer's bounding box, so
 * the centre-anchor top-left is recomputed from the rotated dimensions —
 * the same correction the video overlay path applies. Without this, an
 * authored rotation is classified non-trivial (forcing a render) and
 * then silently dropped by the compositor.
 */
async function compositeEntryForLayer(
  png: Buffer,
  layer: CompositionLayer,
  canvasWidth: number,
  canvasHeight: number,
): Promise<CompositeLayer> {
  let input = png;
  let boundsW = layer.width * canvasWidth * layer.scale;
  let boundsH = layer.height * canvasHeight * layer.scale;
  if (layer.rotation % 360 !== 0) {
    input = await sharp(png)
      .rotate(layer.rotation, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    const meta = await sharp(input).metadata();
    boundsW = meta.width ?? boundsW;
    boundsH = meta.height ?? boundsH;
  }
  return {
    input,
    left: Math.round(layer.x * canvasWidth - boundsW / 2),
    top: Math.round(layer.y * canvasHeight - boundsH / 2),
  };
}

// ── Video composition rendering ────────────────────────────────────────

/**
 * Build an `atempo` filter chain for an arbitrary playback speed. `atempo`
 * only accepts factors in the 0.5–2.0 range, so speeds outside that band are
 * decomposed into a product of in-range factors (e.g. 4× → 2×,2×;
 * 0.25× → 0.5×,0.5×).
 */
function buildAtempoChain(speed: number): string {
  const factors: number[] = [];
  let remaining = speed;
  while (remaining > 2.0) {
    factors.push(2.0);
    remaining /= 2.0;
  }
  while (remaining < 0.5) {
    factors.push(0.5);
    remaining /= 0.5;
  }
  factors.push(clamp(remaining, 0.5, 2.0));
  return factors.map((f) => `atempo=${f.toFixed(6)}`).join(',');
}

// ── Timeline segment model (speed curves / freeze / reverse) ────────────
//
// The composition schema can author edits that a single `setpts` cannot
// express: variable speed curves, freeze frames, and reverse playback. We
// model the rendered output as an ordered list of segments and emit one
// FFmpeg `concat` graph:
//
//   - `play`   — a source window played at a constant speed
//                ([0:v]trim → setpts=(PTS-STARTPTS)/speed)
//   - `freeze` — a held frame at a source position for a fixed output
//                duration (trim ~1 frame → tpad stop_mode=clone)
//
// Freeze semantics mirror the preview's computeSourceTime exactly: during
// the freeze window the source "keeps running underneath" — the frozen
// window's source content is skipped, so the clip's total output duration
// is unchanged. (This is the authored semantic, not CapCut's insert-time
// freeze — parity with our own preview is what matters.)
//
// Reverse is realized per-segment (`reverse` on each segment, segments
// concatenated in reverse order). Reverse-of-concat == concat-of-reversed,
// but per-segment reversal bounds `reverse`'s in-memory frame buffer to a
// single segment instead of the whole clip.
//
// Speed curves are subdivided into fixed-count segments whose speed is
// sampled at the segment midpoint — a piecewise-constant approximation of
// the authored curve, matching how the preview approximates via
// averageSpeed().

/** A speed curve control point as authored by the frontend. */
interface SpeedCurvePoint {
  position: number;
  speed: number;
}

/** Parsed speed curve (points sorted by position + easing mode). */
interface ParsedSpeedCurve {
  points: SpeedCurvePoint[];
  easing: 'linear' | 'smooth' | 'hold';
}

/** One output-ordered video segment. Times are in ms relative to the
 *  trimmed window start (graph time base 0 = trimStartMs). */
type VideoSegment =
  | { kind: 'play'; srcStartMs: number; srcEndMs: number; speed: number }
  | { kind: 'freeze'; atSourceMs: number; outDurMs: number };

/** Parse a defensive speedCurve payload into a normalized curve, or null. */
function parseSpeedCurve(raw: unknown): ParsedSpeedCurve | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const pointsRaw = obj['points'];
  if (!Array.isArray(pointsRaw) || pointsRaw.length < 2) return null;
  const points: SpeedCurvePoint[] = [];
  for (const p of pointsRaw) {
    if (!p || typeof p !== 'object') continue;
    const r = p as Record<string, unknown>;
    const position = num(r['position'], NaN);
    const speed = num(r['speed'], NaN);
    if (!Number.isFinite(position) || !Number.isFinite(speed)) continue;
    points.push({ position: clamp(position, 0, 1), speed: clamp(speed, 0.25, 4) });
  }
  if (points.length < 2) return null;
  points.sort((a, b) => a.position - b.position);
  const easingRaw = str(obj['easing'], 'linear');
  const easing: ParsedSpeedCurve['easing'] =
    easingRaw === 'smooth' || easingRaw === 'hold' ? easingRaw : 'linear';
  return { points, easing };
}

/**
 * Sample the instantaneous speed at a normalized position (0–1) on the
 * curve. Mirrors the frontend's `sampleSpeedAtPosition` exactly (linear /
 * smoothstep / hold-step interpolation between sorted control points).
 */
function sampleSpeedCurve(curve: ParsedSpeedCurve, position: number): number {
  const pos = clamp(position, 0, 1);
  const points = curve.points;
  if (points.length === 0) return 1;
  if (points.length === 1) return points[0]!.speed;

  let before = points[0]!;
  let after = points[points.length - 1]!;
  for (let i = 0; i < points.length - 1; i++) {
    if (pos >= points[i]!.position && pos <= points[i + 1]!.position) {
      before = points[i]!;
      after = points[i + 1]!;
      break;
    }
  }
  if (curve.easing === 'hold') return before.speed;

  const t = (pos - before.position) / Math.max(0.001, after.position - before.position);
  const k = curve.easing === 'smooth' ? t * t * (3 - 2 * t) : t;
  return before.speed + (after.speed - before.speed) * k;
}

/** How many sub-segments a speed curve is subdivided into. 24 subdivisions
 *  gives ≤4% position error per segment on typical curves — visually
 *  indistinguishable from continuous ramping while keeping the concat graph
 *  small. */
const SPEED_CURVE_SEGMENTS = 24;

/**
 * Build the output-ordered segment list for a trimmed video window.
 *
 * @param trimmedDurationMs  The source window length (post-trim, ms).
 * @param speed              Constant playback speed (ignored when curve set).
 * @param curve              Parsed speed curve, or null.
 * @param freezeFrameMs      Source-relative position to freeze at, or NaN.
 * @param freezeDurationMs   Output duration of the freeze hold (ms).
 */
function buildVideoSegments(
  trimmedDurationMs: number,
  speed: number,
  curve: ParsedSpeedCurve | null,
  freezeFrameMs: number,
  freezeDurationMs: number,
): VideoSegment[] {
  let segs: VideoSegment[];
  if (curve) {
    segs = [];
    const n = SPEED_CURVE_SEGMENTS;
    for (let i = 0; i < n; i++) {
      const p0 = i / n;
      const p1 = (i + 1) / n;
      const s = clamp(sampleSpeedCurve(curve, (p0 + p1) / 2), 0.25, 4);
      segs.push({
        kind: 'play',
        srcStartMs: p0 * trimmedDurationMs,
        srcEndMs: p1 * trimmedDurationMs,
        speed: s,
      });
    }
  } else {
    segs = [{
      kind: 'play',
      srcStartMs: 0,
      srcEndMs: trimmedDurationMs,
      speed,
    }];
  }

  // Insert the freeze hold with skip-under semantics: the segment containing
  // the freeze point splits into pre-freeze, freeze-hold, and post-freeze
  // (post starts freezeDur*speed later in source time — the frozen window's
  // source content is skipped, matching the preview's computeSourceTime).
  if (Number.isFinite(freezeFrameMs) && freezeDurationMs > 0 && freezeFrameMs >= 0 && freezeFrameMs < trimmedDurationMs) {
    const out: VideoSegment[] = [];
    for (const seg of segs) {
      if (seg.kind !== 'play' || freezeFrameMs < seg.srcStartMs || freezeFrameMs >= seg.srcEndMs) {
        out.push(seg);
        continue;
      }
      const skipMs = freezeDurationMs * seg.speed;
      // A freeze exactly at a segment start (including clip position 0)
      // emits no pre-segment — the hold leads the segment.
      if (freezeFrameMs > seg.srcStartMs) {
        out.push({ kind: 'play', srcStartMs: seg.srcStartMs, srcEndMs: freezeFrameMs, speed: seg.speed });
      }
      out.push({ kind: 'freeze', atSourceMs: freezeFrameMs, outDurMs: freezeDurationMs });
      const postStart = freezeFrameMs + skipMs;
      if (postStart < seg.srcEndMs) {
        out.push({ kind: 'play', srcStartMs: postStart, srcEndMs: seg.srcEndMs, speed: seg.speed });
      }
    }
    segs = out;
  }
  return segs;
}

/** Total output duration of a segment list (ms). */
function segmentsOutputDurationMs(segs: VideoSegment[]): number {
  let total = 0;
  for (const seg of segs) {
    total += seg.kind === 'play'
      ? (seg.srcEndMs - seg.srcStartMs) / seg.speed
      : seg.outDurMs;
  }
  return total;
}

/** Format milliseconds as a fixed-precision seconds string for FFmpeg. */
function msToSec(ms: number): string {
  return (ms / 1000).toFixed(3);
}

// ── Video overlay burn-in helpers ──────────────────────────────────────

/**
 * Font file path for FFmpeg `drawtext`. The `drawtext` filter requires a
 * concrete font file (`fontfile`) when libfontconfig is unavailable (the
 * default in the Alpine runtime image). Overridable via env so deployments
 * can point at an installed font. When absent, legacy drawtext rendering
 * fails; authored overlays are never removed to make an encode succeed.
 */
const DRAWTEXT_FONT_PATH =
  process.env['FFMPEG_DRAWTEXT_FONT_PATH'] ?? '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';

function toHex2(value: number): string {
  return clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0');
}

/**
 * Resolve a text layer's fill colour to an FFmpeg `drawtext` `fontcolor`
 * value (`0xRRGGBB`, with an `@alpha` suffix when semi-transparent). Mirrors
 * the SVG path's colour resolution: a Creator colour object takes
 * precedence, falling back to the `textColor` hex string.
 */
function drawtextFontColor(layer: CompositionLayer): string {
  const p = layer.payload;
  if (p['fill'] !== undefined && typeof p['fill'] === 'object') {
    const c = p['fill'] as Record<string, unknown>;
    const r = num(c['r'], 1) * 255;
    const g = num(c['g'], 1) * 255;
    const b = num(c['b'], 1) * 255;
    const a = num(c['a'], 1);
    const hex = `0x${toHex2(r)}${toHex2(g)}${toHex2(b)}`;
    return a < 1 ? `${hex}@${a.toFixed(3)}` : hex;
  }
  const hex = p['textColor'] === undefined ? '#ffffff' : p['textColor'];
  if (typeof hex !== 'string' || !/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) {
    throw new Error('Legacy video text requires a hexadecimal color');
  }
  const digits = hex.slice(1);
  return `0x${digits.length < 6 ? [...digits].map(digit => digit + digit).join('') : digits}`;
}

/**
 * Escape a string for use as the `text` value of an FFmpeg `drawtext`
 * filter. The value is wrapped in single quotes (so `:`, `,`, `;` and spaces
 * are literal); a literal single quote is emitted as `'\''` (close, escape,
 * reopen) and `%` is backslash-escaped so drawtext does not interpret it as
 * a variable expansion. Newlines collapse to spaces (drawtext renders a
 * single line per filter).
 */
function escapeDrawtextText(text: string): string {
  return `'${text.replace(/\n/g, ' ').replace(/'/g, "'\\''").replace(/%/g, '\\%')}'`;
}

/**
 * Build a single `drawtext` filter string for a text overlay layer. Maps
 * the layer's normalized position/size to pixel coordinates based on the
 * video dimensions, scales the authored font size to the video resolution,
 * and honours horizontal alignment via drawtext `text_w` expressions.
 * Returns `null` when the layer has no text or a non-positive font size.
 */
function buildDrawtextFilter(
  layer: CompositionLayer,
  videoWidth: number,
  videoHeight: number,
  canvasWidth: number,
  fps = 30,
  outputDurationMs = 0,
): string | null {
  const p = layer.payload;
  const text = str(p['text'], '');
  if (!text) return null;

  const layerW = layer.width * videoWidth * layer.scale;
  const layerH = layer.height * videoHeight * layer.scale;
  const left = layer.x * videoWidth - layerW / 2;
  const top = layer.y * videoHeight - layerH / 2;

  const fontSizeRaw = num(p['fontSize'], 0);
  const fontPx = fontSizeRaw > 0
    ? Math.min(Math.round(fontSizeRaw * (videoWidth / canvasWidth)), Math.round(layerH * 0.95))
    : Math.round(layerH * 0.7);
  if (fontPx <= 0) return null;

  const fontColor = drawtextFontColor(layer);
  const alignment = str(p['alignment'], 'center');
  // Position keyframes drive the layer's X-centre (normalized 0–1) — the
  // preview maps the keyframed value straight to translateX, so an animated
  // drawtext follows center semantics regardless of authored alignment.
  const posSamples = layer.keyframes
    ? samplePropertyTrack(layer.keyframes, 'position', fps, outputDurationMs)
    : null;
  let xExpr: string;
  if (posSamples) {
    xExpr = `(${samplesToStaircaseExpr(posSamples, fps)})*W-text_w/2`;
  } else if (alignment === 'left') {
    xExpr = String(Math.round(left));
  } else if (alignment === 'right') {
    xExpr = `${Math.round(left + layerW)}-text_w`;
  } else {
    xExpr = `${Math.round(left + layerW / 2)}-text_w/2`;
  }
  const yExpr = String(Math.round(top));

  // Opacity keyframes → drawtext `alpha` expression (evaluated per frame,
  // 0–1 range), folded with the layer's static opacity.
  const opaSamples = layer.keyframes
    ? samplePropertyTrack(layer.keyframes, 'opacity', fps, outputDurationMs)
    : null;
  const alphaOpt = opaSamples
    ? `:alpha='(${samplesToStaircaseExpr(opaSamples.map((v) => clamp(v, 0, 1)), fps)})*${layer.opacity.toFixed(3)}'`
    : '';

  // Timed overlay window: gate the drawtext on output time so the text is
  // only burned in during its authored [startMs, endMs) window. `t` is the
  // output timestamp in seconds; the clip's page timeline starts at 0.
  const enable = layer.timeRange && layer.timeRange.endMs > layer.timeRange.startMs
    ? `:enable='between(t,${msToSec(layer.timeRange.startMs)},${msToSec(layer.timeRange.endMs)})'`
    : '';

  return (
    `drawtext=fontfile='${DRAWTEXT_FONT_PATH}'` +
    `:text=${escapeDrawtextText(text)}` +
    `:fontcolor=${fontColor}:fontsize=${fontPx}:x='${xExpr}':y='${yExpr}'` +
    alphaOpt +
    enable
  );
}

/**
 * Rasterise every sticker overlay layer into a single transparent PNG the
 * size of the video frame, positioned at each layer's authored location.
 * Sticker SVGs are produced by {@link buildStickerLayerSvg} (reused from the
 * image path) and converted to PNG with sharp, then composited onto a
 * transparent canvas. Required layers must all rasterise; a partial overlay
 * cannot represent the authored composition. Returns `null` for no layers.
 */
async function buildStickerOverlayPng(
  layers: CompositionLayer[],
  videoWidth: number,
  videoHeight: number,
): Promise<Buffer | null> {
  if (layers.length === 0 || videoWidth <= 0 || videoHeight <= 0) return null;

  const composites: Array<{ input: Buffer; left: number; top: number }> = [];
  for (const layer of layers) {
    try {
      let png = await renderOverlayPng(layer, videoWidth, videoHeight);
      if (!png) throw new Error(`Required ${layer.type} overlay could not be rendered`);
      let boundsW = layer.width * videoWidth * layer.scale;
      let boundsH = layer.height * videoHeight * layer.scale;
      if (layer.rotation % 360 !== 0) {
        // Static rotation: rotate the tight PNG on a transparent field so
        // the authored angle survives export (previously dropped — the
        // composite path had no rotation step).
        const rotated = await sharp(png)
          .rotate(layer.rotation, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .png()
          .toBuffer();
        const meta = await sharp(rotated).metadata();
        png = rotated;
        boundsW = meta.width ?? boundsW;
        boundsH = meta.height ?? boundsH;
      }
      // Centre-anchor: top-left = centre minus (possibly rotated) half-bounds.
      const left = Math.round(layer.x * videoWidth - boundsW / 2);
      const top = Math.round(layer.y * videoHeight - boundsH / 2);
      composites.push({ input: png, left, top });
    } catch (error) {
      logger.warn(
        { layerId: layer.id, layerType: layer.type, error: String(error) },
        '[compositionRenderer] required sticker overlay render failed',
      );
      throw error;
    }
  }
  if (composites.length === 0) return null;

  const canvas = await sharp({
    create: {
      width: Math.max(1, Math.round(videoWidth)),
      height: Math.max(1, Math.round(videoHeight)),
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  }).png().toBuffer();

  return sharp(canvas)
    .composite(
      composites.map((c) => ({ input: c.input, left: c.left, top: c.top, blend: 'over' })),
    )
    .png()
    .toBuffer();
}

// ── Keyframed overlay animation ────────────────────────────────────────
//
// Layers with authored keyframes cannot ride the static full-frame PNG
// composite (their transform changes per frame). Each animated layer gets
// its own tight PNG rasterised at identity scale/opacity, looped into a
// video-rate input, then transformed per frame:
//
//   scale=eval=frame  — keyframed scale (absolute; replaces layer.scale,
//                        matching the preview's shared-value overwrite)
//   rotate            — keyframed rotation (and previously-dropped static
//                        rotation), ow/oh=rotw/roth keeps the centre fixed
//   geq               — keyframed opacity folded with static layer.opacity
//   overlay x/y       — keyframed position (X-centre, normalized) or the
//                        static centre; -overlay_w/2 keeps centre-anchor
//                        under the per-frame size changes above
//
// Sampling the frontend-ported evaluator at the output frame rate makes
// the staircase expression frame-exact with the preview — the preview only
// ever renders whole frames.

/** Keyframe property tracks resolved to per-frame expressions. */
interface AnimatedOverlayPlan {
  /** Per-frame scale expression (absolute), or null when unkeyframed. */
  scaleExpr: string | null;
  /** Per-frame rotation expression in degrees, or null when unkeyframed. */
  rotationExpr: string | null;
  /** Per-frame opacity expression (0–1, folded with static opacity), or null. */
  opacityExpr: string | null;
  /** Per-frame normalized X-centre expression, or null when unkeyframed. */
  positionExpr: string | null;
}

function planAnimatedOverlay(
  layer: CompositionLayer,
  fps: number,
  outputDurationMs: number,
): AnimatedOverlayPlan {
  const kfs = layer.keyframes;
  const track = (prop: ParsedKeyframe['property']) =>
    kfs ? samplePropertyTrack(kfs, prop, fps, outputDurationMs) : null;
  const pos = track('position');
  const scale = track('scale');
  const rot = track('rotation');
  const opa = track('opacity');
  return {
    positionExpr: pos
      ? samplesToStaircaseExpr(pos.map((v) => clamp(v, 0, 1)), fps)
      : null,
    scaleExpr: scale
      ? samplesToStaircaseExpr(scale.map((v) => clamp(v, 0, 8)), fps)
      : null,
    rotationExpr: rot ? samplesToStaircaseExpr(rot, fps) : null,
    opacityExpr: opa
      ? samplesToStaircaseExpr(opa.map((v) => clamp(v, 0, 1)), fps)
      : null,
  };
}

/**
 * The per-input filter chain that turns a looped still PNG (or the media
 * stream) into an animated overlay: constant frame rate, duration bound,
 * then per-frame scale → rotate → opacity.
 */
function buildAnimatedInputChain(plan: AnimatedOverlayPlan, staticRotation: number, staticOpacity: number): string {
  const chain: string[] = ['format=rgba'];
  // Rotate BEFORE scale: rotate's ow/oh are evaluated once at init, so its
  // input dims must stay constant — rotw(iw)/roth(ih) give the full-rotation
  // bounding box. scale=eval=frame then varies dims per frame on top.
  // Uniform scale and rotation commute, so ordering is visually exact.
  const angleExpr = plan.rotationExpr
    ?? (staticRotation % 360 !== 0 ? staticRotation.toFixed(4) : null);
  if (angleExpr) {
    chain.push(`rotate=a='(${angleExpr})*PI/180':ow='rotw(iw)':oh='roth(ih)':c=none`);
  }
  if (plan.scaleExpr) {
    chain.push(`scale=eval=frame:w='iw*(${plan.scaleExpr})':h='ih*(${plan.scaleExpr})'`);
  }
  const opacityMul = plan.opacityExpr
    ? `(${plan.opacityExpr})*${staticOpacity.toFixed(3)}`
    : staticOpacity < 1
      ? staticOpacity.toFixed(3)
      : null;
  if (opacityMul) {
    chain.push(
      `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*${opacityMul}'`,
    );
  }
  return chain.join(',');
}

/** Centre-anchored overlay x/y expressions for an animated layer. */
function animatedOverlayXY(layer: CompositionLayer, plan: AnimatedOverlayPlan): { x: string; y: string } {
  const xCenter = plan.positionExpr ? `(${plan.positionExpr})` : layer.x.toFixed(4);
  return {
    x: `(${xCenter})*main_w-overlay_w/2`,
    y: `${layer.y.toFixed(4)}*main_h-overlay_h/2`,
  };
}

/**
 * Burn authored trim and speed edits from a video media layer into a single
 * MP4 using FFmpeg. Downloads the source to a temp file, applies input-seek
 * trim (`-ss`/`-t`) and a `setpts`/`atempo` speed filter chain, then encodes
 * to H.264 + AAC for standard web playback.
 *
 * Text overlays are burned in via FFmpeg `drawtext` filters and sticker
 * overlays via a composited PNG burned in with the `overlay` filter. The
 * `setpts` speed filter always leads the video filter chain, followed by
 * `drawtext` and then `overlay`. When sticker overlays are present the
 * whole graph is expressed with `-filter_complex` (the `overlay` filter
 * needs a second input); otherwise a simple `-vf` chain is used.
 *
 * Defensive by contract: any failure (fetch, probe, transcode, I/O) is logged
 * and returns `null` so the publication flow falls back to the source URL.
 * Overlay failures produce no artifact; authored layers are never removed
 * for a successful retry. Temp files are cleaned up
 * in a `finally` block on every path.
 */
async function renderVideoComposition(
  layer: CompositionLayer,
  overlayLayers: CompositionLayer[],
  canvasWidth: number,
  sourceUrl: string,
  onProgress?: (fraction: number) => void,
  canvasBackgroundColor = '#1a1a1a',
  streamOutput?: RenderCompositionOptions['streamOutput'],
  allowedUrls: ReadonlySet<string> = new Set([sourceUrl]),
): Promise<RenderedComposition | null> {
  const trimStartMs = num(layer.payload['trimStartMs'], 0);
  const trimEndMs = num(layer.payload['trimEndMs'], 0);
  const speed = clamp(num(layer.payload['speed'], 1), 0.25, 4);
  const sourceDurationMs = num(layer.payload['videoDurationMs'], 0);
  // Mute is authored as `volume === 0` (the composition schema has no
  // dedicated mute flag; the timeline audio panel writes volume 0).
  const volume = clamp(num(layer.payload['volume'], 1), 0, 1);
  const muted = volume === 0;
  // Advanced edits (Wave 12): reverse playback, freeze frames, variable
  // speed curves, and audio fades — all authored in the poster editor and
  // previously dropped by the backend renderer.
  const reversed = bool(layer.payload['reversed'], false);
  const freezeFrameMs = num(layer.payload['freezeFrameMs'], NaN);
  const freezeDurationMs = num(layer.payload['freezeDurationMs'], 0);
  const fadeInMs = clamp(num(layer.payload['fadeInMs'], 0), 0, 5000);
  const fadeOutMs = clamp(num(layer.payload['fadeOutMs'], 0), 0, 5000);
  const speedCurve = parseSpeedCurve(layer.payload['speedCurve']);

  // Resolve the trimmed window. When trimEndMs is unset, the window extends
  // to the end of the source (use the probed/source duration if known).
  const effectiveEndMs = trimEndMs > trimStartMs ? trimEndMs : sourceDurationMs;
  const trimmedDurationMs = effectiveEndMs > trimStartMs
    ? effectiveEndMs - trimStartMs
    : 0;

  // Pick the cheapest render path. The media + overlay layers are
  // reconstructed into a minimal document so getVideoRenderPath can classify
  // defensively (it parses the same shape the publication flow produces).
  // The background is irrelevant for a full-frame video, so a solid default
  // is supplied — only the media layer and overlays drive the classification.
  const renderPath = getVideoRenderPath({
    type: 'look',
    canvas: { aspectRatio: 1, background: { type: 'color', value: '#1a1a1a' } },
    pages: [{ id: 'page', layers: [layer, ...overlayLayers] }],
  });

  let inputPath: string | null = null;
  let outputPath: string | null = null;
  const overlayPngPaths: string[] = [];
  try {
    // Download the source video to a temp file.
    let sourceBuffer: Buffer;
    try {
      sourceBuffer = await fetchSourceBuffer(sourceUrl, allowedUrls, SOURCE_VIDEO_MAX_BYTES);
    } catch (error) {
      logger.warn({ sourceUrl, error: String(error) }, '[compositionRenderer] video source fetch failed');
      return null;
    }

    inputPath = path.join(tmpdir(), `comp-video-in-${randomUUID()}.mp4`);
    await writeFile(inputPath, sourceBuffer);

    // Probe for dimensions, audio presence, and duration. Best-effort: a
    // probe failure does not abort the render (ffmpeg can transcode formats
    // ffprobe occasionally misreports), but we lose progress + dimensions.
    let width = 0;
    let height = 0;
    let hasAudio = false;
    let durationMs = sourceDurationMs;
    let probeFrameRate = 30;
    let audioSampleRate = 48000;
    let audioChannelLayout = 'stereo';
    try {
      const probe = await probeMedia(inputPath);
      width = probe.width ?? 0;
      height = probe.height ?? 0;
      hasAudio = probe.audioCodec !== null;
      if (probe.durationMs && probe.durationMs > 0) durationMs = probe.durationMs;
      if (probe.frameRate && probe.frameRate > 0) probeFrameRate = probe.frameRate;
      if (probe.audioSampleRate && probe.audioSampleRate > 0) audioSampleRate = probe.audioSampleRate;
      if (probe.audioChannels === 1) audioChannelLayout = 'mono';
    } catch (error) {
      logger.warn({ sourceUrl, error: String(error) }, '[compositionRenderer] video probe failed');
    }

    outputPath = path.join(tmpdir(), `comp-video-out-${randomUUID()}.mp4`);

    // ── Remux path (fast, lossless) ───────────────────────────────────
    // When the only edits are trim and/or mute, the source streams can be
    // copied verbatim (`-c copy`) into a new container with input-seek trim
    // (`-ss`/`-t`) and audio dropped (`-an`) when muted. No re-encode, no
    // filter graph — ~10x faster than the transcode path and lossless.
    if (renderPath === 'remux') {
      const buildRemuxArgs = (): string[] => {
        const a: string[] = ['-y'];
        // Input-seek trim. -ss before -i is a fast input seek; -t limits
        // the read duration so the trim window is exact.
        if (trimStartMs > 0) {
          a.push('-ss', (trimStartMs / 1000).toFixed(3));
        }
        if (trimmedDurationMs > 0) {
          a.push('-t', (trimmedDurationMs / 1000).toFixed(3));
        }
        a.push('-i', inputPath!);
        // Stream copy: pass video (and audio, unless muted) through without
        // re-encoding. -an drops the audio stream entirely when muted.
        a.push('-c', 'copy');
        if (muted) {
          a.push('-an');
        }
        a.push('-movflags', '+faststart', outputPath!);
        return a;
      };

      const outputDurationMs = trimmedDurationMs > 0 ? trimmedDurationMs : durationMs;
      await runFfmpeg(buildRemuxArgs(), onProgress, {
        totalDurationMs: outputDurationMs,
        timeoutMs: VIDEO_RENDER_TIMEOUT_MS,
      });

      const buffer = await readFile(outputPath);

      logger.info(
        {
          sourceUrl,
          width,
          height,
          trimStartMs,
          trimEndMs,
          muted,
          size: buffer.length,
        },
        '[compositionRenderer] video composition remuxed (stream copy)',
      );

      return {
        buffer,
        contentType: 'video/mp4',
        width,
        height,
        durationMs: outputDurationMs,
      };
    }

    // ── Transcode path (re-encode) ────────────────────────────────────
    // ── Segment model ────────────────────────────────────────────────
    // Advanced edits (speed curve, freeze frame, reverse) decompose the
    // trimmed window into output-ordered segments concatenated by FFmpeg.
    // Advanced graphs and sticker overlays both require -filter_complex;
    // plain speed/text still uses the cheaper -vf/-af path. Computed before
    // the overlay build because keyframe sampling needs outputDurationMs.
    const frameMs = 1000 / probeFrameRate;
    const windowMs = trimmedDurationMs > 0 ? trimmedDurationMs : durationMs;
    const hasFreeze = Number.isFinite(freezeFrameMs) && freezeDurationMs > 0
      && freezeFrameMs >= 0 && freezeFrameMs < windowMs;
    const advancedVideo = speedCurve !== null || hasFreeze || reversed;
    const segs: VideoSegment[] = advancedVideo
      ? buildVideoSegments(windowMs, speed, speedCurve, freezeFrameMs, freezeDurationMs)
      : [];
    const outputDurationMs = advancedVideo
      ? segmentsOutputDurationMs(segs)
      : speed !== 1 && windowMs > 0
        ? windowMs / speed
        : windowMs;

    // Build overlay burn-in: text layers → drawtext filters, sticker layers
    // → composited PNGs overlaid via the `overlay` filter. Sticker layers
    // are grouped by their authored timeRange so each PNG input can be
    // gated independently via `enable='between(t,…)'` — a single composite
    // PNG could not express per-layer timing.
    //
    // Keyframed layers split off into per-layer animated inputs: drawtext
    // can only express position (x) and opacity per frame, so a text layer
    // carrying scale/rotation keyframes is rasterised into the animated-PNG
    // path where all four properties are realizable.
    const textLayers = overlayLayers.filter((l) => l.type === 'text');
    const stickerLayers = overlayLayers.filter((l) => l.type !== 'text');
    const drawtextLayers = textLayers.filter(
      (l) => l.payload['fontReferenceWidth'] === undefined
        && !(l.keyframes ?? []).some((k) => k.property === 'scale' || k.property === 'rotation'),
    );
    const animatedOverlayLayers = [
      ...stickerLayers.filter((l) => layerHasKeyframes(l.keyframes)),
      ...textLayers.filter((l) => !drawtextLayers.includes(l)),
    ];
    const staticStickerLayers = stickerLayers.filter((l) => !layerHasKeyframes(l.keyframes));

    if (overlayLayers.length > 0 && (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)) {
      throw new Error('Video dimensions are required to render authored overlays');
    }

    const drawtextFilters: string[] = [];
    for (const tl of drawtextLayers) {
      try {
        const filter = width > 0 && height > 0
          ? buildDrawtextFilter(tl, width, height, canvasWidth, probeFrameRate, outputDurationMs)
          : null;
        if (filter) drawtextFilters.push(filter);
      } catch (error) {
        logger.warn(
          { layerId: tl.id, error: String(error) },
          '[compositionRenderer] required text overlay build failed',
        );
        throw error;
      }
    }

    // Rasterise each keyframed overlay into its own tight PNG. Scale and
    // opacity are neutralised in the raster when the corresponding track is
    // keyframed — the FFmpeg chain applies them per frame instead.
    const animatedOverlays: Array<{
      pngPath: string;
      layer: CompositionLayer;
      plan: AnimatedOverlayPlan;
    }> = [];
    for (const al of animatedOverlayLayers) {
      try {
        const plan = planAnimatedOverlay(al, probeFrameRate, outputDurationMs);
        const rasterLayer: CompositionLayer = {
          ...al,
          scale: plan.scaleExpr ? 1 : al.scale,
          opacity: plan.opacityExpr ? 1 : al.opacity,
          payload: plan.opacityExpr ? { ...al.payload, opacity: 1 } : al.payload,
        };
        const png = await renderOverlayPng(rasterLayer, width, height);
        if (!png) {
          if (al.type === 'text' && !str(al.payload['text'], '')) continue;
          throw new Error(`Required ${al.type} overlay could not be rendered`);
        }
        const pngPath = path.join(tmpdir(), `comp-anov-${randomUUID()}.png`);
        await writeFile(pngPath, png);
        overlayPngPaths.push(pngPath);
        animatedOverlays.push({ pngPath, layer: al, plan });
      } catch (error) {
        logger.warn(
          { layerId: al.id, error: String(error) },
          '[compositionRenderer] required animated overlay rasterise failed',
        );
        throw error;
      }
    }

    // Group sticker layers by identical timeRange (empty key = always on).
    const stickerGroups: Array<{ pngPath: string; timeRange: { startMs: number; endMs: number } | null }> = [];
    if (staticStickerLayers.length > 0 && width > 0 && height > 0) {
      const buckets = new Map<string, { layers: CompositionLayer[]; timeRange: { startMs: number; endMs: number } | null }>();
      for (const sl of staticStickerLayers) {
        const tr = sl.timeRange && sl.timeRange.endMs > sl.timeRange.startMs ? sl.timeRange : null;
        const key = tr ? `${tr.startMs}:${tr.endMs}` : '';
        const bucket = buckets.get(key) ?? { layers: [], timeRange: tr };
        bucket.layers.push(sl);
        buckets.set(key, bucket);
      }
      for (const bucket of buckets.values()) {
        try {
          const png = await buildStickerOverlayPng(bucket.layers, width, height);
          if (!png) throw new Error('Required sticker overlay group could not be rendered');
          const pngPath = path.join(tmpdir(), `comp-overlay-${randomUUID()}.png`);
          await writeFile(pngPath, png);
          overlayPngPaths.push(pngPath);
          stickerGroups.push({ pngPath, timeRange: bucket.timeRange });
        } catch (error) {
          logger.warn(
            { error: String(error) },
            '[compositionRenderer] required sticker overlay group failed',
          );
          throw error;
        }
      }
    }

    // Authored pixel effects on the media layer — filters, recipes,
    // adjusts, blur, vignette, grain — translate into an FFmpeg chain
    // applied to the media stream BEFORE overlay compositing (matching
    // the image path, where effects grade the media and overlays draw
    // on top ungraded). LUT temp files join the overlay cleanup list.
    const mediaEffects = parseEffects(layer.payload);
    const effectChain = mediaEffects.length > 0
      ? await buildVideoEffectFilters(mediaEffects, overlayPngPaths)
      : [];

    // Post-segment audio processing shared by both graph shapes: partial
    // volume and authored fades apply in output time after the segment
    // structure is assembled.
    const audioPostChain = (): string[] => {
      const chain: string[] = [];
      if (volume > 0 && volume < 1) chain.push(`volume=${volume}`);
      if (fadeInMs > 0) chain.push(`afade=t=in:st=0:d=${msToSec(fadeInMs)}`);
      if (fadeOutMs > 0 && outputDurationMs > 0) {
        const st = Math.max(0, outputDurationMs - fadeOutMs);
        chain.push(`afade=t=out:st=${msToSec(st)}:d=${msToSec(fadeOutMs)}`);
      }
      return chain;
    };
    const audioOut = hasAudio && !muted;

    // Build the FFmpeg argument vector with all authored overlays.
    // Streaming swaps file output for a pipe so upload overlaps encode.
    const buildArgs = (streaming: boolean): string[] => {
      const a: string[] = ['-y'];
      // Input-seek trim. -ss before -i is a fast input seek; -t before -i
      // limits the input read duration so the trim window is exact
      // regardless of subsequent speed filtering. Filter-graph time base
      // 0 corresponds to the trim start.
      if (trimStartMs > 0) {
        a.push('-ss', (trimStartMs / 1000).toFixed(3));
      }
      if (trimmedDurationMs > 0) {
        a.push('-t', (trimmedDurationMs / 1000).toFixed(3));
      }
      a.push('-i', inputPath!);

      const activeDrawtexts = drawtextFilters;
      const activeStickerGroups = stickerGroups;
      const activeAnimated = animatedOverlays;
      // Sticker PNGs are inputs 1..K (one per timeRange group); each
      // animated layer follows as a `-loop 1` input at the output frame
      // rate so its `t` tracks output time for the sampled expressions.
      for (const g of activeStickerGroups) a.push('-i', g.pngPath);
      const animBase = 1 + activeStickerGroups.length;
      for (const ap of activeAnimated) {
        a.push('-loop', '1', '-framerate', String(probeFrameRate), '-i', ap.pngPath);
      }

      // The media stream needs the canvas-wrap path whenever it carries
      // authored transforms — keyframed animation OR static transforms
      // (rotation, scale, off-centre position, non-full-bleed size) that
      // the preview applies but a bare stream copy would drop.
      const mediaAnimated = layerHasKeyframes(layer.keyframes)
        || layer.rotation % 360 !== 0
        || layer.scale !== 1
        || layer.opacity < 1
        || layer.x !== 0.5 || layer.y !== 0.5
        || layer.width !== 1 || layer.height !== 1;
      const useComplex = advancedVideo || activeStickerGroups.length > 0
        || activeAnimated.length > 0 || mediaAnimated;

      if (useComplex) {
        const parts: string[] = [];

        // ── Video stage ──────────────────────────────────────────────
        let vCur = '0:v';
        let vSeq = 0;
        const vNext = () => `v${vSeq++}`;
        if (advancedVideo) {
          const vLabels: string[] = [];
          segs.forEach((seg, i) => {
            const label = `vseg${i}`;
            if (seg.kind === 'play') {
              // Frame-indexed trim: second-based boundaries double-count
              // the shared edge frame at every segment junction (~1 frame
              // of drift per boundary, ~24 boundaries on a speed curve).
              // start_frame/end_frame partition the window exactly — the
              // segments tile the frame space with no overlap or gap.
              const startFrame = Math.round((seg.srcStartMs * probeFrameRate) / 1000);
              const endFrame = Math.round((seg.srcEndMs * probeFrameRate) / 1000);
              let chain =
                `trim=start_frame=${startFrame}:end_frame=${endFrame}` +
                `,setpts=(PTS-STARTPTS)/${seg.speed}`;
              // Per-segment reverse bounds the frame buffer; concat order
              // below is reversed to produce the authored backwards play.
              if (reversed) chain += ',reverse';
              parts.push(`[0:v]${chain}[${label}]`);
            } else {
              // Freeze: isolate exactly one frame at the freeze source
              // position, then clone-hold it for the authored output
              // duration. A two-frame window + select='eq(n,0)' guarantees
              // a frame survives index rounding — a single-frame window
              // can yield zero frames and break the concat graph.
              const freezeFrame = Math.round((seg.atSourceMs * probeFrameRate) / 1000);
              parts.push(
                `[0:v]trim=start_frame=${freezeFrame}:end_frame=${freezeFrame + 2}` +
                `,select='eq(n,0)'` +
                `,setpts=PTS-STARTPTS` +
                `,tpad=stop_mode=clone:stop=${msToSec(Math.max(0, seg.outDurMs - frameMs))}` +
                `[${label}]`,
              );
            }
            vLabels.push(label);
          });
          const order = reversed ? [...vLabels].reverse() : vLabels;
          parts.push(`${order.map((l) => `[${l}]`).join('')}concat=n=${vLabels.length}:v=1:a=0[${vNext()}]`);
          vCur = `v${vSeq - 1}`;
        } else if (speed !== 1) {
          parts.push(`[0:v]setpts=PTS/${speed}[${vNext()}]`);
          vCur = `v${vSeq - 1}`;
        }
        if (effectChain.length > 0) {
          // Grade the media stream before any transform/overlay stage so
          // the canvas background and stickers stay ungraded.
          parts.push(`[${vCur}]${effectChain.join(',')}[${vNext()}]`);
          vCur = `v${vSeq - 1}`;
        }
        if (mediaAnimated) {
          // Transformed media layer: resize to the authored layer bounds,
          // run the (possibly keyframed) transform chain, then composite
          // onto a canvas-colour background so position/scale can move it
          // off full-bleed.
          const mediaPlan = planAnimatedOverlay(layer, probeFrameRate, outputDurationMs);
          const layerW = Math.max(1, Math.round(layer.width * width));
          const layerH = Math.max(1, Math.round(layer.height * height));
          const preScale = layerW !== width || layerH !== height
            ? `scale=${layerW}:${layerH},`
            : '';
          const chain = buildAnimatedInputChain(
            {
              ...mediaPlan,
              scaleExpr: mediaPlan.scaleExpr
                ?? (layer.scale !== 1 ? layer.scale.toFixed(4) : null),
            },
            layer.rotation,
            layer.opacity,
          );
          parts.push(`[${vCur}]${preScale}${chain}[vmed]`);
          parts.push(
            `color=c='${canvasBackgroundColor}':s=${width}x${height}` +
            `:r=${probeFrameRate}:d=${msToSec(Math.max(outputDurationMs, frameMs))}[bgv]`,
          );
          const { x, y } = animatedOverlayXY(layer, mediaPlan);
          parts.push(`[bgv][vmed]overlay=x='${x}':y='${y}'[${vNext()}]`);
          vCur = `v${vSeq - 1}`;
        }
        if (activeDrawtexts.length > 0) {
          parts.push(`[${vCur}]${activeDrawtexts.join(',')}[${vNext()}]`);
          vCur = `v${vSeq - 1}`;
        }
        activeStickerGroups.forEach((g, i) => {
          const enable = g.timeRange
            ? `:enable='between(t,${msToSec(g.timeRange.startMs)},${msToSec(g.timeRange.endMs)})'`
            : '';
          parts.push(`[${vCur}][${i + 1}:v]overlay=0:0${enable}[${vNext()}]`);
          vCur = `v${vSeq - 1}`;
        });
        activeAnimated.forEach((ap, j) => {
          const idx = animBase + j;
          const prep =
            `fps=${probeFrameRate}` +
            `,trim=end=${msToSec(Math.max(outputDurationMs, frameMs))}` +
            `,setpts=PTS-STARTPTS,` +
            // Static opacity is baked into the raster unless an opacity
            // track exists — in that case it folds into the geq instead.
            buildAnimatedInputChain(
              ap.plan,
              ap.layer.rotation,
              ap.plan.opacityExpr ? ap.layer.opacity : 1,
            );
          parts.push(`[${idx}:v]${prep}[anov${j}]`);
          const { x, y } = animatedOverlayXY(ap.layer, ap.plan);
          const tr = ap.layer.timeRange && ap.layer.timeRange.endMs > ap.layer.timeRange.startMs
            ? ap.layer.timeRange
            : null;
          const enable = tr
            ? `:enable='between(t,${msToSec(tr.startMs)},${msToSec(tr.endMs)})'`
            : '';
          parts.push(`[${vCur}][anov${j}]overlay=x='${x}':y='${y}'${enable}[${vNext()}]`);
          vCur = `v${vSeq - 1}`;
        });

        // ── Audio stage ──────────────────────────────────────────────
        let aCur: string | null = null;
        if (audioOut) {
          if (advancedVideo) {
            const aLabels: string[] = [];
            segs.forEach((seg, i) => {
              const label = `aseg${i}`;
              if (seg.kind === 'play') {
                let chain =
                  `atrim=start=${msToSec(seg.srcStartMs)}:end=${msToSec(seg.srcEndMs)}` +
                  `,asetpts=PTS-STARTPTS` +
                  `,aformat=sample_rates=${audioSampleRate}:channel_layouts=${audioChannelLayout}`;
                if (seg.speed !== 1) chain += `,${buildAtempoChain(seg.speed)}`;
                if (reversed) chain += ',areverse';
                parts.push(`[0:a]${chain}[${label}]`);
              } else {
                // The freeze window's source is skipped for video, so its
                // audio is silence — the held frame is not accompanied by
                // frozen/dup'd audio.
                parts.push(
                  `anullsrc=r=${audioSampleRate}:cl=${audioChannelLayout}` +
                  `:d=${msToSec(seg.outDurMs)}[${label}]`,
                );
              }
              aLabels.push(label);
            });
            const order = reversed ? [...aLabels].reverse() : aLabels;
            parts.push(`${order.map((l) => `[${l}]`).join('')}concat=n=${aLabels.length}:v=0:a=1[acat]`);
            aCur = 'acat';
          } else {
            const chain: string[] = [];
            if (speed !== 1) chain.push(buildAtempoChain(speed));
            chain.push(...audioPostChain());
            if (chain.length > 0) {
              parts.push(`[0:a]${chain.join(',')}[aout]`);
              aCur = 'aout';
            } else {
              aCur = '0:a';
            }
          }
          if (advancedVideo) {
            const post = audioPostChain();
            if (post.length > 0) {
              parts.push(`[${aCur}]${post.join(',')}[aout]`);
              aCur = 'aout';
            }
          }
        }

        a.push('-filter_complex', parts.join(';'));
        a.push('-map', `[${vCur}]`);
        // Passthrough audio uses the bare input spec `0:a` — `[0:a]` would
        // name a filter-graph pad that doesn't exist when the audio chain
        // is empty (previously this surfaced as "label does not exist" and
        // silently fell back to the no-overlay retry).
        if (aCur) a.push('-map', aCur === '0:a' ? '0:a' : `[${aCur}]`);
      } else {
        // Simple path: single-input -vf/-af chains (trim + speed + text +
        // volume + fades). No sticker inputs and no advanced segments.
        const vChain: string[] = [];
        if (speed !== 1) vChain.push(`setpts=PTS/${speed}`);
        vChain.push(...effectChain);
        vChain.push(...activeDrawtexts);
        if (vChain.length > 0) a.push('-vf', vChain.join(','));

        if (audioOut) {
          const aChain: string[] = [];
          if (speed !== 1) aChain.push(buildAtempoChain(speed));
          aChain.push(...audioPostChain());
          if (aChain.length > 0) a.push('-af', aChain.join(','));
        }
      }

      // Encode to H.264 + AAC for broad web playback compatibility.
      a.push(
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '23',
        '-pix_fmt', 'yuv420p',
      );
      if (audioOut) {
        a.push('-c:a', 'aac', '-b:a', '128k');
      } else {
        a.push('-an');
      }
      if (streaming) {
        // Fragmented MP4 to stdout: a pipe isn't seekable, so faststart's
        // moov rewrite is impossible — frag_keyframe+empty_moov makes the
        // stream append-only so parts can upload while encoding runs.
        a.push('-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1');
      } else {
        a.push('-movflags', '+faststart', outputPath!);
      }
      return a;
    };

    if (streamOutput) {
      // Transcode-upload overlap: each encoded byte range becomes an S3
      // part as soon as it fills — upload throughput runs concurrently
      // with the encode instead of after it. Failed parts are aborted;
      // the authored composition is never replaced with a partial render.
      const runStreamed = async (): Promise<RenderedComposition> => {
        const uploader = new StreamingMultipartUpload(
          streamOutput.objectKey,
          streamOutput.contentType,
          streamOutput.cacheControl,
        );
        try {
          await runFfmpegStreaming(
            buildArgs(true),
            (chunk) => uploader.push(chunk),
            onProgress,
            { totalDurationMs: outputDurationMs, timeoutMs: VIDEO_RENDER_TIMEOUT_MS },
          );
        } catch (error) {
          await uploader.abort().catch(() => {});
          throw error;
        }
        const uploaded = await uploader.finish();
        logger.info(
          { sourceUrl, width, height, objectKey: streamOutput.objectKey, sizeBytes: uploaded.sizeBytes },
          '[compositionRenderer] video composition streamed to storage',
        );
        return {
          contentType: 'video/mp4',
          width,
          height,
          url: uploaded.url,
          sizeBytes: uploaded.sizeBytes,
          durationMs: outputDurationMs,
        };
      };
      return await runStreamed();
    }

    await runFfmpeg(buildArgs(false), onProgress, {
      totalDurationMs: outputDurationMs, timeoutMs: VIDEO_RENDER_TIMEOUT_MS,
    });

    const buffer = await readFile(outputPath);

    logger.info(
      {
        sourceUrl,
        width,
        height,
        speed,
        trimStartMs,
        trimEndMs,
        reversed,
        hasFreeze,
        speedCurve: speedCurve !== null,
        overlayCount: drawtextFilters.length + stickerGroups.length + animatedOverlays.length,
        size: buffer.length,
      },
      '[compositionRenderer] video composition rendered',
    );

    return {
      buffer,
      contentType: 'video/mp4',
      width,
      height,
      durationMs: outputDurationMs,
    };
  } catch (error) {
    logger.warn(
      { sourceUrl, error: String(error) },
      '[compositionRenderer] video render failed — returning no artifact',
    );
    return null;
  } finally {
    if (inputPath) {
      await rm(inputPath, { force: true }).catch(() => {});
    }
    if (outputPath) {
      await rm(outputPath, { force: true }).catch(() => {});
    }
    for (const p of overlayPngPaths) {
      await rm(p, { force: true }).catch(() => {});
    }
  }
}

// ── Public API ─────────────────────────────────────────────────────────

/**
 * Render a composition document into a flattened image.
 *
 * @param compositionDocument - The CreatorDocument JSONB (opaque on the
 *   backend; parsed defensively).
 * @param sourceMediaUrl - The primary media layer's resolved public URL.
 *   Used as the source for the cover media layer.
 * @param options - Optional render overrides (e.g. page index).
 * @returns The rendered buffer + content type, or `null` when the
 *   document is malformed or rendering fails. The caller must reject a
 *   non-trivial composition on `null` rather than dropping authored edits.
 */
export async function renderComposition(
  compositionDocument: unknown,
  sourceMediaUrl: string,
  options?: RenderCompositionOptions,
): Promise<RenderedComposition | null> {
  const doc = parseDocument(compositionDocument);
  if (!doc) {
    logger.warn('[compositionRenderer] document is malformed — skipping render');
    return null;
  }

  const aspectRatio = clamp(doc.canvas.aspectRatio, 0.3, 3);
  const canvasWidth = RENDER_WIDTH;
  const canvasHeight = clamp(Math.round(RENDER_WIDTH / aspectRatio), MIN_DIMENSION, MAX_DIMENSION);

  const pageIndex = options?.pageIndex ?? doc.metadata?.coverPageIndex ?? 0;
  const page = doc.pages[pageIndex] ?? doc.pages[0];
  if (!page) {
    logger.warn('[compositionRenderer] document has no pages — skipping render');
    return null;
  }

  // Receipt allowlist: only URLs bound to a pinned media receipt may be
  // fetched. `sourceMediaUrl` is the caller-verified primary receipt URL and
  // is always permitted; every other document URL (secondary mediaUri,
  // maskRef, gif stillUrl, image background) must appear in the caller's
  // receipt set or fetchSourceBuffer refuses it outright.
  const allowedUrls: ReadonlySet<string> = new Set([
    ...(options?.allowedSourceUrls ?? []),
    sourceMediaUrl,
  ]);

  // Determine whether the primary media is a video — if so, burn authored
  // trim/speed edits AND text/sticker overlays into an MP4 via FFmpeg. Any
  // failure inside the video renderer returns null; publication must refuse
  // a partial artifact for a non-trivial authored composition.
  const primaryMedia = page.layers.find((l) => l.type === 'media');
  if (primaryMedia && str(primaryMedia.payload['mediaType'], 'image') === 'video') {
    if (primaryMedia.maskRef || page.layers.some((layer) => layer !== primaryMedia
      && layer.type === 'media' && !layer.hidden && layer.opacity > 0)) return null;
    // Non-media layers (text, stickers) on this page are burned into the
    // video as drawtext/overlay filters. Hidden layers are skipped.
    const overlayLayers = page.layers.filter(
      (l) => l !== primaryMedia && !l.hidden && l.opacity > 0
        && num(l.payload['opacity'], 1) > 0 && l.type !== 'media',
    );
    const bg = doc.canvas.background;
    // This video path accepts only solid backgrounds. Refuse other authored
    // backgrounds until it can composite them instead of dropping the edit.
    if (bg.type !== 'color') return null;
    // FFmpeg's lavfi color source does not know 'transparent' — the
    // serializer's full-bleed sentinel. mp4 has no alpha; composite on
    // the opaque default instead of erroring the whole render.
    const bgColor = bg.type === 'color' && bg.value !== 'transparent'
      ? bg.value
      : '#1a1a1a';
    return renderVideoComposition(
      primaryMedia,
      overlayLayers,
      canvasWidth,
      sourceMediaUrl,
      options?.onProgress,
      bgColor,
      options?.streamOutput,
      allowedUrls,
    );
  }

  try {
    // Build the background base as a PNG so layers with alpha composite
    // correctly over it before the final JPEG flatten. An 'image' background
    // fetches its (already-uploaded, coverage-verified) remote URL and
    // cover-fills the canvas — the SVG rect path only handles color/gradient.
    let basePng: Buffer;
    const canvasBg = doc.canvas.background;
    if (canvasBg.type === 'image' || canvasBg.type === 'blur') {
      if (!/^https?:\/\//.test(canvasBg.value ?? '')) throw new Error('Background has no finalized image URL');
      const bgBuffer = await fetchSourceBuffer(canvasBg.value, allowedUrls);
      let bgImage = sharp(bgBuffer, { failOn: 'none' })
        .resize(canvasWidth, canvasHeight, { fit: 'cover' });
      const blurSigma = Number(canvasBg.type === 'blur' ? canvasBg.blurRadius ?? 12 : canvasBg.imageBlur ?? 0);
      if (blurSigma > 0) {
        bgImage = bgImage.blur(Math.min(50, blurSigma / 2));
      }
      basePng = await bgImage.png().toBuffer();
    } else {
      basePng = await sharp(
        buildBackgroundSvg(canvasWidth, canvasHeight, canvasBg),
      ).png().toBuffer();
    }

    // Sort visible layers by zIndex (painter's order).
    const visibleLayers = page.layers
      .filter((l) => !l.hidden && l.opacity > 0 && num(l.payload['opacity'], 1) > 0)
      .sort((a, b) => a.zIndex - b.zIndex);

    const composites: CompositeLayer[] = [];

    for (const layer of visibleLayers) {
      try {
        if (layer.type === 'media') {
          // Use the supplied source URL for the primary media layer; for
          // secondary media layers, use their receipt-bound mediaUri.
          const isPrimary = layer === primaryMedia;
          const url = isPrimary
            ? sourceMediaUrl
            : str(layer.payload['mediaUri'], '');
          if (!url) throw new Error('Required composition media has no source');
          const rendered = await renderMediaLayer(layer, canvasWidth, canvasHeight, url, allowedUrls);
          if (!rendered) throw new Error('Required composition media could not be rendered');
          composites.push(await compositeEntryForLayer(rendered.buffer, layer, canvasWidth, canvasHeight));
        } else if (layer.type === 'text') {
          const png = await renderOverlayPng(layer, canvasWidth, canvasHeight);
          if (png) {
            composites.push(await compositeEntryForLayer(png, layer, canvasWidth, canvasHeight));
          }
        } else if (layer.type === 'gif') {
          const stillUrl = str(layer.payload['stillUrl'], '');
          if (!stillUrl) throw new Error('GIF has no finalized still frame');
          const rendered = await renderMediaLayer(layer, canvasWidth, canvasHeight, stillUrl, allowedUrls);
          if (!rendered) throw new Error('Required GIF frame could not be rendered');
          composites.push(await compositeEntryForLayer(rendered.buffer, layer, canvasWidth, canvasHeight));
        } else {
          const png = await renderOverlayPng(layer, canvasWidth, canvasHeight);
          if (!png) throw new Error(`Required ${layer.type} layer could not be rendered`);
          composites.push(await compositeEntryForLayer(png, layer, canvasWidth, canvasHeight));
        }
      } catch (error) {
        // A partial render is not the authored composition. Publication's
        // non-trivial render guard rejects null and preserves the draft.
        logger.warn(
          { layerId: layer.id, layerType: layer.type, error: String(error) },
          '[compositionRenderer] required layer render failed',
        );
        throw error;
      }
    }

    // Composite all layers onto the background.
    let pipeline = sharp(basePng);
    if (composites.length > 0) {
      pipeline = pipeline.composite(
        composites.map((c) => ({ input: c.input, left: c.left, top: c.top, blend: 'over' })),
      );
    }

    const buffer = await pipeline
      .flatten({ background: hexToRgb(doc.canvas.background.value || '#1a1a1a') })
      .jpeg({ quality: OUTPUT_QUALITY, mozjpeg: true })
      .toBuffer();

    const meta = await sharp(buffer).metadata();

    logger.info(
      {
        width: meta.width,
        height: meta.height,
        layerCount: composites.length,
        pageSize: buffer.length,
      },
      '[compositionRenderer] composition rendered',
    );

    return {
      buffer,
      contentType: 'image/jpeg',
      width: meta.width ?? canvasWidth,
      height: meta.height ?? canvasHeight,
    };
  } catch (error) {
    logger.warn({ error: String(error) }, '[compositionRenderer] render failed — returning no artifact');
    return null;
  }
}
