/**
 * motionEffects — the animated-transform "Motion" family for media layers.
 *
 * Techniques are re-implemented from the published video-movement grammar
 * (IG `video_*.iglu` / `handheld`/`zoom_blur`/`wide_angle` scripts): the IG
 * originals are per-pixel UV distortions — handheld is a radial spin-blur
 * stack, swerve is a Catmull-Rom sampling-window sweep, grid_zoom tiles the
 * frame into a 3×3 grid, roulette is a wrapping horizontal scroll. What the
 * eye actually reads in every one of them is an animated camera transform:
 * a wobble, a sway, a zoom pulse, a settling rotation. This module
 * expresses exactly that — a pure transform overlay on the media layer —
 * so every renderer can honour it:
 *
 *   - the editor canvas and the preview/viewer path compose it with the
 *     layer's authored/keyframed transform (translate + scale + rotate),
 *   - the backend video renderer samples this same evaluator once per
 *     output frame and emits staircase FFmpeg expressions — frame-exact
 *     parity with the preview, no shader port needed,
 *   - still/image export renders the rest frame: every effect is defined
 *     to be at (or negligibly near) its rest pose at t = 0, so a flattened
 *     still is indistinguishable from the effect's first frame. That is
 *     the documented degrade — motion needs a moving canvas; a JPEG
 *     cannot wobble. `handheld` keeps a permanent +2% overscan pad (its
 *     wobble must never expose the canvas edge), so its rest frame is a
 *     2% tighter crop — visible in stills, harmless.
 *
 * `grid-zoom` is the one member of this family that is NOT a transform:
 * the iglu (`video_grid_zoom`) tiles the frame into a 3×3 grid and zooms
 * into the centre cell — a layout effect. Now that `payload.gridLayout`
 * exists, the preset resolves as a synthetic 3×3 grid evaluated through
 * the shared `gridLayout` module (scene evaluator → repeat-tile Skia
 * preview → FFmpeg xstack+crop export) — see `gridLayout.ts`'s
 * `gridZoomPatternScale`. Its transform overlay is therefore IDENTITY:
 * the iglu applies no layer transform, and the tiling carries the beat.
 *
 * This module is intentionally PURE TypeScript with ZERO imports — the same
 * file is vendored verbatim into `backend/api/src/lib/media/motionEffects.ts`
 * and a mirror test asserts the two copies never drift. Do not add imports.
 */

// ── Vocabulary ──────────────────────────────────────────────────────

/**
 * The authored motion-effect ids persisted on
 * `mediaLayer.payload.motionEffect.id`. Absent field = no motion; 'none'
 * is never written (the field is simply omitted). Unknown ids normalize to
 * undefined so a document written by a newer build degrades to a still
 * layer rather than failing to render.
 */
export const MOTION_EFFECT_IDS = [
  'handheld',
  'zoom-blur',
  'swerve',
  'roulette',
  'ken-burns',
  'grid-zoom',
] as const;
export type MotionEffectId = (typeof MOTION_EFFECT_IDS)[number];

/** The authored payload shape — `payload.motionEffect`. */
export interface MotionEffect {
  id: MotionEffectId;
  /** Effect strength 0..1; 1 is the authored default. */
  intensity: number;
}

/**
 * Defensive parse of a serialized `motionEffect` field. Returns undefined
 * for anything that is not a known id — forward-compatible values degrade
 * to no motion on every renderer.
 */
export function normalizeMotionEffect(raw: unknown): MotionEffect | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const id = (raw as { id?: unknown }).id;
  if (typeof id !== 'string' || !(MOTION_EFFECT_IDS as readonly string[]).includes(id)) {
    return undefined;
  }
  const intensity = (raw as { intensity?: unknown }).intensity;
  return {
    id: id as MotionEffectId,
    intensity:
      typeof intensity === 'number' && Number.isFinite(intensity)
        ? Math.max(0, Math.min(1, intensity))
        : 1,
  };
}

// ── Resolved transform ──────────────────────────────────────────────

/**
 * The motion overlay's transform delta at a given time, composed
 * multiplicatively/additively onto the layer's resolved transform:
 *
 *   x' = x + dx · viewportWidth      y' = y + dy · viewportHeight
 *   scale' = scale · m.scale         rotation' = rotation + rotationDeg
 *
 * dx/dy are normalized viewport fractions (the same unit space as
 * layer.x/y), so the overlay is resolution-independent.
 */
export interface MotionTransform {
  dx: number;
  dy: number;
  scale: number;
  rotationDeg: number;
}

export const IDENTITY_MOTION: MotionTransform = {
  dx: 0,
  dy: 0,
  scale: 1,
  rotationDeg: 0,
};

// ── Duration ────────────────────────────────────────────────────────

/**
 * The clip-relative window a progress-keyed motion effect spans, in ms.
 *
 * For video layers this is the OUTPUT window — the trimmed source window
 * divided by playback speed — matching the keyframe/clipTimeMs basis the
 * playback clock and the exporter both use (freeze frames / speed curves /
 * reverse stretch it further; those paths pass their computed output
 * duration themselves). For image layers the page's authored duration is
 * the window.
 */
export function motionClipDurationMs(
  payload: {
    mediaType?: string;
    trimStartMs?: number;
    trimEndMs?: number;
    videoDurationMs?: number | null;
    speed?: number;
  } | null | undefined,
  fallbackDurationMs: number,
): number {
  if (!payload || payload.mediaType !== 'video') {
    return Math.max(1, fallbackDurationMs);
  }
  const trimStart = Math.max(0, payload.trimStartMs ?? 0);
  const sourceEnd =
    payload.trimEndMs !== undefined && payload.trimEndMs > trimStart
      ? payload.trimEndMs
      : (payload.videoDurationMs ?? 0);
  const window = sourceEnd - trimStart;
  if (window <= 0) return Math.max(1, fallbackDurationMs);
  const speed = Math.max(0.25, Math.min(4, payload.speed ?? 1));
  return Math.max(1, window / speed);
}

// ── Deterministic seeding ───────────────────────────────────────────

/**
 * FNV-1a over the layer id — the organic effects derive their phases from
 * it, so a given layer always performs the same wobble on every renderer
 * (preview frames and FFmpeg staircase samples evaluate the same curve).
 */
function hashSeed(key: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic per-effect random stream in [0,1) — LCG over the seed. */
function seededUnit(seed: number, index: number): number {
  let h = (seed + index * 0x9e3779b9) >>> 0;
  h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

const TAU = Math.PI * 2;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Piecewise-smooth keyframed track: smoothstep between neighbouring
 *  (p, value) keys — the cheap deterministic cousin of the iglu
 *  Catmull-Rom sweeps, identical on every platform. */
function keyTrack(p: number, keys: ReadonlyArray<readonly [number, number]>): number {
  if (keys.length === 0) return 0;
  if (p <= keys[0]![0]) return keys[0]![1];
  const last = keys[keys.length - 1]!;
  if (p >= last[0]) return last[1];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]!;
    const b = keys[i + 1]!;
    if (p >= a[0] && p <= b[0]) {
      const t = smoothstep(a[0], b[0], p);
      return mix(a[1], b[1], t);
    }
  }
  return last[1];
}

// ── Per-effect curves ───────────────────────────────────────────────
//
// Every curve is authored to be the IDENTITY at t = 0 — the still-export
// contract: a flattened frame carries the rest pose, so publishing a
// motion-effected still is never a visual regression. Progress-keyed
// effects also return to identity at p = 1 except ken-burns, whose
// one-way drift is the authored grammar of the effect (a looped preview
// restarts it).

/**
 * handheld — the signature "handheld cam" wobble. Procedural camera
 * shake: translate + rotate + a breathing scale, composed from summed
 * sines at incommensurate frequencies so the motion never visibly loops.
 * Phases come from the layer seed → deterministic per layer. The raw sum
 * is re-centred on its t = 0 value so the first frame is identity.
 */
function evalHandheld(tSec: number, seed: number): MotionTransform {
  const phase = (i: number) => seededUnit(seed, i) * TAU;
  const wob = (base: number, s: number) => {
    const raw =
      0.55 * Math.sin(TAU * 0.9 * s + phase(base)) +
      0.30 * Math.sin(TAU * 2.3 * s + phase(base + 1)) +
      0.15 * Math.sin(TAU * 5.1 * s + phase(base + 2));
    return raw;
  };
  const rot = (s: number) =>
    0.6 * Math.sin(TAU * 0.7 * s + phase(6)) +
    0.4 * Math.sin(TAU * 1.9 * s + phase(7));
  const breathe = (s: number) => Math.sin(TAU * 0.35 * s + phase(8));
  return {
    // ~0.9% of the viewport of lateral travel each axis.
    dx: 0.009 * (wob(0, tSec) - wob(0, 0)),
    dy: 0.009 * (wob(3, tSec) - wob(3, 0)),
    rotationDeg: 0.6 * (rot(tSec) - rot(0)),
    // +2% pad keeps the frame covered through the wobble — the iglu
    // scales past the crop for the same reason.
    scale: 1.02 + 0.004 * breathe(tSec),
  };
}

/**
 * zoom-blur — the radial-burst read of the iglu zoom_blur passes: three
 * beat-synced zoom "thumps" across the clip (fast attack, softer release),
 * transform-only — the radial blur smear itself is a pixel effect this
 * family deliberately does not fake.
 */
function evalZoomBlur(p: number): MotionTransform {
  const beats = 3;
  const u = p * beats - Math.floor(p * beats);
  // sin(πu): 0→peak→0 inside each beat; ^0.8 quickens the attack.
  const pulse = Math.pow(Math.sin(Math.PI * u), 0.8);
  return { dx: 0, dy: 0, scale: 1 + 0.16 * pulse, rotationDeg: 0 };
}

/**
 * swerve — the iglu `video_swerve` intro condensed to transform space
 * (fixedIntro ~667 ms, linear): the frame zooms OUT from ~2.4× while the
 * Catmull-Rom sampling-window sweep swings it off-centre and back and a
 * rotation kick runs −4° → +13.6° → 0. The whole move plays inside the
 * clip's first quarter — the iglu compresses its spline into the first
 * ~22% — then rests for a clean loop. t = 0 holds identity briefly (the
 * still-export rest-pose contract) before the surge lands.
 */
function evalSwerve(p: number): MotionTransform {
  return {
    dx: keyTrack(p, [
      [0, 0], [0.05, -0.14], [0.12, 0.07], [0.2, -0.02], [0.25, 0], [1, 0],
    ]),
    dy: keyTrack(p, [
      [0, 0], [0.05, -0.1], [0.12, 0.04], [0.2, 0], [1, 0],
    ]),
    rotationDeg: keyTrack(p, [
      [0, 0], [0.05, -4], [0.09, 13.6], [0.24, 0], [1, 0],
    ]),
    scale: keyTrack(p, [
      [0, 1], [0.06, 2.4], [0.25, 1], [1, 1],
    ]),
  };
}

/**
 * roulette — the slot-machine read of the iglu wrap-scroll (fixedIntro
 * ~1.5 s, quarticOut): a horizontal shake — three sideways crossings
 * under a decaying envelope — with a small settling tilt. The iglu
 * scrolls the frame horizontally six wraps with a directional smear;
 * wrap-around tiling is a pixel effect, so the transform carries the
 * shake its eye reads. Front-loaded like the source intro: the move
 * lands by ~40% of the clip and rests.
 */
function evalRoulette(p: number): MotionTransform {
  const q = clamp01(p / 0.4);
  const decay = Math.pow(1 - q, 1.6);
  const wobble = Math.sin(TAU * 3 * q);
  return {
    dx: 0.05 * wobble * decay,
    dy: 0,
    scale: 1 + 0.03 * Math.abs(wobble) * decay,
    rotationDeg: 3 * wobble * decay,
  };
}

/**
 * ken-burns — the ubiquitous still-photo drift-zoom: a slow ease-in-out
 * push to ~1.12× wandering toward a seeded corner. One-way by grammar —
 * the loop restart is the authored read.
 */
function evalKenBurns(p: number, seed: number): MotionTransform {
  const e = smoothstep(0, 1, p);
  // Seeded drift direction, each axis in [-1,1].
  const dirX = seededUnit(seed, 0) * 2 - 1;
  const dirY = seededUnit(seed, 1) * 2 - 1;
  return {
    dx: dirX * 0.03 * e,
    dy: dirY * 0.02 * e,
    scale: 1 + 0.12 * e,
    rotationDeg: 0,
  };
}

/**
 * grid-zoom — IDENTITY transform: the iglu tiles the frame into a 3×3
 * grid and zooms into the centre cell, a renderer-level layout, not a
 * transform. The preset resolves as a synthetic `gridLayout` (size 3,
 * `gridZoomPatternScale` envelope — fixedIntro 750 ms exponentialInOut)
 * in the scene evaluator; keeping the transform at rest avoids a
 * double-zoom on top of the real tiling.
 */
function evalGridZoom(_p: number): MotionTransform {
  return IDENTITY_MOTION;
}

// ── Evaluation ──────────────────────────────────────────────────────

/**
 * Evaluate a motion effect at `clipTimeMs` (clip-relative ms — the same
 * time base keyframe tracks evaluate on) over a clip window of
 * `durationMs` (`motionClipDurationMs`). `seedKey` is the layer id — the
 * deterministic source of the organic effects' phases.
 *
 * Pure: same inputs → same output, on every renderer.
 */
export function evaluateMotionEffect(
  effect: { id?: string; intensity?: number } | null | undefined,
  clipTimeMs: number,
  durationMs: number,
  seedKey = '',
): MotionTransform {
  const normalized = normalizeMotionEffect(effect);
  if (!normalized || normalized.intensity <= 0) return IDENTITY_MOTION;
  const i = normalized.intensity;
  const seed = hashSeed(seedKey);
  const p = durationMs > 0 ? clamp01(clipTimeMs / durationMs) : 0;
  const tSec = Math.max(0, clipTimeMs) / 1000;

  let raw: MotionTransform;
  switch (normalized.id) {
    case 'handheld':
      raw = evalHandheld(tSec, seed);
      break;
    case 'zoom-blur':
      raw = evalZoomBlur(p);
      break;
    case 'swerve':
      raw = evalSwerve(p);
      break;
    case 'roulette':
      raw = evalRoulette(p);
      break;
    case 'ken-burns':
      raw = evalKenBurns(p, seed);
      break;
    case 'grid-zoom':
      raw = evalGridZoom(p);
      break;
    default:
      return IDENTITY_MOTION;
  }

  // Intensity eases every channel toward identity: translations and
  // rotation scale linearly, scale eases toward 1.
  return {
    dx: raw.dx * i,
    dy: raw.dy * i,
    scale: 1 + (raw.scale - 1) * i,
    rotationDeg: raw.rotationDeg * i,
  };
}
