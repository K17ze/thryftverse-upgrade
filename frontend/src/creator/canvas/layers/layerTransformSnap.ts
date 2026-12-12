// ── Transform snap math ────────────────────────────────────────────
// Pure, worklet-safe constraint/snap functions shared by the layer
// gestures and selection handles.
//
// The hysteresis shape mirrors Looksery's touch detectors
// (com.looksery.sdk.touch): RotateGestureDetector only begins after 3°
// of accumulated twist (ROTATE_SLOP) yet stays active through sub-0.25°
// per-frame noise (ROTATE_EPSILON) — an asymmetric enter/exit pair that
// keeps a captured state from flickering at its band edge. The detent
// and the drag-guide snap below use the same asymmetry.

import { ROTATION_SNAP_DEG, SAFE_MARGIN, SMART_GUIDE_THRESHOLD_PX, SNAP_THRESHOLD } from './layerGeometry';

export const SCALE_MIN = 0.2;
export const SCALE_MAX = 5;

/** Hard scale bound — used on commit and by the 1:1 corner handles. */
export function clampScale(scale: number): number {
  'worklet';
  return Math.max(SCALE_MIN, Math.min(SCALE_MAX, scale));
}

// Pinch overshoot: past the bounds the layer still trails the fingers a
// little — 35% of over-travel, capped at 15% of the bound — then the
// commit clamp springs it back. An elastic edge instead of a dead stop.
const SCALE_OVERSHOOT_RATIO = 0.35;
const SCALE_OVERSHOOT_CAP = 0.15;
export function applyScaleConstraint(scale: number): number {
  'worklet';
  if (scale > SCALE_MAX) return SCALE_MAX + Math.min((scale - SCALE_MAX) * SCALE_OVERSHOOT_RATIO, SCALE_MAX * SCALE_OVERSHOOT_CAP);
  if (scale < SCALE_MIN) return SCALE_MIN - Math.min((SCALE_MIN - scale) * SCALE_OVERSHOOT_RATIO, SCALE_MIN * SCALE_OVERSHOOT_CAP);
  return scale;
}

export type ScaleSnapTargetName = 'fit-frame' | 'fit-safe-area' | 'original'
  | 'frame-left' | 'frame-right' | 'frame-top' | 'frame-bottom';

export interface ScaleSnapTarget {
  name: ScaleSnapTargetName;
  scale: number;
}

export interface ScaleSnapGeometry {
  width: number;
  height: number;
  canvasWidth: number;
  canvasHeight: number;
  centerX: number;
  centerY: number;
}

/** The named sizes a compositor can reasonably aim for on release. */
export function getScaleSnapTargets(geometry: ScaleSnapGeometry): ScaleSnapTarget[] {
  'worklet';
  const { width, height, canvasWidth, canvasHeight, centerX, centerY } = geometry;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0
    || !Number.isFinite(canvasWidth) || !Number.isFinite(canvasHeight)
    || canvasWidth <= 0 || canvasHeight <= 0) return [];

  const targets: ScaleSnapTarget[] = [];
  const add = (name: ScaleSnapTargetName, scale: number) => {
    if (!Number.isFinite(scale) || scale < SCALE_MIN || scale > SCALE_MAX) return;
    // A centred square has the same frame-edge and fit target. Keep one
    // canonical target so release selection cannot choose two names at once.
    if (targets.some((target) => target.scale === scale)) return;
    targets.push({ name, scale });
  };
  const safeExtent = 1 - SAFE_MARGIN * 2;
  const widthPx = width * canvasWidth;
  const heightPx = height * canvasHeight;

  add('fit-frame', Math.min(1 / width, 1 / height));
  add('fit-safe-area', Math.min(safeExtent / width, safeExtent / height));
  add('original', 1);
  add('frame-left', (2 * centerX) / widthPx);
  add('frame-right', (2 * (canvasWidth - centerX)) / widthPx);
  add('frame-top', (2 * centerY) / heightPx);
  add('frame-bottom', (2 * (canvasHeight - centerY)) / heightPx);
  return targets;
}

/**
 * End-only scale magnet. The distance is measured as induced movement of the
 * larger live edge in pixels, so a uniform scale cannot capture a target while
 * moving the other axis farther than the existing smart-guide band.
 */
export function snapScaleToTargets(
  desiredScale: number,
  geometry: ScaleSnapGeometry,
  originScale: number = desiredScale,
  allowSnap = true,
): { scale: number; target: ScaleSnapTarget | null } {
  'worklet';
  if (!allowSnap || desiredScale === originScale || Math.abs(desiredScale - originScale) <= SNAP_THRESHOLD
    || !Number.isFinite(desiredScale)) {
    return { scale: desiredScale, target: null };
  }
  const extentPx = Math.max(geometry.width * geometry.canvasWidth, geometry.height * geometry.canvasHeight) / 2;
  if (!Number.isFinite(extentPx) || extentPx <= 0) return { scale: desiredScale, target: null };

  let nearest: ScaleSnapTarget | null = null;
  let nearestDistance = SMART_GUIDE_THRESHOLD_PX;
  for (const target of getScaleSnapTargets(geometry)) {
    const distance = Math.abs(desiredScale - target.scale) * extentPx;
    if (distance < nearestDistance) {
      nearest = target;
      nearestDistance = distance;
    }
  }
  return nearest ? { scale: nearest.scale, target: nearest } : { scale: desiredScale, target: null };
}

// Release distance for a captured guide — twice the capture band, so a
// position hovering at the threshold can't flicker in/out of the snap.
export const SNAP_EXIT_PX = SMART_GUIDE_THRESHOLD_PX * 2;

/**
 * Axis snap with hysteresis. `capturedIndex` is the caller-held index of
 * the guide currently holding the position (-1 when free). While
 * captured, the position sticks to that guide until it strays beyond
 * `exitPx`; while free, the nearest guide inside `enterPx` captures.
 */
export function snapWithHysteresis(
  position: number,
  targets: readonly number[],
  capturedIndex: number,
  enterPx?: number,
  exitPx?: number,
): { position: number; capturedIndex: number } {
  'worklet';
  // The defaults resolve here, not in the parameter list: the UI-thread
  // worklet runtime evaluates parameter defaults before the closure
  // destructuring runs, so an imported module constant there is an
  // unresolvable global (ReferenceError). Body references see the
  // destructured closure, so `??` against the shared constant is safe
  // and keeps layerGeometry the single source.
  const enter = enterPx ?? SMART_GUIDE_THRESHOLD_PX;
  const exit = exitPx ?? SNAP_EXIT_PX;
  const held = targets[capturedIndex];
  if (held !== undefined && Math.abs(position - held) <= exit) {
    return { position: held, capturedIndex };
  }
  let captured = -1;
  let best = enter;
  for (let i = 0; i < targets.length; i++) {
    const distance = Math.abs(position - targets[i]);
    if (distance < best) { captured = i; best = distance; }
  }
  return captured < 0
    ? { position, capturedIndex: -1 }
    : { position: targets[captured], capturedIndex: captured };
}

// Live rotation detent — twist-angle magnetism near the 15° commit snap
// stops. Right angles pull hardest (ROTATION_DETENT_DEG, matching the
// original behaviour); the other 15° stops use a tighter band so the
// wheel doesn't feel sticky. Once captured, the stop holds until the raw
// angle strays past ROTATION_DETENT_EXIT_DEG.
export const ROTATION_DETENT_DEG = 3;
export const ROTATION_DETENT_MINOR_DEG = 2;
export const ROTATION_DETENT_EXIT_DEG = 6;

/**
 * Live rotation magnet. `capturedDeg` is the caller-held detent the twist
 * is parked on (NaN = free). Returns the detent angle in `captured` (NaN
 * when free) so the caller can persist it and tick a haptic on changes.
 * `rotation` is unnormalised — continuous with the gesture — so the
 * release snap still sees real input.
 */
export function applyRotationDetent(rawDeg: number, capturedDeg: number): { rotation: number; captured: number } {
  'worklet';
  if (!Number.isNaN(capturedDeg) && Math.abs(rawDeg - capturedDeg) <= ROTATION_DETENT_EXIT_DEG) {
    return { rotation: capturedDeg, captured: capturedDeg };
  }
  const nearest = Math.round(rawDeg / ROTATION_SNAP_DEG) * ROTATION_SNAP_DEG;
  const band = nearest % 90 === 0 ? ROTATION_DETENT_DEG : ROTATION_DETENT_MINOR_DEG;
  if (Math.abs(rawDeg - nearest) <= band) return { rotation: nearest, captured: nearest };
  return { rotation: rawDeg, captured: NaN };
}

// Capture band (degrees) applied to the 15° snap grid on gesture commit.
export const ROTATION_COMMIT_SNAP_DEG = 5;
