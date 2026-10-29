/**
 * brushGraph — canonical brush render-graph resolution.
 *
 * Every stroked brush resolves to concrete px values for the renderer's
 * canvas height: halo width/sigma and displacement/erode radii scale
 * linearly with k = canvasHeightPx / 1920, and halo width also grows
 * linearly with the authored stroke width.
 */
import { describe, expect, it } from 'vitest';
import {
  BRUSH_LOOKS,
  BRUSH_REFERENCE_HEIGHT,
  MAX_BRUSH_STAMPS,
  layoutBrushStamps,
  resolveBrushLook,
  stampNoise,
  stampPhasePx,
  stampRotationDeg,
  toothColorMatrix,
  whiteMixColor,
} from '../../../modules/thryft-media-export/src/brushGraph';

const STROKED = ['pen', 'marker', 'highlighter', 'neon', 'glow', 'chalk', 'eraser'];

describe('BRUSH_LOOKS', () => {
  it('every selectable stroked brush has a look', () => {
    for (const tool of STROKED) {
      expect(BRUSH_LOOKS[tool], tool).toBeDefined();
    }
  });
});

describe('resolveBrushLook', () => {
  it('pen resolves to a single plain stroke', () => {
    const r = resolveBrushLook('pen', 8, BRUSH_REFERENCE_HEIGHT);
    expect(r.core.width).toBe(8);
    expect(r.core.alpha).toBe(1);
    expect(r.cap).toBe('round');
    expect(r.halo).toBeUndefined();
    expect(r.roughen).toBeUndefined();
  });

  it('halo width and blur scale linearly with canvas height (k)', () => {
    const half = resolveBrushLook('neon', 8, BRUSH_REFERENCE_HEIGHT / 2);
    const full = resolveBrushLook('neon', 8, BRUSH_REFERENCE_HEIGHT);
    // halo.width = core + 2*(dilateRef*k + factor*stroke) — the k part halves.
    const expectedHalf = 8 + 2 * (10 * 0.5 + 0.5 * 8);
    expect(half.halo!.width).toBeCloseTo(expectedHalf);
    expect(full.halo!.width).toBeCloseTo(8 + 2 * (10 + 4));
    // blur sigma = blurRef*k + factor*stroke — halves with k except the
    // stroke-width term.
    expect(half.halo!.blurSigma).toBeCloseTo(13 * 0.5 + 0.35 * 8);
    expect(full.halo!.blurSigma).toBeCloseTo(13 + 0.35 * 8);
  });

  it('halo width grows linearly with stroke width', () => {
    const a = resolveBrushLook('neon', 4, BRUSH_REFERENCE_HEIGHT);
    const b = resolveBrushLook('neon', 12, BRUSH_REFERENCE_HEIGHT);
    expect(b.halo!.width - a.halo!.width).toBeCloseTo((12 - 4) * (1 + 2 * 0.5));
  });

  it('roughen radii scale with k and frequencies with 1/k', () => {
    const r = resolveBrushLook('marker', 8, BRUSH_REFERENCE_HEIGHT / 2);
    expect(r.roughen!.displacePx).toBeCloseTo(3.8 * 0.5);
    expect(r.roughen!.erodeRadius).toBeCloseTo(0.7 * 0.5);
    expect(r.roughen!.blurSigma).toBeCloseTo(0.8 * 0.5);
    expect(r.roughen!.displaceFreq).toBeCloseTo(0.011 * 2);
    expect(r.roughen!.toothFreq).toBeCloseTo(0.014 * 2);
  });

  it('neon core is white-mixed at 0.85 and glow halo is lighter than its core', () => {
    const neon = resolveBrushLook('neon', 8, BRUSH_REFERENCE_HEIGHT);
    expect(neon.core.whiteMix).toBe(0.85);
    const glow = resolveBrushLook('glow', 8, BRUSH_REFERENCE_HEIGHT);
    expect(glow.core.whiteMix).toBe(0);
    expect(glow.halo!.whiteMix).toBe(0.35);
    // Lighter: whiteMixColor at 0.35 lifts every channel above the core's.
    const coreHex = whiteMixColor('#803080', glow.core.whiteMix);
    const haloHex = whiteMixColor('#803080', glow.halo!.whiteMix);
    const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
    for (const i of [1, 3, 5]) {
      expect(ch(haloHex, i)).toBeGreaterThan(ch(coreHex, i));
    }
  });

  it('unknown tools fall back to pen (fail closed)', () => {
    expect(resolveBrushLook('nonsense', 8, BRUSH_REFERENCE_HEIGHT).core.blend).toBe('srcOver');
  });
});

describe('stamp brushes', () => {
  it('marker, highlighter and chalk each resolve a distinct stamp texture', () => {
    const marker = resolveBrushLook('marker', 8, BRUSH_REFERENCE_HEIGHT).stamp!;
    const highlighter = resolveBrushLook('highlighter', 8, BRUSH_REFERENCE_HEIGHT).stamp!;
    const chalk = resolveBrushLook('chalk', 8, BRUSH_REFERENCE_HEIGHT).stamp!;
    expect(marker).toBeDefined();
    expect(highlighter).toBeDefined();
    expect(chalk).toBeDefined();
    // Marker: directional paper fibers (strongly anisotropic mask).
    expect(marker.fiberFreqX).toBeGreaterThan(marker.fiberFreqY * 4);
    // Highlighter: soft-edge — softest mask (highest survival), roundest
    // and most densely packed stamps.
    expect(highlighter.fiberAmount).toBeGreaterThan(marker.fiberAmount);
    expect(highlighter.fiberAmount).toBeGreaterThan(chalk.fiberAmount);
    expect(highlighter.spacingPx).toBeLessThan(marker.spacingPx);
    // Chalk: crumbly — largest jitter + coarsest grain (lowest survival).
    expect(chalk.rotationJitterDeg).toBeGreaterThan(marker.rotationJitterDeg);
    expect(chalk.fiberAmount).toBeLessThan(marker.fiberAmount);
    // Pen/neon/eraser stay unstamped.
    for (const tool of ['pen', 'neon', 'glow', 'eraser']) {
      expect(resolveBrushLook(tool, 8, BRUSH_REFERENCE_HEIGHT).stamp, tool).toBeUndefined();
    }
  });

  it('stamp spacing and size scale with the stroke width, not the pixel grid', () => {
    const thin = resolveBrushLook('marker', 4, BRUSH_REFERENCE_HEIGHT).stamp!;
    const thick = resolveBrushLook('marker', 20, BRUSH_REFERENCE_HEIGHT).stamp!;
    // spacing = spacingFactor * coreWidth (core = width * 1.25)
    expect(thin.spacingPx).toBeCloseTo(0.55 * 4 * 1.25);
    expect(thick.spacingPx).toBeCloseTo(0.55 * 20 * 1.25);
    expect(thick.spacingPx / thin.spacingPx).toBeCloseTo(5);
    // A one-pixel brush still spaces stamps at least 1 px apart.
    expect(resolveBrushLook('marker', 0.5, BRUSH_REFERENCE_HEIGHT).stamp!.spacingPx).toBe(1);
  });

  it('fiber frequencies scale by 1/k like the other noise fields', () => {
    const half = resolveBrushLook('marker', 8, BRUSH_REFERENCE_HEIGHT / 2).stamp!;
    const full = resolveBrushLook('marker', 8, BRUSH_REFERENCE_HEIGHT).stamp!;
    expect(half.fiberFreqX).toBeCloseTo(full.fiberFreqX * 2);
    expect(half.fiberFreqY).toBeCloseTo(full.fiberFreqY * 2);
  });
});

describe('layoutBrushStamps', () => {
  const line = [{ x: 0, y: 0 }, { x: 100, y: 0 }];

  it('emits stamps at exact spacing distances with the segment tangent', () => {
    const stamps = layoutBrushStamps(line, 25, 0, 0, 0, 0, 0, 3);
    expect(stamps.map(s => s.x)).toEqual([0, 25, 50, 75, 100]);
    for (const s of stamps) {
      expect(s.y).toBe(0);
      expect(s.rotationDeg).toBe(0); // tangent 0° + zero jitter
      expect(s.scale).toBe(1);
      expect(s.alpha).toBe(1);
    }
  });

  it('is deterministic for a given seed and decorrelates across seeds', () => {
    const pts = [{ x: 0, y: 0 }, { x: 60, y: 40 }, { x: 140, y: 20 }];
    const a = layoutBrushStamps(pts, 10, 0, 5, 20, 0.4, 0.3, 7);
    const b = layoutBrushStamps(pts, 10, 0, 5, 20, 0.4, 0.3, 7);
    const c = layoutBrushStamps(pts, 10, 0, 5, 20, 0.4, 0.3, 8);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    // Jitter bounds are honoured.
    for (const s of a) {
      expect(Math.abs(s.scale - 1)).toBeLessThanOrEqual(0.4);
      expect(s.alpha).toBeGreaterThanOrEqual(0.7);
      expect(s.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('honours the phase offset and always stamps at least once', () => {
    const stamps = layoutBrushStamps(line, 25, 12.5, 0, 0, 0, 0, 1);
    expect(stamps[0]!.x).toBeCloseTo(12.5);
    const tap = layoutBrushStamps([{ x: 9, y: 9 }], 25, 5, 30, 0, 0, 0, 0);
    expect(tap.length).toBe(1);
    expect(tap[0]!.x).toBe(9);
    // A stroke shorter than the phase still gets its start stamp.
    const tiny = layoutBrushStamps([{ x: 0, y: 0 }, { x: 2, y: 0 }], 25, 10, 0, 0, 0, 0, 0);
    expect(tiny.length).toBe(1);
    expect(tiny[0]!.x).toBe(0);
  });

  it('bounds stamp count — spacing scales so counts stay reasonable', () => {
    // 2000px stroke at 4px width-equivalent spacing → well under the cap.
    const pts = Array.from({ length: 41 }, (_, i) => ({ x: i * 50, y: 0 }));
    const stamps = layoutBrushStamps(pts, 5, 0, 0, 0, 0, 0, 0);
    expect(stamps.length).toBe(401);
    expect(stamps.length).toBeLessThanOrEqual(MAX_BRUSH_STAMPS);
    // A pathological 1px-spacing stroke hits the hard cap and refuses.
    const long = Array.from({ length: 51 }, (_, i) => ({ x: i * 100, y: 0 }));
    expect(() => layoutBrushStamps(long, 1, 0, 0, 0, 0, 0, 0)).toThrow(/too large/);
  });

  it('rejects invalid geometry', () => {
    expect(() => layoutBrushStamps(line, 0, 0, 0, 0, 0, 0, 0)).toThrow();
    expect(() => layoutBrushStamps(line, 10, -1, 0, 0, 0, 0, 0)).toThrow();
    expect(() => layoutBrushStamps([{ x: NaN, y: 0 }], 10, 0, 0, 0, 0, 0)).toThrow();
    expect(layoutBrushStamps([], 10, 0, 0, 0, 0, 0)).toEqual([]);
  });
});

describe('stampNoise / seeded stamp params', () => {
  it('stampNoise is deterministic in [0,1)', () => {
    expect(stampNoise(42)).toBe(stampNoise(42));
    expect(stampNoise(42)).not.toBe(stampNoise(43));
    expect(stampNoise(42)).toBeGreaterThanOrEqual(0);
    expect(stampNoise(42)).toBeLessThan(1);
  });

  it('seeded rotation and phase stay within their jitter bounds', () => {
    const st = resolveBrushLook('chalk', 8, BRUSH_REFERENCE_HEIGHT).stamp!;
    for (let seed = 0; seed < 20; seed++) {
      expect(Math.abs(stampRotationDeg(st, seed))).toBeLessThanOrEqual(st.baseRotationDeg);
      const phase = stampPhasePx(st, seed);
      expect(phase).toBeGreaterThanOrEqual(0);
      expect(phase).toBeLessThanOrEqual(st.phaseJitter * st.spacingPx);
    }
  });
});

describe('whiteMixColor / toothColorMatrix', () => {
  it('whiteMixColor moves channels toward 255', () => {
    expect(whiteMixColor('#000000', 1)).toBe('#ffffff');
    expect(whiteMixColor('#000000', 0)).toBe('#000000');
    expect(whiteMixColor('#ff0000', 0.5)).toBe('#ff8080');
    expect(whiteMixColor('red', 0.5)).toBe('red');
  });

  it('toothColorMatrix maps the B channel to a thresholded alpha', () => {
    const m = toothColorMatrix(0.83);
    expect(m.length).toBe(20);
    // alpha = k * (b - (1 - toothAmount))
    expect(m[17]).toBeGreaterThan(0);
    expect(m[19]).toBeCloseTo(-m[17]! * (1 - 0.83));
  });
});
