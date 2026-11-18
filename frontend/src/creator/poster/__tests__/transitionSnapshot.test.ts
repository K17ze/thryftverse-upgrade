/**
 * transitionSnapshot tests — the multi-window reveal's pure half:
 * eligibility rules for the single-snapshot path and the view-style ↔
 * Skia transform parity the windows draw with.
 */
import { describe, expect, it } from 'vitest';
import {
  canSnapshotWindows,
  transitionNodeTransforms,
} from '../transitions/engine/transitionSnapshot';
import type { TransitionClipInsets, TransitionNodeSpec } from '../../../../modules/thryft-media-export/src/transitionGraph';

const strip = (i: number, n: number): TransitionClipInsets => ({
  left: i / n,
  top: 0,
  right: 1 - (i + 1) / n,
  bottom: 0,
});

const node = (over: Partial<TransitionNodeSpec> = {}): TransitionNodeSpec => ({
  opacity: 1,
  translateX: 0,
  translateY: 0,
  scale: 1,
  rotateZ: 0,
  rotateY: 0,
  blur: 0,
  ...over,
});

describe('canSnapshotWindows', () => {
  it('is true for a multi-strip reveal (blinds)', () => {
    const windows = [0, 1, 2, 3, 4, 5].map((i) => strip(i, 6));
    expect(canSnapshotWindows(windows)).toBe(true);
  });

  it('is true for dense invert-mask window sets (the ~112-strip path)', () => {
    const windows = Array.from({ length: 112 }, (_, i) => strip(i, 112));
    expect(canSnapshotWindows(windows)).toBe(true);
  });

  it('is false for a single window — the live path is already one mount', () => {
    expect(canSnapshotWindows([{ left: 0, top: 0, right: 0.5, bottom: 0 }])).toBe(false);
    expect(canSnapshotWindows([undefined])).toBe(false);
    expect(canSnapshotWindows([])).toBe(false);
  });

  it('is false when any window carries a rotated clip space (angle)', () => {
    const windows = [
      strip(0, 2),
      { ...strip(1, 2), angle: 45 },
    ];
    expect(canSnapshotWindows(windows)).toBe(false);
  });

  it('is false when a window is missing', () => {
    expect(canSnapshotWindows([strip(0, 2), undefined])).toBe(false);
  });
});

describe('transitionNodeTransforms — parity with the view-style mapping', () => {
  it('emits an empty op list for an identity node', () => {
    expect(transitionNodeTransforms(node(), 300, 500)).toEqual([]);
  });

  it('denormalizes translations to px like transitionNodeStyle', () => {
    expect(transitionNodeTransforms(node({ translateX: -0.5, translateY: 0.25 }), 300, 500))
      .toEqual([{ translateX: -150 }, { translateY: 125 }]);
  });

  it('converts degrees to radians for both rotations', () => {
    const ops = transitionNodeTransforms(node({ rotateZ: 90, rotateY: 45 }), 300, 500);
    expect(ops).toEqual([
      { perspective: 1200 }, // max(w,h)*2.4 — same constant as the view path
      { rotateY: Math.PI / 4 },
      { rotateZ: Math.PI / 2 },
    ]);
  });

  it('keeps the view path op order: perspective, translate, rotateY, rotateZ, scale', () => {
    const ops = transitionNodeTransforms(
      node({ translateX: 0.1, translateY: -0.2, scale: 1.3, rotateZ: 15, rotateY: -70 }),
      300,
      500,
    );
    expect(ops).toEqual([
      { perspective: 1200 },
      { translateX: 30 },
      { translateY: -100 },
      { rotateY: (-70 * Math.PI) / 180 },
      { rotateZ: (15 * Math.PI) / 180 },
      { scale: 1.3 },
    ]);
  });
});
