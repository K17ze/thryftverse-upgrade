import { describe, expect, it } from 'vitest';

import {
  alphaEdgeWeights,
  alphaFromRGBA,
  alphaToRGBA,
  blendRefinedAlpha,
  guidedFilterAlpha,
  lumaFromRGBA,
  opaqueBounds,
} from './maskRefinement';

/** Fill a plane with a step function: `left` for x < edge, `right` else. */
function step(w: number, h: number, edge: number, left: number, right: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[y * w + x] = x < edge ? left : right;
    }
  }
  return out;
}

function filled(w: number, h: number, v: number): Float32Array {
  return new Float32Array(w * h).fill(v);
}

describe('opaqueBounds', () => {
  it('returns the bounding box of lit pixels', () => {
    const a = new Float32Array(20 * 20);
    for (let y = 5; y < 12; y++) for (let x = 3; x < 9; x++) a[y * 20 + x] = 1;
    expect(opaqueBounds(a, 20, 20)).toEqual({ x: 3, y: 5, width: 6, height: 7 });
  });

  it('returns null for an empty mask', () => {
    expect(opaqueBounds(new Float32Array(100), 10, 10)).toBeNull();
  });

  it('ignores antialias residue below the threshold', () => {
    const a = new Float32Array(10 * 10);
    a[0] = 0.01; // residue
    a[55] = 0.5; // real content
    expect(opaqueBounds(a, 10, 10)).toEqual({ x: 5, y: 5, width: 1, height: 1 });
  });
});

describe('guidedFilterAlpha', () => {
  it('preserves a constant mask in a flat guide', () => {
    const guide = filled(16, 16, 0.5);
    const alpha = filled(16, 16, 0.7);
    const out = guidedFilterAlpha(guide, alpha, 16, 16, 4, 1e-3);
    for (const v of out) expect(v).toBeCloseTo(0.7, 3);
  });

  it('pulls the alpha edge onto the guide edge', () => {
    const w = 40;
    const h = 20;
    // The brush edge sits at x=14; the image edge (dark→bright) sits at x=10.
    const guide = step(w, h, 10, 0.0, 1.0);
    const alpha = step(w, h, 14, 1.0, 0.0);
    const out = guidedFilterAlpha(guide, alpha, w, h, 5, 1e-3);
    const mid = (h >> 1) * w;
    // Inside the subject (well left of the image edge) alpha stays high…
    expect(out[mid + 4]).toBeGreaterThan(0.9);
    // …the overshoot between the image edge and the brush edge is pulled
    // toward the guide edge — a soft refit, not a hard snap: clearly
    // below the original 1.0 and decreasing toward the brush edge…
    expect(out[mid + 11]).toBeLessThan(0.75);
    expect(out[mid + 13]).toBeLessThan(out[mid + 11]);
    // …and the exterior stays erased.
    expect(out[mid + 30]).toBeLessThan(0.1);
  });

  it('does not invert when guide and mask edges disagree in direction', () => {
    const w = 40;
    const h = 10;
    // Guide rises where alpha falls — the model fit is still one local
    // linear relationship; the edge should snap, not tear.
    const guide = step(w, h, 10, 0.0, 1.0);
    const alpha = step(w, h, 10, 0.0, 1.0);
    const out = guidedFilterAlpha(guide, alpha, w, h, 4, 1e-3);
    const mid = 5 * w;
    expect(out[mid + 5]).toBeLessThan(0.2);
    expect(out[mid + 30]).toBeGreaterThan(0.8);
  });
});

describe('alphaEdgeWeights + blendRefinedAlpha', () => {
  it('weighs only the boundary band', () => {
    const w = 40;
    const h = 40;
    // Opaque disc-ish square in the centre.
    const alpha = new Float32Array(w * h);
    for (let y = 12; y < 28; y++) for (let x = 12; x < 28; x++) alpha[y * w + x] = 1;
    const weights = alphaEdgeWeights(alpha, w, h, 3);
    // Deep interior: untouched.
    expect(weights[20 * w + 20]).toBeLessThan(0.05);
    // Deep background: untouched.
    expect(weights[2 * w + 2]).toBeLessThan(0.05);
    // On the boundary: engaged.
    expect(weights[12 * w + 20]).toBeGreaterThan(0.2);
  });

  it('blend is identity where weights are zero and refined where one', () => {
    const alpha = Float32Array.from([0.2, 0.4, 0.9]);
    const refined = Float32Array.from([1.0, 0.0, 0.5]);
    const w0 = blendRefinedAlpha(alpha, refined, Float32Array.from([0, 0, 0]));
    expect(w0[0]).toBeCloseTo(0.2, 5);
    expect(w0[1]).toBeCloseTo(0.4, 5);
    expect(w0[2]).toBeCloseTo(0.9, 5);
    const w1 = blendRefinedAlpha(alpha, refined, Float32Array.from([1, 1, 1]));
    expect(w1[0]).toBeCloseTo(1.0, 5);
    expect(w1[1]).toBeCloseTo(0.0, 5);
    expect(w1[2]).toBeCloseTo(0.5, 5);
    // Half weight interpolates.
    const wHalf = blendRefinedAlpha(alpha, refined, Float32Array.from([0.5, 0.5, 0.5]));
    expect(wHalf[0]).toBeCloseTo(0.6, 5);
  });
});

describe('RGBA plane adapters', () => {
  it('alphaFromRGBA reads the alpha byte as [0,1]', () => {
    const px = new Uint8ClampedArray([10, 20, 30, 128, 0, 0, 0, 255]);
    const a = alphaFromRGBA(px);
    expect(a.length).toBe(2);
    expect(a[0]).toBeCloseTo(128 / 255, 3);
    expect(a[1]).toBeCloseTo(1, 5);
  });

  it('lumaFromRGBA computes Rec.709 luminance', () => {
    const px = new Uint8ClampedArray([255, 0, 0, 255, 255, 255, 255, 255]);
    const l = lumaFromRGBA(px);
    expect(l[0]).toBeCloseTo(0.2126, 3);
    expect(l[1]).toBeCloseTo(1, 3);
  });

  it('alphaToRGBA writes opaque white keyed by alpha', () => {
    const rgba = alphaToRGBA(Float32Array.from([0, 0.5, 1, 2 /*clamps*/]));
    expect(rgba[0]).toBe(255);
    expect(rgba[3]).toBe(0);
    expect(rgba[7]).toBe(128);
    expect(rgba[11]).toBe(255);
    expect(rgba[15]).toBe(255);
  });
});
