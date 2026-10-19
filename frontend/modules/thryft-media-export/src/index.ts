/**
 * ThryftMediaExport — JS entry point.
 *
 * Wraps the Nitro HybridObject with a graceful fallback when the native
 * module is not linked (Expo Go, web, or during development before
 * Nitrogen codegen has run).
 *
 * When the native module IS linked, `HybridObject.getOrCreate()` returns
 * the singleton instance backed by AVFoundation (iOS) / Media3 (Android).
 * When it is NOT linked, all methods throw with a clear error message
 * directing the developer to run a custom dev client.
 *
 * ── JS offscreen rendering fallback ──
 *
 * When the native module is not linked but `@shopify/react-native-skia`
 * IS available (it is a production dependency), `jsExportImage()` renders
 * a single image composition (poster/look frame) to PNG using an offscreen
 * Skia surface. It handles media, text, decorative and drawing layers.
 * Unsupported visible layers require the full renderer; they are never
 * silently omitted. Video export uses the native pipeline.
 *
 * `isMediaExportAvailable()` returns true when EITHER the native module
 * OR the JS Skia path is available, so the publish workflow can gate on
 * a single function regardless of which path will service the request.
 */
import { Image as RNImage } from 'react-native';
import { getHybridObjectConstructor } from 'react-native-nitro-modules';
import type { ThryftMediaExport } from './ThryftMediaExport.nitro';
import { collectImageResources, loadImageResources, releaseImageResources } from './imageResources';
import { gradientEndpoints } from './backgroundGeometry';
import { containDestRect, coverSrcRect } from './imageFitGeometry';
import { drawTextLayer } from './textRenderer';
import type { TextColorRange } from './textColorRanges';
import { drawDrawingLayer } from './drawingRenderer';
import type { DrawingStroke } from './drawingGeometry';
import { loadDrawingEmojiResources } from './drawingEmojiResources';
import { TEXT_FONT_MODULES } from './textFonts';
import { resolveTextTypography } from './textTypography';
import { drawHashtagLayer, drawLocationLayer, drawTimeLayer, drawLinkLayer } from './stickerChipRenderer';
import { CHIP_GEOMETRY } from './stickerChipGeometry';
import { drawCountdownLayer, drawEmojiSliderLayer, drawLookLayer, drawMentionLayer, drawMusicLayer, drawProductLayer, drawQuestionLayer, drawQuizLayer, drawVoteLayer, drawWeatherLayer } from './stickerCardRenderer';
import { COUNTDOWN_CARD, EMOJISLIDER_CARD, LOOK_CARD, MENTION_CARD, MUSIC_CARD, PRODUCT_CARD, QUESTION_CARD, QUIZ_CARD, VOTE_CARD, WEATHER_CARD, type OverlayPalette } from './stickerCardGeometry';
import { ICON_FONT_MODULES, STICKER_GLYPH_FACE } from './stickerGlyphs';
import { writeImageArtifact } from './writeImageArtifact';
import type {
  ExportIntentRequest,
  ExportResult,
} from './ThryftMediaExport.nitro';

// ── Skia (static import — installed as a production dependency) ──
// The import itself is safe: it loads the JS shim; the native binding is
// only probed when a factory like Skia.Paint() is actually called. We wrap
// that probe in a try/catch so environments without the Skia native module
// (e.g. Expo Go without the custom dev client) degrade to "not available"
// rather than crashing at import time.
import {
  Skia,
  BlendMode,
  TileMode,
  ImageFormat,
  PaintStyle,
  ClipOp,
  type SkImage,
  type SkCanvas,
  type SkPaint,
  type SkSurface,
  type SkTypeface,
} from '@shopify/react-native-skia';

const MODULE_NAME = 'ThryftMediaExport';

let cachedInstance: ThryftMediaExport | null = null;
let availabilityChecked = false;
let isAvailable = false;

function checkAvailability(): boolean {
  if (availabilityChecked) return isAvailable;
  availabilityChecked = true;
  try {
    // getHybridObjectConstructor throws if the native class is not registered.
    const Constructor = getHybridObjectConstructor<ThryftMediaExport>(MODULE_NAME);
    cachedInstance = new Constructor();
    isAvailable = true;
  } catch {
    isAvailable = false;
  }
  return isAvailable;
}

function unavailableError(method: string): Error {
  return new Error(
    `ThryftMediaExport.${method}() requires a custom dev client with the ` +
      `Nitro module built. The native export pipeline (AVFoundation on iOS, ` +
      `Media3 Transformer on Android) is not available in Expo Go. ` +
      `Run 'eas build' or 'npx expo run:ios' / 'npx expo run:android' ` +
      `to build a client with the native module linked.`,
  );
}

// ── JS (Skia) availability probe ───────────────────────────────────

let jsAvailabilityChecked = false;
let jsAvailable = false;

/**
 * Synchronously probe whether the Skia native binding is linked and
 * capable of creating an offscreen surface. Safe to call at any time —
 * wraps the factory calls in a try/catch so a missing native module
 * degrades to `false` instead of throwing.
 */
function checkJsAvailability(): boolean {
  if (jsAvailabilityChecked) return jsAvailable;
  jsAvailabilityChecked = true;
  try {
    jsAvailable = !!(
      Skia &&
      Skia.Surface &&
      typeof Skia.Surface.MakeOffscreen === 'function' &&
      Skia.Paint() &&
      Skia.Path
    );
  } catch {
    jsAvailable = false;
  }
  return jsAvailable;
}

/**
 * Returns true if the JS offscreen Skia rendering path is available.
 * This is the fallback when the native Nitro module is not linked —
 * it can export image compositions (PNG) but not video.
 */
export function isJsExportAvailable(): boolean {
  return checkJsAvailability();
}

/**
 * Get the ThryftMediaExport HybridObject instance, or null if the native
 * module is not linked. Use this to gate UI that offers export options.
 */
export function getMediaExport(): ThryftMediaExport | null {
  return checkAvailability() ? cachedInstance : null;
}

/**
 * Returns true if ANY export path is available — either the native Nitro
 * module (video + image) or the JS Skia fallback (image only). The publish
 * workflow gates on this single function; `exportDocumentImage` in
 * mediaExportService.ts routes to the appropriate path internally.
 */
export function isMediaExportAvailable(): boolean {
  return checkAvailability() || checkJsAvailability();
}

// Re-export the types and the HybridObject interface for consumers.
export type {
  ThryftMediaExport,
  ExportIntentRequest,
  ExportResult,
  ExportCapabilities,
  ThumbnailResult,
} from './ThryftMediaExport.nitro';

// Canonical JS-side filter color matrices. Shared source of truth across
// the JS export renderer, the backend SVG renderer, and the Skia preview.
// See `./filterMatrices.ts` for the cross-renderer agreement contract.
export {
  IDENTITY_MATRIX,
  FILTER_PRESET_MATRICES,
  interpolateMatrix,
  isIdentityMatrix,
  multiplyMatrix,
} from './filterMatrices';

// Internal imports for the JS Skia fallback path below. The re-export
// above is the public API; these imports are private to this module so
// the offscreen renderer can use the same matrices without redefining
// them (single source of truth enforced by filterMatrixAgreement.test.ts).
import {
  IDENTITY_MATRIX as _IDENTITY,
  FILTER_PRESET_MATRICES as _FILTERS,
  interpolateMatrix as _interpolate,
  isIdentityMatrix as _isIdentity,
  multiplyMatrix as _multiply,
} from './filterMatrices';

// Lazy proxy — throws on use if native module is not linked, but allows
// imports at module load time without crashing.
export const ThryftMediaExportModule = new Proxy(
  {} as ThryftMediaExport,
  {
    get(_target, prop: string) {
      if (!checkAvailability()) {
        throw unavailableError(prop);
      }
      return cachedInstance![prop as keyof ThryftMediaExport];
    },
  },
);

// ════════════════════════════════════════════════════════════════════
// JS OFFSCREEN RENDERING PATH (Skia fallback)
// ════════════════════════════════════════════════════════════════════

// ── Minimal document types (decoupled from app composition.ts) ──
// The module defines only the subset of the CreatorDocument shape it
// needs to render. This keeps the module self-contained — it does not
// import from the app's creator domain, preserving the dependency
// direction (app → module, never module → app).

interface JsRecipeNode {
  type: 'matrix' | 'adjust' | 'blur' | 'grain' | 'vignette';
  matrix?: number[];
  amount?: number;
  radius?: number;
  exposure?: number;
  contrast?: number;
  highlights?: number;
  shadows?: number;
  saturation?: number;
  temperature?: number;
  tint?: number;
  fade?: number;
  vignette?: number;
  sharpness?: number;
}

interface JsEffectNode {
  type: 'filter' | 'adjust' | 'blur' | 'vignette';
  id?: string;
  amount?: number;
  recipe?: JsRecipeNode[];
  exposure?: number;
  contrast?: number;
  highlights?: number;
  shadows?: number;
  saturation?: number;
  temperature?: number;
  tint?: number;
  fade?: number;
  vignette?: number;
  sharpness?: number;
  radius?: number;
}

interface JsLayerPayload {
  // media
  mediaUri?: string;
  mediaType?: 'image' | 'video';
  contentFit?: 'cover' | 'contain' | 'fill';
  opacity?: number;
  filterId?: string;
  focalPoint?: { x: number; y: number };
  effects?: JsEffectNode[];
  // text
  text?: string;
  fill?: { r: number; g: number; b: number; a: number };
  textColor?: string;
  colorRanges?: TextColorRange[];
  fontSize?: number;
  fontReferenceWidth?: number;
  fontFamilyId?: string;
  letterSpacing?: number;
  lineHeight?: number;
  underline?: boolean;
  textStyle?: string;
  bold?: boolean;
  italic?: boolean;
  background?: { color: { r: number; g: number; b: number; a: number }; radius: number; paddingX: number; paddingY: number };
  backgroundColor?: string;
  stroke?: { color: { r: number; g: number; b: number; a: number }; width: number };
  shadow?: { color: { r: number; g: number; b: number; a: number }; blur: number; offsetX: number; offsetY: number };
  alignment?: 'left' | 'center' | 'right' | 'justify';
  // decorative
  shape?: 'circle' | 'square' | 'line' | 'arrow' | 'star' | 'heart' | 'triangle' | 'hexagon';
  /** Picked Ionicons glyph for icon stickers — drives arrow direction in
   *  the JS fallback (full icon-glyph rendering requires the native path). */
  icon?: string;
  color?: string;
  fillColor?: string;
  // draw
  strokes?: DrawingStroke[];
  // product / look snapshots
  snapshotImageUrl?: string;
  snapshotTitle?: string;
  snapshotPriceGbp?: number;
  hotspotLabel?: string;
  // generic
  [key: string]: unknown;
}

interface JsLayer {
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
  payload: JsLayerPayload;
  maskRef?: string;
}

interface JsPage {
  id: string;
  layers: JsLayer[];
}

interface JsBackground {
  type: 'color' | 'gradient' | 'image' | 'blur';
  value: string;
  secondaryValue?: string;
  gradientStops?: Array<{ position: number; color: string }>;
  gradientAngle?: number;
  imageBlur?: number;
  blurAssetId?: string;
  blurRadius?: number;
}

interface JsDocument {
  id: string;
  type: 'look' | 'poster';
  canvas: {
    aspectRatio: number;
    background: JsBackground;
  };
  pages: JsPage[];
  assetRegistry?: Record<string, { uri: string }>;
}

// ── Color matrix math ─────────────────────────────────────────────
// IDENTITY_MATRIX, FILTER_PRESET_MATRICES, interpolateMatrix,
// isIdentityMatrix, and multiplyMatrix are imported from
// `./filterMatrices` (see the re-export block above). The inline
// definitions were removed to preserve a single source of truth
// across the JS export renderer, the backend SVG renderer, and the
// Skia preview. The cross-renderer agreement test
// (`filterMatrixAgreement.test.ts`) fails loudly if any copy drifts.

function makeScaleMatrix(r: number, g: number, b: number, a: number): number[] {
  return [r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, a, 0];
}

function makeContrastMatrix(factor: number): number[] {
  const offset = 0.5 * (1 - factor);
  return [
    factor, 0, 0, 0, offset,
    0, factor, 0, 0, offset,
    0, 0, factor, 0, offset,
    0, 0, 0, 1, 0,
  ];
}

function makeSaturationMatrix(s: number): number[] {
  const sr = (1 - s) * 0.213;
  const sg = (1 - s) * 0.715;
  const sb = (1 - s) * 0.072;
  return [
    sr + s, sg, sb, 0, 0,
    sr, sg + s, sb, 0, 0,
    sr, sg, sb + s, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

function makeTemperatureMatrix(t: number): number[] {
  return [
    1 + t, 0, 0, 0, 0,
    0, 1, 0, 0, 0,
    0, 0, 1 - t, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

function makeTintMatrix(t: number): number[] {
  return [
    1 + t, 0, 0, 0, 0,
    0, 1 - t, 0, 0, 0,
    0, 0, 1 + t, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

function makeFadeMatrix(fade: number): number[] {
  const lift = fade * 0.15;
  return [
    1 - lift, 0, 0, 0, lift,
    0, 1 - lift, 0, 0, lift,
    0, 0, 1 - lift, 0, lift,
    0, 0, 0, 1, 0,
  ];
}

// isIdentityMatrix, FILTER_PRESET_MATRICES, and interpolateMatrix are
// imported from ./filterMatrices (see the re-export block near the top
// of this file). The inline copies were removed to preserve a single
// source of truth — the cross-renderer agreement test enforces parity.

/**
 * Build a 4×5 color matrix from a composition adjust effect node.
 * Mirrors `buildAdjustmentMatrix` in EffectEvaluator.ts so the JS export
 * produces the same color grading as the live preview.
 */
function buildAdjustmentMatrix(adjust: Omit<JsRecipeNode, 'type'>): number[] {
  let matrix = [..._IDENTITY];
  if (adjust.exposure) {
    const gain = Math.pow(2, adjust.exposure);
    matrix = _multiply(matrix, makeScaleMatrix(gain, gain, gain, 1));
  }
  if (adjust.contrast) {
    matrix = _multiply(matrix, makeContrastMatrix(1 + adjust.contrast));
  }
  if (adjust.saturation) {
    matrix = _multiply(matrix, makeSaturationMatrix(1 + adjust.saturation));
  }
  if (adjust.temperature) {
    matrix = _multiply(matrix, makeTemperatureMatrix(adjust.temperature * 0.15));
  }
  if (adjust.tint) {
    matrix = _multiply(matrix, makeTintMatrix(adjust.tint * 0.1));
  }
  if (adjust.fade && adjust.fade > 0) {
    matrix = _multiply(matrix, makeFadeMatrix(adjust.fade));
  }
  return matrix;
}

interface JsEvaluatedEffects {
  colorMatrix?: number[];
  blurRadius?: number;
  vignetteAmount?: number;
  grainAmount?: number;
}

/**
 * Evaluate a composition effect stack into renderable parameters.
 * Mirrors `evaluateCompositionEffectStack` in
 * src/creator/core/playback/EffectEvaluator.ts — the two must agree so a
 * published export matches the authored preview (WYSIWYG).
 *
 * `filter` nodes: named presets resolve by `id` against the inlined
 * FILTER_PRESET_MATRICES; registry effects (e.g. `ai:<id>`) persist their
 * baked `recipe` (render(1) nodes) which is folded here — previously the
 * recipe was ignored and registry effects exported as identity.
 * `blur` produces an image-filter radius; `vignette`/`grain` produce
 * overlay amounts drawn over the layer rect.
 */
function evaluateEffects(effects: JsEffectNode[] | undefined): JsEvaluatedEffects {
  if (!effects || effects.length === 0) return {};
  let colorMatrix: number[] | undefined;
  let blurRadius = 0;
  let vignetteAmount = 0;
  let grainAmount = 0;
  let hasBlur = false;
  let hasVignette = false;
  let hasGrain = false;

  const foldRecipe = (recipe: JsRecipeNode[], amount: number): void => {
    for (const rn of recipe) {
      switch (rn.type) {
        case 'matrix': {
          if (!rn.matrix) break;
          const m = _interpolate(rn.matrix, amount);
          colorMatrix = colorMatrix ? _multiply(colorMatrix, m) : m;
          break;
        }
        case 'adjust': {
          const m = buildAdjustmentMatrix(rn);
          colorMatrix = colorMatrix ? _multiply(colorMatrix, m) : m;
          if (rn.vignette !== undefined && rn.vignette > 0) {
            vignetteAmount += rn.vignette * amount;
            hasVignette = true;
          }
          break;
        }
        case 'blur': {
          blurRadius = Math.max(blurRadius, (rn.radius ?? 0) * amount);
          hasBlur = true;
          break;
        }
        case 'grain': {
          grainAmount += (rn.amount ?? 0) * amount;
          hasGrain = true;
          break;
        }
        case 'vignette': {
          vignetteAmount += (rn.amount ?? 0) * amount;
          hasVignette = true;
          break;
        }
      }
    }
  };

  for (const node of effects) {
    if (node.type === 'adjust') {
      const m = buildAdjustmentMatrix(node);
      colorMatrix = colorMatrix ? _multiply(colorMatrix, m) : m;
      if (node.vignette !== undefined && node.vignette > 0) {
        vignetteAmount += node.vignette;
        hasVignette = true;
      }
    } else if (node.type === 'filter') {
      const amount = clamp(node.amount ?? 0, 0, 1);
      if (node.recipe && node.recipe.length > 0) {
        foldRecipe(node.recipe, amount);
      } else {
        // Named preset: resolve by id. Unknown/retired IDs fail closed
        // to identity (no effect).
        const target = node.id ? _FILTERS[node.id] : undefined;
        if (target) {
          const m = _interpolate(target, amount);
          colorMatrix = colorMatrix ? _multiply(colorMatrix, m) : m;
        }
      }
    } else if (node.type === 'blur') {
      blurRadius = Math.max(blurRadius, node.radius ?? 0);
      hasBlur = true;
    } else if (node.type === 'vignette') {
      vignetteAmount += node.amount ?? 0;
      hasVignette = true;
    }
  }

  const result: JsEvaluatedEffects = {};
  if (colorMatrix && !_isIdentity(colorMatrix)) result.colorMatrix = colorMatrix;
  if (hasBlur && blurRadius > 0) result.blurRadius = blurRadius;
  if (hasVignette && vignetteAmount > 0) result.vignetteAmount = Math.min(1, vignetteAmount);
  if (hasGrain && grainAmount > 0) result.grainAmount = Math.min(1, grainAmount);
  return result;
}

// ── Helpers ──

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

// ── Layer rendering ──

function drawBackground(
  canvas: SkCanvas,
  bg: JsBackground,
  width: number,
  height: number,
  image?: SkImage,
): void {
  const paint = Skia.Paint();
  paint.setBlendMode(BlendMode.Src);

  if (bg.type === 'color') {
    paint.setColor(Skia.Color(bg.value || '#1a1a1a'));
    canvas.drawPaint(paint);
  } else if (bg.type === 'gradient') {
    // Two-stop or multi-stop linear gradient.
    const { start, end } = gradientEndpoints(width, height, bg.gradientAngle);
    const stops = bg.gradientStops && bg.gradientStops.length >= 2
      ? bg.gradientStops
      : [
          { position: 0, color: bg.value || '#1a1a1a' },
          { position: 1, color: bg.secondaryValue || '#000000' },
        ];
    const colors = stops.map((s) => Skia.Color(s.color));
    const positions = stops.map((s) => s.position);
    const shader = Skia.Shader.MakeLinearGradient(
      { x: start.x * width, y: start.y * height },
      { x: end.x * width, y: end.y * height },
      colors,
      positions,
      TileMode.Clamp,
    );
    if (shader) {
      paint.setShader(shader);
    } else {
      paint.setColor(Skia.Color(bg.value || '#1a1a1a'));
    }
    canvas.drawPaint(paint);
  } else {
    if (!image) throw new Error('The background image is not ready for export.');
    paint.setAntiAlias(true);
    const blur = bg.type === 'blur' ? bg.blurRadius ?? 12 : bg.imageBlur ?? 0;
    if (blur > 0) paint.setImageFilter(Skia.ImageFilter.MakeBlur(blur, blur, TileMode.Clamp, null));
    drawFittedImage(canvas, image, paint, { x: 0, y: 0, width, height }, 'cover');
  }
}

async function loadSkImage(uri: string): Promise<SkImage | null> {
  try {
    const data = await Skia.Data.fromURI(uri);
    return Skia.Image.MakeImageFromEncoded(data);
  } catch {
    return null;
  }
}

function drawMediaLayer(
  canvas: SkCanvas,
  layer: JsLayer,
  canvasW: number,
  canvasH: number,
  image: SkImage | null,
  mask?: SkImage,
): void {
  if (!image) return;
  const p = layer.payload;
  const layerOpacity = clamp(layer.opacity * (p.opacity ?? 1), 0, 1);
  if (layerOpacity <= 0) return;

  // Dest rect in pixels (normalized center → pixel center).
  const dw = layer.width * canvasW * layer.scale;
  const dh = layer.height * canvasH * layer.scale;
  const dx = layer.x * canvasW - dw / 2;
  const dy = layer.y * canvasH - dh / 2;

  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setBlendMode(BlendMode.SrcOver);
  paint.setAlphaf(layerOpacity);

  // Full effect-stack evaluation — color matrix + blur + vignette + grain,
  // including baked recipes for registry (ai:) effects.
  const evaluated = evaluateEffects(p.effects);
  if (evaluated.colorMatrix) {
    const cf = Skia.ColorFilter.MakeMatrix(evaluated.colorMatrix);
    if (cf) paint.setColorFilter(cf);
  }
  if (evaluated.blurRadius && evaluated.blurRadius > 0) {
    const blur = Skia.ImageFilter.MakeBlur(
      evaluated.blurRadius, evaluated.blurRadius, TileMode.Clamp, null);
    if (blur) paint.setImageFilter(blur);
  }

  const srcW = image.width();
  const srcH = image.height();
  const fit = p.contentFit ?? 'cover';

  canvas.save();
  // Rotate around the layer center.
  if (layer.rotation !== 0) {
    canvas.rotate(layer.rotation, layer.x * canvasW, layer.y * canvasH);
  }

  if (mask) {
    canvas.saveLayer();
    canvas.clipRect({ x: dx, y: dy, width: dw, height: dh }, ClipOp.Intersect, true);
  }

  if (fit === 'fill') {
    canvas.drawImageRect(
      image,
      { x: 0, y: 0, width: srcW, height: srcH },
      { x: dx, y: dy, width: dw, height: dh },
      paint,
    );
  } else if (fit === 'contain') {
    const fitted = containDestRect(srcW, srcH, dx, dy, dw, dh);
    canvas.drawImageRect(
      image,
      { x: 0, y: 0, width: srcW, height: srcH },
      { x: fitted.x, y: fitted.y, width: fitted.width, height: fitted.height },
      paint,
    );
  } else {
    // cover
    const src = coverSrcRect(srcW, srcH, dw, dh, p.focalPoint);
    canvas.drawImageRect(
      image,
      { x: src.x, y: src.y, width: src.width, height: src.height },
      { x: dx, y: dy, width: dw, height: dh },
      paint,
    );
  }

  // Vignette + grain overlays — same parameters as the preview renderer
  // (MediaLayerContent): radial gradient darkening toward the edges, and
  // turbulence noise at overlay blend capped at 40% alpha.
  if (evaluated.vignetteAmount && evaluated.vignetteAmount > 0) {
    const vp = Skia.Paint();
    const shader = Skia.Shader.MakeRadialGradient(
      { x: dx + dw / 2, y: dy + dh / 2 },
      Math.max(dw, dh) * 0.75,
      [Skia.Color('rgba(0,0,0,0)'), Skia.Color('rgba(0,0,0,1)')],
      null,
      TileMode.Clamp,
    );
    vp.setShader(shader);
    vp.setAlphaf(Math.min(1, evaluated.vignetteAmount) * layerOpacity);
    canvas.drawRect({ x: dx, y: dy, width: dw, height: dh }, vp);
  }
  if (evaluated.grainAmount && evaluated.grainAmount > 0) {
    const gp = Skia.Paint();
    const shader = Skia.Shader.MakeTurbulence(0.9, 0.9, 2, 0, 0, 0);
    gp.setShader(shader);
    gp.setBlendMode(BlendMode.Overlay);
    gp.setAlphaf(Math.min(1, evaluated.grainAmount) * 0.4 * layerOpacity);
    canvas.drawRect({ x: dx, y: dy, width: dw, height: dh }, gp);
  }
  if (mask) {
    const composite = Skia.Paint();
    composite.setBlendMode(BlendMode.DstIn);
    // Composite the whole mask buffer, including transparent letterboxing.
    // This clears only this isolated layer, never media behind it.
    canvas.saveLayer(composite);
    const maskPaint = Skia.Paint();
    maskPaint.setAntiAlias(true);
    drawFittedImage(canvas, mask, maskPaint, { x: dx, y: dy, width: dw, height: dh }, fit, p.focalPoint);
    canvas.restore();
    canvas.restore();
  }
  canvas.restore();
}

function drawFittedImage(
  canvas: SkCanvas, image: SkImage, paint: SkPaint,
  destination: { x: number; y: number; width: number; height: number },
  fit: string, focalPoint?: { x: number; y: number },
): void {
  const width = image.width();
  const height = image.height();
  const source = fit === 'cover' ? coverSrcRect(width, height, destination.width, destination.height, focalPoint)
    : { x: 0, y: 0, width, height };
  const target = fit === 'contain' ? containDestRect(width, height, destination.x, destination.y, destination.width, destination.height)
    : destination;
  canvas.drawImageRect(image, source, target, paint);
}

/**
 * Preload Skia typefaces for the text styles used by the given layers.
 * Fonts resolve from the bundled @expo-google-fonts assets via the Metro
 * asset pipeline (Image.resolveAssetSource → Skia.Data.fromURI). Required
 * fonts must resolve; substituting a system font changes the authored image.
 */
/**
 * A card takes its chrome from the theme the document is painted in - the frame
 * border, the option chips, the badge - so an export that was not given those
 * colours says so instead of inventing a palette. The message names the kind that
 * asked, because the caller is the surface that has to explain it.
 */
function requireOverlayPalette(palette: OverlayPalette | undefined, kind: string): OverlayPalette {
  if (!palette) {
    throw new Error(
      `jsExportImage: ${kind} needs the palette the document is painted with. `
      + 'Pass it through exportDocumentImage(document, pageId, { palette: colors }).',
    );
  }
  return palette;
}

async function loadTextStyleTypefaces(
  layers: JsLayer[],
): Promise<Map<string, SkTypeface>> {
  const typefaces = new Map<string, SkTypeface>();
  const stylesNeeded = new Set(
    layers
      .filter((l) => l.type === 'text' && !l.hidden && l.opacity > 0 && (l.payload.opacity ?? 1) > 0)
      .map((l) => resolveTextTypography(l.payload, 360).fontId),
  );
  /* Every sticker pill is set in the medium face — that is what the
   * `meta` role the composer uses for them resolves to — and the pills
   * that carry an icon need the icon face the interface itself draws
   * with. A face has to be loaded before anything is drawn in it. */
  const chipLayers = layers.filter((l) => (l.type === 'hashtag' || l.type === 'location' || l.type === 'time' || l.type === 'link') && !l.hidden && l.opacity > 0);
  if (chipLayers.length > 0) {
    stylesNeeded.add(CHIP_GEOMETRY.fontId);
    if (chipLayers.some((l) => l.type === 'location' || l.type === 'time' || l.type === 'link')) stylesNeeded.add(STICKER_GLYPH_FACE);
  }
  /* A question card is set in the semibold face - the role
   * `QuestionLayerContent.tsx:17,20` resolves to - and carries two glyphs from
   * the icon face. Loading a face before drawing in it is the same rule as the
   * pills. */
  if (layers.some((l) => l.type === 'question' && !l.hidden && l.opacity > 0)) {
    stylesNeeded.add(QUESTION_CARD.promptFace);
    stylesNeeded.add(STICKER_GLYPH_FACE);
  }
  /* A poll is set in three faces: the semibold question, the medium option
   * labels, and the regular badge text `VoteLayerContent.tsx:34` asks for - the
   * last one only when a badge is actually in the payload, because an
   * unanswered face is a face loaded for nothing. A countdown sets its label in
   * the semibold face and its readout in the medium one. */
  const polls = layers.filter((l) => l.type === 'vote' && !l.hidden && l.opacity > 0);
  if (polls.length > 0) {
    stylesNeeded.add(VOTE_CARD.titleFace);
    stylesNeeded.add(VOTE_CARD.optionFace);
    if (polls.some((l) => typeof l.payload.timerMs === 'number' && l.payload.timerMs > 0)) {
      stylesNeeded.add(VOTE_CARD.timerFace);
      stylesNeeded.add(STICKER_GLYPH_FACE);
    }
  }
  if (layers.some((l) => l.type === 'countdown' && !l.hidden && l.opacity > 0)) {
    stylesNeeded.add(COUNTDOWN_CARD.labelFace);
    stylesNeeded.add(COUNTDOWN_CARD.timeFace);
    stylesNeeded.add(STICKER_GLYPH_FACE);
  }
  /* A quiz sets its question in the semibold face, its options in the regular one
   * and the authored answer in the medium face, and draws its check as two strokes
   * because the icon table carries no check (`stickerGlyphs.ts:271-275`) - so it
   * needs no icon face. A slider sets its question in the semibold face and its
   * optional end label in the bold face at the meta size, the last one only when a
   * label is actually in the payload. A weather card sets both of its lines in the
   * medium face (`WeatherLayerContent.tsx:24,28` puts `meta.fontFamily` over the
   * caption and meta sizes), and a mention sets its handle in the semibold face
   * (`MentionLayerContent.tsx:15`).
   *
   * These four were missing until now, which is the failure this table exists to
   * prevent: a card renderer that reaches for a face this function did not load
   * does not draw it in a fallback - it stops the frame. The quiz and the slider
   * have been drawn here since they were added and nothing asked for their faces;
   * on a device the first quiz card in a poster would have failed at the point it
   * was reached, with the rest of the frame lost with it. */
  if (layers.some((l) => l.type === 'quiz' && !l.hidden && l.opacity > 0)) {
    stylesNeeded.add(QUIZ_CARD.questionFace);
    stylesNeeded.add(QUIZ_CARD.optionFace);
    stylesNeeded.add(QUIZ_CARD.correctFace);
  }
  const sliders = layers.filter((l) => l.type === 'emojiSlider' && !l.hidden && l.opacity > 0);
  if (sliders.length > 0) {
    stylesNeeded.add(EMOJISLIDER_CARD.headingFace);
    if (sliders.some((l) => typeof l.payload.endLabel === 'string' && l.payload.endLabel.trim().length > 0)) {
      stylesNeeded.add(EMOJISLIDER_CARD.endLabelFace);
    }
  }
  if (layers.some((l) => l.type === 'weather' && !l.hidden && l.opacity > 0)) {
    stylesNeeded.add(WEATHER_CARD.mainFace);
    stylesNeeded.add(WEATHER_CARD.locationFace);
  }
  if (layers.some((l) => l.type === 'mention' && !l.hidden && l.opacity > 0)) {
    stylesNeeded.add(MENTION_CARD.textFace);
  }
  /* A music sticker sets its track and its artist in the medium face and draws two
   * glyphs: the note inside the tile when the document carries no cover, and the
   * play affordance at the end of the row always. The published frame draws the
   * same pair (`compositionRenderer.ts:2033,2042`), from the same icon family. */
  if (layers.some((l) => l.type === 'music' && !l.hidden && l.opacity > 0)) {
    stylesNeeded.add(MUSIC_CARD.textFace);
    stylesNeeded.add(STICKER_GLYPH_FACE);
  }
  /* A look pill is the caption face plus the shirt glyph, and `compositionRenderer.ts:2178`
   * reaches for the same glyph in the same family. */
  if (layers.some((l) => l.type === 'look' && !l.hidden && l.opacity > 0)) {
    stylesNeeded.add(LOOK_CARD.textFace);
    stylesNeeded.add(STICKER_GLYPH_FACE);
  }
  /* A listing sticker is drawn in one of three shapes and the shape is decided by what the
   * payload carries, which the export only knows once the frame's images have been read. The
   * safe declaration is all three sets of faces: a face this renderer never reaches for costs
   * one load, and a face it reaches for without being loaded loses the whole frame. */
  if (layers.some((l) => l.type === 'product' && !l.hidden && l.opacity > 0)) {
    stylesNeeded.add(PRODUCT_CARD.stripTextFace);
    stylesNeeded.add(PRODUCT_CARD.titleFace);
    stylesNeeded.add(PRODUCT_CARD.priceFace);
    stylesNeeded.add(STICKER_GLYPH_FACE);
  }
  try {
    for (const style of stylesNeeded) {
      const loadModule = TEXT_FONT_MODULES[style] ?? ICON_FONT_MODULES[style];
      if (!loadModule) throw new Error('The selected text style is unavailable for export.');
      const mod = loadModule();
      const uri = RNImage.resolveAssetSource(mod)?.uri;
      if (!uri) throw new Error('The selected font is not ready for export.');
      const data = await Skia.Data.fromURI(uri);
      const typeface = Skia.Typeface.MakeFreeTypeFaceFromData(data);
      if (!typeface) throw new Error('The selected font could not be decoded for export.');
      typefaces.set(style, typeface);
    }
    return typefaces;
  } catch (error) {
    for (const typeface of typefaces.values()) typeface.dispose();
    throw error;
  }
}

function drawDecorativeLayer(
  canvas: SkCanvas,
  layer: JsLayer,
  canvasW: number,
  canvasH: number,
): void {
  const p = layer.payload;
  const shape = p.shape ?? 'circle';
  const color = p.color ?? '#ffffff';
  const layerOpacity = clamp(layer.opacity * (p.opacity ?? 1), 0, 1);
  if (layerOpacity <= 0) return;

  const cx = layer.x * canvasW;
  const cy = layer.y * canvasH;
  const dw = layer.width * canvasW * layer.scale;
  const dh = layer.height * canvasH * layer.scale;

  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setBlendMode(BlendMode.SrcOver);
  paint.setAlphaf(layerOpacity);

  canvas.save();
  if (layer.rotation !== 0) {
    canvas.rotate(layer.rotation, cx, cy);
  }

  if (shape === 'circle') {
    const r = Math.min(dw, dh) / 2;
    if (p.fillColor) {
      paint.setColor(Skia.Color(p.fillColor));
      paint.setStyle(PaintStyle.Fill);
      canvas.drawCircle(cx, cy, r, paint);
    }
    paint.setColor(Skia.Color(color));
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeWidth(2);
    canvas.drawCircle(cx, cy, r, paint);
  } else if (shape === 'square') {
    const rect = { x: cx - dw / 2, y: cy - dh / 2, width: dw, height: dh };
    if (p.fillColor) {
      paint.setColor(Skia.Color(p.fillColor));
      paint.setStyle(PaintStyle.Fill);
      canvas.drawRect(rect, paint);
    }
    paint.setColor(Skia.Color(color));
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeWidth(2);
    canvas.drawRect(rect, paint);
  } else if (shape === 'line') {
    paint.setColor(Skia.Color(color));
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeWidth(Math.max(2, dh));
    canvas.drawLine(cx - dw / 2, cy, cx + dw / 2, cy, paint);
  } else {
    // Shape primitives drawn as real paths — star, triangle, hexagon,
    // heart, and arrow. Icon stickers persist their direction via
    // `icon` (e.g. 'arrow-down'), so arrows honor the picked direction.
    const fill = p.fillColor ?? color;
    paint.setColor(Skia.Color(fill));
    paint.setStyle(PaintStyle.Fill);
    const path = Skia.Path.Make();
    const x0 = cx - dw / 2;
    const y0 = cy - dh / 2;

    if (shape === 'star') {
      const rOut = Math.min(dw, dh) / 2;
      const rIn = rOut * 0.4;
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? rOut : rIn;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const px = cx + r * Math.cos(a);
        const py = cy + r * Math.sin(a);
        if (i === 0) path.moveTo(px, py); else path.lineTo(px, py);
      }
      path.close();
    } else if (shape === 'triangle') {
      path.moveTo(cx, y0);
      path.lineTo(x0 + dw, y0 + dh);
      path.lineTo(x0, y0 + dh);
      path.close();
    } else if (shape === 'hexagon') {
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const px = cx + (dw / 2) * Math.cos(a);
        const py = cy + (dh / 2) * Math.sin(a);
        if (i === 0) path.moveTo(px, py); else path.lineTo(px, py);
      }
      path.close();
    } else if (shape === 'heart') {
      // Two lobes + tapered bottom — standard heart silhouette.
      const w = dw;
      const h = dh;
      path.moveTo(cx, y0 + h * 0.3);
      path.cubicTo(cx - w * 0.55, y0 - h * 0.15, x0 - w * 0.05, y0 + h * 0.45, cx, y0 + h);
      path.cubicTo(x0 + w * 1.05, y0 + h * 0.45, cx + w * 0.55, y0 - h * 0.15, cx, y0 + h * 0.3);
      path.close();
    } else {
      // arrow — shaft + head pointing up; the persisted icon name
      // determines the direction (arrow stickers pick a direction).
      const ARROW_ROTATION: Record<string, number> = {
        'arrow-up': 0,
        'arrow-up-right-box': 45,
        'arrow-forward': 90,
        'arrow-down-right-box': 135,
        'arrow-down': 180,
        'arrow-back': 270,
      };
      const shaftW = dw * 0.18;
      const headH = dh * 0.4;
      path.moveTo(cx - shaftW / 2, y0 + dh);
      path.lineTo(cx - shaftW / 2, y0 + headH);
      path.lineTo(cx - dw * 0.32, y0 + headH);
      path.lineTo(cx, y0);
      path.lineTo(cx + dw * 0.32, y0 + headH);
      path.lineTo(cx + shaftW / 2, y0 + headH);
      path.lineTo(cx + shaftW / 2, y0 + dh);
      path.close();
      const dir = ARROW_ROTATION[p.icon ?? ''] ?? 0;
      if (dir !== 0) canvas.rotate(dir, cx, cy);
    }
    canvas.drawPath(path, paint);
  }

  canvas.restore();
}

/**
 * Cooperative yield for the render loop below — the export split-yield
 * semantic (`prepareExportDataYielding`). The layer draw is a synchronous
 * block of Skia calls on the JS thread; a document with a deep layer
 * stack holds it for as long as the draws take. Yielding on a frame
 * budget lets pending UI — the paused preview, a progress sheet — paint
 * between layers instead of after the encode.
 */
const RENDER_YIELD_FRAME_BUDGET_MS = 16;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Render a single image composition (poster/look frame) to a PNG file
 * using an offscreen Skia surface. This is the JS fallback for the native
 * `exportImage` method — it handles image layers with overlays (text,
 * stickers, filters, adjustments) burned in.
 *
 * @param documentJson  Serialised CreatorDocument (JSON string).
 * @param pageId        Which page to render.
 * @param intent        ExportIntent (format/resolution). Only `maxWidth`
 *                      and `maxHeight` are honoured; format is always PNG.
 * @param jobId         Stable id (unused in the JS path — no cancellation).
 * @param onProgress    Optional (0..1) progress callback.
 * @returns ExportResult with local file URI + dimensions.
 */
export async function jsExportImage(
  documentJson: string,
  pageId: string,
  intent: ExportIntentRequest,
  _jobId: string,
  onProgress?: (progress: number) => void,
  /* The colours the document is painted with right now. A card's chrome comes
   * from the theme (`layerContentShared.ts:39-135`), and two themes publish
   * different values for it, so the exporter is told which one to use instead of
   * guessing. Text and pill stickers carry their own colours in their payloads
   * and do not need it. */
  palette?: OverlayPalette,
): Promise<ExportResult> {
  if (!checkJsAvailability()) {
    throw new Error(
      'jsExportImage: Skia offscreen rendering is not available. ' +
        'Ensure @shopify/react-native-skia is installed and the native ' +
        'module is linked (custom dev client).',
    );
  }

  onProgress?.(0.05);

  // Parse the document (lenient — only the subset we need is typed).
  let doc: JsDocument;
  try {
    doc = JSON.parse(documentJson) as JsDocument;
  } catch {
    throw new Error('jsExportImage: Failed to parse document JSON.');
  }

  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) {
    throw new Error(`jsExportImage: Page "${pageId}" not found in document.`);
  }

  // Compute canvas pixel dimensions from the intent + document aspect ratio.
  // aspectRatio = width / height. Clamp to intent bounds.
  const aspectRatio = doc.canvas.aspectRatio ?? 0.8;
  const maxW = intent.maxWidth ?? 1080;
  const maxH = intent.maxHeight ?? 1350;
  let canvasW: number;
  let canvasH: number;
  if (aspectRatio >= maxW / maxH) {
    canvasW = maxW;
    canvasH = Math.round(maxW / aspectRatio);
  } else {
    canvasH = maxH;
    canvasW = Math.round(maxH * aspectRatio);
  }
  // Ensure even dimensions (some encoders prefer it).
  canvasW = Math.round(canvasW / 2) * 2;
  canvasH = Math.round(canvasH / 2) * 2;

  onProgress?.(0.1);

  /* A layer that paints nothing is not a layer. The gate in
   * `imageResources.ts` skips anything at zero opacity because it draws
   * nothing into the frame, and the draw switch below refuses any kind it
   * has no case for. The two sides have to use one rule, or an invisible
   * sticker becomes an export that fails for a reason nobody can say. */
  const visibleLayers = page.layers
    .filter((layer) => !layer.hidden && layer.opacity > 0 && (layer.payload.opacity ?? 1) > 0)
    .sort((a, b) => a.zIndex - b.zIndex);
  const images = await loadImageResources(collectImageResources(doc, visibleLayers), loadSkImage, (image) => image.dispose());
  let surface: SkSurface | null = null;
  let snapshot: SkImage | null = null;
  let typefaces = new Map<string, SkTypeface>();
  let emojiResources: ReturnType<typeof loadDrawingEmojiResources> | undefined;
  try {
    emojiResources = loadDrawingEmojiResources(visibleLayers);
    typefaces = await loadTextStyleTypefaces(visibleLayers);
    surface = Skia.Surface.MakeOffscreen(canvasW, canvasH) as SkSurface | null;
    if (!surface) {
      throw new Error('jsExportImage: Failed to create offscreen Skia surface.');
    }
    const canvas = surface.getCanvas();

    // ── 1. Background ──
    drawBackground(canvas, doc.canvas.background, canvasW, canvasH, images.get('background'));

    onProgress?.(0.15);

    // ── 2. Layers (sorted by zIndex, hidden layers skipped) ──
    onProgress?.(0.3);

    const totalLayers = visibleLayers.length;
    let lastYieldAt = Date.now();
    for (let i = 0; i < totalLayers; i++) {
      const layer = visibleLayers[i]!;
      const progress = 0.3 + (i / Math.max(totalLayers, 1)) * 0.6;

      switch (layer.type) {
        case 'media': {
          const image = images.get(`media:${layer.id}`) ?? null;
          drawMediaLayer(canvas, layer, canvasW, canvasH, image, images.get(`mask:${layer.id}`));
          break;
        }
        case 'gif': {
          // An image export uses the sticker's explicit still frame, never
          // a decoder-dependent frame from the animated source.
          drawMediaLayer(canvas, { ...layer, payload: { ...layer.payload, contentFit: 'contain' } },
            canvasW, canvasH, images.get(`media:${layer.id}`) ?? null, images.get(`mask:${layer.id}`));
          break;
        }
        case 'text':
          drawTextLayer(canvas, layer, canvasW, canvasH, typefaces);
          break;
        case 'decorative':
          drawDecorativeLayer(canvas, layer, canvasW, canvasH);
          break;
        case 'draw':
          drawDrawingLayer(canvas, layer, canvasW, canvasH, emojiResources);
          break;
        case 'hashtag':
          // A sticker the person placed is either drawn or the export
          // refuses before it starts; it is never dropped from the frame.
          drawHashtagLayer(canvas, layer, canvasW, canvasH, typefaces);
          break;
        case 'location':
          drawLocationLayer(canvas, layer, canvasW, canvasH, typefaces);
          break;
        case 'time':
          drawTimeLayer(canvas, layer, canvasW, canvasH, typefaces);
          break;
        case 'link':
          drawLinkLayer(canvas, layer, canvasW, canvasH, typefaces);
          break;
        case 'mention':
          // The handle is a pill, and the chrome is the theme's: a mention carries
          // no colours of its own, so this is the one card that takes the palette
          // for its surface, edge and ink rather than reading them from the payload.
          drawMentionLayer(canvas, layer, canvasW, canvasH, typefaces,
            requireOverlayPalette(palette, 'a mention pill'));
          break;
        case 'music':
          // The album cover is collected, decoded and released with every other
          // image in the frame; the renderer is handed the decoded one.
          drawMusicLayer(canvas, layer, canvasW, canvasH, typefaces,
            images.get(`artwork:${layer.id}`) ?? null);
          break;
        case 'look':
          drawLookLayer(canvas, layer, canvasW, canvasH, typefaces,
            requireOverlayPalette(palette, 'a look pill'));
          break;
        case 'product':
          // The listing photo is the author's own upload and it fills the sticker,
          // so it is collected and decoded with the frame's other images and handed
          // over like the album cover is. Without one the renderer draws whichever
          // of the other two shapes the payload describes, which is what the
          // component does.
          drawProductLayer(canvas, layer, canvasW, canvasH, typefaces,
            requireOverlayPalette(palette, 'a listing sticker'),
            images.get(`media:${layer.id}`) ?? null);
          break;
        case 'question':
          drawQuestionLayer(canvas, layer, canvasW, canvasH, typefaces,
            requireOverlayPalette(palette, 'a question card'));
          break;
        case 'vote':
          drawVoteLayer(canvas, layer, canvasW, canvasH, typefaces,
            requireOverlayPalette(palette, 'a poll'));
          break;
        case 'quiz':
          // The emoji on this card is an artwork from the same catalog a drawn
          // emoji uses, so it is loaded with the rest of the frame's resources.
          drawQuizLayer(canvas, layer, canvasW, canvasH, typefaces,
            requireOverlayPalette(palette, 'a quiz card'), emojiResources ?? new Map());
          break;
        case 'emojiSlider':
          drawEmojiSliderLayer(canvas, layer, canvasW, canvasH, typefaces,
            requireOverlayPalette(palette, 'an emoji slider card'), emojiResources ?? new Map());
          break;
        case 'weather':
          // The condition glyph is an artwork from the same catalog the drawing
          // tool's emoji brush uses, so a card authored in the composer frames
          // with the same vector the published render composes. This card needs no
          // theme chrome: its ground and ink are authored, and the one fallback is
          // `CHIP_SCRIM`, which `stickerCardRenderer.ts` reads directly.
          drawWeatherLayer(canvas, layer, canvasW, canvasH, typefaces, emojiResources ?? new Map());
          break;
        case 'countdown':
          /* Baked, not ticking: the interval as it stood when this frame was
           * made, which is what `compositionRenderer.ts:1859-1862` does for a
           * published frame and the only honest thing an export can do. */
          drawCountdownLayer(canvas, layer, canvasW, canvasH, typefaces,
            requireOverlayPalette(palette, 'a countdown'), Date.now());
          break;
        // The layer gate in `imageResources.ts` refuses anything this switch
        // cannot draw, so arriving here means the two tables disagree about
        // what this renderer can do. That is a defect in this module, and it
        // must not become a frame that quietly lost a sticker someone placed.
        default:
          throw new Error(`jsExportImage: no renderer for layer type ${layer.type}.`);
      }

      onProgress?.(progress);

      // Split-yield on a frame budget — see the helper above. Progress
      // reported on a thread that never yields is progress nobody sees.
      if (Date.now() - lastYieldAt >= RENDER_YIELD_FRAME_BUDGET_MS) {
        await yieldToEventLoop();
        lastYieldAt = Date.now();
      }
    }

    onProgress?.(0.9);

    // ── 3. Snapshot + encode + write ──
    surface.flush();
    snapshot = surface.makeImageSnapshot();
    if (!snapshot) {
      throw new Error('jsExportImage: Failed to snapshot offscreen surface.');
    }
    const bytes = snapshot.encodeToBytes(ImageFormat.PNG, 100);

    const filename = `export_${doc.id}_${pageId}_${Date.now()}`.replace(/[^A-Za-z0-9_-]/g, '_') + '.png';
    const uri = await writeImageArtifact(bytes, filename);

    onProgress?.(1);

    return {
      uri,
      width: canvasW,
      height: canvasH,
      sizeBytes: bytes.length,
      colorMode: 'sdr',
      codec: 'png',
    };
  } finally {
    snapshot?.dispose();
    surface?.dispose();
    for (const typeface of typefaces.values()) typeface.dispose();
    if (emojiResources) for (const svg of emojiResources.values()) svg.dispose();
    releaseImageResources(images, (image) => image.dispose());
  }
}
