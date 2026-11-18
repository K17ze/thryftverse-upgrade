/**
 * SpeedCurvePresets — the Poster-authored speed-curve presets.
 *
 * The variable-speed *model* and its sampling maths are not declared or owned
 * here. They live in the shared media contract — `modules/thryft-media-export/src/speedCurve.ts`,
 * mirrored byte-for-byte by the backend as `backend/api/src/lib/media/speedCurve.ts`,
 * and re-exported for document use by `core/projectStore/composition/layers.ts`,
 * which keeps the validator (`SpeedCurveSchema`) built from the same `SPEED_MIN`,
 * `SPEED_MAX` and `FREEZE_SPEED`.
 *
 * Until 2026-11-10 (wave 20) this catalogue sat in a file called
 * `SpeedCurveTypes.ts` that also declared the record a second time as
 * hand-written interfaces duplicating the Zod payload, carried the math, and held
 * a third copy of the speed bounds — which is why `creator/core/playback` had to
 * import a Poster feature to compute a clip duration (measured as inverted edges
 * in `.flagship/metrics/inverted-edges-wave19.json`). The file is renamed to
 * what it actually contains: the authored presets, and the default curve a sheet
 * seeds a new clip with. Nothing here re-declares a type.
 *
 * Design references:
 *   - A speed curve maps a normalized clip position (0.0 → 1.0) to a playback
 *     speed multiplier — the variable-speed ramping feature Instagram Edits
 *     ships (August 2026).
 *   - AGENTS.md §17: easing vocabulary; `hold` is the step equivalent.
 *   - The renderer samples a curve through `sampleSpeedAtPosition`.
 */

import { FREEZE_SPEED } from '../../../../modules/thryft-media-export/src/speedCurve';
import type { SpeedCurve } from '../../core/projectStore/composition';

export const SPEED_CURVE_PRESETS: Array<{ id: string; nameKey: string; curve: SpeedCurve }> = [
  {
    id: 'constant',
    nameKey: 'speedCurve.presetConstant',
    curve: {
      points: [
        { id: 'p0', position: 0, speed: 1 },
        { id: 'p1', position: 1, speed: 1 },
      ],
      easing: 'linear',
    },
  },
  {
    id: 'slow-mo',
    nameKey: 'speedCurve.presetSlowMotion',
    curve: {
      points: [
        { id: 'p0', position: 0, speed: 1 },
        { id: 'p1', position: 0.3, speed: 0.5 },
        { id: 'p2', position: 0.7, speed: 0.5 },
        { id: 'p3', position: 1, speed: 1 },
      ],
      easing: 'smooth',
    },
  },
  {
    id: 'ramp-up',
    nameKey: 'speedCurve.presetRampUp',
    curve: {
      points: [
        { id: 'p0', position: 0, speed: 0.5 },
        { id: 'p1', position: 1, speed: 2 },
      ],
      easing: 'smooth',
    },
  },
  {
    id: 'ramp-down',
    nameKey: 'speedCurve.presetRampDown',
    curve: {
      points: [
        { id: 'p0', position: 0, speed: 2 },
        { id: 'p1', position: 1, speed: 0.5 },
      ],
      easing: 'smooth',
    },
  },
  {
    id: 'freeze',
    nameKey: 'speedCurve.presetFreeze',
    // A curve-based near-still: `hold` interpolation across FREEZE_SPEED points.
    // The separate `freezeFrameMs` / `freezeDurationMs` pair is the other freeze
    // mechanism — a held frame at a source offset, and the one the export chain
    // segments explicitly. A 0.01 curve point is legal in the document; the
    // export chain clamps curve points to SPEED_MIN instead, which is the
    // divergence named in `composition/layers.ts`.
    curve: {
      points: [
        { id: 'p0', position: 0, speed: 1 },
        { id: 'p1', position: 0.4, speed: FREEZE_SPEED },
        { id: 'p2', position: 0.6, speed: FREEZE_SPEED },
        { id: 'p3', position: 1, speed: 1 },
      ],
      easing: 'hold',
    },
  },
  {
    id: 'bounce',
    nameKey: 'speedCurve.presetBounce',
    curve: {
      points: [
        { id: 'p0', position: 0, speed: 1 },
        { id: 'p1', position: 0.25, speed: 2 },
        { id: 'p2', position: 0.5, speed: 0.5 },
        { id: 'p3', position: 0.75, speed: 2 },
        { id: 'p4', position: 1, speed: 1 },
      ],
      easing: 'smooth',
    },
  },
];

/** Default constant curve (1x throughout). */
export const DEFAULT_SPEED_CURVE: SpeedCurve = SPEED_CURVE_PRESETS[0]!.curve;
