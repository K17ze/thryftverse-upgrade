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
import { fitStickerBlock, fitStickerText, stickerTextWidth, type StickerTextFace } from './stickerTextMetrics.js';
import { compositeStickerText, type StickerTextRun } from './stickerTextRaster.js';
import { findCreatorEmojiArtwork } from './creatorEmojiArtwork.js';
import { renderDrawingLayer } from './drawingRenderer.js';
import { svgSolidColor } from './svgSolidColor.js';
import { logger } from '../logger.js';
import { fetchReceiptMediaSource } from '../receiptMediaSource.js';
import { runFfmpeg, runFfmpegStreaming } from './ffmpeg.js';
// Bounds and easing set for the speed curve, from the same vendored copy the
// frontend imports (`frontend/modules/thryft-media-export/src/speedCurve.ts`).
// The two files are byte-identical and a mirror test in the frontend suite
// (`creator/__tests__/speedCurveMirror.test.ts`) fails if they drift.
import { FREEZE_SPEED, SPEED_MAX } from './speedCurve.js';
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
import {
  compileEffectStack,
  bakeLut,
  sampleLut,
  vignetteFactor,
  grainOffset,
  seedFromId,
  sharpenRadius,
  SHARPEN_GAIN,
  LUT_SIZE,
  type EffectNodeLike,
} from './colorPipeline.js';
import {
  resolveTransitionSpec,
  resolveTransitionDurationMs,
  xfadeTransitionName,
} from './transitionGraph.js';
import {
  ffmpegChromaKeyFilters,
  keyRgbaBuffer,
  resolveChromaKeyParams,
  type GreenScreenRecipe,
} from './chromaKey.js';
import {
  evaluateMotionEffect,
  normalizeMotionEffect,
} from './motionEffects.js';
import {
  GRID_ZOOM_INTRO_MS,
  GRID_ZOOM_SIZE,
  gridIntroZoomExpr,
  gridXstackLayout,
  gridZoomCropExpr,
  normalizeGridLayout,
} from './gridLayout.js';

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
  /** Cancel an in-flight FFmpeg video render when the HTTP request closes. */
  signal?: AbortSignal;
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
  vibrance?: number;
  temperature?: number;
  tint?: number;
  fade?: number;
  vignette?: number;
  sharpness?: number;
  highlights?: number;
  shadows?: number;
  grain?: number;
  amount?: number;
  radius?: number;
  id?: string;
  /** Baked render recipe for registry (`ai:`) effects — matrix/adjust/
   *  blur/grain/vignette/curves nodes authored at intensity 1. Present
   *  when the filter id is not a named recipe in NAMED_FILTER_RECIPES. */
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
   * `enable='gte(t,start)*lt(t,end)'` gating on the overlay filters.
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
  /**
   * The document's chrome theme, copied onto each layer by `parseDocument` so
   * the sticker builder can resolve its palette without every overlay path
   * (still, static video overlay, animated overlay) threading it through.
   * Absent on a layer built outside a parsed document → dark.
   */
  chromeTheme?: StickerChromeTheme;
}

interface CompositionPage {
  id: string;
  layers: CompositionLayer[];
  /**
   * The page-boundary transition applied BETWEEN this page and the next —
   * normalized through the vendored `transitionGraph` table (same module
   * the preview evaluator runs): `presetId` is dropped when it doesn't
   * resolve to a known engine spec (fail-safe, never a fake transition),
   * and `durationMs` is the preset-clamped window length. Transitions are
   * playback-time composites between story frames — they don't alter a
   * single page's own render, so classification paths leave them out of
   * the trivial/remux/transcode decision; the parsed pair is the contract
   * the FFmpeg `xfade` stage consumes when a multi-page stitched render
   * exists, and it is preserved verbatim in the stored compositionDocument
   * for WYSIWYG viewer playback.
   */
  transitionId?: string;
  transitionDurationMs?: number;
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
    /** The theme the author composed sticker chrome in (see `stickerChromePalette`). */
    chromeTheme: StickerChromeTheme;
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

/**
 * Mirrors the resolver rule `stickerChipGeometry.ts` publishes for a chip's
 * authored text: a trimmed string, or nothing when the field is absent or
 * blank. A sticker with an empty field keeps its chrome and draws no invented
 * word - the same answer the preview and the exported frame give.
 */
function chipText(p: Record<string, unknown>, key: string): string {
  const v = p[key];
  return typeof v === 'string' ? v.trim() : '';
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

  // Only the exact published value selects the light palette; anything else
  // (absent on legacy documents, malformed, unknown) keeps the dark palette
  // every published frame used before the field existed.
  const chromeTheme: StickerChromeTheme = c['chromeTheme'] === 'light' ? 'light' : 'dark';
  const parsedPages: CompositionPage[] = pages.map((raw) => {
    const page = raw as Record<string, unknown>;
    const layers = Array.isArray(page['layers']) ? page['layers'] : [];
    return {
      id: str(page['id'], 'page'),
      ...parsePageTransition(page),
      layers: foldAdjustmentLayers(
        layers.map(parseLayer).filter((l): l is CompositionLayer => l !== null)
          .map((layer) => layer.maskRef ? { ...layer, maskRef: resolveAsset(layer.maskRef) } : layer),
      ).map((layer) => ({ ...layer, chromeTheme })),
    };
  });

  return {
    type: str(root['type'], 'look'),
    canvas: { aspectRatio, background, chromeTheme },
    pages: parsedPages,
    metadata: root['metadata'] as CompositionDocument['metadata'] | undefined,
  };
}

/**
 * Normalize a page's transition fields through the vendored transition
 * table (byte-identical to the frontend evaluator's). An id that doesn't
 * resolve to a known preset is dropped — the renderer never carries a
 * transition it couldn't express as an `xfade`; the duration is the
 * authored `transitionDurationMs` clamped to the preset's bounds (or the
 * preset default when absent). Exported for boundary-mapping consumers
 * and tests.
 */
export function parsePageTransition(page: Record<string, unknown>): {
  transitionId?: string;
  transitionDurationMs?: number;
} {
  const id = str(page['transitionId'], '');
  if (!id || !resolveTransitionSpec(id)) return {};
  const durationMs = resolveTransitionDurationMs(
    id,
    typeof page['transitionDurationMs'] === 'number' ? page['transitionDurationMs'] : undefined,
  );
  return { transitionId: id, transitionDurationMs: durationMs };
}

// ── Page-boundary xfade plan ────────────────────────────────────────────
//
// The boundary stage of a flattened sequence render. A page transition
// occupies the tail of its source page — identical semantics to the
// editor's transitionTiming (window = [clipEnd − duration, clipEnd)) —
// which is exactly FFmpeg xfade's `offset`/`duration` pair. Boundaries
// chain pairwise: xfade's first input is the accumulated stream, so each
// offset is computed against the running output length (each boundary
// shortens the sequence by its own duration). A `cut`/unset/unknown
// boundary is a plain `concat` segment — the renderer never invents a
// transition the author didn't choose.
//
// Consumers feed one video stream per page (per-page render outputs or
// still-loops), already normalized to a common size/fps/pix_fmt — xfade
// requires matched stream parameters and refuses mismatched inputs at
// graph parse time rather than silently mis-compositing.

export interface XfadeChainPlan {
  /** Ordered `filter_complex` segments (xfade + concat for cut boundaries). */
  filters: string[];
  /** Label of the final accumulated output node (e.g. `vout` — or `v0` for a single clip). */
  outputLabel: string;
  /** Total sequence duration in seconds after boundary overlap shortening. */
  totalDurationSec: number;
}

/**
 * Build the boundary filter graph for a page sequence.
 *
 * Call-site note (ledger ruling, verified at consolidation): this has NO
 * production caller today. Publication renders each page independently
 * (`renderPosterFrameCompositions` in creatorPublicationService) and the
 * download/share surface is a per-frame progressive MP4 — no single-video
 * export of a whole poster exists to feed a chain. Transitions DO play in
 * the shipped product via the viewer's document path (client-side
 * TransitionStage). The chain is deliberately kept as ahead-of-need infra
 * for a future stitched export — wire it in when that surface lands, don't
 * fake a caller.
 *
 * @param clipDurationsMs - Each page's rendered clip length (ms), in order.
 * @param transitionIds  - `transitionIds[i]` is the boundary BETWEEN clip i
 *   and clip i+1 (length ≤ clips−1); already-normalized preset ids —
 *   unknown ids degrade to a concat cut. When omitted, every boundary cuts.
 * @param transitionDurationsMs - Optional parallel array of authored window
 *   lengths (`page.transitionDurationMs`, already preset-clamped through
 *   `parsePageTransition`). Without it each boundary uses the preset
 *   default — pass the document's authored values so the exported math is
 *   byte-for-byte the preview's span model (`transitionTiming`'s
 *   `effectiveBoundaryWindowMs` consumes the same override).
 * @param streamLabels   - Optional input label base (`v` → `[v0]`,`[v1]`,…).
 */
export function buildXfadeChain(params: {
  clipDurationsMs: number[];
  transitionIds?: ReadonlyArray<string | null | undefined>;
  transitionDurationsMs?: ReadonlyArray<number | null | undefined>;
  streamLabels?: string;
}): XfadeChainPlan {
  const { clipDurationsMs, transitionIds = [], transitionDurationsMs = [], streamLabels = 'v' } = params;
  const n = clipDurationsMs.length;
  if (n === 0) return { filters: [], outputLabel: '', totalDurationSec: 0 };
  if (n === 1) {
    return { filters: [], outputLabel: `${streamLabels}0`, totalDurationSec: clipDurationsMs[0] / 1000 };
  }

  const filters: string[] = [];
  let accLabel = `${streamLabels}0`;
  // Running output length (s) of the accumulated stream: sum(clip durations)
  // minus the sum of boundary windows already consumed.
  let accDurationSec = clipDurationsMs[0] / 1000;

  for (let i = 1; i < n; i++) {
    const clipSec = clipDurationsMs[i] / 1000;
    const presetId = transitionIds[i - 1] ?? null;
    // Preview-only presets carry no honest xfade name — export degrades to
    // a plain fade crossfade rather than cutting or faking the effect.
    const xfade = xfadeTransitionName(presetId)
      ?? (resolveTransitionSpec(presetId)?.previewOnly ? 'fade' : null);
    const authoredMs = transitionDurationsMs[i - 1];
    const durationSec = xfade
      ? resolveTransitionDurationMs(
          presetId,
          typeof authoredMs === 'number' ? authoredMs : undefined,
        ) / 1000
      : 0;
    const isLast = i === n - 1;
    const outLabel = isLast ? `${streamLabels}out` : `${streamLabels}out${i}`;

    if (xfade && durationSec > 0 && durationSec < accDurationSec && durationSec < clipSec) {
      // xfade offset = accumulated stream position where the window opens —
      // the tail of the outgoing side. Clamped inside both inputs (a window
      // longer than either side is not renderable → falls back to concat).
      const offsetSec = accDurationSec - durationSec;
      filters.push(
        `[${accLabel}][${streamLabels}${i}]xfade=transition=${xfade}:duration=${durationSec.toFixed(3)}:offset=${offsetSec.toFixed(3)}[${outLabel}]`,
      );
      accDurationSec = offsetSec + clipSec;
    } else {
      // Hard cut boundary — plain concat keeps the boundary honest.
      filters.push(`[${accLabel}][${streamLabels}${i}]concat=n=2:v=1:a=0[${outLabel}]`);
      accDurationSec += clipSec;
    }
    accLabel = outLabel;
  }

  return { filters, outputLabel: accLabel, totalDurationSec: accDurationSec };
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
 * Defensive parse of the media layer's green-screen (chroma key) recipe —
 * `payload.greenScreen` as authored by GreenScreenSheet and persisted by
 * the composition schema. The recipe only exists when it carries a
 * backdrop and a key colour; a partial recipe means no keying anywhere
 * (the preview and the viewfinder apply the same rule).
 */
function parseGreenScreen(payload: Record<string, unknown>): GreenScreenRecipe | null {
  const gs = payload['greenScreen'];
  if (!gs || typeof gs !== 'object') return null;
  const g = gs as Record<string, unknown>;
  const backgroundUri = str(g['backgroundUri'], '');
  const keyColor = str(g['keyColor'], '');
  if (!backgroundUri || !keyColor) return null;
  const despill = g['despill'];
  return {
    backgroundUri,
    keyColor,
    tolerance: num(g['tolerance'], 0.4),
    feather: num(g['feather'], 2),
    despill: typeof despill === 'number' && Number.isFinite(despill) ? despill : undefined,
  };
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
    'time', 'weather', 'product', 'look', 'music',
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
  if (media.opacity < 1 || num(media.payload['opacity'], 1) < 1) return true;
  // A chroma-key recipe is a visible authored edit — serving the raw
  // source would silently drop the green-screen composite.
  if (media.payload['greenScreen'] !== undefined) return true;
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

  // A grid collage is a visible layout edit — serving the raw source
  // would silently drop the N×N tiling.
  if (normalizeGridLayout(media.payload['gridLayout'])) return true;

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
  'time', 'weather', 'product', 'look', 'music',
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

  // A chroma-key recipe must never take the raw-source path — the
  // filtergraph keys and composites the backdrop.
  if (media.payload['greenScreen'] !== undefined) return 'transcode';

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
  if (media.opacity < 1 || num(media.payload['opacity'], 1) < 1) return 'transcode';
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
  // Motion effect — an animated per-frame transform overlay. Requires the
  // animated media path (per-frame scale/rotate/overlay expressions); a
  // stream copy would silently drop the authored wobble/drift.
  if (normalizeMotionEffect(media.payload['motionEffect'])) return 'transcode';
  // Grid collage — a layout edit tiled through split→scale→xstack; a
  // stream copy would silently drop it.
  if (normalizeGridLayout(media.payload['gridLayout'])) return 'transcode';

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
 * Read configured storage through bounded SDK reads, or fetch other remote
 * sources through the shared pinned transport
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
  return fetchReceiptMediaSource(url, allowedUrls, maxBytes, SOURCE_FETCH_TIMEOUT_MS);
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
 * Apply the authored effect stack to the layer's pixels through the
 * canonical colour pipeline — the same `compileEffectStack` + baked 3D LUT
 * + spatial helpers the studio preview and the JS export run. The image is
 * read as raw RGBA, each pixel is graded by `sampleLut` (trilinear, same as
 * the GPU shader), then unsharp-masked, vignetted and grained with the
 * shared `grainOffset`/`vignetteFactor` helpers, and rebuilt into a sharp
 * pipeline. Blur stays a sharp filter.
 *
 * `filter` nodes resolve `recipe` when present, else NAMED_FILTER_RECIPES —
 * unknown ids fail closed to identity. Nothing here double-applies: the old
 * modulate/linear/feColorMatrix/SVG-overlay paths are gone.
 */
export async function applyPixelEffects(
  image: SharpPipeline,
  effects: EffectNode[],
  width: number,
  height: number,
  seedId: string,
): Promise<SharpPipeline> {
  const compiled = compileEffectStack(
    (effects as unknown as EffectNodeLike[] | undefined) ?? undefined,
  );

  // Blur applies AFTER the pixel pass — matching the device pipeline where
  // blur is an image filter wrapped around the develop-shader output.
  const blurOut = (p: SharpPipeline): SharpPipeline =>
    compiled.blurRadius > 0 ? p.blur(clamp(compiled.blurRadius, 0.3, 100)) : p;

  const needsPixelPass =
    !compiled.isColorIdentity || compiled.sharpness > 0 ||
    compiled.vignette > 0 || compiled.grain > 0;
  if (!needsPixelPass || width <= 0 || height <= 0) {
    return blurOut(image);
  }

  const shortSide = Math.min(width, height);
  const lut = bakeLut(compiled.colorOps, LUT_SIZE);
  const seed = seedFromId(seedId);
  const rPx = Math.max(1, Math.round(sharpenRadius(shortSide)));

  const { data, info } = await image
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const channels = info.channels; // 4 with ensureAlpha

  // Pass 1 — colour grade through the baked LUT (trilinear).
  const graded = Buffer.alloc(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * channels;
      const [r, g, b] = sampleLut(
        lut, LUT_SIZE, data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255,
      );
      graded[i] = Math.round(r * 255);
      graded[i + 1] = Math.round(g * 255);
      graded[i + 2] = Math.round(b * 255);
      graded[i + 3] = data[i + 3]!;
    }
  }

  // Pass 2 — sharpen + vignette + grain on the graded pixels, using the
  // same closed forms as the develop SkSL shader.
  const out = Buffer.alloc(graded.length);
  const gat = (x: number, y: number, ch: number): number => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    return graded[(cy * w + cx) * channels + ch]!;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * channels;
      let r = gat(x, y, 0);
      let g = gat(x, y, 1);
      let b = gat(x, y, 2);

      if (compiled.sharpness > 0) {
        for (let ch = 0; ch < 3; ch++) {
          const c = gat(x, y, ch);
          const blur5 = (c + gat(x - rPx, y, ch) + gat(x + rPx, y, ch) +
            gat(x, y - rPx, ch) + gat(x, y + rPx, ch)) / 5;
          const s = c + compiled.sharpness * SHARPEN_GAIN * (c - blur5);
          if (ch === 0) r = s; else if (ch === 1) g = s; else b = s;
        }
      }

      if (compiled.vignette > 0) {
        const f = vignetteFactor(w > 1 ? x / (w - 1) : 0.5,
          h > 1 ? y / (h - 1) : 0.5, compiled.vignette);
        r *= f; g *= f; b *= f;
      }

      if (compiled.grain > 0) {
        const rn = r / 255;
        const gn = g / 255;
        const bn = b / 255;
        const L = 0.2126 * rn + 0.7152 * gn + 0.0722 * bn;
        const w4 = 4 * L * (1 - L);
        const n = grainOffset(x, y, shortSide, compiled.grain, seed) * w4 * 255;
        r += n; g += n; b += n;
      }

      out[i] = Math.max(0, Math.min(255, Math.round(r)));
      out[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
      out[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
      out[i + 3] = graded[i + 3]!;
    }
  }

  return blurOut(sharp(out, {
    raw: { width: w, height: h, channels: channels as 3 | 4 },
  }));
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
 * Write a `.cube` 3D LUT from the canonical pipeline's baked LUT — the
 * exact grade the preview and backend image path produce. FFmpeg applies
 * it via `lut3d`.
 */
async function writeBakedLutFile(lut: Uint8Array, size: number): Promise<string> {
  const lines: string[] = [`LUT_3D_SIZE ${size}`];
  // .cube ordering: red varies fastest, then green, then blue — the same
  // order bakeLut emits texels in (x = b*size + r, y = g).
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const i = (g * size * size + b * size + r) * 4;
        lines.push(
          `${(lut[i]! / 255).toFixed(6)} ${(lut[i + 1]! / 255).toFixed(6)} ${(lut[i + 2]! / 255).toFixed(6)}`,
        );
      }
    }
  }
  const lutPath = path.join(tmpdir(), `comp-lut-${randomUUID()}.cube`);
  await writeFile(lutPath, lines.join('\n'));
  return lutPath;
}

/**
 * Translate authored pixel effects into an FFmpeg video filter chain.
 * Colour grading is EXACT: the compiled colour ops bake to the same 3D LUT
 * the preview and image renderer sample, written as a single `.cube` file
 * and applied via one `lut3d`. Spatial effects are FFmpeg approximations
 * of the shared helpers — `unsharp` for sharpen, `vignette` for vignette,
 * `noise` for grain, `gblur` for blur — close but not pixel-identical;
 * colour is exact, spatial is approximate.
 */
export async function buildVideoEffectFilters(
  effects: EffectNode[],
  tempPaths: string[],
): Promise<string[]> {
  const chain: string[] = [];
  const compiled = compileEffectStack(
    (effects as unknown as EffectNodeLike[] | undefined) ?? undefined,
  );

  if (compiled.blurRadius > 0) {
    chain.push(`gblur=sigma=${clamp(compiled.blurRadius, 0.3, 100).toFixed(2)}`);
  }
  if (!compiled.isColorIdentity) {
    const lutPath = await writeBakedLutFile(bakeLut(compiled.colorOps, LUT_SIZE), LUT_SIZE);
    tempPaths.push(lutPath);
    chain.push(`lut3d=file='${escapeFilterPath(lutPath)}'`);
  }
  if (compiled.sharpness > 0) {
    chain.push(`unsharp=5:5:${clamp(compiled.sharpness, 0, 1).toFixed(3)}`);
  }
  if (compiled.vignette > 0) {
    chain.push(`vignette=a=${(Math.min(1, compiled.vignette) * Math.PI / 4).toFixed(4)}`);
  }
  if (compiled.grain > 0) {
    chain.push(`noise=alls=${Math.round(Math.min(1, compiled.grain) * 40)}:allf=t`);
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
  // Still path: sharp cannot decode a clip. A secondary video layer draws
  // the poster frame the editor shows (payload.thumbnailUri) instead of
  // refusing the whole composition; a video layer with no poster stays
  // unrenderable. (True multi-video compositions are refused earlier, at
  // the video-primary guard in renderComposition.)
  let effectiveSourceUrl = sourceUrl;
  if (mediaType === 'video') {
    const posterUrl = str(layer.payload['thumbnailUri'], '');
    if (!posterUrl) return null;
    effectiveSourceUrl = posterUrl;
  }

  const layerW = Math.max(1, Math.round(layer.width * canvasWidth * layer.scale));
  const layerH = Math.max(1, Math.round(layer.height * canvasHeight * layer.scale));

  let sourceBuffer: Buffer;
  try {
    sourceBuffer = await fetchSourceBuffer(effectiveSourceUrl, allowedUrls);
  } catch (error) {
    logger.warn({ sourceUrl: effectiveSourceUrl, error: String(error) }, '[compositionRenderer] media fetch failed');
    return null;
  }

  let image = sharp(sourceBuffer, { failOn: 'none' });
  let meta: SharpMetadata;
  try {
    meta = await image.metadata();
  } catch (error) {
    logger.warn({ sourceUrl: effectiveSourceUrl, error: String(error) }, '[compositionRenderer] media decode failed');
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

  // ── Grid collage / grid zoom ──
  // payload.gridLayout: tile the layer's fitted raster into an N×N grid —
  // every cell shows the whole layer content at 1/N (`fract(uv*N)`
  // semantics, identical to the editor's repeat-tile ImageShader). Runs
  // BEFORE the effect pass so grain/vignette evaluate over the full frame
  // once — the same order the preview's tiled develop shader produces.
  // The intro is motion; a still carries the settled grid (the same
  // rest-pose contract as motionEffects). The `grid-zoom` motion preset
  // rests on a 3×3 grid at t = 0 — the frame-0 pose is what a still can
  // honestly carry (the zoom itself needs a moving canvas).
  const gridZoomStill = normalizeMotionEffect(layer.payload['motionEffect']);
  const gridLayout = normalizeGridLayout(layer.payload['gridLayout'])
    ?? (gridZoomStill?.id === 'grid-zoom' && gridZoomStill.intensity > 0
      ? { size: GRID_ZOOM_SIZE, introMs: 0 }
      : undefined);
  if (gridLayout) {
    const n = gridLayout.size;
    const cellW = Math.max(1, Math.ceil(layerW / n));
    const cellH = Math.max(1, Math.ceil(layerH / n));
    const cell = await image.resize(cellW, cellH, { fit: 'fill' }).png().toBuffer();
    const tiles: Array<{ input: Buffer; left: number; top: number }> = [];
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        // The last row/column anchors to the layer edge so non-divisible
        // sizes still tile to the bounds with ≤1px overlap between cells.
        tiles.push({
          input: cell,
          left: col === n - 1 ? layerW - cellW : Math.round((col * layerW) / n),
          top: row === n - 1 ? layerH - cellH : Math.round((row * layerH) / n),
        });
      }
    }
    image = sharp({
      create: {
        width: layerW,
        height: layerH,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    }).composite(tiles);
  }

  // ── Chroma key ──
  // The green-screen recipe keys the SOURCE pixels before any grading:
  // the key colour describes the captured scene, so despill and the
  // CbCr-distance alpha ramp run on the decoded raster through the
  // vendored chromaKey maths (byte-identical to the preview shader), and
  // the develop LUT grades the despilled survivors afterwards.
  const greenScreen = parseGreenScreen(layer.payload);
  if (greenScreen) {
    const { data, info } = await image
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    keyRgbaBuffer(data, resolveChromaKeyParams(greenScreen));
    image = sharp(data, {
      raw: { width: info.width, height: info.height, channels: 4 },
    });
  }

  // Apply pixel-level effects.
  const effects = parseEffects(layer.payload);
  image = await applyPixelEffects(image, effects, layerW, layerH, layer.id);

  // Flatten to a compositable buffer (with alpha for opacity/contain).
  // Both opacity fields apply: the device export renders
  // `layer.opacity * (p.opacity ?? 1)` (drawMediaLayer), so a payload
  // opacity authored on a media/gif layer must multiply into the alpha —
  // previously only layer.opacity was honoured here.
  const effectiveOpacity = clamp(layer.opacity * num(layer.payload['opacity'], 1), 0, 1);
  const hasOpacity = effectiveOpacity < 1;
  const buffer = await image
    .ensureAlpha()
    .png({ quality: 90 })
    .toBuffer();

  // Effects are fully applied inside applyPixelEffects — colour via the
  // baked LUT, vignette/grain/sharpen via the shared spatial helpers — so
  // there is no separate overlay pass.
  let finalBuffer = buffer;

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

  // Green-screen backdrop — cover-filled to the layer bounds and placed
  // UNDER the keyed media (same composite order as the Skia preview and
  // the viewfinder). The backdrop is authored media: a missing or
  // unfetchable one fails the render rather than silently compositing a
  // cutout over the canvas.
  if (greenScreen) {
    try {
      const bgBuffer = await fetchSourceBuffer(greenScreen.backgroundUri, allowedUrls);
      const backdrop = await sharp(bgBuffer, { failOn: 'none' })
        .resize(layerW, layerH, { fit: 'cover' })
        .png()
        .toBuffer();
      finalBuffer = await sharp(backdrop)
        .composite([{ input: finalBuffer, blend: 'over' }])
        .png()
        .toBuffer();
    } catch (error) {
      throw new Error('Required green-screen backdrop could not be rendered', { cause: error });
    }
  }

  // Apply layer opacity by scaling alpha.
  if (hasOpacity) {
    finalBuffer = await sharp(finalBuffer)
      .composite([{
        input: Buffer.from(
          `<svg width="${layerW}" height="${layerH}" xmlns="http://www.w3.org/2000/svg"><rect width="${layerW}" height="${layerH}" fill="black" opacity="${effectiveOpacity}"/></svg>`,
        ),
        blend: 'dest-in',
      }])
      .png()
      .toBuffer();
  }

  return { buffer: finalBuffer, width: layerW, height: layerH };
}

// ── SVG text escaping (sticker overlays) ───────────────────────────────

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

// ── Sticker layer rendering ─────────────────────────────────────────────
//
// The canvas renders sticker chrome from theme tokens — the overlay style
// sheet in `layerContentShared.ts` (`createOverlayStyles`) plus the
// `mediaOverlay*`/`scrimText*` tokens — resolved against the app's default
// dark palette. The export has no theme context, so those values are
// pinned here as constants. Chrome dimensions are authored in canvas
// points on a 360pt reference canvas (the same `TEXT_REFERENCE_WIDTH` the
// text system uses) and scale with the render width via `u` — never with
// `layer.scale`, which on the canvas grows the sticker's box while the
// chrome inside stays a constant point size.

/**
 * The theme a document's sticker chrome was composed in. The canvas paints
 * card surfaces, outlines and secondary ink from the live theme, so a frame
 * composed in the light theme and published in the dark palette shows chrome
 * the author never saw. The client records the theme on
 * `canvas.chromeTheme`; legacy documents without it publish in dark, the only
 * palette this renderer had before the field existed.
 */
export type StickerChromeTheme = 'dark' | 'light';

interface StickerChromePalette {
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  brand: string;
  success: string;
  successSubtle: string;
  successBorder: string;
  successText: string;
  dangerText: string;
}

/** Byte-for-byte the published theme values (`coreTokens.generated.ts`
 * `color.dark` / `color.light`); `stickerCardParity.test.ts` holds them to it. */
const STICKER_CHROME_PALETTES: Readonly<Record<StickerChromeTheme, StickerChromePalette>> = {
  dark: {
    surface: '#141414',
    surfaceAlt: '#1C1C1C',
    border: '#262626',
    text: '#FFFFFF',
    textSecondary: '#A3A3A3',
    textMuted: '#8C8C8C',
    brand: '#F4F0E8',
    success: '#215634',
    successSubtle: 'rgba(33,86,52,0.10)',
    successBorder: 'rgba(33,86,52,0.20)',
    successText: '#4BB377',
    dangerText: '#EF6461',
  },
  light: {
    surface: '#F5F5F5',
    surfaceAlt: '#EFEFEF',
    border: '#E5E5E5',
    text: '#000000',
    textSecondary: '#595959',
    textMuted: '#6A6A6A',
    brand: '#111111',
    success: '#215634',
    successSubtle: 'rgba(33,86,52,0.08)',
    successBorder: 'rgba(33,86,52,0.16)',
    successText: '#215634',
    dangerText: '#9b0202',
  },
};

export function stickerChromePalette(theme: StickerChromeTheme | undefined): StickerChromePalette {
  return STICKER_CHROME_PALETTES[theme === 'light' ? 'light' : 'dark'];
}
// The danger *ground* a SOLD badge is filled with. `colors.danger` is the one
// marketplace colour both published themes publish identically (`#9b0202` in
// `coreTokens.generated.ts:33,83`), so it can be pinned here the way the other
// sticker chrome values are; `dangerText` differs between the themes only
// because one theme's danger is bright enough to be its own text colour.
const STICKER_DANGER = '#9b0202';
const STICKER_SCRIM = 'rgba(0,0,0,0.6)';
const STICKER_SCRIM_TEXT = '#FFFFFF';
const STICKER_SCRIM_TEXT_SECONDARY = 'rgba(255,255,255,0.88)';
const STICKER_SCRIM_TEXT_TERTIARY = 'rgba(255,255,255,0.60)';
const STICKER_BRONZE = '#C9A46A';
const STICKER_INK_LIGHT = '#FFFFFF';
const STICKER_INK_DARK = '#000000';
const STICKER_FONT = 'sans-serif';

/**
 * The ink a sticker gets when its payload carries none. A ground is authored by
 * the person - every sticker sheet offers one - and an ink is not: no surface in
 * the app exposes an ink control, so an ink is a property of the ground and has
 * to be measured rather than defaulted. `#C9A46A` is the default ground of the
 * hashtag, link and countdown stickers, and white on it is 2.33:1 - visible, but
 * below the 4.5:1 a 12pt label needs.
 *
 * The app states the same rule in `creator/color/ColorMath.ts` and
 * `creator/surfaces/pickers/stickerInk.ts`; the API cannot import the app
 * package, so the transfer function is restated here, exactly as WCAG 2.2
 * defines it. A clock drawn from here and a clock drawn on the device must not
 * disagree about whether a label is readable.
 *
 * When the ground is not a solid colour the caller's fallback is returned:
 * `rgba(0,0,0,0.6)` over a photograph has no measurable ratio, and those chips
 * are paired with `STICKER_SCRIM_TEXT` on the canvas as well.
 */
function srgbLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

function solidColorLuminance(color: string): number | null {
  const hex = /^#([0-9a-fA-F]{6})$/.exec(color.trim());
  if (!hex) return null;
  const channels = [0, 2, 4].map((i) => srgbLuminance(parseInt(hex[1].slice(i, i + 2), 16)));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastAgainst(groundLuminance: number, inkLuminance: number): number {
  const hi = Math.max(groundLuminance, inkLuminance) + 0.05;
  const lo = Math.min(groundLuminance, inkLuminance) + 0.05;
  return hi / lo;
}

function defaultInkOn(ground: string, fallback: string): string {
  const groundL = solidColorLuminance(ground);
  if (groundL === null) return fallback;
  // `#FFFFFF` has relative luminance 1, `#000000` has 0.
  return contrastAgainst(groundL, 1) >= contrastAgainst(groundL, 0) ? STICKER_INK_LIGHT : STICKER_INK_DARK;
}

interface StickerTextOptions {
  anchor?: 'start' | 'middle' | 'end';
  weight?: number;
  opacity?: number;
  spacing?: number;
  /**
   * The line's digits at one shared advance. `typography.v2.ts` asks for this on every price and
   * financial quantity, `CountdownLayerContent.tsx:65` asks for it on a countdown readout, and React
   * Native carries it into the paint as `'tnum'`. Here it reaches the markup form only; the typeset
   * form carries it on the run, which is the path that can actually reach an OpenType feature.
   */
  tabular?: boolean;
}

function stickerText(
  x: number, y: number, size: number, fill: string, content: string,
  opts: StickerTextOptions = {},
): string {
  let attrs =
    `x="${x.toFixed(2)}" y="${y.toFixed(2)}" font-family="${STICKER_FONT}"` +
    ` font-size="${Math.max(1, Math.round(size))}" fill="${fill}"`;
  if (opts.anchor) attrs += ` text-anchor="${opts.anchor}"`;
  if (opts.weight !== undefined) attrs += ` font-weight="${opts.weight}"`;
  if (opts.opacity !== undefined) attrs += ` opacity="${opts.opacity.toFixed(3)}"`;
  if (opts.spacing !== undefined) attrs += ` letter-spacing="${opts.spacing.toFixed(2)}"`;
  if (opts.tabular) attrs += ` font-feature-settings="'tnum' 1"`;
  return `<text ${attrs}>${escapeXml(content)}</text>`;
}

/**
 * An authored emoji as the licensed artwork the composer paints and the device
 * composites: the same file out of the pinned catalog, scaled to `size` and
 * centred on `centerY` at `x`, the way `drawingRenderer.ts` places a stamp and
 * `stickerCardRenderer.ts` draws a card header. Null means the catalog holds no
 * artwork for that glyph - an imported document, an older client - which is the
 * only case a card may paint with a typed glyph, as the composer does; a device
 * that owns no colour-emoji face refuses the layer outright.
 */
function stickerEmojiArtwork(emoji: string, x: number, centerY: number, size: number): string | null {
  const artwork = findCreatorEmojiArtwork(emoji);
  if (!artwork) return null;
  const fit = size / Math.max(artwork.width, artwork.height);
  const width = artwork.width * fit;
  const height = artwork.height * fit;
  return artwork.svg.replace('<svg ',
    `<svg x="${x.toFixed(2)}" y="${(centerY - height / 2).toFixed(2)}" width="${width.toFixed(2)}" height="${height.toFixed(2)}" `);
}

/**
 * The face every measured width here is reserved against. A sticker's labels are set in
 * `overlayLabel`, which is Inter Medium 500 (`layerContentShared.ts` via `TypographyV2.meta`),
 * and the API does not bundle 500 - `RESOLVABLE_FACES` carries 400, 600 and 700 - so 400 is
 * the closest bundled face, and the advances it publishes sit inside the range the bundled
 * SemiBold and Bold actually render at. `stickerTextMetrics.ts` records which way that errs: a
 * shaped line kerns tighter than the sum of its advances, so the frame reserves a little more
 * room than the face needs and cuts a long line early rather than drawing over the region.
 */
const STICKER_TEXT_FACE: StickerTextFace = 'Inter_400Regular';

/**
 * The tracking a card's or a chip's label carries: 0.15 per glyph. It is `meta.letterSpacing` in the
 * style the components set every one of these labels in (`typography.v2.ts:184-208`), the number the
 * export's chip table records (`stickerChipGeometry.ts:48`) and the number its card tables now record
 * role by role as `META_TEXT_TRACKING` (`stickerCardGeometry.ts`). Both renderers apply their own
 * copy scaled by their own unit, so the frame applying it scaled by `u` is the same line, not a new
 * one - and the width the frame reserves has to account for it, because a tracked line is wider than
 * the same words set without it.
 */
const STICKER_META_TEXT_TRACKING = 0.15;

/**
 * The tracking the *caption* role carries: `typography.v2.ts` publishes caption as 12 on a 16 line box
 * in the regular face with `letterSpacing: 0.1`. `VOTE_CARD.optionSize` / `optionLineHeight`
 * (`stickerCardGeometry.ts:164-165`) take a poll's option labels from that style, so a poll's options
 * are set at 0.1 - the same card sets its question in another role with another value, and the
 * document names both.
 */
const STICKER_CAPTION_TEXT_TRACKING = 0.1;

/**
 * The tracking the *body* role carries: `typography.v2.ts` body sets `letterSpacing: -0.2`.
 * `VOTE_CARD.titleSize` / `titleLineHeight` (`:161-162`) take a poll's question from `body` at the
 * semibold family (`layerContentShared.ts:63-67`), so the question is set at -0.2 in the 600 face.
 */
const STICKER_BODY_TEXT_TRACKING = -0.2;

/**
 * The face a run is drawn in for the weight the style it is set in asks for. Only 400, 600 and 700
 * are bundled (`stickerTextMetrics.ts` reads the catalog the app ships), so a role that asks for
 * Medium 500 is measured and drawn in the regular face - the substitution every other card in this
 * switch already makes - and never in a face the frame cannot load.
 */
const STICKER_WEIGHT_FACES: Record<number, StickerTextFace> = {
  400: STICKER_TEXT_FACE,
  600: 'Inter_600SemiBold',
  700: 'Inter_700Bold',
};

/**
 * The sticker layers whose words the frame can set in the face the document carries. A listing is
 * the one whose words a shopper reads as product information; the weather, music and look cards
 * carry a place name, a track title and a caption an author typed; the chips carry a tag, a place,
 * a call to action and a time, and the export draws all of them in the same face with the same
 * tracking (`stickerChipRenderer.ts:113`). For each of these the chrome stays vector and the lines
 * are handed to `stickerTextRaster.ts`; a face that cannot be read falls back to markup rather
 * than publishing a sticker with its words missing.
 */
const TYPESET_STICKER_TEXT_TYPES = new Set<string>([
  'product', 'weather', 'music', 'look', 'location', 'hashtag', 'time', 'link',
]);

/**
 * The floor each chip is drawn at. `stickerChipGeometry.ts:82-126` records these from the components
 * themselves - `minWidth: 80` is `HashtagLayerContent.tsx:19`, `100` is `LocationLayerContent.tsx:22`,
 * `80` is `TimeLayerContent.tsx:28`, `120` is `LinkLayerContent.tsx:18` - and the inset each one pads
 * its text by. `stickerChipRenderer.ts:89-90` applies both floors to the box the document names. The
 * frame has to apply the same pair: otherwise the same sticker is published smaller than the composer
 * drew it, the exported file and the frame disagree about its size, and the words the author typed
 * spill past the pill they were set in.
 */
const CHIP_FLOORS = {
  hashtag: { minWidth: 80, paddingY: 8 },
  location: { minWidth: 100, paddingY: 8 },
  time: { minWidth: 80, paddingY: 8 },
  link: { minWidth: 120, paddingY: 12 },
} as const;

/**
 * Rough latin glyph advance for centring sticker text groups.
 *
 * A constant, not a measurement. Measured against the bundled Inter, it over-allocates a line of
 * lowercase words by more than a tenth of the width the renderer's own typesetter gives the same
 * words at the same size, and under-allocates a word set in capitals, which is wider per glyph
 * than a lowercase one (`stickerTextMetrics.ts`). It stays here for the groups it was written for
 * - symmetric centring, where a uniform error cancels - and every decision about *whether words
 * fit* goes through the font instead.
 */
function approxTextWidth(s: string, size: number): number {
  return s.length * size * 0.58;
}

/** The width of a sticker's words in the face the document is authored in, or the constant. */
function stickerTextWidthOr(
  s: string,
  size: number,
  letterSpacingPx = 0,
  face: StickerTextFace = STICKER_TEXT_FACE,
  tabularFigures = false,
): number {
  return stickerTextWidth(s, face, size, letterSpacingPx, { tabularFigures }) ?? approxTextWidth(s, size);
}

/**
 * Paint a sticker's words only inside the part of the sticker its card gave them.
 *
 * The words themselves are now cut by the font: `fitStickerText` measures the line against the
 * face the API bundles and, when it does not fit, ends it at a word with the same ellipsis the
 * canvas and the device export draw. This clip is what remains for the other half of the
 * difference - the face the deployment resolves the frame's SVG text in is not the one measured,
 * and it may be wider. Before either existed, a track name or a place name of any length drawn by
 * an author ran over the control sitting beside it and out of the sticker, in the published frame
 * alone.
 */
function clipToRegion(id: string, x: number, width: number, height: number, content: string): string {
  const w = Math.max(1, width);
  return `<clipPath id="${id}"><rect x="${x.toFixed(2)}" y="0.00" width="${w.toFixed(2)}" height="${height.toFixed(2)}"/></clipPath>`
    + `<g clip-path="url(#${id})">${content}</g>`;
}

/** Stroke attribute bundle shared by every minimal icon glyph. */
function iconStroke(color: string, size: number): string {
  return `fill="none" stroke="${color}" stroke-width="${Math.max(0.75, size * 0.09).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"`;
}

/**
 * Minimal stroke glyphs mirroring the Ionicons chrome the canvas renders
 * inside sticker shells (timer badge, location pin, link chain, chat
 * bubble, shirt, bag, play, music note). Clean-room equivalents centred on
 * (cx, cy) inside a `size` box.
 */
function stickerIcon(name: string, cx: number, cy: number, size: number, color: string, backdrop?: string): string {
  const s = size;
  const st = iconStroke(color, s);
  switch (name) {
    case 'timer':
    case 'clock':
      return `<circle cx="${cx}" cy="${cy}" r="${(s * 0.4).toFixed(2)}" ${st}/>` +
        `<polyline points="${cx},${(cy - s * 0.2).toFixed(2)} ${cx},${cy} ${(cx + s * 0.16).toFixed(2)},${(cy + s * 0.12).toFixed(2)}" ${st}/>`;
    case 'pin':
      return `<path d="M ${cx} ${(cy + s * 0.45).toFixed(2)} C ${(cx - s * 0.55).toFixed(2)} ${(cy - s * 0.02).toFixed(2)} ${(cx - s * 0.38).toFixed(2)} ${(cy - s * 0.48).toFixed(2)} ${cx} ${(cy - s * 0.48).toFixed(2)} C ${(cx + s * 0.38).toFixed(2)} ${(cy - s * 0.48).toFixed(2)} ${(cx + s * 0.55).toFixed(2)} ${(cy - s * 0.02).toFixed(2)} ${cx} ${(cy + s * 0.45).toFixed(2)} Z" ${st}/>` +
        `<circle cx="${cx}" cy="${(cy - s * 0.12).toFixed(2)}" r="${(s * 0.13).toFixed(2)}" ${st}/>`;
    case 'link':
      return `<g transform="rotate(-45 ${cx} ${cy})">` +
        `<rect x="${(cx - s * 0.44).toFixed(2)}" y="${(cy - s * 0.28).toFixed(2)}" width="${(s * 0.52).toFixed(2)}" height="${(s * 0.56).toFixed(2)}" rx="${(s * 0.28).toFixed(2)}" ${st}/>` +
        `<rect x="${(cx - s * 0.08).toFixed(2)}" y="${(cy - s * 0.28).toFixed(2)}" width="${(s * 0.52).toFixed(2)}" height="${(s * 0.56).toFixed(2)}" rx="${(s * 0.28).toFixed(2)}" ${st}/>` +
        `</g>`;
    case 'chatbubble':
      return `<rect x="${(cx - s * 0.44).toFixed(2)}" y="${(cy - s * 0.4).toFixed(2)}" width="${(s * 0.88).toFixed(2)}" height="${(s * 0.64).toFixed(2)}" rx="${(s * 0.16).toFixed(2)}" ${st}/>` +
        `<polyline points="${(cx - s * 0.26).toFixed(2)},${(cy + s * 0.24).toFixed(2)} ${(cx - s * 0.26).toFixed(2)},${(cy + s * 0.46).toFixed(2)} ${(cx - s * 0.02).toFixed(2)},${(cy + s * 0.24).toFixed(2)}" ${st}/>`;
    case 'chatbubbles': {
      /* The mark `QuestionLayerContent.tsx:19` asks Ionicons for, and `stickerGlyphs.ts:76` draws from
       * the font the app ships at U+F218, is two bubbles with the nearer one in front. An outline icon
       * has no fill to occlude with, so the nearer bubble is painted in the surface it sits on before
       * its own outline is drawn; the farther one keeps only its outline. */
      const X = (f: number): string => (cx + s * f).toFixed(2);
      const Y = (f: number): string => (cy + s * f).toFixed(2);
      /* The shared stroke bundle declares `fill="none"`; an XML element cannot declare `fill` twice, so
       * the nearer bubble's paint replaces it rather than following it. */
      const filled = backdrop ? st.replace('fill="none"', `fill="${backdrop}"`) : st;
      return `<rect x="${X(0.02)}" y="${Y(-0.46)}" width="${(s * 0.46).toFixed(2)}" height="${(s * 0.36).toFixed(2)}" rx="${(s * 0.11).toFixed(2)}" ${st}/>` +
        `<path d="M ${X(-0.34)} ${Y(-0.16)} H ${X(0.1)} Q ${X(0.22)} ${Y(-0.16)} ${X(0.22)} ${Y(-0.04)} V ${Y(0.16)} Q ${X(0.22)} ${Y(0.28)} ${X(0.1)} ${Y(0.28)} H ${X(-0.06)} L ${X(-0.22)} ${Y(0.48)} L ${X(-0.34)} ${Y(0.28)} Q ${X(-0.46)} ${Y(0.28)} ${X(-0.46)} ${Y(0.16)} V ${Y(-0.04)} Q ${X(-0.46)} ${Y(-0.16)} ${X(-0.34)} ${Y(-0.16)} Z" ${filled}/>`;
    }
    case 'arrow-up':
      return `<line x1="${cx}" y1="${(cy + s * 0.38).toFixed(2)}" x2="${cx}" y2="${(cy - s * 0.4).toFixed(2)}" ${st}/>` +
        `<polyline points="${(cx - s * 0.24).toFixed(2)},${(cy - s * 0.16).toFixed(2)} ${cx},${(cy - s * 0.4).toFixed(2)} ${(cx + s * 0.24).toFixed(2)},${(cy - s * 0.16).toFixed(2)}" ${st}/>`;
    case 'check':
      return `<polyline points="${(cx - s * 0.32).toFixed(2)},${cy} ${(cx - s * 0.08).toFixed(2)},${(cy + s * 0.24).toFixed(2)} ${(cx + s * 0.34).toFixed(2)},${(cy - s * 0.26).toFixed(2)}" ${st}/>`;
    case 'close':
      return `<line x1="${(cx - s * 0.22).toFixed(2)}" y1="${(cy - s * 0.22).toFixed(2)}" x2="${(cx + s * 0.22).toFixed(2)}" y2="${(cy + s * 0.22).toFixed(2)}" ${st}/>` +
        `<line x1="${(cx + s * 0.22).toFixed(2)}" y1="${(cy - s * 0.22).toFixed(2)}" x2="${(cx - s * 0.22).toFixed(2)}" y2="${(cy + s * 0.22).toFixed(2)}" ${st}/>`;
    case 'bag':
      return `<rect x="${(cx - s * 0.34).toFixed(2)}" y="${(cy - s * 0.22).toFixed(2)}" width="${(s * 0.68).toFixed(2)}" height="${(s * 0.62).toFixed(2)}" rx="${(s * 0.1).toFixed(2)}" ${st}/>` +
        `<path d="M ${(cx - s * 0.15).toFixed(2)} ${(cy - s * 0.22).toFixed(2)} a ${(s * 0.15).toFixed(2)} ${(s * 0.17).toFixed(2)} 0 0 1 ${(s * 0.3).toFixed(2)} 0" ${st}/>`;
    case 'shirt':
      return `<path d="M ${(cx - s * 0.42).toFixed(2)} ${(cy - s * 0.26).toFixed(2)} L ${(cx - s * 0.18).toFixed(2)} ${(cy - s * 0.42).toFixed(2)} Q ${cx} ${(cy - s * 0.28).toFixed(2)} ${(cx + s * 0.18).toFixed(2)} ${(cy - s * 0.42).toFixed(2)} L ${(cx + s * 0.42).toFixed(2)} ${(cy - s * 0.26).toFixed(2)} L ${(cx + s * 0.28).toFixed(2)} ${(cy - s * 0.08).toFixed(2)} L ${(cx + s * 0.14).toFixed(2)} ${(cy - s * 0.18).toFixed(2)} L ${(cx + s * 0.14).toFixed(2)} ${(cy + s * 0.42).toFixed(2)} L ${(cx - s * 0.14).toFixed(2)} ${(cy + s * 0.42).toFixed(2)} L ${(cx - s * 0.14).toFixed(2)} ${(cy - s * 0.18).toFixed(2)} L ${(cx - s * 0.28).toFixed(2)} ${(cy - s * 0.08).toFixed(2)} Z" ${st}/>`;
    case 'play':
      return `<path d="M ${(cx - s * 0.16).toFixed(2)} ${(cy - s * 0.24).toFixed(2)} L ${(cx + s * 0.26).toFixed(2)} ${cy} L ${(cx - s * 0.16).toFixed(2)} ${(cy + s * 0.24).toFixed(2)} Z" fill="${color}"/>`;
    case 'music-note':
      return `<ellipse cx="${(cx - s * 0.16).toFixed(2)}" cy="${(cy + s * 0.28).toFixed(2)}" rx="${(s * 0.17).toFixed(2)}" ry="${(s * 0.13).toFixed(2)}" fill="${color}"/>` +
        `<path d="M ${cx} ${(cy + s * 0.28).toFixed(2)} L ${cx} ${(cy - s * 0.34).toFixed(2)} L ${(cx + s * 0.28).toFixed(2)} ${(cy - s * 0.24).toFixed(2)}" ${st}/>`;
    case 'alert':
      return `<line x1="${cx}" y1="${(cy - s * 0.26).toFixed(2)}" x2="${cx}" y2="${(cy + s * 0.1).toFixed(2)}" ${st}/>` +
        `<circle cx="${cx}" cy="${(cy + s * 0.3).toFixed(2)}" r="${(s * 0.06).toFixed(2)}" fill="${color}"/>`;
    case 'info':
      return `<circle cx="${cx}" cy="${(cy - s * 0.28).toFixed(2)}" r="${(s * 0.06).toFixed(2)}" fill="${color}"/>` +
        `<line x1="${cx}" y1="${(cy - s * 0.08).toFixed(2)}" x2="${cx}" y2="${(cy + s * 0.3).toFixed(2)}" ${st}/>`;
    case 'stats':
      return [0.32, 0.5, 0.18].map((h, i) => {
        const bx = cx - s * 0.36 + i * s * 0.3;
        return `<line x1="${bx.toFixed(2)}" y1="${(cy + s * 0.36).toFixed(2)}" x2="${bx.toFixed(2)}" y2="${(cy + s * 0.36 - s * h * 1.4).toFixed(2)}" ${st}/>`;
      }).join('');
    default:
      return '';
  }
}

// ── Decorative shape geometry ──────────────────────────────────────────
// Clean-room path geometry for the primitive/icon stickers. The canvas
// draws Ionicons glyphs and CSS border triangles; these paths mirror the
// device export renderer's Skia equivalents
// (frontend/modules/thryft-media-export drawDecorativeLayer) so publish
// and share exports agree.

/** 5-point star: alternating outer/inner vertices from the top. */
function starPathD(cx: number, cy: number, rOut: number, rIn: number): string {
  const parts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? rOut : rIn;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    parts.push(`${i === 0 ? 'M' : 'L'} ${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return parts.join(' ') + ' Z';
}

/** Heart silhouette: two lobes over a tapered bottom. */
function heartPathD(x0: number, y0: number, w: number, h: number): string {
  const cx = x0 + w / 2;
  return `M ${cx.toFixed(2)} ${(y0 + h * 0.3).toFixed(2)} ` +
    `C ${(cx - w * 0.55).toFixed(2)} ${(y0 - h * 0.15).toFixed(2)} ${(x0 - w * 0.05).toFixed(2)} ${(y0 + h * 0.45).toFixed(2)} ${cx.toFixed(2)} ${(y0 + h).toFixed(2)} ` +
    `C ${(x0 + w * 1.05).toFixed(2)} ${(y0 + h * 0.45).toFixed(2)} ${(cx + w * 0.55).toFixed(2)} ${(y0 - h * 0.15).toFixed(2)} ${cx.toFixed(2)} ${(y0 + h * 0.3).toFixed(2)} Z`;
}

/** Flat-topped hexagon (vertices on the bounding ellipse). */
function hexagonPathD(cx: number, cy: number, rx: number, ry: number): string {
  const parts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    parts.push(`${i === 0 ? 'M' : 'L'} ${(cx + rx * Math.cos(a)).toFixed(2)} ${(cy + ry * Math.sin(a)).toFixed(2)}`);
  }
  return parts.join(' ') + ' Z';
}

/** Up-pointing triangle — the canvas's CSS border-triangle silhouette. */
function trianglePathD(x0: number, y0: number, w: number, h: number): string {
  return `M ${(x0 + w / 2).toFixed(2)} ${y0.toFixed(2)} L ${(x0 + w).toFixed(2)} ${(y0 + h).toFixed(2)} L ${x0.toFixed(2)} ${(y0 + h).toFixed(2)} Z`;
}

/** Stroked up-arrow (Ionicons `arrow-up`): shaft + open chevron head. */
function strokeArrowSvg(cx: number, cy: number, size: number, color: string, rotateDeg = 0): string {
  const s = size;
  const st = iconStroke(color, s);
  const arrow =
    `<line x1="0" y1="${(s * 0.42).toFixed(2)}" x2="0" y2="${(-s * 0.42).toFixed(2)}" ${st}/>` +
    `<polyline points="${(-s * 0.26).toFixed(2)},${(-s * 0.18).toFixed(2)} 0,${(-s * 0.44).toFixed(2)} ${(s * 0.26).toFixed(2)},${(-s * 0.18).toFixed(2)}" ${st}/>`;
  return `<g transform="translate(${cx.toFixed(2)} ${cy.toFixed(2)})${rotateDeg ? ` rotate(${rotateDeg})` : ''}">${arrow}</g>`;
}

/** Direction map for arrow-family icon stickers (canvas Ionicons names). */
const ARROW_ICON_ROTATION: Record<string, number> = {
  'arrow-up': 0,
  'arrow-up-right-box': 45,
  'arrow-forward': 90,
  'arrow-down-right-box': 135,
  'arrow-down': 180,
  'arrow-back': 270,
};

/**
 * Rasterise a decorative icon sticker's Ionicons glyph name into a
 * clean-room SVG approximation. Covers the ShapePicker/StickerCategories
 * icon set; returns null for a name with no equivalent so the caller can
 * fall back to the primitive `shape` render.
 */
function decorativeIconSvg(icon: string, cx: number, cy: number, size: number, color: string): string | null {
  const s = size;
  const half = s / 2;
  const st = iconStroke(color, s);
  const strokeJoin = (d: string) => `<path d="${d}" ${st}/>`;
  const fillPath = (d: string) => `<path d="${d}" fill="${color}"/>`;
  switch (icon) {
    case 'ellipse-outline':
      return `<circle cx="${cx}" cy="${cy}" r="${(half * 0.88).toFixed(2)}" ${st}/>`;
    case 'ellipse':
      return `<circle cx="${cx}" cy="${cy}" r="${(half * 0.88).toFixed(2)}" fill="${color}"/>`;
    case 'square-outline':
      return `<rect x="${(cx - half * 0.8).toFixed(2)}" y="${(cy - half * 0.8).toFixed(2)}" width="${(s * 0.8).toFixed(2)}" height="${(s * 0.8).toFixed(2)}" rx="${(s * 0.08).toFixed(2)}" ${st}/>`;
    case 'square':
      return `<rect x="${(cx - half * 0.8).toFixed(2)}" y="${(cy - half * 0.8).toFixed(2)}" width="${(s * 0.8).toFixed(2)}" height="${(s * 0.8).toFixed(2)}" rx="${(s * 0.08).toFixed(2)}" fill="${color}"/>`;
    case 'triangle-outline':
      return strokeJoin(trianglePathD(cx - half * 0.9, cy - half * 0.8, s * 0.9, s * 0.8));
    case 'triangle':
      return fillPath(trianglePathD(cx - half * 0.9, cy - half * 0.8, s * 0.9, s * 0.8));
    case 'star-outline':
      return strokeJoin(starPathD(cx, cy, half * 0.95, half * 0.38));
    case 'star':
      return fillPath(starPathD(cx, cy, half * 0.95, half * 0.38));
    case 'heart-outline':
      return strokeJoin(heartPathD(cx - half, cy - half, s, s));
    case 'heart':
      return fillPath(heartPathD(cx - half, cy - half, s, s));
    case 'stop-outline':
      return strokeJoin(hexagonPathD(cx, cy, half * 0.85, half * 0.85));
    case 'stop':
      return fillPath(hexagonPathD(cx, cy, half * 0.85, half * 0.85));
    case 'arrow-up':
    case 'arrow-down':
    case 'arrow-back':
    case 'arrow-forward':
      return strokeArrowSvg(cx, cy, s, color, ARROW_ICON_ROTATION[icon]);
    case 'arrow-up-right-box':
    case 'arrow-down-right-box':
      return `<rect x="${(cx - half * 0.85).toFixed(2)}" y="${(cy - half * 0.85).toFixed(2)}" width="${(s * 0.85).toFixed(2)}" height="${(s * 0.85).toFixed(2)}" rx="${(s * 0.1).toFixed(2)}" ${st}/>` +
        strokeArrowSvg(cx, cy + s * 0.02, s * 0.55, color, ARROW_ICON_ROTATION[icon]);
    case 'checkmark-circle-outline':
      return `<circle cx="${cx}" cy="${cy}" r="${(half * 0.88).toFixed(2)}" ${st}/>` + stickerIcon('check', cx, cy, s * 0.6, color);
    case 'close-circle-outline':
      return `<circle cx="${cx}" cy="${cy}" r="${(half * 0.88).toFixed(2)}" ${st}/>` + stickerIcon('close', cx, cy, s * 0.6, color);
    case 'help-circle-outline':
      return `<circle cx="${cx}" cy="${cy}" r="${(half * 0.88).toFixed(2)}" ${st}/>` +
        stickerText(cx, cy + s * 0.24, s * 0.62, color, '?', { anchor: 'middle', weight: 600 });
    case 'alert-circle-outline':
      return `<circle cx="${cx}" cy="${cy}" r="${(half * 0.88).toFixed(2)}" ${st}/>` + stickerIcon('alert', cx, cy, s * 0.6, color);
    case 'information-circle-outline':
      return `<circle cx="${cx}" cy="${cy}" r="${(half * 0.88).toFixed(2)}" ${st}/>` + stickerIcon('info', cx, cy, s * 0.6, color);
    case 'at-outline':
      return stickerText(cx, cy + s * 0.3, s * 0.95, color, '@', { anchor: 'middle' });
    case 'stats-chart-outline':
      return stickerIcon('stats', cx, cy, s, color);
    case 'flower-outline': {
      const petals: string[] = [];
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
        petals.push(`<circle cx="${(cx + s * 0.26 * Math.cos(a)).toFixed(2)}" cy="${(cy + s * 0.26 * Math.sin(a)).toFixed(2)}" r="${(s * 0.16).toFixed(2)}" ${st}/>`);
      }
      petals.push(`<circle cx="${cx}" cy="${cy}" r="${(s * 0.13).toFixed(2)}" ${st}/>`);
      return petals.join('');
    }
    case 'gift-outline':
      return `<rect x="${(cx - half * 0.8).toFixed(2)}" y="${(cy - s * 0.22).toFixed(2)}" width="${(s * 0.8).toFixed(2)}" height="${(s * 0.62).toFixed(2)}" rx="${(s * 0.06).toFixed(2)}" ${st}/>` +
        `<line x1="${cx - half * 0.8}" y1="${(cy - s * 0.22).toFixed(2)}" x2="${(cx + half * 0.8).toFixed(2)}" y2="${(cy - s * 0.22).toFixed(2)}" ${st}/>` +
        `<line x1="${cx}" y1="${(cy - s * 0.4).toFixed(2)}" x2="${cx}" y2="${(cy + s * 0.4).toFixed(2)}" ${st}/>` +
        `<path d="M ${cx} ${(cy - s * 0.4).toFixed(2)} a ${(s * 0.14).toFixed(2)} ${(s * 0.12).toFixed(2)} 0 1 0 ${(-s * 0.28).toFixed(2)} ${(-s * 0.02).toFixed(2)}" ${st}/>` +
        `<path d="M ${cx} ${(cy - s * 0.4).toFixed(2)} a ${(s * 0.14).toFixed(2)} ${(s * 0.12).toFixed(2)} 0 1 1 ${(s * 0.28).toFixed(2)} ${(-s * 0.02).toFixed(2)}" ${st}/>`;
    case 'diamond-outline':
      return `<polyline points="${cx},${(cy - half * 0.85).toFixed(2)} ${(cx + half * 0.8).toFixed(2)},${(cy - s * 0.08).toFixed(2)} ${cx},${(cy + half * 0.85).toFixed(2)} ${(cx - half * 0.8).toFixed(2)},${(cy - s * 0.08).toFixed(2)} ${cx},${(cy - half * 0.85).toFixed(2)}" ${st}/>`;
    case 'ribbon-outline':
      return `<circle cx="${cx}" cy="${(cy - s * 0.08).toFixed(2)}" r="${(s * 0.1).toFixed(2)}" ${st}/>` +
        `<path d="M ${cx} ${(cy - s * 0.08).toFixed(2)} L ${(cx - s * 0.3).toFixed(2)} ${(cy - s * 0.32).toFixed(2)} L ${(cx - s * 0.34).toFixed(2)} ${(cy + s * 0.06).toFixed(2)} Z" ${st}/>` +
        `<path d="M ${cx} ${(cy - s * 0.08).toFixed(2)} L ${(cx + s * 0.3).toFixed(2)} ${(cy - s * 0.32).toFixed(2)} L ${(cx + s * 0.34).toFixed(2)} ${(cy + s * 0.06).toFixed(2)} Z" ${st}/>` +
        `<line x1="${(cx - s * 0.08).toFixed(2)}" y1="${(cy + s * 0.02).toFixed(2)}" x2="${(cx - s * 0.16).toFixed(2)}" y2="${(cy + s * 0.36).toFixed(2)}" ${st}/>` +
        `<line x1="${(cx + s * 0.08).toFixed(2)}" y1="${(cy + s * 0.02).toFixed(2)}" x2="${(cx + s * 0.16).toFixed(2)}" y2="${(cy + s * 0.36).toFixed(2)}" ${st}/>`;
    default:
      return null;
  }
}

/** Vote/quiz option rows parsed defensively from the payload (schema: 2–4). */
function parseStickerOptions(raw: unknown): Array<{ id: string; label: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ id: string; label: string }> = [];
  for (const o of raw.slice(0, 4)) {
    if (!o || typeof o !== 'object') continue;
    const r = o as Record<string, unknown>;
    const label = str(r['label'], '');
    if (!label) continue;
    out.push({ id: str(r['id'], `option_${out.length}`), label });
  }
  return out;
}

/** The vote timer badge's compact label (`4h` / `30m` / `45s`). */
function formatTimerLabel(timerMs: number): string {
  const seconds = Math.round(timerMs / 1000);
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h`;
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m`;
  return `${seconds}s`;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Mirrors TimeLayerContent's per-format date rendering. */
function formatTimeSticker(displayTime: string, format: string): string {
  const d = new Date(displayTime);
  if (Number.isNaN(d.getTime())) return '';
  const h24 = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  const h12 = ((h24 + 11) % 12) + 1;
  const ampm = h24 < 12 ? 'AM' : 'PM';
  const dateStr = `${MONTH_SHORT[d.getMonth()]} ${d.getDate()}`;
  if (format === 'date') return dateStr;
  if (format === 'datetime') return `${dateStr}, ${h12}:${mm} ${ampm}`;
  return `${h12}:${mm} ${ampm}`;
}

/**
 * A listing price written out as money, in the same rule `stickerCardGeometry.ts`'s
 * `listingPriceText` states for the composer and the exported file - the frame is a third surface
 * drawing the same document, so it has to arrive at the same string. The amount is GBP because the
 * document says so (`snapshotPriceGbp`, `price_gbp NUMERIC(18,4)` in `lib/moneyFormat.ts:4`) and it
 * carries pence (`routes/verificationRecords.test.ts:1490` holds `3.49`); the currency symbol is the
 * one the amount is denominated in, pence are printed only when the amount has them, and the whole
 * part is grouped as that currency groups it. Depop's shipped currency formatter is the same shape -
 * `com.depop.ymf.a(BigDecimal, Currency, boolean)` sets the currency on the format and its third
 * argument decides whether a trailing `.00` is removed (read out of `com.depop/base.apk` through REA,
 * evidence ev_21400e9f0b5797f3943a1f8d7b831dbb434d9196e6a33397caddcd8ac5e420c6) - and eBay's price
 * view state keeps `currency.currencyCode` beside the amount with a named `showCurrencySymbolAlways`
 * flag (`platform/ui/view/common/price/PriceState.java:88`).
 */
function stickerListingPriceText(amount: unknown): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return '';
  const pence = Math.round(amount * 100);
  const whole = Math.floor(pence / 100);
  const fraction = pence - whole * 100;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === 0
    ? `£${grouped}`
    : `£${grouped}.${String(fraction).padStart(2, '0')}`;
}

/**
 * The bytes of a document-owned image as the data URI an SVG `<image>` can
 * carry. The type is read from the bytes instead of assumed: a listing photo is
 * whatever its author uploaded - a JPEG out of a phone, a PNG out of a design
 * tool - and a JPEG announced as a PNG is a guess the decoder would have to
 * undo. (`applyPixelEffects` output can say `image/png` because those bytes
 * have already been through `sharp`; these have not.)
 */
function imageDataUri(buffer: Buffer): string {
  const isJpeg = buffer.length > 1 && buffer[0] === 0xff && buffer[1] === 0xd8;
  const isWebp = buffer.length > 11 && buffer.subarray(8, 12).toString('latin1') === 'WEBP';
  const isPng = buffer.length > 3 && buffer[0] === 0x89 && buffer.subarray(1, 4).toString('latin1') === 'PNG';
  if (!isJpeg && !isWebp && !isPng) {
    throw new Error('sticker photo is not a format this renderer can embed');
  }
  const mime = isJpeg ? 'image/jpeg' : isWebp ? 'image/webp' : 'image/png';
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

/**
 * Build the sticker's SVG raster at the layer's authored box (canvas px).
 * Returns null for layer types with no sticker representation so the
 * caller can fail the render.
 *
 * `listingPhoto` is the bytes of a product sticker's own snapshot, already
 * fetched against the document's receipt-bound URLs. It is a parameter rather
 * than something this function reaches for: this one is synchronous and has no
 * idea which URLs the document is allowed to read, and the rule that a fetch
 * needs a receipt belongs to the caller that holds them.
 */
export function buildStickerLayerSvg(
  layer: CompositionLayer,
  canvasWidth: number,
  canvasHeight: number,
  listingPhoto?: Buffer | null,
  textRuns?: StickerTextRun[],
): Buffer | null {
  // The box this sticker is drawn in. It starts at the box the document names and may only grow:
  // a chip is never smaller than the insets and the line box its own style needs, nor below the
  // `minWidth` the component gives it - the same two floors `stickerChipRenderer.ts:89-90` applies.
  // The chrome, the regions and the centring below are all laid out in these two numbers, so growing
  // them here grows the sticker and the room its words are given together.
  let layerW = Math.max(1, Math.round(layer.width * canvasWidth * layer.scale));
  let layerH = Math.max(1, Math.round(layer.height * canvasHeight * layer.scale));
  const p = layer.payload;
  // Chrome in the theme the document was composed in, not a fixed dark palette.
  const chrome = stickerChromePalette(layer.chromeTheme);
  const STICKER_SURFACE = chrome.surface;
  const STICKER_SURFACE_ALT = chrome.surfaceAlt;
  const STICKER_BORDER = chrome.border;
  const STICKER_TEXT = chrome.text;
  const STICKER_TEXT_SECONDARY = chrome.textSecondary;
  const STICKER_TEXT_MUTED = chrome.textMuted;
  const STICKER_BRAND = chrome.brand;
  const STICKER_SUCCESS = chrome.success;
  const STICKER_SUCCESS_SUBTLE = chrome.successSubtle;
  const STICKER_SUCCESS_BORDER = chrome.successBorder;
  const STICKER_SUCCESS_TEXT = chrome.successText;
  const STICKER_DANGER_TEXT = chrome.dangerText;
  // Both opacity fields apply: the canvas paints `payload.opacity` inside
  // the content view on top of the layer container's `layer.opacity`, and
  // the device export multiplies `layer.opacity * (p.opacity ?? 1)`.
  const opacity = clamp(layer.opacity * num(p['opacity'], 1), 0, 1);
  const u = canvasWidth / 360;
  const pillRx = 8 * u;                      // Radius.md
  const strokeW = Math.max(0.5, u);          // Stroke.standard = 1 canvas pt
  const pill = (fill: string, rx = pillRx, bordered = true): string =>
    `<rect width="${layerW}" height="${layerH}" rx="${rx.toFixed(2)}" fill="${fill}"` +
    (bordered ? ` stroke="${STICKER_BORDER}" stroke-width="${strokeW.toFixed(2)}"` : '') + '/>';
  const centerY = (fontSize: number) => layerH / 2 + fontSize * 0.35;
  /**
   * A row centred inside a pill: a glyph, if the card draws one, and one line of text, in the
   * space the card's own insets leave them.
   *
   * This used to centre on `approxTextWidth` with no upper bound at all: a place name or a call to
   * action the author typed could run out past the pill in a published frame while the composer and
   * the exported file cut it to the insets `stickerChipGeometry.ts` names. Here the room is the
   * layer minus the insets minus the glyph; `fitLabel` cuts a longer label at a word with the same
   * ellipsis; and the row is centred on the width the words actually have, tracking included. The
   * height `lineBox` is the one the card's own style gives that line.
   */
  const centeredRow = (
    iconName: string | null,
    iconSize: number,
    rawLabel: string,
    fontSize: number,
    color: string,
    gap: number,
    paddingX: number,
    lineBox: number,
    tracking: number,
  ): string => {
    const iconRoom = iconName ? iconSize + gap : 0;
    const room = Math.max(0, layerW - 2 * paddingX - iconRoom);
    const label = fitLabel(rawLabel, fontSize, room, tracking);
    const labelW = room > 0 && label ? Math.min(room, Math.max(roomFor(label, fontSize, tracking), 1)) : 0;
    const groupX = (layerW - (iconRoom + labelW)) / 2;
    const parts: string[] = [];
    if (iconName) {
      parts.push(stickerIcon(iconName, groupX + iconSize / 2, layerH / 2, iconSize, color));
    }
    if (room > 0 && label) {
      parts.push(emitText(groupX + iconRoom, centerY(fontSize), fontSize, color, label,
        { maxWidth: layerW - paddingX - (groupX + iconRoom), lineBox }, { spacing: tracking }));
    }
    return parts.join('');
  };
  /**
   * A line of sticker text, in whichever form the caller asked for it.
   *
   * With no `textRuns` this is `stickerText` unchanged: markup, drawn by the frame's own
   * rasteriser in whatever family the host resolves. With `textRuns` the markup is left out of
   * the SVG and the line is handed over as a run for `stickerTextRaster.ts` to typeset with the
   * face the document is authored in and composite over the chrome. The run carries the region
   * the card reserved for the line, recovered from the same baseline the markup path would have
   * used - `centerY` and `baseline` both place it at the line box's centre plus 0.35 of the size
   * - so the two forms put the words on the same line by construction. `maxWidth` and `lineBox`
   * are the region: the width the geometry leaves this line and the height the card gives it.
   *
   * The line is drawn with the meta role's tracking unless the caller names another: the labels that
   * go through here with no `spacing` are the ones the document sets in that style - a card title in
   * the meta face, a price in `overlayPrice`, a look caption in `overlayLabel`. A component that
   * names fields on a plain style object instead of applying a role - the four sticker pills, the
   * weather card's two lines, the music card's two lines, a question's answer hint - declares no
   * tracking, and those call sites pass `spacing: 0` rather than inherit this default. The markup
   * form gets the same value, so a fallback looks like the typeset line rather than like a different
   * setting of the same words.
   */
  const emitText = (
    x: number,
    baselineY: number,
    size: number,
    fill: string,
    content: string,
    region: { maxWidth: number; lineBox: number },
    opts?: { anchor?: 'middle'; opacity?: number; weight?: number; spacing?: number; tabular?: boolean },
  ): string => {
    const spacing = opts?.spacing ?? STICKER_META_TEXT_TRACKING * u;
    if (!textRuns) return stickerText(x, baselineY, size, fill, content, { ...opts, spacing });
    textRuns.push({
      text: content,
      face: STICKER_WEIGHT_FACES[opts?.weight ?? 400] ?? STICKER_TEXT_FACE,
      color: fill,
      sizePx: size,
      x,
      align: opts?.anchor === 'middle' ? 'center' : 'left',
      maxWidth: region.maxWidth,
      lineBoxCentreY: baselineY - size * 0.35,
      lineBoxHeight: region.lineBox,
      opacity: opts?.opacity,
      letterSpacingPx: spacing,
      tabularFigures: opts?.tabular,
    });
    return '';
  };
  /**
   * The width the card's own geometry gives a line of these words in the document's face, tracking
   * included: the label is drawn with `STICKER_META_TEXT_TRACKING`, so reserving the untracked width
   * would leave the last glyphs outside the region the card reserved.
   */
  const roomFor = (
    content: string,
    size: number,
    spacing = STICKER_META_TEXT_TRACKING * u,
    face: StickerTextFace = STICKER_TEXT_FACE,
    tabularFigures = false,
  ): number =>
    stickerTextWidthOr(content, size, spacing, face, tabularFigures) + 0.5;
  /**
   * The words to draw in a room the card measured, cut at the same width the drawn line will occupy
   * - the face the document carries and the tracking that style adds. A role set in another style -
   * a poll's question in the body role, its options in the caption one - names its own face and
   * tracking at its own call, and the room it is given is measured in the same pair.
   */
  const fitLabel = (
    content: string,
    size: number,
    maxWidth: number,
    spacing = STICKER_META_TEXT_TRACKING * u,
    face: StickerTextFace = STICKER_TEXT_FACE,
    tabularFigures = false,
  ): string =>
    fitStickerText(content, face, size, maxWidth, spacing, { tabularFigures });
  /**
   * The lines a block of these words needs in the room the card reserved, measured in the face and the
   * tracking the role it is set in carries. Where the face cannot be read the block stays the single
   * line this frame has always drawn and the card reserves the line box its style publishes; where the
   * content is blank it takes no lines at all. A block is never cut short with an ellipsis - it grows.
   *
   * The reference applications have both modes and pick between them per call. `CropButtonsContainer`
   * bounds its label with `setMaxWidth(<one dimension resource>)` and `setMaxLines(2)` - clamp; the same
   * family builds a `StaticLayout` with `null, 0` (`defpackage/T5l.java:73,81`) when the text may wrap.
   * Which mode a surface uses follows from what the document's own component does with the same words:
   * a caption inside a fixed chip is clamped by `fitLabel`, a question the component lets run over
   * several lines is grown here.
   */
  const blockLines = (
    content: string,
    size: number,
    maxWidth: number,
    spacing: number,
    face: StickerTextFace,
    tabularFigures = false,
  ): string[] => {
    const wrapped = fitStickerBlock(content, face, size, maxWidth, spacing, { tabularFigures });
    if (wrapped) return wrapped;
    return content.trim() === '' ? [] : [content];
  };
  /**
   * Grow the drawn box to the floors this kind of sticker declares. The anchor does not move: the
   * compositor centres whatever the render produced on the point the author placed the layer at, as
   * `stickerChipRenderer.ts:91-92` does for the exported file.
   */
  const growTo = (minWidth: number | null, minHeight: number): void => {
    // A shape with no declared width floor - the product pill and the look pill are sized by their
    // content, not by a number their component names - grows only in the axis its card does floor.
    if (minWidth !== null) layerW = Math.max(Math.round(minWidth * u), layerW);
    layerH = Math.max(Math.round(minHeight * u), layerH);
  };

  let content = '';
  switch (layer.type) {
    case 'mention': {
      /* The mention pill is `MentionLayerContent.tsx:13-15`: `createOverlayStyles`'s `overlayPill` - the
       * theme's surface, `Radius.md`, `Stroke.standard` edge - with `Space.smMd` across and `Space.xs`
       * down, holding the handle in `overlayBodySemibold`. That style is the body role at the semibold
       * weight and it publishes the role's tracking with it (`layerContentShared.ts:67-72`,
       * `typography.v2.ts:158-163`), so this case used to draw the wrong string twice over: in the
       * regular face's metrics with no letter spacing, on a baseline it invented, at a width nothing
       * measured, in a box it never grew. The row centres its one child, and the child declares no
       * alignment of its own, so a handle long enough to wrap keeps its lines left-aligned and puts the
       * block on the card's axis - which is how the exported file lays it too. */
      const handle = '@' + chipText(p, 'username');      // a handle with no name draws the mark alone
      const padX = 12 * u;        // MentionLayerContent.tsx:13 -> Space.smMd
      const padY = 4 * u;         // :13 -> Space.xs
      const handleSize = 14 * u;  // :15 overlayBodySemibold -> TypographyV2.body.size
      const handleLine = 20 * u;  // TypographyV2.body.lineHeight
      const handleTrack = STICKER_BODY_TEXT_TRACKING * u;   // the body role's own tracking, -0.2
      const handleFace: StickerTextFace = 'Inter_600SemiBold';   // FontFamily.semibold
      const room = Math.max(1, layerW - padX * 2);
      const lines = blockLines(handle, handleSize, room, handleTrack, handleFace);
      const contentH = lines.length * handleLine;
      growTo(null, padY * 2 + Math.round(contentH / u));   // no minimum width: the component declares none
      const blockW = Math.max(1, ...lines.map((line) => roomFor(line, handleSize, handleTrack, handleFace)));
      const left = Math.max(padX, (layerW - blockW) / 2);
      const top = Math.max(0, (layerH - contentH) / 2);
      const baseline = (lineTop: number, lineBox: number, size: number): number =>
        lineTop + lineBox / 2 + size * 0.35;

      const parts: string[] = [pill(STICKER_SURFACE)];
      lines.forEach((line, index) => {
        parts.push(emitText(left, baseline(top + index * handleLine, handleLine, handleSize), handleSize,
          STICKER_TEXT, line, { maxWidth: room, lineBox: handleLine }, { weight: 600, spacing: handleTrack }));
      });
      content = parts.join('');
      break;
    }
    case 'vote': {
      const question = str(p['question'], '');
      const options = parseStickerOptions(p['options']);
      /* The poll, taken from `VOTE_CARD`, which records `VoteLayerContent.tsx:22-45` and the shared
       * overlay styles it composes: an `overlayPill` with a 160 minimum, a question in the body role
       * at the semibold weight, a timer badge on its own insets beside it, and option chips that are
       * `flex: 1` capped at 48% with `Space.sm` between them - which is why two and only two fit in a
       * row whatever the document carries. `stickerCardRenderer.ts:258-374` lays the same document out
       * from the same fields, and this case disagreed with it in four places: chips a little wider than
       * the cap that bounds them, a last row that was not full left-aligned where
       * `justifyContent: 'center'` centres it, an option label nothing had measured, so a long one ran
       * out of the chip it was drawn in, and a badge whose width came from a character count instead of
       * from the words it carries. */
      const titleSize = 14 * u;                    // VOTE_CARD.titleSize -> TypographyV2.body.size
      const optSize = 12 * u;                      // VOTE_CARD.optionSize -> TypographyV2.caption.size
      const titleTrack = STICKER_BODY_TEXT_TRACKING * u;    // body: -0.2
      const optTrack = STICKER_META_TEXT_TRACKING * u;      // meta: 0.15 - `VoteLayerContent.tsx:39` applies `overlayLabel` with its family and size overridden; the role, and its tracking, stay
      const titleFace: StickerTextFace = 'Inter_600SemiBold';   // VOTE_CARD.titleFace
      const pad = 8 * u;                           // VOTE_CARD.paddingX / paddingY
      const gap = 8 * u;                           // VOTE_CARD.gap -> Space.sm
      const titleLine = 20 * u;                    // VOTE_CARD.titleLineHeight -> body.lineHeight
      const optLine = 16 * u;                      // VOTE_CARD.optionLineHeight -> caption.lineHeight
      const optPadX = 16 * u;                      // VOTE_CARD.optionPaddingX -> Space.md
      const optPadV = 8 * u;                       // VOTE_CARD.optionPaddingY -> Space.sm
      const badgeH = (2 * 2 + 16) * u;             // timerPaddingY * 2 + timerLabelLineHeight
      const badgePadX = 8 * u;                      // VOTE_CARD.timerPaddingX -> Space.sm, on both sides of the label
      const badgeInset = badgePadX + 12 * u + 2 * u; // + timerGlyphSize + timerGap: where the label starts
      const parts: string[] = [pill(svgSolidColor(p['backgroundColor'], STICKER_SURFACE))];

      const baseline = (lineTop: number, lineBox: number, size: number): number =>
        lineTop + lineBox / 2 + size * 0.35;

      // The badge is measured before the question is laid out, because the two are centred as one
      // row inside the card - which is what `VoteLayerContent.tsx:29-37` does. Its label is the meta
      // style the badge composes from, in the face that style's override names.
      const timerMs = num(p['timerMs'], 0);
      const timerLabel = timerMs > 0 ? formatTimerLabel(timerMs) : '';
      const timerRoom = timerLabel ? Math.max(1, roomFor(timerLabel, optSize)) : 0;
      /* The badge is `overlayTimerBadge`: `paddingX` on either side of a glyph, a gap and a label
       * measured in the face and tracking the meta role declares - the same tracking the export sets
       * this text in (`VOTE_CARD.timerLabelTracking`), so both surfaces reserve the same width for the
       * same words and the question row is left the same room. */
      const badgeW = timerLabel ? badgeInset + timerRoom + badgePadX : 0;
      const titleH = Math.max(titleLine, badgeH);

      // Result bars only when the payload actually carries vote counts.
      const votes = Array.isArray(p['votes'])
        ? p['votes'].map((v) => Math.max(0, num(v, 0)))
        : null;
      const hasResults = votes !== null && votes.length >= options.length && votes.some((v) => v > 0);
      const total = hasResults ? votes.slice(0, options.length).reduce((a, b) => a + b, 0) : 0;

      const cols = Math.min(Math.max(options.length, 1), 2);   // VOTE_CARD.maxOptionsPerRow
      const rows = Math.ceil(options.length / cols);
      /* The card's floor first, in the units the card declares its parts in: its insets around the
       * title row and the option grid. `stickerCardRenderer.ts:300-301` builds the same expression from
       * the same fields; this frame adds the 9 units its own result bars need inside a chip. */
      const optionDesign = 8 * 2 + 16 + (hasResults ? 9 : 0);   // optionPaddingY*2 + optionLineHeight
      growTo(160, 8 * 2 + 20
        + (options.length > 0 ? 8 + rows * optionDesign + Math.max(0, rows - 1) * 8 : 0));

      const contentW = Math.max(1, layerW - pad * 2);
      /* `optionMaxFraction` is the component's `maxWidth: '48%'` (`layerContentShared.ts:86`): the cap
       * binds before the column split does, so two chips get 48% each and a lone option gets a 48%
       * chip rather than the whole width of the card. */
      const optW = Math.min(0.48 * contentW, (contentW - gap * (cols - 1)) / cols);
      const optH = optionDesign * u;
      const barH = 5 * u;
      const barGap = 4 * u;
      const gridH = rows * optH + Math.max(0, rows - 1) * gap;
      const contentH = titleH + (options.length > 0 ? gap + gridH : 0);
      let y = Math.max(0, (layerH - contentH) / 2);

      // Question row (title + optional timer badge, centred as a group).
      const rowCy = y + titleH / 2;
      const titleRoom = timerLabel ? Math.max(1, contentW - gap - badgeW) : contentW;
      const titleText = fitLabel(question, titleSize, titleRoom, titleTrack, titleFace);
      const titleW = Math.min(titleRoom, Math.max(roomFor(titleText, titleSize, titleTrack, titleFace), 1));
      if (timerLabel) {
        const groupX = layerW / 2 - (titleW + gap + badgeW) / 2;
        parts.push(emitText(groupX, baseline(rowCy - titleLine / 2, titleLine, titleSize), titleSize,
          STICKER_TEXT, titleText, { maxWidth: titleRoom, lineBox: titleLine },
          { weight: 600, spacing: titleTrack }));
        const bx = groupX + titleW + gap;
        parts.push(`<rect x="${bx.toFixed(2)}" y="${(rowCy - badgeH / 2).toFixed(2)}" width="${badgeW.toFixed(2)}" height="${badgeH.toFixed(2)}" rx="${(8 * u).toFixed(2)}" fill="${STICKER_SURFACE_ALT}"/>`);
        parts.push(stickerIcon('timer', bx + badgePadX + 6 * u, rowCy, 12 * u, STICKER_TEXT));   // centred inside its own padding, the way `overlayTimerBadge` lays it out
        parts.push(emitText(bx + badgeInset, baseline(rowCy - optLine / 2, optLine, optSize), optSize,
          STICKER_TEXT, timerLabel, { maxWidth: timerRoom, lineBox: optLine }, { weight: 500 }));
      } else {
        const groupX = (layerW - titleW) / 2;
        parts.push(emitText(groupX, baseline(rowCy - titleLine / 2, titleLine, titleSize), titleSize,
          STICKER_TEXT, titleText, { maxWidth: titleRoom, lineBox: titleLine },
          { weight: 600, spacing: titleTrack }));
      }
      y += titleH + gap;

      // Option pills — result mode adds a percentage + filled bar (the
      // vote bar the canvas projects once tallies exist).
      options.forEach((opt, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const inThisRow = Math.min(cols, options.length - row * cols);
        const rowW = inThisRow * optW + Math.max(0, inThisRow - 1) * gap;
        /* A row that is not full is centred inside the card's insets, because that is what
         * `justifyContent: 'center'` on the wrapping row does (`stickerCardRenderer.ts:360-364`). */
        const px = (inThisRow === cols ? pad : pad + (contentW - rowW) / 2) + col * (optW + gap);
        const py = y + row * (optH + gap);
        parts.push(`<rect x="${px.toFixed(2)}" y="${py.toFixed(2)}" width="${optW.toFixed(2)}" height="${optH.toFixed(2)}" rx="${pillRx.toFixed(2)}" fill="${STICKER_SURFACE_ALT}" stroke="${STICKER_BORDER}" stroke-width="${strokeW.toFixed(2)}"/>`);
        const labelRoom = Math.max(1, optW - optPadX * 2);
        const label = fitLabel(opt.label, optSize, labelRoom, optTrack);
        const labelW = Math.min(labelRoom, Math.max(roomFor(label, optSize, optTrack), 1));
        const labelX = px + optPadX + (labelRoom - labelW) / 2;
        const labelTop = py + optPadV
          + (optH - optPadV * 2 - (hasResults ? barH + barGap : 0) - optLine) / 2;
        if (hasResults) {
          const frac = total > 0 ? clamp(votes[i] ?? 0, 0, total) / total : 0;
          parts.push(emitText(labelX, baseline(labelTop, optLine, optSize), optSize, STICKER_TEXT, label,
            { maxWidth: labelRoom, lineBox: optLine }, { weight: 500, spacing: optTrack }));
          parts.push(stickerText(px + optW - optPadX, baseline(labelTop, optLine, optSize), optSize,
            STICKER_TEXT_SECONDARY, `${Math.round(frac * 100)}%`, { anchor: 'end' }));
          const barY = py + optH - optPadV - barH;
          const barW = optW - optPadX * 2;
          parts.push(`<rect x="${(px + optPadX).toFixed(2)}" y="${barY.toFixed(2)}" width="${barW.toFixed(2)}" height="${barH.toFixed(2)}" rx="${(barH / 2).toFixed(2)}" fill="${STICKER_SURFACE}"/>`);
          if (frac > 0) {
            parts.push(`<rect x="${(px + optPadX).toFixed(2)}" y="${barY.toFixed(2)}" width="${Math.max(barH, barW * frac).toFixed(2)}" height="${barH.toFixed(2)}" rx="${(barH / 2).toFixed(2)}" fill="${STICKER_BRAND}"/>`);
          }
        } else {
          parts.push(emitText(labelX, baseline(labelTop, optLine, optSize), optSize, STICKER_TEXT, label,
            { maxWidth: labelRoom, lineBox: optLine }, { weight: 500, spacing: optTrack }));
        }
      });
      content = parts.join('');
      break;
    }
    case 'quiz': {
      const question = chipText(p, 'question');
      const emoji = str(p['emoji'], '🎯');
      const options = parseStickerOptions(p['options']);
      const correctId = str(p['correctOptionId'], '');
      /* The quiz, taken from `QUIZ_CARD`, which records `QuizLayerContent.tsx:15-40`: an `overlayPill`
       * with a 180 minimum and `Space.smMd` between its two blocks, an emoji at the section-title size
       * beside a question in the body role at the section-title face, and a column of `overlayOption`
       * rows that override the option chip's 48% cap (`:28` sets `maxWidth: '100%', flex: 0`) so a quiz
       * option spans the card. `stickerCardRenderer.ts:545-663` lays the same document out from the same
       * fields, and it does the one thing this case could not: it asks the words how tall they came out
       * - `question.getHeight()` at :569, a row label's height at :582 - and sizes the head row and
       * every row from the answer. Both texts wrap in the app itself (`QuizLayerContent.tsx:20` and `:31`
       * set no line limit). This frame set the question on one line over a fixed 20-unit row, gave every
       * option a row of its own arithmetic, and laid the rows out through the question it had not
       * measured. */
      const pad = 8 * u;                            // CARD.paddingX / paddingY, inherited by QUIZ_CARD
      const headGap = 12 * u;                       // QUIZ_CARD.headGap -> Space.smMd (`:16`)
      const emojiGap = 8 * u;                       // QUIZ_CARD.emojiGap -> Space.sm (`:18`)
      const emojiSize = 16 * u;                     // QUIZ_CARD.emojiSize -> TypographyV2.sectionTitle.size
      const qSize = 14 * u;                         // QUIZ_CARD.questionSize -> TypographyV2.body.size
      const qLine = 20 * u;                         // QUIZ_CARD.questionLineHeight -> body.lineHeight
      const qTrack = STICKER_BODY_TEXT_TRACKING * u;        // body: -0.2 (`layerContentShared.ts:58-67`)
      const qFace: StickerTextFace = 'Inter_600SemiBold';  // QuizLayerContent.tsx:20 -> sectionTitle face
      const optSize = 12 * u;                       // QUIZ_CARD.optionSize -> caption.size at body's family
      const optLine = 16 * u;                       // QUIZ_CARD.optionLineHeight -> caption.lineHeight
      const optTrack = STICKER_CAPTION_TEXT_TRACKING * u;   // caption: 0.1 (`layerContentShared.ts:92-99`)
      const optPadX = 16 * u;                       // QUIZ_CARD.optionPaddingX -> Space.md
      const optPadV = 8 * u;                        // QUIZ_CARD.optionPaddingY -> Space.sm
      const optGap = 8 * u;                         // QUIZ_CARD.optionGap -> Space.sm (`:22`)
      const badgeBox = 18 * u;                      // QUIZ_CARD.badgeSize -> overlayCorrectBadge
      const parts: string[] = [pill(STICKER_SURFACE)];

      // The width floor first, because every measurement below is made against the width the card ends
      // up having. The height floor comes after the blocks have been measured, from the same numbers.
      growTo(180, 0);                               // QUIZ_CARD.minWidth (`QuizLayerContent.tsx:16`)
      const contentW = Math.max(1, layerW - pad * 2);
      const questionRoom = Math.max(1, contentW - emojiSize - emojiGap);   // stickerCardRenderer.ts:567

      /* Both blocks are grown rather than clamped, because these are words the component lets run over
       * more than one line, and each row reserves the height its own lines took up. `blockLines` returns
       * nothing when the content is blank and one line when the face cannot be read. `QUIZ_CARD.correctFace`
       * asks for Medium 500 and is measured in the regular face, because that is the face a file exists for. */
      const questionLines = blockLines(question, qSize, questionRoom, qTrack, qFace);
      const questionHeight = questionLines.length * qLine;
      const headRowHeight = Math.max(qLine, emojiSize, questionHeight);   // :564,569
      const rows = options.map((option) => {
        const isCorrect = correctId !== '' && option.id === correctId;
        const labelRoom = Math.max(1, contentW - optPadX * 2 - (isCorrect ? badgeBox : 0));   // :576
        const lines = blockLines(option.label, optSize, labelRoom, optTrack, STICKER_TEXT_FACE);
        // The row's own insets around the line boxes its label needs (`:582`), never less than the row
        // the style pads - in the units the card declares them in, so the floor reads the same way.
        const designHeight = Math.max(8 * 2 + 16, lines.length * 16 + 8 * 2);
        return { option, isCorrect, labelRoom, lines, designHeight, height: designHeight * u };
      });
      growTo(null, 8 * 2 + Math.max(20, 16, questionLines.length * 20)
        + (rows.length > 0
          ? 12 + rows.reduce((total, row) => total + row.designHeight, 0) + 8 * (rows.length - 1)
          : 0));
      const listHeight = rows.length === 0 ? 0
        : rows.reduce((total, row) => total + row.height, 0) + optGap * (rows.length - 1);
      const contentH = headRowHeight + (rows.length > 0 ? headGap + listHeight : 0);
      let y = Math.max(0, (layerH - contentH) / 2);

      // Head row: the glyph at the card's left inset, the way the export places it at `:631`
      // (`stickerEmojiArtwork` takes the left edge and centres the artwork on `centerY`), and the
      // question on the lines it actually needed, centred in the row the head grew to (`:635`).
      const headCy = y + headRowHeight / 2;
      const headArtwork = stickerEmojiArtwork(emoji, pad, headCy, emojiSize);
      parts.push(headArtwork ?? stickerText(pad, headCy + emojiSize * 0.35, emojiSize, STICKER_TEXT, emoji));
      const questionTop = y + (headRowHeight - questionHeight) / 2;
      const questionX = pad + emojiSize + emojiGap;
      questionLines.forEach((line, index) => {
        parts.push(emitText(questionX, questionTop + index * qLine + qLine / 2 + qSize * 0.35, qSize,
          STICKER_TEXT, line, { maxWidth: questionRoom, lineBox: qLine }, { weight: 600, spacing: qTrack }));
      });
      y += headRowHeight + headGap;

      // Options are full-width rows, each one tall enough for the lines its own label took. The
      // authored correct option takes the success treatment, with the check badge centred in the row's
      // trailing inset the way `:650-653` centres it.
      for (const row of rows) {
        parts.push(`<rect x="${pad.toFixed(2)}" y="${y.toFixed(2)}" width="${contentW.toFixed(2)}" height="${row.height.toFixed(2)}" rx="${pillRx.toFixed(2)}" fill="${row.isCorrect ? STICKER_SUCCESS_SUBTLE : STICKER_SURFACE_ALT}" stroke="${row.isCorrect ? STICKER_SUCCESS_BORDER : STICKER_BORDER}" stroke-width="${strokeW.toFixed(2)}"/>`);
        const labelTop = y + (row.height - row.lines.length * optLine) / 2;
        row.lines.forEach((line, index) => {
          parts.push(emitText(pad + optPadX, labelTop + index * optLine + optLine / 2 + optSize * 0.35, optSize,
            row.isCorrect ? STICKER_SUCCESS_TEXT : STICKER_TEXT, line,
            { maxWidth: row.labelRoom, lineBox: optLine }, { spacing: optTrack }));
        });
        if (row.isCorrect) {
          const badgeR = badgeBox / 2;
          const bcx = pad + contentW - optPadX - badgeR;
          const bcy = y + row.height / 2;
          parts.push(`<circle cx="${bcx.toFixed(2)}" cy="${bcy.toFixed(2)}" r="${badgeR.toFixed(2)}" fill="${STICKER_SUCCESS}"/>`);
          parts.push(stickerIcon('check', bcx, bcy, 12 * u, STICKER_TEXT));   // QUIZ_CARD.badgeMarkSize
        }
        y += row.height + optGap;
      }
      content = parts.join('');
      break;
    }
    case 'question': {
      const prompt = chipText(p, 'prompt');
      const placeholder = str(p['placeholder'], 'Type something...');   // `layers.ts:296` writes the same default
      const bg = svgSolidColor(p['backgroundColor'], '#9b0202');
      const fg = svgSolidColor(p['textColor'], defaultInkOn(bg, STICKER_TEXT));
      /* The question box, taken from `QUESTION_CARD` (`stickerCardGeometry.ts:135-154`), which records
       * `QuestionLayerContent.tsx:15-24`: a 180-unit floor, the prompt in the semibold body role at
       * `bodyStrong` size with `Space.sm` beneath it, and one `overlayInputAffordance` row holding a
       * 16-unit `chatbubbles-outline`, the answer hint at `meta` size and an 18-unit send ring at the
       * far end. This case used to invent its own arithmetic for that card - a row of `16u + size*1.4`,
       * a prompt that could not wrap and was bounded by nothing, a hint drawn straight through the send
       * ring, and a single chat bubble where the component and the exported file both draw two. */
      const pad = 8 * u;
      const gap = 8 * u;                    // `marginBottom: Space.sm`
      const affordPadX = 10 * u;            // Space.sm + 2, as `overlayInputAffordance` writes it
      const affordPadV = 8 * u;             // Space.sm
      const affordGap = 6 * u;              // Space.xsSm
      const glyphSize = 16 * u;             // IconGrammar.metadata
      const sendBox = 18 * u;               // `overlaySendHint`
      const sendGlyph = 12 * u;             // IconGrammar.badge
      const promptSize = 15 * u; const promptLine = 21 * u;
      const promptFace: StickerTextFace = 'Inter_600SemiBold';
      const promptTrack = STICKER_BODY_TEXT_TRACKING * u;   // `overlayBodySemibold` at `:23`
      const phSize = 12 * u; const phLine = 16 * u;
      const baseline = (lineTop: number, lineBox: number, size: number): number => lineTop + lineBox / 2 + size * 0.35;

      growTo(180, 0);
      const contentW = Math.max(1, layerW - pad * 2);
      const promptLines = blockLines(prompt, promptSize, contentW, promptTrack, promptFace);
      const promptDesignH = Math.max(21, promptLines.length * 21);
      const affordanceDesignH = 8 * 2 + 16;   // `affordancePaddingY * 2 + placeholderLineHeight`
      growTo(null, 8 * 2 + promptDesignH + 8 + affordanceDesignH);   // insets, the lines the prompt needed, Space.sm, one affordance row

      const contentH = promptDesignH * u + gap + affordanceDesignH * u;
      const parts: string[] = [pill(bg)];
      let y = Math.max(0, (layerH - contentH) / 2);

      /* The prompt is centred the way the card centres it: `overlayPill` has `alignItems: 'center'`, so
       * the block is placed on the card's own axis, and the run's own alignment centres each line. Both
       * renderers now do that in the typesetter rather than by placement alone. */
      promptLines.forEach((line, index) => {
        parts.push(emitText(pad + contentW / 2, baseline(y + index * promptLine, promptLine, promptSize), promptSize,
          fg, line, { maxWidth: contentW, lineBox: promptLine }, { anchor: 'middle', weight: 600, spacing: promptTrack }));
      });
      y += promptDesignH * u + gap;

      const affordanceH = affordanceDesignH * u;
      parts.push(`<rect x="${pad.toFixed(2)}" y="${y.toFixed(2)}" width="${contentW.toFixed(2)}" height="${affordanceH.toFixed(2)}" rx="${pillRx.toFixed(2)}" fill="${STICKER_SURFACE_ALT}"/>`);
      const affordCy = y + affordanceDesignH / 2 * u;
      parts.push(stickerIcon('chatbubbles', pad + affordPadX + glyphSize / 2, affordCy, glyphSize, STICKER_TEXT_SECONDARY, STICKER_SURFACE_ALT));
      const sendCx = pad + contentW - affordPadX - sendBox / 2;
      parts.push(`<circle cx="${sendCx.toFixed(2)}" cy="${affordCy.toFixed(2)}" r="${(sendBox / 2).toFixed(2)}" fill="${STICKER_SURFACE_ALT}" stroke="${STICKER_BORDER}" stroke-width="${strokeW.toFixed(2)}"/>`);
      parts.push(stickerIcon('arrow-up', sendCx, affordCy, sendGlyph, STICKER_TEXT_MUTED));
      /* An input row is one line: the hint is clamped, not grown, because the row it sits in has the
       * height of one meta line box and the ring at its end is not movable. The room is the distance
       * between the glyph and the ring - the frame used to place the hint without measuring either. */
      const hintX = pad + affordPadX + glyphSize + affordGap;
      const hintRoom = Math.max(1, (sendCx - sendBox / 2 - affordGap) - hintX);
      parts.push(emitText(hintX, baseline(y + affordPadV, phLine, phSize), phSize, STICKER_TEXT_SECONDARY,
        fitLabel(placeholder, phSize, hintRoom, 0, promptFace),
        { maxWidth: hintRoom, lineBox: phLine }, { weight: 600, spacing: 0 }));
      content = parts.join('');
      break;
    }
    case 'countdown': {
      const label = chipText(p, 'label');
      const bg = svgSolidColor(p['color'], STICKER_BRONZE);
      const fg = svgSolidColor(p['textColor'], defaultInkOn(bg, STICKER_TEXT));
      // The canvas ticks live; the export bakes the remaining interval at
      // render time — the same value the author saw when publishing.
      const endMs = new Date(str(p['endDateTime'], '')).getTime();
      const remaining = Number.isFinite(endMs) ? Math.max(0, endMs - Date.now()) : 0;
      const hours = Math.floor(remaining / 3600000);
      const mins = Math.floor((remaining % 3600000) / 60000);
      const secs = Math.floor((remaining % 60000) / 1000);
      const days = Math.floor(hours / 24);
      const timeStr = days > 0
        ? `${days}d ${hours % 24}h ${mins}m`
        : `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      /* The one card whose number changes, and the one card whose component declares its own style
       * sheet. `CountdownLayerContent.tsx:44-66` builds it from `countdownStyles`, and
       * `COUNTDOWN_CARD` (`stickerCardGeometry.ts:229-251`) records the same numbers for the exported
       * file. This case had invented its own: line boxes of `size * 1.4` and `size * 1.35` where the
       * style publishes 16 and 32, no floor where the component names `minWidth: 150`, an approximate
       * width for the label so it could run past the card's own inset, and proportional digits on a
       * readout the component sets in tabular ones at `:65`. */
      const padX = 18 * u;                    // :47 paddingHorizontal: Space.md + 2
      const padY = 10 * u;                    // :48 paddingVertical: Space.sm + 2
      const labelSize = 12 * u; const labelLine = 16 * u; const labelTrack = 0.3 * u;   // :57-60 meta size on a meta line box, tracked 0.3
      const timeSize = 24 * u; const timeLine = 32 * u; const timeTrack = 0.5 * u;      // :62-65 screenTitle size on its own line box, tracked 0.5
      const labelGap = 2 * u;                 // :56 marginBottom: Space.xxs
      const iconGap = 4 * u;                  // :54 gap: Space.xs
      const glyphSize = 12 * u;               // :31 IconGrammar.badge
      const labelFace: StickerTextFace = 'Inter_600SemiBold';   // :58 Typography.family.semibold
      /* The readout is the meta family at a screen-title size. The API does not bundle a Medium 500
       * face - `RESOLVABLE_FACES` carries 400, 600 and 700 - so it is measured and set in the closest
       * face this renderer ships, which is the substitution `stickerTextMetrics.ts:21-27` records for
       * every label in this frame and the same face the exported file resolves `Inter_500Medium` to. */
      const timeFace = STICKER_WEIGHT_FACES[500] ?? STICKER_TEXT_FACE;
      const baseline = (lineTop: number, lineBox: number, size: number): number => lineTop + lineBox / 2 + size * 0.35;

      growTo(150, 10 * 2 + 16 + 2 + 32);   // :49 minWidth 150, and insets + one meta row + Space.xxs + one title line
      const contentW = Math.max(1, layerW - padX * 2);

      /* The label is upper case because the style says `textTransform: 'uppercase'` (`:58`), and the
       * exported file upper-cases the same string (`stickerCardRenderer.ts:447`). It has no line limit,
       * so it takes the lines it needs — the row it belongs to is as tall as its taller child, which is
       * what `iconRow`'s `alignItems: 'center'` does. */
      const labelRoom = Math.max(1, contentW - glyphSize - iconGap);
      const labelLines = blockLines(label.toUpperCase(), labelSize, labelRoom, labelTrack, labelFace);
      const labelW = Math.max(1, ...labelLines.map((line) => roomFor(line, labelSize, labelTrack, labelFace)));
      const rowH = Math.max(labelLines.length * labelLine, glyphSize);
      growTo(null, 10 * 2 + Math.round(rowH / u) + 2 + 32);

      /* The interval is the card. It is measured with the tabular setting the component asks for, so the
       * room reserved for `00:00:00` is the room the drawn digits need, and it is centred on the card's
       * own axis line by line — the axis the component's `alignItems: 'center'` puts it on, the axis the
       * export's centred paragraph lays it out on. */
      const timeLines = blockLines(timeStr, timeSize, contentW, timeTrack, timeFace, true);
      const contentH = rowH + labelGap + timeLines.length * timeLine;
      growTo(null, 10 * 2 + Math.round(contentH / u));
      const top = Math.max(0, (layerH - contentH) / 2);

      const parts: string[] = [pill(bg, 12 * u, false)];   // Radius.lg
      const groupX = Math.max(padX, (layerW - (glyphSize + iconGap + labelW)) / 2);
      parts.push(stickerIcon('timer', groupX + glyphSize / 2, top + rowH / 2, glyphSize, fg));
      labelLines.forEach((line, index) => {
        parts.push(emitText(groupX + glyphSize + iconGap, baseline(top + index * labelLine, labelLine, labelSize), labelSize,
          fg, line, { maxWidth: labelRoom, lineBox: labelLine }, { weight: 600, spacing: labelTrack }));
      });
      const timeTop = top + rowH + labelGap;
      timeLines.forEach((line, index) => {
        parts.push(emitText(layerW / 2, baseline(timeTop + index * timeLine, timeLine, timeSize), timeSize, fg, line,
          { maxWidth: contentW, lineBox: timeLine }, { anchor: 'middle', weight: 500, spacing: timeTrack, tabular: true }));
      });
      content = parts.join('');
      break;
    }
    case 'link': {
      const cta = chipText(p, 'ctaText');
      const bg = svgSolidColor(p['backgroundColor'], STICKER_BRONZE);
      const fg = svgSolidColor(p['textColor'], defaultInkOn(bg, STICKER_TEXT));
      const fs = 12 * u;
      const lineBox = 16;                        // meta.lineHeight, the box this chip's words are drawn in
      // The pill is not drawn smaller than the insets and the line `LinkLayerContent` gives it, which
      // is the floor `LINK_CHIP` records and `stickerChipRenderer.ts` applies to the same document.
      growTo(CHIP_FLOORS.link.minWidth, CHIP_FLOORS.link.paddingY * 2 + lineBox);
      content = pill(bg, pillRx, false) +
        /* LINK_CHIP: `Space.md` insets, the metadata glyph, and the words `LinkLayerContent` names -
         * `:22` writes a family and a size on a plain object and no letter spacing, so this row is
         * measured and drawn with none, as `CHIP_GEOMETRY.letterSpacing` does for the same document. */
        centeredRow('link', 16 * u, cta, fs, fg, 8 * u, 16 * u, lineBox * u, 0);
      break;
    }
    case 'location': {
      const place = chipText(p, 'placeName');
      const fs = 12 * u;
      const lineBox = 16;
      growTo(CHIP_FLOORS.location.minWidth, CHIP_FLOORS.location.paddingY * 2 + lineBox);
      content = pill(STICKER_SCRIM, pillRx, false) +
        /* LOCATION_CHIP: the published scrim, a pin, and the place named - `LocationLayerContent.tsx:24`
         * names a family and a size and no letter spacing, so the name is measured at zero tracking. */
        centeredRow('pin', 16 * u, place, fs, STICKER_SCRIM_TEXT, 8 * u, 12 * u, lineBox * u, 0);
      break;
    }
    case 'hashtag': {
      const tag = '#' + chipText(p, 'tag');
      const bg = svgSolidColor(p['backgroundColor'], STICKER_BRONZE);
      const fg = svgSolidColor(p['textColor'], defaultInkOn(bg, STICKER_TEXT));
      const fs = 12 * u;
      const lineBox = 16;
      growTo(CHIP_FLOORS.hashtag.minWidth, CHIP_FLOORS.hashtag.paddingY * 2 + lineBox);
      content = pill(bg, pillRx, false) +
        /* HASHTAG_CHIP is a tag and nothing else: no glyph, so the whole row is the tag - and the tag
         * is measured at no tracking, because `HashtagLayerContent.tsx:20` names a family and a size
         * on a plain object and nothing else. */
        centeredRow(null, 0, tag, fs, fg, 0, 12 * u, lineBox * u, 0);
      break;
    }
    case 'time': {
      const bg = p['backgroundColor'] !== undefined
        ? svgSolidColor(p['backgroundColor'], STICKER_SCRIM)
        : STICKER_SCRIM;
      const fg = svgSolidColor(p['textColor'], defaultInkOn(bg, STICKER_SCRIM_TEXT));
      const fs = 12 * u;
      // A stored `label` is the clock the author saw at placement - draw it
      // verbatim so this frame shows what the composer and the on-device
      // export show. Documents without one fall back to this frame's own
      // formatter, and an unparseable time draws no clock at all.
      const storedLabel = str(p['label'], '').trim();
      const timeStr = storedLabel !== ''
        ? storedLabel
        : formatTimeSticker(str(p['displayTime'], ''), str(p['format'], 'time'));
      const lineBox = 16;
      growTo(CHIP_FLOORS.time.minWidth, CHIP_FLOORS.time.paddingY * 2 + lineBox);
      content = pill(bg, pillRx, false) +
        /* TIME_CHIP: the `Space.smMd`/`Space.sm` insets the pill declares, the metadata glyph, and the
         * time as the sticker formats it. `TimeLayerContent.tsx:30` names a family and a size on a
         * plain object - no letter spacing, no `fontVariant` - so the row measures and draws at zero
         * tracking and adds no tabular figures the component did not ask for. */
        centeredRow('clock', 16 * u, timeStr, fs, fg, 8 * u, 12 * u, lineBox * u, 0);
      break;
    }
    case 'weather': {
      const bg = p['backgroundColor'] !== undefined
        ? svgSolidColor(p['backgroundColor'], STICKER_SCRIM)
        : STICKER_SCRIM;
      const fg = svgSolidColor(p['textColor'], defaultInkOn(bg, STICKER_SCRIM_TEXT));
      const emoji = str(p['emoji'], '☀️');
      const emojiSize = 20 * u;
      const mainSize = 12 * u;
      const subSize = 12 * u;
      const temp = num(p['temperature'], NaN);
      const condition = str(p['condition'], '');
      const mainLine = `${Number.isFinite(temp) ? `${Math.round(temp)}°` : ''} ${condition}`.trim();
      const locationName = str(p['locationName'], '');
      /* The card's own floors. The condition glyph, the two meta lines with the gap between them,
       * and the 120 `WeatherLayerContent.tsx:22` asks for are all declared in `WEATHER_CARD`
       * (paddingY 12, emojiSize 20, textGap 2, mainLineHeight/locationLineHeight 16, minWidth 120),
       * and `stickerCardRenderer.ts` builds exactly this pair from them. A card the person
       * shrank below its own content used to be published at that smaller box: the words ran past the
       * pill, and the composer and the exported file gave the same sticker the larger one. */
      const textBlockHeight = locationName ? 16 + 2 + 16 : 16;
      growTo(120, 12 * 2 + Math.max(20, textBlockHeight));
      // The card's own insets, not the other cards'. `WeatherLayerContent` pads its
      // row with `Space.md` - 16 - and the device export's table already carries that
      // (`WEATHER_CARD.paddingX`); this was the one renderer still insetting the card
      // by 12, so a published weather sticker sat tighter than the same sticker in the
      // composer and in the exported file.
      const pad = 16 * u;
      const parts: string[] = [pill(bg, pillRx, false)];
      const textX = pad + emojiSize + 8 * u;
      /* The room the card gives its words: from where the condition glyph ends to the
       * inset on the far edge. Both lines are 12pt - the sizes `WeatherLayerContent.tsx:25,29` names -
       * in the 16-unit line box the roles those sizes come from publish
       * (`WEATHER_CARD.mainLineHeight`, `WEATHER_CARD.locationLineHeight`), and with no letter spacing,
       * because the component's style objects name a family and a size and nothing else. So the region
       * they are typeset into is that line box and the room the row leaves them: `fitStickerText` cuts
       * a long line at a word with the ellipsis the component's `numberOfLines={1}` texts get, and
       * `stickerTextRaster.ts` sets the words that remain in the face the document carries. The
       * clip stays for the fallback, where the words go back into markup. */
      const textRoom = layerW - pad - textX;
      const lineBox = 16 * u;
      // The condition glyph is the same licensed artwork the composer paints and
      // the device composites, centred on the row the way both of them centre it.
      // The text form is only what a glyph outside the catalog falls back to.
      const conditionArtwork = stickerEmojiArtwork(emoji, pad, layerH / 2, emojiSize);
      parts.push(conditionArtwork ?? stickerText(pad, layerH / 2 + emojiSize * 0.35, emojiSize, fg, emoji));
      if (locationName) {
        /* Both lines are drawn in the 16-unit line box the roles their sizes come from publish - the
         * component names no `lineHeight`, so the published pair for a 12pt glyph is what both
         * renderers set them in - stacked with the 2-unit gap the card declares between them, and the
         * block is centred on the row exactly as `stickerCardRenderer.ts` centres it at
         * `contentHeight / 2`. The baselines come out of those boxes: the leading the document declares
         * is 18, while the markup arithmetic this case inherited put the baselines 14.6 apart, so the
         * two line boxes overlapped and the card was shorter than the text it was already drawing. */
        const textTop = layerH / 2 - (textBlockHeight * u) / 2;
        const lineBaseline = (lineTop: number, size: number): number => lineTop + lineBox / 2 + size * 0.35;
        parts.push(clipToRegion('weather-text', textX, textRoom, layerH,
          emitText(textX, lineBaseline(textTop, mainSize), mainSize, fg,
            fitLabel(mainLine, mainSize, textRoom, 0), { maxWidth: textRoom, lineBox }, { spacing: 0 })
          + emitText(textX, lineBaseline(textTop + (16 + 2) * u, subSize), subSize, fg,
            fitLabel(locationName, subSize, textRoom, 0),
            { maxWidth: textRoom, lineBox }, { opacity: 0.7, spacing: 0 })));
      } else {
        parts.push(clipToRegion('weather-text', textX, textRoom, layerH,
          emitText(textX, centerY(mainSize), mainSize, fg,
            fitLabel(mainLine, mainSize, textRoom, 0), { maxWidth: textRoom, lineBox }, { spacing: 0 })));
      }
      content = parts.join('');
      break;
    }
    case 'music': {
      // Track sticker: artwork tile (or the bronze note tile), track name,
      // artist, and the trailing play affordance (MusicLayerContent).
      const track = chipText(p, 'trackName');
      const artist = str(p['artistName'], '');
      /* The same rule as the weather card, from `MUSIC_CARD`: the artwork tile, the play control's
       * diameter, the two meta lines and the gap between them are the tallest thing this card draws,
       * and `stickerCardRenderer.ts:1123-1124` takes the card's height from the largest of them
       * inside `paddingY` (12), with the 160 `MusicLayerContent.tsx:25` names as its minimum. */
      growTo(160, 12 * 2 + Math.max(40, 22, artist ? 16 + 2 + 16 : 16));
      const pad = 12 * u;
      const tile = 40 * u;
      const nameSize = 12 * u;
      const artistSize = 12 * u;
      const parts: string[] = [pill(STICKER_SCRIM, 12 * u, false)];
      const tileY = layerH / 2 - tile / 2;
      parts.push(`<rect x="${pad.toFixed(2)}" y="${tileY.toFixed(2)}" width="${tile.toFixed(2)}" height="${tile.toFixed(2)}" rx="${(4 * u).toFixed(2)}" fill="rgba(201,164,106,0.2)"/>`);
      parts.push(stickerIcon('music-note', pad + tile / 2, layerH / 2, 16 * u, 'rgba(201,164,106,0.8)'));
      const textX = pad + tile + 12 * u;
      const playR = 11 * u;
      const playCx = layerW - pad - playR;
      // The affordance is the card's, so it is where the track's words stop. Its
      // own edge, not a spacing invented here - and the words stop *short* of it,
      // cut at a word boundary with the same ellipsis the canvas and the exported
      // file draw, then set in the face the document carries inside the 12pt-on-16 boxes the table
      // records (`MUSIC_CARD.titleLineHeight`, `MUSIC_CARD.artistLineHeight`). Neither line carries a
      // letter spacing: `MusicLayerContent.tsx:56,60` names a family and a size on a plain object.
      const textRoom = playCx - playR - textX;
      const lineBox = 16 * u;
      parts.push(clipToRegion('music-text', textX, textRoom, layerH,
        emitText(textX, layerH / 2 - (artist ? 2 * u - nameSize * 0.1 : -nameSize * 0.35), nameSize, STICKER_SCRIM_TEXT,
          fitLabel(track, nameSize, textRoom, 0), { maxWidth: textRoom, lineBox }, { spacing: 0 })
        + (artist ? emitText(textX, layerH / 2 + artistSize * 1.1, artistSize, STICKER_SCRIM_TEXT_SECONDARY,
          fitLabel(artist, artistSize, textRoom, 0), { maxWidth: textRoom, lineBox }, { spacing: 0 }) : '')));
      parts.push(`<circle cx="${playCx.toFixed(2)}" cy="${layerH / 2}" r="${playR.toFixed(2)}" fill="${STICKER_SCRIM_TEXT_TERTIARY}"/>`);
      parts.push(stickerIcon('play', playCx, layerH / 2, 12 * u, STICKER_SCRIM_TEXT));
      content = parts.join('');
      break;
    }
    case 'emojiSlider': {
      const question = str(p['question'], '');
      const emoji = str(p['emoji'], '😍');
      const endLabel = str(p['endLabel'], '');
      const sliderColor = svgSolidColor(p['sliderColor'], STICKER_BRONZE);
      /* The slider, taken from `EmojiSliderLayerContent.tsx:15-27` and the device export that already lays
       * it out from those lines (`stickerCardRenderer.ts:764-852`). The card has a 200 point floor (`:15`);
       * its heading is `overlayBodySemibold` — the body role at the semibold family, 14/20 with the role's
       * own -0.2 tracking (`:17`, `layerContentShared.ts:67-72`) — with no line limit, so a long question
       * wraps and the card gets taller. The row is a fixed emoji at the display role's size, a track that
       * takes whatever width the row has left, and a thumb that is a declared 14 point circle, not a radius
       * someone picked. `stickerCardRenderer.ts` measures all three: `getMaxWidth()` for what the end label
       * reserves before the track is sized (:785), `getHeight()` for the height the heading needed (:787).
       * This frame had none of it: `qH = qSize * 1.45` was an invented line box, `approxTextWidth` a guess,
       * the track was measured against a card that had no floor, the heading carried no tracking, and a
       * question longer than the box ran out of the card it was drawn in. */
      const pad = 8 * u;                                  // CARD.paddingX / paddingY, `overlayPill` at Space.sm
      const headingGap = 12 * u;                          // :16 marginBottom: Space.smMd
      const rowGap = 12 * u;                              // :18 gap: Space.smMd
      const emojiSize = 32 * u;                           // :19 -> TypographyV2.display.size
      const headingSize = 14 * u;                         // :17 -> body.size at FontFamily.semibold
      const headingLine = 20 * u;                         // body.lineHeight
      const headingTrack = STICKER_BODY_TEXT_TRACKING * u;   // the body role's own tracking, -0.2
      const headingFace: StickerTextFace = 'Inter_600SemiBold';
      const trackHeight = 6 * u;                          // `overlayTrack` (`layerContentShared.ts:145`)
      const trackRadius = 3 * u;                          // :146 Radius.full across a 6 point box
      const thumbBox = 14 * u;                            // `overlayThumb` 14 at Radius.full
      const thumbRing = 2 * u;                            // :22 border in `payload.sliderColor`
      const endSize = 12 * u;                             // :25 -> meta.size at the display family
      const endLine = 16 * u;                             // meta.lineHeight
      const endFace: StickerTextFace = 'Inter_700Bold';

      // The floor first: everything below is measured against the width the card ends up having.
      growTo(200, 0);                                     // :15 minWidth: 200
      const contentW = Math.max(1, layerW - pad * 2);
      const headingLines = blockLines(question, headingSize, contentW, headingTrack, headingFace);
      const headingHeight = headingLines.length * headingLine;
      /* The end label is measured before the track is given what is left, which is the order the component
       * runs in too: the label is a fixed child of a row whose track takes the remaining space. It carries
       * no tracking here because `:25` declares none — the size and the family are the only fields that
       * style asks for, and drawing it in the role's 0.15 would be a different string than the one the
       * preview paints. */
      const endLines = endLabel ? blockLines(endLabel, endSize, contentW, 0, endFace) : [];
      const endW = endLines.length === 0 ? 0
        : Math.max(...endLines.map((line) => roomFor(line, endSize, 0, endFace))) + rowGap;
      const rowH = Math.max(emojiSize, thumbBox);        // `alignItems: 'center'` makes the row its tallest child
      const contentH = headingLines.length === 0 ? rowH : headingHeight + headingGap + rowH;
      growTo(null, 8 * 2 + Math.round(contentH / u));
      const y = Math.max(0, (layerH - contentH) / 2);
      const rowTop = y + (headingLines.length === 0 ? 0 : headingHeight + headingGap);
      const rowCentre = rowTop + rowH / 2;
      const trackX = pad + emojiSize + rowGap;
      const trackW = Math.max(20 * u, layerW - pad - endW - trackX);
      const trackY = rowTop + (rowH - trackHeight) / 2;
      const thumbR = thumbBox / 2;
      const thumbCx = trackX + trackW * 0.5;              // the rest position the preview holds at 50%

      const parts: string[] = [pill(STICKER_SURFACE)];
      const headingX = pad + contentW / 2;
      headingLines.forEach((line, index) => {
        parts.push(emitText(headingX, y + index * headingLine + headingLine / 2 + headingSize * 0.35,
          headingSize, STICKER_TEXT, line, { maxWidth: contentW, lineBox: headingLine },
          { anchor: 'middle', weight: 600, spacing: headingTrack }));
      });
      const artwork = stickerEmojiArtwork(emoji, pad, rowCentre, emojiSize);
      parts.push(artwork ?? stickerText(pad, rowCentre + emojiSize * 0.35, emojiSize, STICKER_TEXT, emoji));
      parts.push(`<rect x="${trackX.toFixed(2)}" y="${trackY.toFixed(2)}" width="${trackW.toFixed(2)}" height="${trackHeight.toFixed(2)}" rx="${trackRadius.toFixed(2)}" fill="${STICKER_SURFACE_ALT}"/>`);
      /* The published frame records the card as it was composed, so the fill and the thumb sit at the rest
       * position the component authors them at (`:21 width: '50%'`, `:22`), not at an answer. */
      parts.push(`<rect x="${trackX.toFixed(2)}" y="${trackY.toFixed(2)}" width="${(trackW * 0.5).toFixed(2)}" height="${trackHeight.toFixed(2)}" rx="${trackRadius.toFixed(2)}" fill="${sliderColor}"/>`);
      parts.push(`<circle cx="${thumbCx.toFixed(2)}" cy="${rowCentre.toFixed(2)}" r="${thumbR.toFixed(2)}" fill="${STICKER_TEXT}" stroke="${sliderColor}" stroke-width="${thumbRing.toFixed(2)}"/>`);
      endLines.forEach((line, index) => {
        const labelX = trackX + trackW + rowGap;
        const labelTop = rowCentre - (endLines.length * endLine) / 2;
        parts.push(emitText(labelX, labelTop + index * endLine + endLine / 2 + endSize * 0.35, endSize,
          STICKER_TEXT_SECONDARY, line,
          { maxWidth: Math.max(1, layerW - pad - labelX), lineBox: endLine }, { weight: 700, spacing: 0 }));
      });
      content = parts.join('');
      break;
    }
    case 'decorative': {
      const shape = str(p['shape'], 'circle');
      // Fill grammar mirrored from the device export (`p.fillColor ?? color`)
      // with the canvas's brand-colour default when neither is authored —
      // previously this fell back to a transparent fill.
      const fill = svgSolidColor(p['fillColor'] ?? p['color'], STICKER_BRAND);
      const icon = str(p['icon'], '');

      // Icon stickers persist their picked glyph — render it directly so
      // an "arrow-down" sticker draws a down arrow (DecorativeLayerContent).
      if (icon) {
        const iconSize = Math.min(layerW, layerH);
        const glyph = decorativeIconSvg(icon, layerW / 2, layerH / 2, iconSize, fill)
          ?? (ARROW_ICON_ROTATION[icon] !== undefined ? strokeArrowSvg(layerW / 2, layerH / 2, iconSize, fill, ARROW_ICON_ROTATION[icon]) : null);
        // Unmapped glyph names fall through to the primitive shape below —
        // better a real shape than a missing sticker.
        if (glyph) {
          content = glyph;
          break;
        }
      }

      switch (shape) {
        case 'circle':
          // borderRadius w/2 on a 100% box — an ellipse when the box isn't square.
          content = `<ellipse cx="${layerW / 2}" cy="${layerH / 2}" rx="${layerW / 2}" ry="${layerH / 2}" fill="${fill}"/>`;
          break;
        case 'square':
          content = `<rect width="${layerW}" height="${layerH}" rx="${pillRx.toFixed(2)}" fill="${fill}"/>`;
          break;
        case 'line': {
          // The canvas draws a fixed 4pt bar centred vertically.
          const barH = 4 * u;
          content = `<rect x="0" y="${(layerH / 2 - barH / 2).toFixed(2)}" width="${layerW}" height="${barH.toFixed(2)}" rx="${(barH / 2).toFixed(2)}" fill="${fill}"/>`;
          break;
        }
        case 'arrow':
          content = strokeArrowSvg(layerW / 2, layerH / 2, Math.min(layerW, layerH), fill);
          break;
        case 'star':
          content = `<path d="${starPathD(layerW / 2, layerH / 2, Math.min(layerW, layerH) / 2 * 0.95, Math.min(layerW, layerH) / 2 * 0.38)}" fill="${fill}"/>`;
          break;
        case 'heart':
          content = `<path d="${heartPathD(0, 0, layerW, layerH)}" fill="${fill}"/>`;
          break;
        case 'triangle':
          content = `<path d="${trianglePathD(0, 0, layerW, layerH)}" fill="${fill}"/>`;
          break;
        case 'hexagon':
          content = `<path d="${hexagonPathD(layerW / 2, layerH / 2, layerW / 2, layerH / 2)}" fill="${fill}"/>`;
          break;
        default:
          // Unknown/forward-compatible shapes paint nothing, matching the
          // canvas's `default: return null`.
          content = '';
          break;
      }
      break;
    }
    case 'product': {
      const title = chipText(p, 'snapshotTitle');
      const hotspot = str(p['hotspotLabel'], '');
      const availability = str(p['availability'], 'active');
      const isSold = availability === 'sold';
      const isDeleted = availability === 'deleted';
      const labelSize = 12 * u;                     // `overlayLabel` is meta 12 (:56)
      const labelLine = 16 * u;                     // meta leading 16 (typography.v2.ts:187,190)
      const priceSize = 15 * u;                     // `overlayPrice` is the *body* size at the meta weight (layerContentShared.ts:83-88)
      const priceLine = 20 * u;                     // body leading 20 (typography.v2.ts:161,164)
      const priceText = p['snapshotPriceGbp'] !== undefined
        ? (isSold ? 'SOLD' : isDeleted ? 'UNAVAILABLE' : stickerListingPriceText(p['snapshotPriceGbp']))
        : '';
      /* Whether this sticker is drawing money. It decides one thing: a number is set in tabular
       * figures - the setting the document's money role carries (`layerContentShared.ts:87`) - and the
       * word that stands in for a number when a listing is sold or taken is not, any more than the
       * SOLD badge beside it is. */
      const isAmount = priceText !== '' && !isSold && !isDeleted;
      /* The three inks the component pairs with the three availability states
       * (`ProductLayerContent.tsx:43,70,90`): brand while active, `dangerText`
       * once sold, muted ink once deleted. Sold and deleted are both drawn, so
       * all three are needed here. */
      const priceInk = isSold ? STICKER_DANGER_TEXT : isDeleted ? STICKER_TEXT_MUTED : STICKER_BRAND;
      const baseline = (lineTop: number, lineBox: number, size: number): number =>
        lineTop + lineBox / 2 + size * 0.35;

      if (listingPhoto && listingPhoto.length > 0) {
        /* A listing that carries its own photo *is* that photo: `:99-109` gives
         * it the whole authored box at Radius.md with `overflow: hidden`, and
         * everything drawn over it is clipped by those same rounded corners -
         * so there is no surface and no edge to paint behind it, which is what
         * distinguishes this shape from the other two. `preserveAspectRatio=
         * "… slice"` is `contentFit="cover"` applied to the same bytes.
         *
         * The strip is the block `:110-119` anchors to the bottom edge: 4 units
         * of padding on both axes, the title, 2 units, and the price or the word
         * that replaces it - the title in the label's own 12/16, the price at
         * the same size because `ProductLayerContent.tsx:58` overrides `overlayPrice`'s 15 back to
         * meta's 12. Both lines are cut short the way `numberOfLines: 1` cuts them:
         * whole words inside the width the strip leaves, one ellipsis where a line ends
         * early - the same cut the canvas and the exported file make, now measured
         * against the font the document is authored in instead of guessed.
         *
         * The words are also *set* in that face here: each line is handed to
         * `stickerTextRaster.ts` as a run and composited onto this chrome, because a `<text>`
         * element in an SVG reaches only the fonts the deployment has installed - a bundled
         * `@font-face` and a family that resolves to nothing rasterise identically. What stays
         * vector is the chrome: the photo, the strip, the badge. */
        const coverClip = `<clipPath id="photo"><rect width="${layerW}" height="${layerH}"` +
          ` rx="${pillRx.toFixed(2)}"/></clipPath>`;
        const image = `<image x="0" y="0" width="${layerW}" height="${layerH}"` +
          ` preserveAspectRatio="xMidYMid slice" xlink:href="${imageDataUri(listingPhoto)}"/>`;
        const pad = 4 * u;
        const lineGap = 2 * u;
        const innerW = layerW - pad * 2;
        const stripH = pad * 2 + labelLine * (priceText ? 2 : 1) + (priceText ? lineGap : 0);
        const stripY = layerH - stripH;
        const strip = `<rect x="0" y="${stripY.toFixed(2)}" width="${layerW}" height="${stripH.toFixed(2)}"` +
          ` fill="rgba(0,0,0,0.55)"/>`;
        const lines = emitText(pad, baseline(stripY + pad, labelLine, labelSize), labelSize, STICKER_SCRIM_TEXT,
          fitLabel(title, labelSize, innerW), { maxWidth: innerW, lineBox: labelLine })
          + (priceText
            /* The amount is measured and drawn in tabular figures, the setting the document's money role
             * carries (`ProductLayerContent.tsx:58` -> `layerContentShared.ts:83-88`) and the one
             * `PRODUCT_CARD.priceTabular` gives the exported file. A price read with proportional digits
             * measures `£1,234.75` narrower than the same string drawn with `tnum`, so the strip the card
             * reserves and the line that lands in it are computed against different advances. */
            ? emitText(pad, baseline(stripY + pad + labelLine + lineGap, labelLine, labelSize), labelSize, isDeleted ? STICKER_SCRIM_TEXT_TERTIARY : priceInk,
              fitLabel(priceText, labelSize, innerW, STICKER_META_TEXT_TRACKING * u, STICKER_TEXT_FACE, isAmount),
              { maxWidth: innerW, lineBox: labelLine }, { tabular: isAmount })
            : '');
        const badge = isSold
          ? (() => {
            const inset = 8 * u;                 // `soldBadge` top/right Space.sm (:122-123)
            const padX = 8 * u;                  // paddingX Space.sm (:125)
            const padY = 2 * u;                  // paddingY Space.xxs (:126)
            /* The badge is a box drawn around a word, so the word's own advance is
             * what its width comes from: at the constant the box came out a tenth
             * wider than the word it carries. */
            const w = stickerTextWidthOr('SOLD', labelSize) + padX * 2;
            const h = labelLine + padY * 2;
            const bx = layerW - inset - w;
            const by = inset;
            return `<rect x="${bx.toFixed(2)}" y="${by.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}"` +
              ` rx="${(4 * u).toFixed(2)}" fill="${STICKER_DANGER}"/>` +
              emitText(bx + padX, baseline(by + padY, labelLine, labelSize), labelSize, STICKER_SCRIM_TEXT, 'SOLD',
                { maxWidth: w - padX * 2, lineBox: labelLine }, { weight: 500 });
          })()
          : '';
        content = `${coverClip}<g clip-path="url(#photo)">${image}${strip}${lines}${badge}</g>`;
      } else if (hotspot) {
        // Hotspot capsule: dot + label + price (ProductLayerContent).
        const dotR = 3.5 * u;
        const dotD = dotR * 2;
        const gap = 8 * u;
        /* The capsule's own floor: `PRODUCT_CARD` declares `hotspotPaddingY: 8`, `dotDiameter: 7` and
         * a 16 line box for both the label and the price (`:70` sets the price in the same meta line
         * the label uses), which is the height `stickerCardRenderer.ts:1490-1492` insists on before it
         * accepts the authored box. */
        growTo(null, 8 * 2 + Math.max(7, 16));
        /* The capsule is laid out around its words, so its words have to be measured in the face
         * they are set in: at the constant the dot and the price sat a little off the line the
         * author sees. */
        const labelW = roomFor(hotspot, labelSize);
        /* A sold hotspot shows nothing where the photo and the pill show SOLD:
         * `:69` gates this shape's price on `!isSold`, unlike the strip at
         * `:43` and the block at `:89`, which both replace the amount. */
        const showPrice = Boolean(priceText) && !isSold;
        /* Tabular for the same reason the strip and the pill have it: this row is built around the
         * width its words take, so the price is measured with the digit column the money role sets. */
        const priceRoom = showPrice ? roomFor(priceText, labelSize, STICKER_META_TEXT_TRACKING * u, STICKER_TEXT_FACE, isAmount) : 0;
        const priceW = priceRoom > 0 ? priceRoom + gap : 0;
        const groupW = dotD + gap + labelW + priceW;
        const gx = layerW / 2 - groupW / 2;
        content = pill(STICKER_SURFACE, layerH / 2) +
          `<circle cx="${(gx + dotR).toFixed(2)}" cy="${layerH / 2}" r="${dotR.toFixed(2)}" fill="${STICKER_TEXT}" stroke="${STICKER_BRAND}" stroke-width="${strokeW.toFixed(2)}"/>` +
          emitText(gx + dotD + gap, baseline(layerH / 2 - labelLine / 2, labelLine, labelSize), labelSize, STICKER_TEXT, hotspot,
            { maxWidth: labelW, lineBox: labelLine }, { weight: 500 }) +
          (showPrice ? emitText(gx + dotD + gap + labelW + gap, baseline(layerH / 2 - labelLine / 2, labelLine, labelSize), labelSize, priceInk, priceText,
            { maxWidth: priceRoom, lineBox: labelLine }, { tabular: isAmount }) : '');
      } else {
        /* The pill is two blocks, not one row: `:85-93` puts the bag glyph and
         * the title in an `overlayRow` - centred items, 4 units apart - and the
         * price *under* that row at `overlayPrice`'s own 15/20, each block
         * centred on the pill because `overlayPill` centres its children
         * (`layerContentShared.ts:45-46`). A single row carrying all three put
         * the price beside a title the author sees below it, and priced it in
         * the label's 12 rather than the accent's 15.
         * The title is the regular face - `:87` overrides the label style's
         * family with body's while keeping the label's 12. */
        const iconSize = 12 * u;                   // IconGrammar.badge (iconTokens.ts:51)
        const rowGap = 4 * u;                      // `overlayRow` gap = Space.xs (layerContentShared.ts:51)
        /* The pill stacks two blocks, so its floor is the taller block plus the price under it,
         * inside `pillPaddingY` (8): `stickerCardRenderer.ts:1541-1542` computes the same sum from
         * `glyphSize`, `titleLineHeight` and `priceLineHeight` and only then takes the authored box.
         * The photo shape does not grow at all - a listing's own photo *is* its box - and neither
         * does this renderer. */
        growTo(null, 8 * 2 + Math.max(12, 16) + (priceText ? 20 : 0));
        const titleRoom = roomFor(title, labelSize);
        const rowW = iconSize + rowGap + titleRoom;
        /* The price block is centred on the pill, and the pill is as wide as the wider of its two
         * blocks - so the room this amount needs is what decides the card's width. It is measured in
         * the tabular column the money role asks for, the same setting `PRODUCT_CARD.priceTabular`
         * hands to the paragraph in the exported file. */
        const priceRoom = priceText ? roomFor(priceText, priceSize, STICKER_META_TEXT_TRACKING * u, STICKER_TEXT_FACE, isAmount) : 0;
        const priceW = priceRoom;
        const columnH = labelLine + (priceText ? priceLine : 0);
        const columnTop = (layerH - columnH) / 2;
        const rowX = (layerW - rowW) / 2;
        content = pill(STICKER_SURFACE) +
          stickerIcon('bag', rowX + iconSize / 2, columnTop + labelLine / 2, iconSize, STICKER_TEXT) +
          emitText(rowX + iconSize + rowGap, baseline(columnTop, labelLine, labelSize), labelSize, STICKER_TEXT, title,
            { maxWidth: titleRoom, lineBox: labelLine }) +
          (priceText ? emitText((layerW - priceW) / 2, baseline(columnTop + labelLine, priceLine, priceSize), priceSize, priceInk, priceText,
            { maxWidth: priceRoom, lineBox: priceLine }, { tabular: isAmount }) : '');
      }
      break;
    }
    case 'look': {
      /* A look is a pill with a caption, not a photograph: the component draws the pill, the
       * export draws the pill (`LOOK_CARD` documents why), and the frame draws the pill. What none
       * of them shared until now is a bound. `snapshotCaption` is whatever the author typed, and
       * the row was centred on an *estimated* width, so a long caption ran out past the pill at
       * both edges while the composer and the exported file cut it. The insets and the glyph are
       * the table the export already uses; the caption is cut to the room the glyph leaves it, and
       * the row is centred on the width the words actually have. */
      const caption = str(p['snapshotCaption'], '').trim() || 'View look'; // lookCardTexts: empty is drawn as the phrase
      const fs = 12 * u;          // LOOK_CARD.textSize -> TypographyV2.meta
      const padX = 8 * u;         // LOOK_CARD.paddingX -> Space.sm
      const glyphBox = 12 * u;    // LOOK_CARD.glyphSize -> IconSize.micro
      const gap = 4 * u;          // LOOK_CARD.gap -> Space.xs
      const lineBox = 16 * u;     // LOOK_CARD.textLineHeight -> meta.lineHeight
      /* `LOOK_CARD` declares no width floor - the pill is as wide as the row it carries - but it does
       * declare the insets around the caption's line box, and `stickerCardRenderer.ts:1261` takes the
       * card's height from `textLineHeight + paddingY * 2` before it accepts the authored box. */
      growTo(null, 8 * 2 + 16);
      const room = Math.max(0, layerW - 2 * padX - glyphBox - gap);
      const captionText = fitLabel(caption, fs, room);
      const captionW = room > 0 ? Math.min(room, Math.max(roomFor(captionText, fs), 1)) : 0;
      const startX = (layerW - (glyphBox + gap + captionW)) / 2;
      const captionX = startX + glyphBox + gap;
      const parts: string[] = [pill(STICKER_SURFACE)];
      parts.push(stickerIcon('shirt', startX + glyphBox / 2, layerH / 2, glyphBox, STICKER_TEXT));
      /* The region a caption is given runs from where the row places it to the card's own inset on
       * the far side: the layout reserves `room` for the whole row, and the region ends at the edge
       * the words may not cross. */
      if (room > 0 && captionText) {
        parts.push(emitText(captionX, centerY(fs), fs, STICKER_TEXT, captionText,
          { maxWidth: layerW - padX - captionX, lineBox }));
      }
      content = parts.join('');
      break;
    }
    default:
      return null;
  }

  /* The listing photo's data URI is an SVG2/XML question: `xlink:href` is what
   * the rasteriser here is known to read (`applyPixelEffects`), and the
   * namespace is declared only for the frames that use it. */
  const xlink = listingPhoto && listingPhoto.length > 0
    ? ' xmlns:xlink="http://www.w3.org/1999/xlink"'
    : '';
  const svg = `<svg width="${layerW}" height="${layerH}" xmlns="http://www.w3.org/2000/svg"${xlink} opacity="${opacity}">` +
    `<clipPath id="box"><rect width="${layerW}" height="${layerH}"/></clipPath>` +
    `<g clip-path="url(#box)">${content}</g></svg>`;
  return Buffer.from(svg);
}

/**
 * The bytes of a product sticker's own listing photo, or null when the layer is
 * not a product sticker or carries no photo.
 *
 * It is fetched here, and only through a receipt: `fetchSourceBuffer` refuses
 * any URL the document cannot name a media receipt for, and a sticker whose
 * payload promises a photograph that cannot be read is the same kind of failure
 * as a media layer whose source is gone. Both fail the render rather than
 * publishing a frame showing something other than what the author placed -
 * which is also what the device export does with the same payload
 * (`imageResources.ts` collects the snapshot as a `media` resource and a photo
 * that will not decode stops the save with the sentence a missing photo gets).
 */
async function fetchListingPhoto(
  layer: CompositionLayer,
  sourceUrls: ReadonlySet<string> | undefined,
): Promise<Buffer | null> {
  if (layer.type !== 'product') return null;
  const url = str(layer.payload['snapshotImageUrl'], '');
  if (!url) return null;
  // An absent set is not a licence to fetch anything: it is the absence of a
  // receipt, and it refuses.
  return fetchSourceBuffer(url, sourceUrls ?? new Set<string>());
}

async function renderOverlayPng(
  layer: CompositionLayer,
  width: number,
  height: number,
  sourceUrls?: ReadonlySet<string>,
): Promise<Buffer | null> {
  if (layer.type === 'draw') return renderDrawingLayer(layer, width, height);
  if (layer.type === 'text') {
    // One renderer for all text: the published text system in
    // `creatorTextRenderer.ts`. The legacy SVG dialect (a generic font
    // family, a height-derived font size, 1.2 leading) and the FFmpeg
    // drawtext dialect (a host font file, a height-derived font size, one
    // line per filter) both painted text the editor itself never showed, so
    // they are removed rather than reconciled.
    if (!str(layer.payload['text'], '')) return null;
    return renderAuthoredText(layer, width, height);
  }
  const photo = await fetchListingPhoto(layer, sourceUrls);
  /* The chrome stays vector, and every line the card laid out is handed to `stickerTextRaster.ts`:
   * typeset with the bundled face against the width the card reserved, and composited onto it. A
   * face that cannot be read falls back to the markup path rather than publishing a sticker with
   * its words missing. */
  if (TYPESET_STICKER_TEXT_TYPES.has(layer.type)) {
    const runs: StickerTextRun[] = [];
    const chrome = buildStickerLayerSvg(layer, width, height, photo, runs);
    if (chrome) {
      try {
        return await compositeStickerText(chrome, runs);
      } catch (error) {
        logger.warn({ error: String(error), layerId: layer.id, layerType: layer.type },
          '[compositionRenderer] sticker text could not be typeset — drawing it as markup');
      }
    }
  }
  const svg = buildStickerLayerSvg(layer, width, height, photo);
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
  /* The box a layer occupies is the box it was drawn at. A chip or a card is never drawn smaller than
   * its own insets and line box demand - `buildStickerLayerSvg` grows the authored box to those
   * floors - so the bounds come from the raster the render produced, not from the box the document
   * names. That is the reading the rotation case has always used, and what keeps a grown sticker on
   * the point the author placed it at instead of shifting it by half the difference. */
  const drawn = await sharp(input).metadata();
  let boundsW = drawn.width ?? layer.width * canvasWidth * layer.scale;
  let boundsH = drawn.height ?? layer.height * canvasHeight * layer.scale;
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
    // The floor here is the contract's curve-point floor, not the scalar speed
    // floor. This route validates `speed: min(0.01).max(4)` for curve points
    // (`routes/creatorDocuments.ts`), both native export paths validate
    // 0.01–4.0 (`VideoExportRequestAnalysis.swift` / `.kt`), and
    // `buildAtempoChain` decomposes any speed below 0.5 into chained 0.5 factors
    // plus a residual, so a 0.01 point is expressible in the FFmpeg graph.
    // Clamping it up to 0.25 here was the one place that quietly reinterpreted
    // an accepted value: the preview held the span near-still, the export played
    // it at 0.25×, and the segment boundaries below were computed from the
    // reinterpreted numbers.
    points.push({ position: clamp(position, 0, 1), speed: clamp(speed, FREEZE_SPEED, SPEED_MAX) });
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

/** Match evaluateScene's [startMs, endMs) visibility. FFmpeg between()
 * includes its upper bound and can leak one frame at the authored end. */
function overlayTimeEnable(range?: { startMs: number; endMs: number } | null): string {
  if (!range) return '';
  if (range.endMs <= range.startMs) return ":enable='0'";
  return `:enable='gte(t,${msToSec(range.startMs)})*lt(t,${msToSec(range.endMs)})'`;
}

/**
 * Rasterise every static overlay layer of one authored time window into a
 * single transparent PNG the size of the video frame, positioned at each
 * layer's authored location. Text goes through {@link renderAuthoredText}
 * and sticker shapes through {@link buildStickerLayerSvg} (reused from the
 * image path); both are composited onto the same transparent canvas.
 * Required layers must all rasterise; a partial overlay cannot represent the
 * authored composition. Returns `null` for no layers.
 */
async function buildStaticOverlayPng(
  layers: CompositionLayer[],
  videoWidth: number,
  videoHeight: number,
  sourceUrls?: ReadonlySet<string>,
): Promise<Buffer | null> {
  if (layers.length === 0 || videoWidth <= 0 || videoHeight <= 0) return null;

  const composites: Array<{ input: Buffer; left: number; top: number }> = [];
  for (const layer of layers) {
    try {
      let png = await renderOverlayPng(layer, videoWidth, videoHeight, sourceUrls);
      if (!png) throw new Error(`Required ${layer.type} overlay could not be rendered`);
      // The bounds are the raster's own, for the same reason `compositeEntryForLayer` reads them
      // there: a sticker drawn at the floors its card declares is larger than the box the document
      // names, and the overlay must stay centred on the point that box was placed at.
      const drawn = await sharp(png).metadata();
      let boundsW = drawn.width ?? layer.width * videoWidth * layer.scale;
      let boundsH = drawn.height ?? layer.height * videoHeight * layer.scale;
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
        '[compositionRenderer] required overlay render failed',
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
  /** Per-frame normalized Y-centre expression, or null when neither a
   *  keyframe track nor a motion effect drives it. */
  positionYExpr: string | null;
}

/**
 * Whether a media layer carries an authored motion effect
 * (`payload.motionEffect`) — the animated transform overlay sampled into
 * the same staircase expressions as keyframes.
 */
function layerHasMotionEffect(layer: CompositionLayer): boolean {
  return layer.type === 'media'
    && normalizeMotionEffect(layer.payload['motionEffect']) !== undefined;
}

/**
 * Whether a media layer carries an authored grid collage
 * (`payload.gridLayout`) — the N×N layout tiled through
 * split→scale→xstack in the video filter graph.
 */
function layerHasGridLayout(layer: CompositionLayer): boolean {
  return layer.type === 'media'
    && normalizeGridLayout(layer.payload['gridLayout']) !== undefined;
}

/**
 * Per-frame motion-effect samples for a media layer, or null when the
 * layer carries none. Evaluated through the vendored `evaluateMotionEffect`
 * at the output frame rate — identical maths to the preview's per-frame
 * transform overlay, so the staircase is frame-exact with it.
 */
function sampleMotionTrack(
  layer: CompositionLayer,
  fps: number,
  outputDurationMs: number,
): Array<{ dx: number; dy: number; scale: number; rotationDeg: number }> | null {
  const effect = layer.type === 'media'
    ? normalizeMotionEffect(layer.payload['motionEffect'])
    : undefined;
  if (!effect || fps <= 0 || outputDurationMs <= 0) return null;
  const frames = Math.max(1, Math.ceil((outputDurationMs / 1000) * fps));
  const samples = new Array<{ dx: number; dy: number; scale: number; rotationDeg: number }>(frames);
  for (let n = 0; n < frames; n++) {
    samples[n] = evaluateMotionEffect(effect, (n * 1000) / fps, outputDurationMs, layer.id);
  }
  return samples;
}

function planAnimatedOverlay(
  layer: CompositionLayer,
  fps: number,
  outputDurationMs: number,
): AnimatedOverlayPlan {
  const kfs = layer.keyframes;
  const track = (prop: ParsedKeyframe['property']) =>
    kfs ? samplePropertyTrack(kfs, prop, fps, outputDurationMs) : null;
  const legacyPos = track('position');
  const posX = track('positionX');
  const posY = track('positionY');
  const scale = track('scale');
  const rot = track('rotation');
  const opa = track('opacity');
  // Motion effect — the animated transform overlay (payload.motionEffect)
  // folds INTO the same per-frame tracks: position adds the wobble offset,
  // scale multiplies, rotation adds. Authored transform (static layer.*
  // fields) is folded in as each track's baseline so the overlay moves
  // around the authored pose, exactly as the preview composes it.
  const motion = sampleMotionTrack(layer, fps, outputDurationMs);
  const frames = motion?.length ?? 0;
  const posSamples = posX ?? legacyPos ?? (motion ? new Array<number>(frames).fill(layer.x) : null);
  const posYSamples = posY ?? (motion ? new Array<number>(frames).fill(layer.y) : null);
  const scaleSamples = scale ?? (motion ? new Array<number>(frames).fill(layer.scale) : null);
  const rotSamples = rot ?? (motion ? new Array<number>(frames).fill(layer.rotation) : null);
  if (motion) {
    for (let n = 0; n < frames; n++) {
      const m = motion[n]!;
      if (posSamples) posSamples[n] = (posSamples[n] ?? 0) + m.dx;
      if (posYSamples) posYSamples[n] = (posYSamples[n] ?? 0) + m.dy;
      if (scaleSamples) scaleSamples[n] = (scaleSamples[n] ?? 1) * m.scale;
      if (rotSamples) rotSamples[n] = (rotSamples[n] ?? 0) + m.rotationDeg;
    }
  }
  return {
    positionExpr: posSamples
      ? samplesToStaircaseExpr(posSamples.map((v) => clamp(v, -1, 2)), fps)
      : null,
    positionYExpr: posYSamples
      ? samplesToStaircaseExpr(posYSamples.map((v) => clamp(v, -1, 2)), fps)
      : null,
    scaleExpr: scaleSamples
      ? samplesToStaircaseExpr(scaleSamples.map((v) => clamp(v, 0, 8)), fps)
      : null,
    rotationExpr: rotSamples ? samplesToStaircaseExpr(rotSamples, fps) : null,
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
  const yCenter = plan.positionYExpr ? `(${plan.positionYExpr})` : layer.y.toFixed(4);
  return {
    x: `(${xCenter})*main_w-overlay_w/2`,
    y: `(${yCenter})*main_h-overlay_h/2`,
  };
}

/**
 * Burn authored trim and speed edits from a video media layer into a single
 * MP4 using FFmpeg. Downloads the source to a temp file, applies input-seek
 * trim (`-ss`/`-t`) and a `setpts`/`atempo` speed filter chain, then encodes
 * to H.264 + AAC for standard web playback.
 *
 * Every authored overlay — text or sticker — is rasterised to a PNG by the
 * production renderer and burned in with the `overlay` filter: static layers
 * as one full-frame PNG per authored time window, keyframed layers as a
 * per-layer input transformed frame by frame. The `setpts` speed filter
 * always leads the video filter chain, and the canvas-wrap and `overlay`
 * stages follow it. Because `overlay` needs a second input, any composition
 * that carries an authored overlay is expressed with `-filter_complex`;
 * only an overlay-free video keeps the simple `-vf` chain.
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
  sourceUrl: string,
  onProgress?: (fraction: number) => void,
  canvasBackgroundColor = '#1a1a1a',
  streamOutput?: RenderCompositionOptions['streamOutput'],
  allowedUrls: ReadonlySet<string> = new Set([sourceUrl]),
  signal?: AbortSignal,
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
        signal,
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
    // Advanced graphs and authored overlays both require -filter_complex;
    // a video with only speed edits keeps the cheaper -vf/-af path.
    // Computed before the overlay build because keyframe sampling needs
    // outputDurationMs.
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

    // Build overlay burn-in: every authored overlay is rasterised by the
    // production renderer and burned in with the `overlay` filter. Text is
    // not a separate dialect — the published text system is a raster concern
    // (a licensed face, Pango wrapping, per-style leading and tracking), and
    // FFmpeg `drawtext` can name a font file and a point size but cannot
    // resolve that table, so a burned-in text layer is a PNG like any other
    // overlay. A text layer with no text renders nothing, as before.
    //
    // Static overlays are grouped by their authored timeRange so each PNG
    // input can be gated independently via a half-open enable expression —
    // a single composite PNG could not express per-layer timing. Keyframed
    // overlays split off into per-layer animated inputs where position,
    // scale, rotation and opacity are all realizable per frame.
    const authoredOverlays = overlayLayers.filter(
      (l) => l.type !== 'text' || str(l.payload['text'], '') !== '',
    );
    const animatedOverlayLayers = authoredOverlays.filter((l) => layerHasKeyframes(l.keyframes));
    const staticOverlayLayers = authoredOverlays.filter((l) => !layerHasKeyframes(l.keyframes));

    if (overlayLayers.length > 0 && (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)) {
      throw new Error('Video dimensions are required to render authored overlays');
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
          // payload.opacity stays in the raster: it is static, not
          // per-frame-varying, and the sticker/text renderers fold it into
          // `layer.opacity * payload.opacity` — the geq chain then applies
          // keyframe × layer.opacity on top for the full product.
        };
        const png = await renderOverlayPng(rasterLayer, width, height, allowedUrls);
        if (!png) throw new Error(`Required ${al.type} overlay could not be rendered`);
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

    // Group static overlay layers by identical timeRange (empty key = always
    // on). One PNG per window, one `overlay` filter per PNG.
    const overlayGroups: Array<{ pngPath: string; timeRange: { startMs: number; endMs: number } | null }> = [];
    if (staticOverlayLayers.length > 0 && width > 0 && height > 0) {
      const buckets = new Map<string, { layers: CompositionLayer[]; timeRange: { startMs: number; endMs: number } | null }>();
      for (const sl of staticOverlayLayers) {
        const tr = sl.timeRange ?? null;
        const key = tr ? `${tr.startMs}:${tr.endMs}` : '';
        const bucket = buckets.get(key) ?? { layers: [], timeRange: tr };
        bucket.layers.push(sl);
        buckets.set(key, bucket);
      }
      for (const bucket of buckets.values()) {
        try {
          const png = await buildStaticOverlayPng(bucket.layers, width, height, allowedUrls);
          if (!png) throw new Error('Required overlay group could not be rendered');
          const pngPath = path.join(tmpdir(), `comp-overlay-${randomUUID()}.png`);
          await writeFile(pngPath, png);
          overlayPngPaths.push(pngPath);
          overlayGroups.push({ pngPath, timeRange: bucket.timeRange });
        } catch (error) {
          logger.warn(
            { error: String(error) },
            '[compositionRenderer] required overlay group failed',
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

    // Green-screen (chroma key) recipe — the authored backdrop becomes an
    // extra FFmpeg input composited UNDER the keyed media. Fetch is
    // receipt-pinned like every other document URL; a missing backdrop
    // fails the render rather than keying onto nothing.
    const greenScreen = parseGreenScreen(layer.payload);
    let gsBgPath: string | null = null;
    if (greenScreen) {
      const gsBuffer = await fetchSourceBuffer(greenScreen.backgroundUri, allowedUrls);
      const gsPng = await sharp(gsBuffer, { failOn: 'none' }).png().toBuffer();
      gsBgPath = path.join(tmpdir(), `comp-gsbg-${randomUUID()}.png`);
      await writeFile(gsBgPath, gsPng);
      overlayPngPaths.push(gsBgPath);
    }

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

      const activeOverlayGroups = overlayGroups;
      const activeAnimated = animatedOverlays;
      // Static overlay PNGs are inputs 1..K (one per timeRange group); each
      // animated layer follows as a `-loop 1` input at the output frame
      // rate so its `t` tracks output time for the sampled expressions.
      for (const g of activeOverlayGroups) a.push('-i', g.pngPath);
      const animBase = 1 + activeOverlayGroups.length;
      for (const ap of activeAnimated) {
        a.push('-loop', '1', '-framerate', String(probeFrameRate), '-i', ap.pngPath);
      }
      // Green-screen backdrop input — looped like the overlay rasters so
      // its `t` tracks output time under the keyed media.
      const gsInputIdx = greenScreen && gsBgPath ? animBase + activeAnimated.length : -1;
      if (gsInputIdx >= 0) {
        a.push('-loop', '1', '-framerate', String(probeFrameRate), '-i', gsBgPath!);
      }

      // The media stream needs the canvas-wrap path whenever it carries
      // authored transforms — keyframed animation OR static transforms
      // (rotation, scale, off-centre position, non-full-bleed size) that
      // the preview applies but a bare stream copy would drop.
      const mediaAnimated = layerHasKeyframes(layer.keyframes)
        || layerHasMotionEffect(layer)
        || layer.rotation % 360 !== 0
        || layer.scale !== 1
        || layer.opacity < 1
        || num(layer.payload['opacity'], 1) < 1
        || layer.x !== 0.5 || layer.y !== 0.5
        || layer.width !== 1 || layer.height !== 1;
      const gridLayout = normalizeGridLayout(layer.payload['gridLayout']);
      // video_grid_zoom — the fixedIntro sibling of the collage family:
      // the clip opens as a 3×3 tiling and zooms into the centre cell.
      // Authored as the `grid-zoom` motion effect; an authored gridLayout
      // wins when both are set (the editor keeps them mutually exclusive).
      const gridZoomFx = normalizeMotionEffect(layer.payload['motionEffect']);
      const gridZoom = gridLayout === undefined
        && gridZoomFx?.id === 'grid-zoom' && gridZoomFx.intensity > 0;
      const useComplex = advancedVideo || activeOverlayGroups.length > 0
        || activeAnimated.length > 0 || mediaAnimated || greenScreen !== null
        || gridLayout !== undefined || gridZoom;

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
        if (greenScreen) {
          // Chroma-key the SOURCE frames before grading/transforms — the
          // key colour describes the captured scene (same ordering as the
          // image path's key → LUT). FFmpeg's chromakey+despill are the
          // mapped form of the vendored chromaKey maths.
          parts.push(
            `[${vCur}]${ffmpegChromaKeyFilters(greenScreen).join(',')},format=rgba[${vNext()}]`,
          );
          vCur = `v${vSeq - 1}`;
        }
        if (effectChain.length > 0) {
          // Grade the media stream before any transform/overlay stage so
          // the canvas background and stickers stay ungraded.
          parts.push(`[${vCur}]${effectChain.join(',')}[${vNext()}]`);
          vCur = `v${vSeq - 1}`;
        }
        if (gridLayout) {
          // Grid collage — the layout stage. The stream is normalized to
          // the layer's content rect, split into N² branches, each cell
          // scaled to the cell size, and re-stacked with xstack — every
          // cell carries the whole layer content (fract(uv·N) semantics,
          // identical to the preview's repeat-tile shader and the still
          // path's cell composite). The intro renders as an animated
          // centre crop that opens from one cell to the full grid — the
          // container-zoom read of the iglu's sampling-window morph.
          const gw = mediaAnimated
            ? Math.max(1, Math.round(layer.width * width))
            : width;
          const gh = mediaAnimated
            ? Math.max(1, Math.round(layer.height * height))
            : height;
          const n = gridLayout.size;
          const cells = n * n;
          const cellW = Math.max(1, Math.floor(gw / n));
          const cellH = Math.max(1, Math.floor(gh / n));
          parts.push(`[${vCur}]scale=${gw}:${gh},format=rgba[vgsrc]`);
          const branches = Array.from({ length: cells }, (_, i) => `vg${i}`);
          parts.push(`[vgsrc]split=${cells}${branches.map((b) => `[${b}]`).join('')}`);
          for (const b of branches) {
            parts.push(`[${b}]scale=${cellW}:${cellH}[${b}c]`);
          }
          parts.push(
            `${branches.map((b) => `[${b}c]`).join('')}` +
            `xstack=inputs=${cells}:layout=${gridXstackLayout(n)}:shortest=1[vgrid]`,
          );
          const zoomExpr = gridIntroZoomExpr(gridLayout);
          parts.push(
            zoomExpr
              ? `[vgrid]crop=w='iw/(${zoomExpr})':h='ih/(${zoomExpr})':x='(iw-ow)/2':y='(ih-oh)/2',scale=${gw}:${gh}[${vNext()}]`
              : `[vgrid]scale=${gw}:${gh}[${vNext()}]`,
          );
          vCur = `v${vSeq - 1}`;
        } else if (gridZoom) {
          // video_grid_zoom — the same layout stage run in the iglu's
          // direction: the clip OPENS on the 3×3 tiling and a centred
          // crop zooms into the centre cell over the fixedIntro's
          // 750 ms (exponentialInOut), landing on the untiled frame.
          // Two structural differences from the collage stage:
          //   - every cell is stacked at FULL layer resolution (a 3×
          //     raster) so the crop's end pose is a lossless copy of the
          //     source frame — no upscale softness anywhere in the zoom,
          //   - the tiled segment is trimmed to the intro window and
          //     concatenated back onto the plain stream, so the 9× raster
          //     only ever processes the intro's frames and the handoff
          //     frame is pixel-identical (z = 3 → the full-res centre
          //     cell = the source). Clips shorter than the intro keep a
          //     single grid branch — the crop expression saturates at
          //     the centre cell, matching the iglu's end pose.
          const gw = mediaAnimated
            ? Math.max(1, Math.round(layer.width * width))
            : width;
          const gh = mediaAnimated
            ? Math.max(1, Math.round(layer.height * height))
            : height;
          const introFrames = Math.max(
            1,
            Math.round((GRID_ZOOM_INTRO_MS * probeFrameRate) / 1000),
          );
          const cells = GRID_ZOOM_SIZE * GRID_ZOOM_SIZE;
          const zoomExpr = gridZoomCropExpr();
          const branches = Array.from({ length: cells }, (_, i) => `vz${i}`);
          const emitGridZoomChain = (src: string, dst: string): void => {
            parts.push(`[${src}]split=${cells}${branches.map((b) => `[${b}]`).join('')}`);
            for (const b of branches) {
              parts.push(`[${b}]scale=${gw}:${gh}[${b}c]`);
            }
            parts.push(
              `${branches.map((b) => `[${b}c]`).join('')}` +
              `xstack=inputs=${cells}:layout=${gridXstackLayout(GRID_ZOOM_SIZE)}:shortest=1[vzgrid]`,
            );
            parts.push(
              `[vzgrid]crop=w='iw/(${zoomExpr})':h='ih/(${zoomExpr})':x='(iw-ow)/2':y='(ih-oh)/2'` +
              `,scale=${gw}:${gh}[${dst}]`,
            );
          };
          if (outputDurationMs > GRID_ZOOM_INTRO_MS + frameMs) {
            // Normalize once before the split so both concat legs share
            // geometry, format, and frame rate; each leg re-bases its
            // timestamps so the join is continuous. Frame-indexed trims
            // partition the window exactly — a second-based boundary
            // would double-count the shared edge frame (the same
            // start_frame/end_frame rule the segment concat uses).
            parts.push(
              `[${vCur}]scale=${gw}:${gh},format=rgba,fps=${probeFrameRate}` +
              `,split=2[vzpre][vzpost]`,
            );
            parts.push(
              `[vzpre]trim=end_frame=${introFrames},setpts=PTS-STARTPTS[vzsrc]`,
            );
            emitGridZoomChain('vzsrc', 'vzi');
            parts.push(
              `[vzpost]trim=start_frame=${introFrames},setpts=PTS-STARTPTS[vzt]`,
            );
            parts.push(`[vzi][vzt]concat=n=2:v=1:a=0[${vNext()}]`);
          } else {
            parts.push(`[${vCur}]scale=${gw}:${gh},format=rgba[vzsrc]`);
            emitGridZoomChain('vzsrc', vNext());
          }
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
            // Same combined-opacity grammar as the image path and the
            // device export: layer.opacity × payload.opacity.
            clamp(layer.opacity * num(layer.payload['opacity'], 1), 0, 1),
          );
          parts.push(`[${vCur}]${preScale}${chain}[vmed]`);
          if (greenScreen && gsInputIdx >= 0) {
            // The authored backdrop replaces the canvas-colour underlay:
            // transformed green-screen media composites over its own
            // background, never over the page colour.
            parts.push(
              `[${gsInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase` +
              `,crop=${width}:${height},format=rgba,fps=${probeFrameRate}` +
              `,trim=end=${msToSec(Math.max(outputDurationMs, frameMs))},setpts=PTS-STARTPTS[bgv]`,
            );
          } else {
            parts.push(
              `color=c='${canvasBackgroundColor}':s=${width}x${height}` +
              `:r=${probeFrameRate}:d=${msToSec(Math.max(outputDurationMs, frameMs))}[bgv]`,
            );
          }
          const { x, y } = animatedOverlayXY(layer, mediaPlan);
          parts.push(`[bgv][vmed]overlay=x='${x}':y='${y}'[${vNext()}]`);
          vCur = `v${vSeq - 1}`;
        } else if (greenScreen && gsInputIdx >= 0) {
          // Full-bleed keyed media: the backdrop cover-fills the frame
          // underneath — the video-path analogue of the image renderer's
          // composite-over-backdrop ordering.
          parts.push(
            `[${gsInputIdx}:v]scale=${width}:${height}:force_original_aspect_ratio=increase` +
            `,crop=${width}:${height},format=rgba,fps=${probeFrameRate}` +
            `,trim=end=${msToSec(Math.max(outputDurationMs, frameMs))},setpts=PTS-STARTPTS[gsbg]`,
          );
          parts.push(`[gsbg][${vCur}]overlay=0:0[${vNext()}]`);
          vCur = `v${vSeq - 1}`;
        }
        activeOverlayGroups.forEach((g, i) => {
          const enable = overlayTimeEnable(g.timeRange);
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
          const tr = ap.layer.timeRange ?? null;
          const enable = overlayTimeEnable(tr);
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
        // Simple path: single-input -vf/-af chains (trim + speed + effects
        // + volume + fades). No overlay inputs and no advanced segments —
        // any authored overlay needs a second input, so it takes the
        // complex graph above.
        const vChain: string[] = [];
        if (speed !== 1) vChain.push(`setpts=PTS/${speed}`);
        vChain.push(...effectChain);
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
      signal,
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
        overlayCount: authoredOverlays.length,
        overlayInputs: overlayGroups.length + animatedOverlays.length,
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
    // Non-media layers (text, stickers) on this page are rasterised and
    // burned into the video with the overlay filter. Hidden layers are
    // skipped, and the burn-in order is the same painter's order the image
    // path uses (zIndex, then authored order for a tie) — otherwise a layer
    // authored below another would paint above it in the export.
    const overlayLayers = page.layers
      .filter(
        (l) => l !== primaryMedia && !l.hidden && l.opacity > 0
          && num(l.payload['opacity'], 1) > 0 && l.type !== 'media',
      )
      .sort((a, b) => a.zIndex - b.zIndex);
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
      sourceMediaUrl,
      options?.onProgress,
      bgColor,
      options?.streamOutput,
      allowedUrls,
      options?.signal,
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
          // Motion effect on a still export renders its rest frame — the
          // evaluator's t=0 pose folded into the authored transform (the
          // still degrade documented in motionEffects.ts: a JPEG cannot
          // wobble, so it carries the effect's rest pose).
          const rest = evaluateMotionEffect(
            normalizeMotionEffect(layer.payload['motionEffect']),
            0, 1, layer.id,
          );
          const effLayer = rest.scale !== 1 || rest.dx !== 0 || rest.dy !== 0 || rest.rotationDeg !== 0
            ? { ...layer, x: layer.x + rest.dx, y: layer.y + rest.dy, scale: layer.scale * rest.scale, rotation: layer.rotation + rest.rotationDeg }
            : layer;
          const rendered = await renderMediaLayer(effLayer, canvasWidth, canvasHeight, url, allowedUrls);
          if (!rendered) throw new Error('Required composition media could not be rendered');
          composites.push(await compositeEntryForLayer(rendered.buffer, effLayer, canvasWidth, canvasHeight));
        } else if (layer.type === 'text') {
          const png = await renderOverlayPng(layer, canvasWidth, canvasHeight, allowedUrls);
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
          const png = await renderOverlayPng(layer, canvasWidth, canvasHeight, allowedUrls);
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
