/**
 * EffectEvaluator — converts an effect stack into renderable parameters.
 *
 * Takes an ordered list of effect nodes (from either the new EffectTypes
 * EffectNode union or the composition.ts EffectNode schema) and compiles
 * them through the canonical colour pipeline (colorPipeline) into a single
 * `CompiledEffects`:
 *   - colorOps: ordered colour ops, baked to a 3D LUT for GPU rendering
 *   - blurRadius: Gaussian blur radius in pixels
 *   - vignette / grain / sharpness: spatial parameters for the develop shader
 *
 * The same compiler feeds the RN preview, the JS export, and the backend
 * renderer, so every surface produces the same pixels.
 *
 * Per AGENTS.md §11: no CSS filter strings in the production path. Every
 * effect is expressed as real render data that Skia can execute on the GPU.
 */
import type {
  EffectNode as NativeEffectNode,
  AdjustNode,
} from '../../../../../packages/domain/creatorEffectTypes';
import type { EffectNode as CompositionEffectNode } from '../projectStore/composition';
import {
  compileEffectStack,
  type ColorOp,
  type CompiledEffects,
  type EffectNodeLike,
} from '../../../../modules/thryft-media-export/src/colorPipeline';

// ── Result type ─────────────────────────────────────────────────────

/** The evaluated render-ready form: the compiled pipeline plus nothing else. */
export interface EvaluatedEffect {
  compiled: CompiledEffects;
}

// ── Intensity / segment merging ─────────────────────────────────────

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function isIdentityOp(op: ColorOp): boolean {
  switch (op.type) {
    case 'matrix':
      return op.matrix.length === 20 &&
        op.matrix.every((v, i) => Math.abs(v - [1,0,0,0,0,0,1,0,0,0,0,0,1,0,0,0,0,0,1,0][i]!) < 1e-6);
    case 'adjust':
      return op.exposure === 0 && op.contrast === 0 && op.highlights === 0 &&
        op.shadows === 0 && op.saturation === 0 && op.vibrance === 0 &&
        op.temperature === 0 && op.tint === 0 && op.fade === 0;
    case 'curves':
      return !op.master && !op.r && !op.g && !op.b;
    case 'lut':
      // A baked 3-D LUT carries packed lattice bytes — it is a real colour
      // op by construction (the baker only emits it for non-identity
      // recipes), so it never collapses to the identity stack.
      return false;
    case 'mix':
      return op.amount <= 0 || op.ops.every(isIdentityOp);
  }
}

function makeCompiled(
  ops: ColorOp[],
  blurRadius: number,
  sharpness: number,
  vignette: number,
  grain: number,
): CompiledEffects {
  const meaningful = ops.filter((o) => !isIdentityOp(o));
  const isColorIdentity = meaningful.length === 0;
  return {
    colorOps: meaningful,
    isColorIdentity,
    blurRadius,
    sharpness: clamp01(sharpness),
    vignette: clamp01(vignette),
    grain: clamp01(grain),
    lutKey: isColorIdentity ? 'identity' : JSON.stringify(meaningful, (k, v: unknown) => {
      // `lut` payloads are ~100KB+ of base64 — the cache key only needs
      // identity, so hash the content (FNV-1a) rather than embedding it.
      if (k === 'data' && typeof v === 'string') {
        let h = 2166136261;
        for (let i = 0; i < v.length; i++) {
          h ^= v.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        return `#b64:${v.length}:${(h >>> 0).toString(36)}`;
      }
      return v;
    }),
  };
}

/**
 * Scale a compiled stack by an intensity (0..1). Colour ops are wrapped in
 * a `mix` (blend input ↔ graded output — for a pure matrix stack this is
 * exactly the legacy interpolateMatrix); spatial values multiply.
 */
function scaleCompiled(c: CompiledEffects, intensity: number): CompiledEffects {
  const t = clamp01(intensity);
  if (t >= 1) return c;
  const ops: ColorOp[] = c.colorOps.length > 0
    ? [{ type: 'mix', amount: t, ops: c.colorOps }]
    : [];
  return makeCompiled(
    ops,
    c.blurRadius * t,
    c.sharpness * t,
    c.vignette * t,
    c.grain * t,
  );
}

/**
 * Merge independently-compiled segments (e.g. clip effects + adjustment
 * layer effects, each with its own intensity). Colour ops concatenate in
 * order — the composed grade. Blur takes the max; vignette, grain, and
 * sharpness sum (clamped to 0..1).
 */
export function mergeCompiledStacks(segments: CompiledEffects[]): CompiledEffects {
  const ops: ColorOp[] = [];
  let blurRadius = 0;
  let sharpness = 0;
  let vignette = 0;
  let grain = 0;
  for (const seg of segments) {
    ops.push(...seg.colorOps);
    blurRadius = Math.max(blurRadius, seg.blurRadius);
    sharpness += seg.sharpness;
    vignette += seg.vignette;
    grain += seg.grain;
  }
  return makeCompiled(ops, blurRadius, sharpness, vignette, grain);
}

// ── EffectTypes stack evaluation ────────────────────────────────────

/** Convert a native EffectTypes node into a pipeline node list. */
function nativeToPipeline(node: NativeEffectNode): EffectNodeLike[] {
  switch (node.type) {
    case 'adjust': {
      const { type: _t, ...fields } = node;
      return [{ type: 'adjust', ...fields }];
    }
    case 'matrix':
      // Native matrix nodes carry a 4×5 — expressed as a recipe-level
      // matrix inside a unit filter so they compose like other colour ops.
      return [{ type: 'filter', id: '__matrix__', amount: 1,
        recipe: [{ type: 'matrix', matrix: [...node.matrix] }] }];
    case 'curves':
      return [{ type: 'filter', id: '__curves__', amount: 1,
        recipe: [{ type: 'curves',
          master: node.master, r: node.r, g: node.g, b: node.b }] }];
    case 'blur':
      return [{ type: 'blur', radius: node.radius }];
    case 'grain':
      // Grain has no top-level EffectNodeLike — fold via a unit recipe.
      return [{ type: 'filter', id: '__grain__', amount: 1,
        recipe: [{ type: 'grain', amount: node.amount }] }];
    case 'lut':
      // Inline tables (size + base64 data, as carried by the
      // binary-derived IG recipes) fold through a unit recipe.
      // assetId-only LUTs have no provider yet — fail closed to
      // identity rather than silently mis-grading.
      return node.data && node.size
        ? [{ type: 'filter', id: '__lut__', amount: node.amount ?? 1,
            recipe: [{ type: 'lut', size: node.size, data: node.data }] }]
        : [];
    case 'mask':
      // Children evaluate flat; the mask itself is applied by the Skia
      // Mask component at render time.
      return node.children.flatMap(nativeToPipeline);
    default:
      return [];
  }
}

/**
 * Evaluate an effect stack (from the new EffectTypes) into renderable
 * parameters.
 *
 * @param stack      The ordered list of effect nodes.
 * @param intensity  Overall blend strength (0..1). At 0, no effect is
 *                   applied; at 1, the full effect is applied.
 */
export function evaluateEffectStack(
  stack: NativeEffectNode[],
  intensity: number,
): EvaluatedEffect {
  if (!stack || stack.length === 0) {
    return { compiled: compileEffectStack(undefined) };
  }
  const pipeline = stack.flatMap(nativeToPipeline);
  return { compiled: scaleCompiled(compileEffectStack(pipeline), intensity) };
}

// ── Composition stack evaluation ────────────────────────────────────

/**
 * Evaluate a composition.ts EffectNode stack (the schema-level effect
 * nodes stored in the media layer's `effects` field) through the
 * canonical pipeline.
 */
export function evaluateCompositionEffectStack(
  stack: CompositionEffectNode[],
  intensity: number,
): EvaluatedEffect {
  if (!stack || stack.length === 0) {
    return { compiled: compileEffectStack(undefined) };
  }
  return {
    compiled: scaleCompiled(compileEffectStack(stack as EffectNodeLike[]), intensity),
  };
}

/**
 * Evaluate a segmented stack (clip + adjustment layers, each with its own
 * intensity) into one compiled pipeline.
 */
export function evaluateSegmentedEffectStack(
  segments: ReadonlyArray<{ effects: CompositionEffectNode[]; intensity: number }>,
): EvaluatedEffect {
  const compiled = segments.map((s) =>
    scaleCompiled(compileEffectStack(s.effects as EffectNodeLike[]), s.intensity),
  );
  return { compiled: mergeCompiledStacks(compiled) };
}
