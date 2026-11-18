/**
 * speedCurve — the variable-speed ramping contract, shared by every renderer
 * that has to agree about what a curve means.
 *
 * This file is a vendored media contract: it is mirrored byte-identically into
 * `backend/api/src/lib/media/speedCurve.ts` (the `colorPipeline.ts` /
 * `brushGraph.ts` / `chromaKey.ts` / `transitionGraph.ts` pattern) and it has
 * zero imports, which is a requirement of that pattern, not a stylistic choice:
 * a mirrored file cannot import a sibling, because the backend resolves
 * `./sibling.js` while this tree resolves `./sibling`, and the mirror gate is a
 * byte comparison.
 *
 * Why the contract lives here rather than in a feature, or in the app tree at
 * all, is a measured answer, from the retained reference APKs
 * (docs/audits/2026-11-10-full-reference-parity/11-speed-curve-contract-and-export-divergence.md):
 * TikTok keeps a curve in its engine and SDK — `com.bytedance.ies.nle.editor_jni.NLECurveSpeedCalculator`,
 * `com.bytedance.ies.nle.editor_jni.SpeedConfig`, `com.ss.android.vesdk.VECurveSpeedUtils` — and only
 * adapters and view models in the editing surface (`aweme.shortvideo.cut.scene.CutVideoSpeedViewModel`,
 * `TimeSpeedModel*`). Instagram keeps the record and its control point in shared model and API-schema
 * packages (`com.instagram.common.clips.model.ClipSpeedCurve` + `ClipSpeedKeyPoint`,
 * `com.instagram.api.schemas.BaselSpeedInfo`, `com.instagram.unifieddatamodel.volumecurve.VolumeCurve` +
 * `VolumeCurvePoint`) and puts the curve *UI* and a timeline mutator in the feature
 * (`com.instagram.basel.postcapture.speedcurve.ui`, `creation.capture.quickcapture.util.speed.CustomSpeedCurveTimelinePtsMutator`).
 * Neither puts a curve record or a curve sampler inside a feature.
 *
 * What this file owns: the numeric bounds, the easing set, the record *shape*, and the sampling maths.
 * What it does not own: the validator. The document's Zod schema (`SpeedCurveSchema` in
 * `creator/core/projectStore/composition/layers.ts`) validates what gets persisted, is built from the
 * constants below, and carries a compile-time parity assertion against these types so the validator and
 * this shape cannot drift apart silently. `tsc` is that gate.
 *
 * The two floors, deliberately separate:
 *   - `SPEED_MIN` (0.25) is the floor of the scalar `speed` field — a constant rate the editor may set.
 *   - `FREEZE_SPEED` (0.01) is the floor a *curve point* may hold: the legal value an authored hold or
 *     near-still carries. A curve point may be slower than a scalar speed on purpose; the near-still is
 *     the point of the feature.
 * `averageSpeed` of a curve containing a `FREEZE_SPEED` point is therefore below `SPEED_MIN`, which is
 * correct arithmetic and is the part an exporter must not silently re-raise. `buildAtempoChain` in
 * `backend/api/src/lib/media/compositionRenderer.ts` decomposes any speed into chained in-range
 * `atempo` factors (0.5× repeated, then a residual factor), so 0.01 is representable in the FFmpeg graph;
 * the video side uses `setpts=(PTS-STARTPTS)/speed` per segment.
 *
 * This sampler exists in four implementations, and they must agree:
 *   - `creator/core/projectStore/composition` consumers and the projector (this file, imported downward),
 *   - `backend/api/src/lib/media/compositionRenderer.ts` `sampleSpeedCurve`, whose comment says it mirrors
 *     `sampleSpeedAtPosition` exactly — it may now call this copy instead,
 *   - `frontend/modules/thryft-video-export/ios/VideoCompositionBuilder.swift` `speedAt(...)` and its
 *     `easing == .hold` branch,
 *   - `frontend/modules/thryft-video-export/android/.../VideoExportPipeline.kt` `speedAt(...)` and
 *     `SpeedCurveEasing.HOLD`.
 * The two native implementations validate the request range as 0.01–4.0
 * (`VideoExportRequestAnalysis.swift`, `VideoExportRequestAnalysis.kt`), and the backend's own document
 * route accepts curve points at `min(0.01).max(4)` (`backend/api/src/routes/creatorDocuments.ts`). Where a
 * renderer clamps curve points to a narrower band than the contract they were accepted under, the preview
 * and the export disagree about the same authored curve — that divergence is what this file exists to make
 * single-sourced.
 */

/** Floor of the scalar `speed` field, and of any clamped playback rate. */
export const SPEED_MIN = 0.25;

/** Ceiling shared by the scalar field, every curve point, and the transport rate. */
export const SPEED_MAX = 4.0;

/** Floor a curve *point* may hold: the legal near-still. Not a playback-rate floor. */
export const FREEZE_SPEED = 0.01;

/** Interpolation modes a curve may declare. */
export const SPEED_CURVE_EASINGS = ['linear', 'smooth', 'hold'] as const;

export type SpeedCurveEasing = (typeof SPEED_CURVE_EASINGS)[number];

/** One control point: a normalized clip position and the speed to hold there. */
export interface SpeedPoint {
  id: string;
  /** Normalized position in the clip, 0–1. */
  position: number;
  /** Speed multiplier at this point, FREEZE_SPEED–SPEED_MAX. */
  speed: number;
}

/** Ordered control points plus the interpolation between them. */
export interface SpeedCurve {
  points: SpeedPoint[];
  easing: SpeedCurveEasing;
}

/** Clamp a speed value into the scalar/playable band. */
export function clampSpeed(speed: number): number {
  return Math.max(SPEED_MIN, Math.min(SPEED_MAX, speed));
}

/** Clamp a normalized position into 0–1. */
export function clampPosition(position: number): number {
  return Math.max(0, Math.min(1, position));
}

/**
 * Instantaneous speed at a normalized position on the curve.
 *
 * `linear` interpolates directly, `smooth` uses smoothstep (`t·t·(3−2t)`) so a
 * ramp has no kink at a control point, and `hold` steps — the speed at the
 * preceding point is held until the next one, which is what makes a
 * `FREEZE_SPEED` span an actual near-still rather than a transition through it.
 */
export function sampleSpeedAtPosition(curve: SpeedCurve, position: number): number {
  const pos = clampPosition(position);
  const points = curve.points;
  if (points.length === 0) return 1;
  if (points.length === 1) return points[0]!.speed;

  // Control points are authored in any order; interpolation needs them sorted.
  const sorted = points.length > 1 && points[0]!.position > points[points.length - 1]!.position
    ? [...points].sort((a, b) => a.position - b.position)
    : points;

  let before = sorted[0]!;
  let after = sorted[sorted.length - 1]!;
  for (let i = 0; i < sorted.length - 1; i++) {
    if (pos >= sorted[i]!.position && pos <= sorted[i + 1]!.position) {
      before = sorted[i]!;
      after = sorted[i + 1]!;
      break;
    }
  }

  if (curve.easing === 'hold') return before.speed;

  const t = (pos - before.position) / Math.max(0.001, after.position - before.position);
  if (curve.easing === 'linear') {
    return before.speed + (after.speed - before.speed) * t;
  }
  const smoothT = t * t * (3 - 2 * t);
  return before.speed + (after.speed - before.speed) * smoothT;
}

/**
 * Effective (average) speed of a curve by uniform sampling — the single value a
 * timeline divides a duration by.
 *
 * A curve holding `FREEZE_SPEED` across a span legitimately averages below
 * `SPEED_MIN`; a renderer that re-clamps each point first gets a different
 * average and therefore a different clip duration from the one the editor
 * previewed.
 */
export function averageSpeed(curve: SpeedCurve, samples = 100): number {
  if (curve.points.length === 0) return 1;
  let sum = 0;
  for (let i = 0; i < samples; i++) {
    sum += sampleSpeedAtPosition(curve, i / (samples - 1));
  }
  return sum / samples;
}
