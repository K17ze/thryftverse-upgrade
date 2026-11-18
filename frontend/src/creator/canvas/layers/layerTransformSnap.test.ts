// layerTransformSnap — pure gesture constraint/snap math: scale clamp +
// rubber-band overshoot, drag-guide snap hysteresis, rotation detent
// hysteresis. Bands mirror Looksery's slop/epsilon asymmetry.
import { describe, expect, it } from 'vitest';
import {
  applyRotationDetent,
  applyScaleConstraint,
  clampScale,
  getScaleSnapTargets,
  ROTATION_DETENT_DEG,
  ROTATION_DETENT_EXIT_DEG,
  ROTATION_DETENT_MINOR_DEG,
  SCALE_MAX,
  SCALE_MIN,
  SNAP_EXIT_PX,
  snapScaleToTargets,
  snapWithHysteresis,
} from './layerTransformSnap';
import { SMART_GUIDE_THRESHOLD_PX } from './layerGeometry';

const ENTER = SMART_GUIDE_THRESHOLD_PX;

describe('clampScale', () => {
  it('clamps to the document bounds and passes in-range values through', () => {
    expect(clampScale(0)).toBe(SCALE_MIN);
    expect(clampScale(-1)).toBe(SCALE_MIN);
    expect(clampScale(12)).toBe(SCALE_MAX);
    expect(clampScale(1.5)).toBe(1.5);
    expect(clampScale(SCALE_MIN)).toBe(SCALE_MIN);
    expect(clampScale(SCALE_MAX)).toBe(SCALE_MAX);
  });
});

describe('applyScaleConstraint', () => {
  it('passes in-range values through untouched', () => {
    expect(applyScaleConstraint(1)).toBe(1);
    expect(applyScaleConstraint(SCALE_MIN)).toBe(SCALE_MIN);
    expect(applyScaleConstraint(SCALE_MAX)).toBe(SCALE_MAX);
  });

  it('damps over-travel past the bounds instead of dead-stopping', () => {
    expect(applyScaleConstraint(6)).toBeCloseTo(5.35);
    expect(applyScaleConstraint(0.19)).toBeCloseTo(0.1965);
    expect(applyScaleConstraint(6)).toBeGreaterThan(SCALE_MAX);
    expect(applyScaleConstraint(0.19)).toBeLessThan(SCALE_MIN);
  });

  it('caps the elastic excursion at 15% of the bound and stays monotonic', () => {
    expect(applyScaleConstraint(100)).toBeCloseTo(SCALE_MAX * 1.15);
    expect(applyScaleConstraint(-10)).toBeCloseTo(SCALE_MIN * 0.85);
    expect(applyScaleConstraint(6.5)).toBeGreaterThan(applyScaleConstraint(6));
    expect(applyScaleConstraint(Number.NaN)).toBeNaN();
  });
});

describe('scale snap targets', () => {
  const geometry = {
    width: 0.2,
    height: 0.2,
    canvasWidth: 100,
    canvasHeight: 100,
    centerX: 50,
    centerY: 50,
  };

  it('offers named original, frame-fit, safe-area-fit, and frame-edge targets', () => {
    expect(getScaleSnapTargets(geometry)).toEqual([
      { name: 'fit-frame', scale: 5 },
      { name: 'fit-safe-area', scale: 4.5 },
      { name: 'original', scale: 1 },
    ]);
  });

  it('chooses the nearest target only when the induced box movement is under 4px', () => {
    expect(snapScaleToTargets(4.97, geometry, 1)).toEqual({
      scale: 5,
      target: { name: 'fit-frame', scale: 5 },
    });
    expect(snapScaleToTargets(4.47, geometry, 1)).toEqual({
      scale: 4.5,
      target: { name: 'fit-safe-area', scale: 4.5 },
    });
    expect(snapScaleToTargets(2.75, geometry, 1)).toEqual({ scale: 2.75, target: null });
  });

  it('offers a distinct frame edge target when the layer is off-centre', () => {
    const offCentre = { ...geometry, centerX: 30 };
    expect(getScaleSnapTargets(offCentre)).toContainEqual({ name: 'frame-left', scale: 3 });
    expect(snapScaleToTargets(3.02, offCentre, 1)).toEqual({
      scale: 3,
      target: { name: 'frame-left', scale: 3 },
    });
  });

  it('does not snap an unchanged tiny adjust', () => {
    expect(snapScaleToTargets(1, geometry, 1)).toEqual({ scale: 1, target: null });
    expect(snapScaleToTargets(1.01, geometry, 1)).toEqual({ scale: 1.01, target: null });
  });
});

describe('snapWithHysteresis', () => {
  const targets = [50, 80];

  it('captures the nearest guide strictly inside the enter band', () => {
    expect(snapWithHysteresis(52, targets, -1)).toEqual({ position: 50, capturedIndex: 0 });
    expect(snapWithHysteresis(78, targets, -1)).toEqual({ position: 80, capturedIndex: 1 });
    expect(snapWithHysteresis(60, targets, -1)).toEqual({ position: 60, capturedIndex: -1 });
    // Boundary keeps the original strict-capture semantics: exactly the
    // band edge does not snap.
    expect(snapWithHysteresis(50 + ENTER, targets, -1)).toEqual({ position: 50 + ENTER, capturedIndex: -1 });
  });

  it('holds a captured guide through the dead zone between enter and exit', () => {
    const held = snapWithHysteresis(50 + ENTER + 2, targets, 0);
    expect(held).toEqual({ position: 50, capturedIndex: 0 });
    expect(snapWithHysteresis(50 + SNAP_EXIT_PX, targets, 0)).toEqual({ position: 50, capturedIndex: 0 });
  });

  it('releases past the exit band and can capture a different guide', () => {
    expect(snapWithHysteresis(50 + SNAP_EXIT_PX + 0.5, targets, 0)).toEqual({ position: 58.5, capturedIndex: -1 });
    expect(snapWithHysteresis(77, targets, 0)).toEqual({ position: 80, capturedIndex: 1 });
  });

  it('rescans cleanly when the held index is stale or the position is NaN', () => {
    expect(snapWithHysteresis(52, targets, 9)).toEqual({ position: 50, capturedIndex: 0 });
    expect(snapWithHysteresis(Number.NaN, targets, 0)).toEqual({ position: Number.NaN, capturedIndex: -1 });
  });
});

describe('applyRotationDetent', () => {
  it('captures right angles inside the wide band and other 15° stops inside the tight band', () => {
    expect(applyRotationDetent(88, Number.NaN)).toEqual({ rotation: 90, captured: 90 });
    expect(applyRotationDetent(90 - ROTATION_DETENT_DEG, Number.NaN).captured).toBe(90);
    expect(applyRotationDetent(90 - ROTATION_DETENT_DEG - 0.5, Number.NaN).captured).toBeNaN();
    expect(applyRotationDetent(46, Number.NaN)).toEqual({ rotation: 45, captured: 45 });
    expect(applyRotationDetent(45 - ROTATION_DETENT_MINOR_DEG, Number.NaN).captured).toBe(45);
    expect(applyRotationDetent(45 - ROTATION_DETENT_MINOR_DEG - 0.5, Number.NaN).captured).toBeNaN();
  });

  it('holds a captured stop through the hysteresis gap and releases past the exit band', () => {
    expect(applyRotationDetent(94, 90)).toEqual({ rotation: 90, captured: 90 });
    expect(applyRotationDetent(90 + ROTATION_DETENT_EXIT_DEG, 90)).toEqual({ rotation: 90, captured: 90 });
    const released = applyRotationDetent(90 + ROTATION_DETENT_EXIT_DEG + 0.5, 90);
    expect(released.captured).toBeNaN();
    expect(released.rotation).toBeCloseTo(96.5);
  });

  it('hops to a neighbouring stop when the raw angle lands inside its band', () => {
    expect(applyRotationDetent(103.5, 90)).toEqual({ rotation: 105, captured: 105 });
  });

  it('keeps negative and unnormalised angles continuous with the gesture', () => {
    expect(applyRotationDetent(-88, Number.NaN)).toEqual({ rotation: -90, captured: -90 });
    expect(applyRotationDetent(358, Number.NaN)).toEqual({ rotation: 360, captured: 360 });
    expect(applyRotationDetent(452, 450)).toEqual({ rotation: 450, captured: 450 });
    expect(applyRotationDetent(100, Number.NaN).captured).toBeNaN();
  });
});
