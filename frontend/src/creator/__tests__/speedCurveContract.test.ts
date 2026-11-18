/**
 * Speed-curve contract gate.
 *
 * Two things are checked here, and both are things a renderer can get wrong
 * without any type error:
 *
 * 1. The vendored copy. `modules/thryft-media-export/src/speedCurve.ts` is the
 *    single declaration of the speed bounds, the easing set, the record shape and
 *    the sampling maths for this app, the FFmpeg server render and both native
 *    export paths. The backend mirrors the file byte-for-byte (the
 *    colorPipeline/brushGraph/chromaKey/transitionGraph pattern), so a byte
 *    comparison is the honest gate — the same one `transitionGraphMirror.test.ts`
 *    uses.
 *
 * 2. What the floors mean. A curve point may hold `FREEZE_SPEED`, which is below
 *    `SPEED_MIN` on purpose: that is how an authored near-still survives the
 *    document. Sampling a curve *before* folding it into a duration and clamping
 *    *before* doing so are therefore different operations with different outputs,
 *    and the export must use the first one. `parseSpeedCurve` in
 *    `backend/api/src/lib/media/compositionRenderer.ts` clamped every point up to
 *    SPEED_MIN until 2026-11-11, so a preview that held a span near-still exported
 *    it at 0.25×. The last case below is that divergence, written down as an
 *    assertion instead of a comment. The export itself has not been run here.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  FREEZE_SPEED,
  SPEED_MAX,
  SPEED_MIN,
  averageSpeed,
  clampSpeed,
  sampleSpeedAtPosition,
} from '../../../modules/thryft-media-export/src/speedCurve';
import {
  SpeedCurvePointSchema,
  SpeedCurveSchema,
} from '../core/projectStore/composition';
import { SPEED_CURVE_PRESETS } from '../poster/speedcurves/SpeedCurvePresets';

const FRONTEND = resolve(
  __dirname,
  '../../../modules/thryft-media-export/src/speedCurve.ts',
);
const BACKEND = resolve(
  __dirname,
  '../../../../backend/api/src/lib/media/speedCurve.ts',
);

describe('speedCurve.ts vendored contract', () => {
  it('the frontend and backend copies are byte-identical', () => {
    expect(readFileSync(FRONTEND, 'utf8')).toBe(readFileSync(BACKEND, 'utf8'));
  });

  it('the document validator accepts the floors this contract declares', () => {
    // A curve point at FREEZE_SPEED is legal; one below it is not.
    expect(SpeedCurvePointSchema.safeParse({ id: 'p1', position: 0, speed: FREEZE_SPEED }).success).toBe(true);
    expect(SpeedCurvePointSchema.safeParse({ id: 'p1', position: 0, speed: FREEZE_SPEED - 0.001 }).success).toBe(false);
    // A curve point may exceed what a control is allowed to set as a constant rate.
    expect(SpeedCurvePointSchema.safeParse({ id: 'p1', position: 1, speed: SPEED_MAX }).success).toBe(true);
    expect(SpeedCurvePointSchema.safeParse({ id: 'p1', position: 1, speed: SPEED_MAX + 0.5 }).success).toBe(false);
    expect(SpeedCurveSchema.safeParse({
      points: [
        { id: 'p1', position: 0, speed: FREEZE_SPEED },
        { id: 'p2', position: 1, speed: 1 },
      ],
      easing: 'hold',
    }).success).toBe(true);
  });

  it('a control clamps to the playable band, a curve point does not', () => {
    // The scalar path a slider or a playback rate goes through.
    expect(clampSpeed(0.01)).toBe(SPEED_MIN);
    expect(clampSpeed(0.25)).toBe(SPEED_MIN);
    expect(clampSpeed(8)).toBe(SPEED_MAX);
  });
});

describe('sampling before clamping — the preview/export disagreement', () => {
  // Not an invented curve: this is the preset the Poster sheet offers.
  const freeze = SPEED_CURVE_PRESETS.find((preset) => preset.id === 'freeze')!.curve;

  it('the authored Freeze Frame preset holds a near-still at FREEZE_SPEED', () => {
    // `hold` steps: the last authored value carries until the next point, which is
    // what makes the 0.4–1.0 span a near-still rather than a ramp through it.
    expect(sampleSpeedAtPosition(freeze, 0.2)).toBe(1);
    expect(sampleSpeedAtPosition(freeze, 0.5)).toBe(FREEZE_SPEED);
    expect(sampleSpeedAtPosition(freeze, 0.9)).toBe(FREEZE_SPEED);
  });

  it('clamping the points first changes the duration the export would produce', () => {
    const sampledFirst = averageSpeed(freeze);
    const clampedFirst = averageSpeed({
      ...freeze,
      points: freeze.points.map((p) => ({ ...p, speed: Math.max(SPEED_MIN, p.speed) })),
    });
    // The two orders are not equivalent for this curve, and the gap is not
    // rounding: 0.01 became 0.25 across 60% of the clip. A 10 s source window
    // stretches to ~24.6 s sampled-first and ~18.2 s clamped-first, so the
    // authored edit and the delivered file differ in duration, not just in feel.
    expect(clampedFirst).toBeGreaterThan(sampledFirst);
    expect(clampedFirst - sampledFirst).toBeGreaterThan(0.1);
    expect(10_000 / sampledFirst).toBeGreaterThan((10_000 / clampedFirst) * 1.2);
  });
});
