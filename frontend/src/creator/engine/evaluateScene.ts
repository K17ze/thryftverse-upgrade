// ── Scene Evaluator ─────────────────────────────────────────────────
//
// The single pure owner of scene state at a given time and viewport
// (AGENTS.md §6.3). Given a composition document, a playback time, a
// viewport size, and a render profile, it returns the resolved scene:
//
//   - visible layers (filtered by z-order, visibility, temporal bounds)
//   - per-layer transforms (position, scale, rotation, crop, opacity)
//   - per-layer effect graph (color matrix, blur, vignette, mask)
//   - interaction metadata (which stickers are interactive, their types)
//
// This is a PURE FUNCTION. No React, no side effects, no state, no shared
// values. Every renderer — edit, preview, viewer, thumbnail, export —
// calls the same evaluator so the scene is identical across surfaces.
//
// The evaluator owns (per §6.3):
//   z-order and visibility · page and clip timing · keyframe interpolation
//   · layer transforms and crop · adjustment-layer application ranges
//   · effect parameter normalization · interactive sticker semantics
//
// It does NOT own: gesture handling, selection state, chrome, or the
// actual pixel rendering (that is the renderer's job, driven by the
// evaluated scene).

import type {
  CreatorDocument,
  CreatorLayer,
  CreatorPage,
  EffectNode,
} from '../core/projectStore/composition';
import {
  evaluateSegmentedEffectStack,
} from '../core/playback/EffectEvaluator';
import type { CompiledEffects } from '../../../modules/thryft-media-export/src/colorPipeline';
import {
  getActiveAdjustmentLayers,
  applyAdjustmentLayersToClip,
  type CombinedEffectStack,
} from '../core/playback/AdjustmentLayerEvaluator';
import {
  isInteractiveLayer,
  getCapabilityForLayerType,
} from '../capabilities/registry';
import type { RenderProfile } from './renderProfiles';
import { isCapabilityActive } from './renderProfiles';
import {
  assertSupportedEngineVersion,
  CREATOR_ENGINE_VERSION,
  type CreatorEngineVersion,
} from './contract';
import { resolveAssetUri } from '../../../modules/thryft-media-export/src/imageResources';
import {
  normalizeMotionEffect,
} from '../../../modules/thryft-media-export/src/motionEffects';
import {
  GRID_ZOOM_SIZE,
  gridPatternScale,
  gridZoomPatternScale,
  normalizeGridLayout,
} from '../../../modules/thryft-media-export/src/gridLayout';
import { resolveAnimatedTransform } from './pinResolver';

// ── Viewport ────────────────────────────────────────────────────────

/**
 * The pixel viewport the renderer will draw into. The evaluator uses it to
 * resolve normalized (0..1) layer coordinates into pixel rects so the
 * renderer does not repeat the math.
 */
export interface Viewport {
  width: number;
  height: number;
}

// ── Resolved transform ──────────────────────────────────────────────

/**
 * A layer's resolved transform at a given time. Coordinates are in pixels
 * relative to the viewport. `crop` is the source-asset crop rectangle in
 * normalized 0..1 space (absent when no crop is authored).
 */
export interface ResolvedTransform {
  /** Center X in pixels. */
  x: number;
  /** Center Y in pixels. */
  y: number;
  /** Width in pixels (already scaled). */
  width: number;
  /** Height in pixels (already scaled). */
  height: number;
  scale: number;
  rotationDeg: number;
  opacity: number;
  zIndex: number;
}

// ── Resolved effect graph ───────────────────────────────────────────

/**
 * The effect graph for a single layer at a given time. This is the
 * render-ready form: a single combined color matrix, blur radius, and
 * vignette amount, plus the mask reference if present.
 *
 * For video layers, this is populated ONLY when the render profile has
 * `videoEffects` active. Otherwise `applicable` is false and the renderer
 * must use the native video path without per-pixel effects.
 */
export interface ResolvedEffectGraph {
  /** Whether the effect graph should be applied by the renderer. */
  applicable: boolean;
  /** The compiled develop pipeline (LUT ops + spatial parameters). */
  compiled?: CompiledEffects;
  /** Alpha mask URI (maskRef), or undefined if no mask. */
  maskUri?: string;
}

// ── Interaction metadata ────────────────────────────────────────────

/**
 * Interaction metadata for a layer. Only interactive sticker types
 * (vote, mention, product, look, quiz, question, etc.) carry this. Visual
 * layers (decorative, draw, gif, time, weather, adjustment) and media
 * layers do not.
 */
export interface InteractionMetadata {
  /** Whether the layer is an interactive sticker type. */
  interactive: boolean;
  /** The capability ID that gates this layer type, if any. */
  capabilityId: string | null;
  /** Whether that capability is active for the current render profile. */
  capabilityActive: boolean;
}

// ── Resolved layer ──────────────────────────────────────────────────

/**
 * A single layer resolved for rendering at a given time. This is the
 * renderer's complete input — it should not need to read the document or
 * the layer's raw payload to make a rendering decision.
 */
export interface ResolvedLayer {
  layer: CreatorLayer;
  transform: ResolvedTransform;
  effectGraph: ResolvedEffectGraph;
  interaction: InteractionMetadata;
  /**
   * For media layers: whether to render via Skia video frames. True only
   * when the layer is a video AND the profile supports skiaVideoFrames.
   * The renderer uses this to choose between the Skia video path and the
   * native VideoView fallback.
   */
  useSkiaVideoFrames: boolean;
  /**
   * For media layers carrying `payload.gridLayout` OR the `grid-zoom`
   * motion effect: the resolved grid at this scene's clip time — the
   * cell dimension and the pattern scale (1/size = full grid revealed;
   * the collage intro animates 1 → 1/size, the grid-zoom intro animates
   * 1/3 → 1 and lands on the untiled frame). Absent when the layer
   * carries neither. Renderers honour it per the degrade contract in
   * thryft-media-export/gridLayout.ts: Skia paths tile the sampling
   * shader, the native video path tiles the poster frame, and stills
   * render the frame-0 pose.
   */
  gridLayout?: { size: number; patternScale: number };
}

// ── Resolved scene ──────────────────────────────────────────────────

export interface ResolvedScene {
  /** Visible layers sorted by zIndex ascending (back to front). */
  layers: ResolvedLayer[];
  /** The page this scene was evaluated from. */
  pageId: string;
  /** The document canvas aspect ratio (width / height). */
  aspectRatio: number;
  /** Whether the canvas background should be skipped (full-bleed media). */
  skipBackground: boolean;
  /** The render profile used to evaluate this scene. */
  profile: RenderProfile;
  /**
   * Engine contract version that produced this scene. Consumers can verify
   * they are reading a scene from the pipeline they support (Snapchat
   * `SnapEditorVersion` / GAP-ENG-04).
   */
  engineVersion: CreatorEngineVersion;
}

// ── Temporal visibility ──────────────────────────────────────────────

/**
 * Returns true if a layer is visible at the given time. A layer is
 * temporally visible when:
 *   - it is not hidden, AND
 *   - it has no timeRange, OR the current time falls within [start, end).
 *
 * When no playback time is provided (static contexts — Look composer,
 * thumbnail), temporal bounds are ignored.
 */
function isLayerTemporallyVisible(
  layer: CreatorLayer,
  timeMs: number | undefined,
): boolean {
  if (layer.hidden) return false;
  if (timeMs === undefined || !layer.timeRange) return true;
  return timeMs >= layer.timeRange.startMs && timeMs < layer.timeRange.endMs;
}

// ── Transform resolution ────────────────────────────────────────────

/**
 * Resolve a layer's transform at a given time, applying keyframe
 * interpolation, motion effects, and object-pin placement when present,
 * then scaling normalized coordinates to the viewport. All animated
 * transform math lives in pinResolver.resolveAnimatedTransform — the
 * single source shared by the canvas, the gestures, and the exporters.
 */
function resolveTransform(
  layer: CreatorLayer,
  timeMs: number | undefined,
  viewport: Viewport,
  pageDurationMs: number | undefined,
  layersById: ReadonlyMap<string, CreatorLayer>,
): ResolvedTransform {
  const animated = resolveAnimatedTransform(layer, {
    clipTimeMs: timeMs,
    pageDurationMs,
    viewport,
    layersById,
  });

  // Opacity: layer opacity × keyframe opacity (pin does not affect it).
  let opacity = layer.opacity;
  if (animated.opacityFactor !== undefined) {
    opacity *= animated.opacityFactor;
  }
  // Clamp to [0, 1].
  opacity = Math.max(0, Math.min(1, opacity));

  const width = layer.width * viewport.width * animated.scale;
  const height = layer.height * viewport.height * animated.scale;

  return {
    x: animated.x * viewport.width,
    y: animated.y * viewport.height,
    width,
    height,
    scale: animated.scale,
    rotationDeg: animated.rotationDeg,
    opacity,
    zIndex: layer.zIndex,
  };
}

// ── Effect graph resolution ─────────────────────────────────────────

/**
 * Resolve the effect graph for a media layer at a given time, merging the
 * clip's own effects with active adjustment layers.
 *
 * For video layers, the effect graph is only `applicable` when the render
 * profile has `videoEffects` active. For image layers, it is applicable
 * whenever there are effects or a mask.
 */
function resolveEffectGraph(
  layer: Extract<CreatorLayer, { type: 'media' }>,
  timeMs: number | undefined,
  siblingLayers: CreatorLayer[],
  profile: RenderProfile,
  compareOriginal: boolean,
  assetRegistry: CreatorDocument['assetRegistry'],
): ResolvedEffectGraph {
  const maskUri = layer.maskRef ? resolveAssetUri(layer.maskRef, assetRegistry) : undefined;

  // Video layers: gate the entire effect graph on the videoEffects
  // capability. When hidden, the renderer must use the native VideoView
  // and no per-pixel effects are applied (§6.4 — no metadata-only effect
  // is advertised as a visible result).
  const isVideo = layer.payload.mediaType === 'video';
  if (isVideo && !profile.videoEffects) {
    return { applicable: false, maskUri };
  }

  // Compare-to-original: skip all effect evaluation so the user sees the
  // ungraded media (Lightroom long-press compare pattern).
  if (compareOriginal) {
    return { applicable: false, maskUri };
  }

  const t = timeMs ?? 0;
  const clipEffects: EffectNode[] = layer.payload.effects ?? [];

  // Resolve active adjustment layers from the sibling set.
  const adjustmentLayers = siblingLayers.length > 0
    ? getActiveAdjustmentLayers(siblingLayers, t)
    : [];

  // Fast path: no adjustment layers.
  if (adjustmentLayers.length === 0) {
    if (clipEffects.length === 0 && !maskUri) {
      return { applicable: false };
    }
    const evaluated = evaluateSegmentedEffectStack([
      { effects: clipEffects, intensity: 1 },
    ]);
    return {
      applicable: true,
      compiled: evaluated.compiled,
      maskUri,
    };
  }

  // Combined path: clip effects + adjustment layer segments.
  const combined: CombinedEffectStack = applyAdjustmentLayersToClip(
    { id: layer.id, effects: clipEffects },
    adjustmentLayers,
    t,
  );

  const evaluated = evaluateSegmentedEffectStack(
    combined.segments.map((s) => ({ effects: s.effects, intensity: s.intensity })),
  );

  return {
    applicable: true,
    compiled: evaluated.compiled,
    maskUri,
  };
}

// ── Interaction metadata resolution ─────────────────────────────────

function resolveInteraction(
  layer: CreatorLayer,
  profile: RenderProfile,
): InteractionMetadata {
  const interactive = isInteractiveLayer(layer.type);
  if (!interactive) {
    return { interactive: false, capabilityId: null, capabilityActive: false };
  }
  const capabilityId = getCapabilityForLayerType(layer.type);
  const capabilityActive = capabilityId !== null && isCapabilityActive(profile, capabilityId);
  return { interactive, capabilityId, capabilityActive };
}

// ── Full-bleed background detection ─────────────────────────────────

function hasFullBleedMediaLayer(page: CreatorPage): boolean {
  return page.layers.some(
    (l) => l.type === 'media' && !l.hidden && l.width >= 1 && l.height >= 1,
  );
}

// ── Main entry point ────────────────────────────────────────────────

export interface EvaluateSceneOptions {
  /** The composition document to evaluate. */
  document: CreatorDocument;
  /** The page to render. When omitted, the first page is used. */
  page?: CreatorPage;
  /**
   * Current playback time in ABSOLUTE timeline ms. Used for temporal
   * visibility (`layer.timeRange` is stored in absolute coordinates —
   * see TimelineProjector) and adjustment-layer activation. Omit for
   * static (non-temporal) contexts.
   */
  timeMs?: number;
  /**
   * Clip-relative playback time in ms (timeMs minus the active clip's
   * timelineStartMs). Keyframes are authored against clip-local time
   * (`page.durationMs`), so keyframe interpolation uses this base, not
   * the absolute clock.
   */
  clipTimeMs?: number;
  /** The pixel viewport the renderer will draw into. */
  viewport: Viewport;
  /** The render profile gating which features are live. */
  profile: RenderProfile;
  /**
   * When true, media layers render without their effect stack (the
   * Lightroom long-press compare-to-original pattern). Default false.
   */
  compareOriginal?: boolean;
}

/**
 * Evaluate the scene for a given document, time, viewport, and render
 * profile.
 *
 * Pure function: no React, no side effects, no state. The same inputs
 * always produce the same output. Safe to call inside useMemo.
 */
export function evaluateScene(options: EvaluateSceneOptions): ResolvedScene {
  assertSupportedEngineVersion(options.document);
  const { document, timeMs, clipTimeMs, viewport, profile, compareOriginal = false } = options;
  const page = options.page ?? document.pages[0];
  if (!page) {
    return {
      layers: [], pageId: '', aspectRatio: document.canvas.aspectRatio,
      skipBackground: false, profile, engineVersion: CREATOR_ENGINE_VERSION,
    };
  }

  const allLayers = page.layers;
  // Pin resolution needs the full layer set (a hidden or temporally
  // invisible target still resolves its transform for the visibility
  // check below) — visibleLayers is the render set, layersById is the
  // lookup set.
  const layersById = new Map(allLayers.map((l) => [l.id, l]));
  const visibleLayers = allLayers
    .filter((l) => isLayerTemporallyVisible(l, timeMs))
    .sort((a, b) => a.zIndex - b.zIndex);
  const visibleIds = new Set(visibleLayers.map((l) => l.id));

  const resolved: ResolvedLayer[] = visibleLayers.map((layer): ResolvedLayer | null => {
    // Object pin: a layer glued to another layer hides with its target.
    // A target that exists on the page but is not in the visible set
    // (hidden, or outside its timeRange) drops the pinned layer too —
    // it cannot honestly float where its anchor went. A target that is
    // entirely absent (deleted) falls back to the layer's own transform
    // inside resolveAnimatedTransform.
    if (layer.pin) {
      const pinTarget = layersById.get(layer.pin.layerId);
      if (pinTarget && !visibleIds.has(pinTarget.id)) return null;
    }
    const transform = resolveTransform(
      layer,
      clipTimeMs ?? timeMs,
      viewport,
      page.durationMs,
      layersById,
    );
    const interaction = resolveInteraction(layer, profile);

    // Effect graph is only meaningful for media layers.
    let effectGraph: ResolvedEffectGraph;
    let useSkiaVideoFrames = false;
    if (layer.type === 'media') {
      effectGraph = resolveEffectGraph(
        layer,
        timeMs,
        allLayers,
        profile,
        compareOriginal,
        document.assetRegistry,
      );
      useSkiaVideoFrames =
        layer.payload.mediaType === 'video' && profile.skiaVideoFrames;
    } else {
      effectGraph = { applicable: false };
    }

    // Grid collage — the layout evaluates on the clip clock like motion:
    // the intro zoom runs patternScale 1 → 1/size over `introMs` then
    // holds the settled N×N grid. Static contexts (no clock) evaluate at
    // clip time 0 — the settled grid for a static layout, or the intro's
    // first pose; still export renders the settled state by passing the
    // layout's own rest (renderers degrade per gridLayout.ts's contract).
    let gridLayout: ResolvedLayer['gridLayout'];
    if (layer.type === 'media') {
      const grid = normalizeGridLayout(layer.payload.gridLayout);
      if (grid) {
        const clipMs = clipTimeMs ?? timeMs ?? grid.introMs;
        gridLayout = { size: grid.size, patternScale: gridPatternScale(grid, clipMs) };
      } else {
        // grid-zoom (`video_grid_zoom` fixedIntro) — the one motion
        // effect that is a layout, not a transform: resolves as a
        // synthetic 3×3 grid whose pattern scale runs 1/3 → 1 over the
        // 750 ms exponentialInOut intro, landing on the untiled frame
        // (the transform overlay stays identity so there is no
        // double-zoom). An authored gridLayout wins when both are set.
        const motion = normalizeMotionEffect(layer.payload.motionEffect);
        if (motion?.id === 'grid-zoom' && motion.intensity > 0) {
          const clipMs = clipTimeMs ?? timeMs ?? 0;
          const s = gridZoomPatternScale(clipMs);
          gridLayout = {
            size: GRID_ZOOM_SIZE,
            // Intensity lerps the pattern toward the untiled frame —
            // written s·i + (1−i) so the endpoints are float-exact.
            patternScale: s * motion.intensity + (1 - motion.intensity),
          };
        }
      }
    }

    return { layer, transform, effectGraph, interaction, useSkiaVideoFrames, gridLayout };
  }).filter((rl): rl is ResolvedLayer => rl !== null);

  return {
    layers: resolved,
    pageId: page.id,
    aspectRatio: document.canvas.aspectRatio,
    skipBackground: hasFullBleedMediaLayer(page),
    profile,
    engineVersion: CREATOR_ENGINE_VERSION,
  };
}

// ── Convenience: evaluate the first visible media layer ─────────────

/**
 * Returns the first visible media layer in the resolved scene, or null.
 * Useful for thumbnails and export-still contexts that only need the
 * primary media.
 */
export function primaryMediaLayer(scene: ResolvedScene): ResolvedLayer | null {
  return scene.layers.find((rl) => rl.layer.type === 'media') ?? null;
}
