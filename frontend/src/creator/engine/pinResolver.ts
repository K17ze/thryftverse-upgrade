// ── Object pin resolver ─────────────────────────────────────────────
// Snap-style object pinning: a layer carrying `pin: { layerId, anchor }`
// is glued to a normalized anchor point inside another layer's box and
// follows that target's animated transform — keyframes, motion effects,
// and authored scale/rotation — through preview, edit, viewer, and
// export.
//
// This module is the SINGLE source of pin math. Every consumer resolves
// through `resolveAnimatedTransform`:
//   - evaluateScene        → preview / viewer / thumbnail scene state
//   - useLayerTemporalPlayback → edit-canvas shared values per tick
//   - useLayerPinning      → pin commit + unpin freeze transforms
//   - mediaExportService   → baked stills / compiled keyframe tracks
//
// Semantics (deliberate, documented):
//   - POSITION is pin-owned. The pinned layer's own position/positionX/
//     positionY keyframes are ignored while pinned — the anchor decides
//     where it sits. Its motion-effect dx/dy still applies on top (a
//     handheld wobble is the layer's own life, not a position track).
//   - SCALE composes: own (keyframed × motion) scale × the target's scale
//     RATIO against its authored rest — a target zooming 1→2 doubles the
//     sticker, but an authored scale of 2 alone does not inflate it.
//   - ROTATION composes: own (keyframed + motion) rotation + the target's
//     rotation DELTA from its authored rest — a statically tilted photo
//     does not tilt the sticker, but a target that rotates over time
//     carries the sticker's twist with it.
//   - The anchor sweeps the target's RENDERED box: target scale and
//     rotation move the anchor point exactly as they move the pixels.
//   - A pin whose target is absent (deleted layer) resolves to the
//     layer's own animated transform — the sticker survives at its last
//     authored position instead of disappearing. A pin whose target
//     exists but is hidden/temporally invisible is dropped by the
//     caller (evaluateScene filters; the canvas zeroes opacity).
//   - Pin chains resolve recursively in z-order-friendly fashion with a
//     visited-set cycle guard — A→B→A terminates at the innermost
//     unpinned transform.

import type { CreatorDocument, CreatorLayer } from '../core/projectStore/composition';
import { evaluateAllKeyframes } from '../core/playback/KeyframeEvaluator';
import {
  evaluateMotionEffect,
  motionClipDurationMs,
} from '../../../modules/thryft-media-export/src/motionEffects';

// ── Types ───────────────────────────────────────────────────────────

/** Normalized anchor inside the target layer's box: (0,0) top-left,
 *  (0.5,0.5) centre, (1,1) bottom-right. */
export interface PinAnchor {
  x: number;
  y: number;
}

/**
 * A layer's resolved transform in normalized canvas coordinates —
 * the same numbers evaluateScene turns into pixel `ResolvedTransform`s.
 * `opacityFactor` is the keyframed opacity multiplier (undefined = 1);
 * it is reported separately so callers keep owning the opacity product.
 */
export interface AnimatedLayerTransform {
  /** Center X, normalized 0..1 of canvas width (may leave 0..1 — layers
   *  can be dragged partially off-canvas). */
  x: number;
  /** Center Y, normalized 0..1 of canvas height. */
  y: number;
  scale: number;
  rotationDeg: number;
  opacityFactor?: number;
}

export interface PinResolveContext {
  /**
   * Clip-relative playback time (ms). `undefined` means a static
   * context — no keyframes and no motion are evaluated, matching
   * evaluateScene's `timeMs === undefined` contract and the canvas's
   * no-clock mode.
   */
  clipTimeMs?: number;
  /** The page's authored duration (ms) — progress-keyed motion effects
   *  span it. Defaults to the 5s fallback the evaluator uses. */
  pageDurationMs?: number;
  /** Viewport in pixels — pin math runs in pixel space so rotation is
   *  aspect-correct on non-square canvases. */
  viewport: { width: number; height: number };
  /** All page layers by id — pin target lookup AND recursion context. */
  layersById?: ReadonlyMap<string, CreatorLayer>;
  /** Cycle guard — layer ids already on the resolution stack. */
  visited?: ReadonlySet<string>;
}

type LayerKeyframe = NonNullable<CreatorLayer['keyframes']>[number];

// ── Animated transform resolution ───────────────────────────────────

/**
 * Resolve a layer's transform at `ctx.clipTimeMs`: authored transform +
 * keyframe interpolation + media motion effect + (when `layer.pin` is
 * set and its target resolves) the object-pin placement.
 *
 * Pure function — safe inside useMemo, the scene evaluator, and export
 * serialization. Never throws on malformed pins; a missing target or a
 * pin cycle falls back to the layer's own animated transform.
 */
export function resolveAnimatedTransform(
  layer: CreatorLayer,
  ctx: PinResolveContext,
): AnimatedLayerTransform {
  // Keyframes are authored in clip-relative ms and only evaluate when a
  // clock exists — the same gate evaluateScene/LayerRenderer use.
  const keyframed =
    ctx.clipTimeMs !== undefined && layer.keyframes && layer.keyframes.length > 0
      ? evaluateAllKeyframes(layer.keyframes, ctx.clipTimeMs)
      : null;

  let scale = keyframed?.scale ?? layer.scale;
  let rotationDeg = keyframed?.rotation ?? layer.rotation;
  // `positionX` wins over the legacy X-only `position` track; `positionY`
  // drives the vertical axis — identical precedence to the evaluator.
  let x = keyframed?.positionX ?? keyframed?.position ?? layer.x;
  let y = keyframed?.positionY ?? layer.y;

  // Motion effect — the animated transform overlay for media layers.
  // dx/dy are kept SEPARATE from x/y: position keyframes are pin-owned
  // (discarded while pinned) but the motion overlay is the layer's own
  // relative wobble and composes on top of the pin placement.
  let motionDX = 0;
  let motionDY = 0;
  if (layer.type === 'media' && ctx.clipTimeMs !== undefined) {
    const motion = evaluateMotionEffect(
      layer.payload.motionEffect,
      ctx.clipTimeMs,
      motionClipDurationMs(layer.payload, ctx.pageDurationMs ?? 5000),
      layer.id,
    );
    motionDX = motion.dx;
    motionDY = motion.dy;
    scale *= motion.scale;
    rotationDeg += motion.rotationDeg;
  }

  const opacityFactor = keyframed?.opacity;
  const unpinned: AnimatedLayerTransform = {
    x: x + motionDX,
    y: y + motionDY,
    scale,
    rotationDeg,
    opacityFactor,
  };

  const pin = layer.pin;
  if (!pin || !ctx.layersById) return unpinned;
  const target = ctx.layersById.get(pin.layerId);
  // Missing target, self-pin, or a cycle → authored fallback. The
  // evaluator decides visibility separately (a hidden/invisible target
  // drops the pinned layer there, not here).
  if (!target || target.id === layer.id || ctx.visited?.has(target.id)) {
    return unpinned;
  }
  const visited = new Set(ctx.visited ?? []);
  visited.add(layer.id);
  const targetTransform = resolveAnimatedTransform(target, { ...ctx, visited });
  const placed = pinPlacement(layer, target, targetTransform, scale, rotationDeg, motionDX, motionDY, ctx.viewport);
  if (!placed) return unpinned;
  return { ...placed, opacityFactor };
}

// ── Pin placement math ──────────────────────────────────────────────

/**
 * Compute the pinned layer's transform from the target's resolved
 * transform. Runs the anchor offset through the target's rendered box
 * (scale + clockwise rotation about the target centre) in pixel space.
 */
function pinPlacement(
  layer: CreatorLayer,
  target: CreatorLayer,
  targetTransform: AnimatedLayerTransform,
  ownScale: number,
  ownRotationDeg: number,
  motionDX: number,
  motionDY: number,
  viewport: { width: number; height: number },
): AnimatedLayerTransform | null {
  const pin = layer.pin;
  if (!pin) return null;
  const vw = viewport.width;
  const vh = viewport.height;
  if (!(vw > 0) || !(vh > 0)) return null;

  const tScale = targetTransform.scale;
  // Anchor offset inside the target's local (unrotated) box, in px.
  // target.width/height are canvas fractions — × viewport px × rendered
  // scale gives the on-screen half-extents the anchor sweeps.
  const ox = (pin.anchor.x - 0.5) * target.width * vw * tScale;
  const oy = (pin.anchor.y - 0.5) * target.height * vh * tScale;
  // RN `rotate(deg)` is clockwise in y-down space:
  //   x' = x·cosθ − y·sinθ,  y' = x·sinθ + y·cosθ
  const rad = (targetTransform.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = ox * cos - oy * sin;
  const ry = ox * sin + oy * cos;
  const cx = targetTransform.x * vw + rx;
  const cy = targetTransform.y * vh + ry;

  // The sticker inherits the target's scale CHANGE from authored rest —
  // not the absolute scale — so a pre-scaled target doesn't inflate it.
  const restScale = Math.abs(target.scale) > 1e-6 ? target.scale : 1;
  const scale = ownScale * (tScale / restScale);
  // Rotation inherits only the target's animated DELTA from authored
  // rest — a statically rotated photo keeps stickers screen-upright.
  const rotationDeg = ownRotationDeg + (targetTransform.rotationDeg - target.rotation);

  return {
    x: cx / vw + motionDX,
    y: cy / vh + motionDY,
    scale,
    rotationDeg,
  };
}

// ── Anchor picking ──────────────────────────────────────────────────

/**
 * Map a canvas-space drop point (normalized coords — the dragged
 * layer's centre at release) into the target's local anchor space.
 * Inverse of pinPlacement: un-rotate and un-scale the offset from the
 * target centre, then normalize into the target's box. Points outside
 * the box clamp to its edges (schema anchors are 0..1).
 */
export function anchorFromCanvasPoint(
  target: CreatorLayer,
  point: { x: number; y: number },
  ctx: PinResolveContext,
): PinAnchor {
  const t = resolveAnimatedTransform(target, ctx);
  const vw = ctx.viewport.width;
  const vh = ctx.viewport.height;
  if (!(vw > 0) || !(vh > 0)) return { x: 0.5, y: 0.5 };

  // Offset from the target centre in px, then into the target's local
  // (unrotated) frame — inverse of the clockwise rotation above.
  const dx = point.x * vw - t.x * vw;
  const dy = point.y * vh - t.y * vh;
  const rad = (-t.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;

  // Anchor is normalized across the FULL rendered box: local offset ÷
  // full extent + 0.5. (Dividing by the half-extent would double the
  // offset and pin everything toward the edges.)
  const fullW = target.width * vw * t.scale;
  const fullH = target.height * vh * t.scale;
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  return {
    x: fullW > 1e-6 ? clamp01(lx / fullW + 0.5) : 0.5,
    y: fullH > 1e-6 ? clamp01(ly / fullH + 0.5) : 0.5,
  };
}

// ── Export transforms ───────────────────────────────────────────────

/** Sample step for pin→keyframe compilation (ms). */
export const PIN_KEYFRAME_SAMPLE_MS = 100;

/** Fallback clip duration when a page carries no authored durationMs —
 *  the same 5s default the evaluator and serializers use. */
const DEFAULT_CLIP_DURATION_MS = 5000;

function pageLayersById(page: CreatorDocument['pages'][number]): Map<string, CreatorLayer> {
  return new Map(page.layers.map((l) => [l.id, l]));
}

function pinContextForPage(
  document: CreatorDocument,
  page: CreatorDocument['pages'][number],
  clipTimeMs: number | undefined,
): PinResolveContext {
  return {
    clipTimeMs,
    pageDurationMs: page.durationMs,
    // Pixel-proportional viewport: aspectRatio:1 preserves true angles
    // for the rotation math without needing output pixels here.
    viewport: { width: document.canvas.aspectRatio || 1, height: 1 },
    layersById: pageLayersById(page),
  };
}

/**
 * Compile every `pin` on a document's pages into sampled keyframe
 * tracks. The derived document is self-contained: each pinned layer's
 * transform keyframes (positionX/positionY/scale/rotation) are replaced
 * by dense absolute samples of the fully-resolved pinned transform —
 * own keyframes, motion, and pin all composed — while the authored
 * opacity track is preserved untouched.
 *
 * Used where a renderer honors keyframes but not `pin`:
 *   - publish serialization → backend compositionRenderer
 *   - full-document native video export → ThryftMediaExport
 *
 * The stored draft keeps `pin` untouched — this is a render-contract
 * transform applied to a derived copy, never the working document.
 */
export function compilePinsToKeyframes(document: CreatorDocument): CreatorDocument {
  let changed = false;
  const pages = document.pages.map((page) => {
    const durationMs = page.durationMs ?? DEFAULT_CLIP_DURATION_MS;
    const ctx = pinContextForPage(document, page, 0);
    const layers = page.layers.map((layer) => {
      if (!layer.pin) return layer;
      const samples = Math.max(1, Math.ceil(durationMs / PIN_KEYFRAME_SAMPLE_MS));
      const tracks: LayerKeyframe[] = [];
      for (let i = 0; i <= samples; i++) {
        const t = Math.min(durationMs, i * PIN_KEYFRAME_SAMPLE_MS);
        const placed = resolveAnimatedTransform(layer, { ...ctx, clipTimeMs: t });
        const stamp = `${layer.id}-pin-${i}`;
        tracks.push(
          { id: `${stamp}-px`, layerId: layer.id, property: 'positionX', timeMs: t, value: placed.x, easing: 'linear' },
          { id: `${stamp}-py`, layerId: layer.id, property: 'positionY', timeMs: t, value: placed.y, easing: 'linear' },
          { id: `${stamp}-s`, layerId: layer.id, property: 'scale', timeMs: t, value: placed.scale, easing: 'linear' },
          { id: `${stamp}-r`, layerId: layer.id, property: 'rotation', timeMs: t, value: placed.rotationDeg, easing: 'linear' },
        );
      }
      // Opacity is pin-independent — keep the authored track verbatim.
      const opacityTrack = (layer.keyframes ?? []).filter((k) => k.property === 'opacity');
      changed = true;
      return {
        ...layer,
        pin: undefined,
        keyframes: [...opacityTrack, ...tracks],
      } as CreatorLayer;
    });
    return { ...page, layers };
  });
  return changed ? { ...document, pages } : document;
}

/**
 * Bake pins into static transforms for still-image export. jsExportImage
 * (and the native snapshot path) draw each layer at its authored
 * x/y/scale/rotation with no time base — so the pinned layer's resolved
 * transform at the static rest pose is written into those fields and
 * `pin` is stripped from the derived copy.
 *
 * `pageId` scopes the bake to the exported page (documents may carry
 * several); other pages pass through untouched.
 */
export function bakePinsForStill(document: CreatorDocument, pageId?: string): CreatorDocument {
  let changed = false;
  const pages = document.pages.map((page) => {
    if (pageId !== undefined && page.id !== pageId) return page;
    const ctx = pinContextForPage(document, page, undefined);
    const layers = page.layers.map((layer) => {
      if (!layer.pin) return layer;
      const placed = resolveAnimatedTransform(layer, ctx);
      changed = true;
      return {
        ...layer,
        pin: undefined,
        x: placed.x,
        y: placed.y,
        scale: placed.scale,
        rotation: placed.rotationDeg,
      } as CreatorLayer;
    });
    return { ...page, layers };
  });
  return changed ? { ...document, pages } : document;
}
