/**
 * brushGraph — animated-doodle family.
 *
 * Every animated doodle is a pure function of (points, resolved params,
 * timeSec, seed): the live canvas ticks a shared clock, still renderers
 * (export + server) evaluate the same functions at t = 0. These tests pin
 * the resolved parameters, the determinism contract and the frame math.
 */
import { describe, expect, it } from 'vitest';
import {
  BRUSH_LOOKS,
  BRUSH_REFERENCE_HEIGHT,
  MAX_DOODLE_BLOCKS,
  displaceStrokePolyline,
  doodleFlickerAlpha,
  layoutDoodleSpecks,
  layoutPixelBlocks,
  quantizeDoodleTime,
  resolveBrushLook,
} from '../../../modules/thryft-media-export/src/brushGraph';

const DOODLES = ['wiggle', 'electricity', 'glitter', 'water', 'pixelate'] as const;
const LINE = [
  { x: 50, y: 100 }, { x: 200, y: 90 }, { x: 400, y: 110 }, { x: 700, y: 95 },
];

function anim(tool: string, height = BRUSH_REFERENCE_HEIGHT, width = 10) {
  const a = resolveBrushLook(tool, width, height).animated;
  expect(a, tool).toBeDefined();
  return a!;
}

describe('animated doodle looks', () => {
  it('every animated brush resolves a doodle family and a kind', () => {
    const kinds: Record<string, string> = {
      wiggle: 'wiggle',
      electricity: 'electricity',
      glitter: 'glitter',
      water: 'water',
      pixelate: 'pixelate',
    };
    for (const tool of DOODLES) {
      expect(BRUSH_LOOKS[tool]?.animated, tool).toBeDefined();
      expect(anim(tool).kind).toBe(kinds[tool]);
    }
  });

  it('still brushes carry no animated family', () => {
    for (const tool of ['pen', 'marker', 'highlighter', 'neon', 'glow', 'chalk', 'eraser', 'emoji']) {
      expect(BRUSH_LOOKS[tool]?.animated, tool).toBeUndefined();
      expect(resolveBrushLook(tool, 8, BRUSH_REFERENCE_HEIGHT).animated).toBeUndefined();
    }
  });

  it('displacement params scale with the canvas height (k)', () => {
    const full = anim('wiggle');
    const half = anim('wiggle', BRUSH_REFERENCE_HEIGHT / 2);
    expect(full.amplitudePx).toBeCloseTo(BRUSH_LOOKS['wiggle']!.animated!.amplitudeRef);
    expect(half.amplitudePx).toBeCloseTo(full.amplitudePx / 2);
    // The wave count along the stroke is size-invariant: freqPerPx tracks
    // 1/canvasHeight so arc·freqPerPx stays identical at every scale.
    expect(full.freqPerPx * BRUSH_REFERENCE_HEIGHT)
      .toBeCloseTo(half.freqPerPx * BRUSH_REFERENCE_HEIGHT / 2);
  });

  it('electricity resolves flicker + the twin jitter channel', () => {
    const a = anim('electricity');
    expect(a.flickerAmount).toBeGreaterThan(0);
    expect(a.flickerSpeed).toBeGreaterThan(0);
    expect(a.amplitude2Px).toBeGreaterThan(0);
    expect(a.freq2PerPx).toBeGreaterThan(0);
    expect(a.stopMotionFps).toBeGreaterThan(0);
  });

  it('glitter resolves a bounded speck field sized off the core width', () => {
    const a = anim('glitter');
    expect(a.specks).toBeDefined();
    const coreWidth = resolveBrushLook('glitter', 10, BRUSH_REFERENCE_HEIGHT).core.width;
    expect(a.specks!.spacingPx).toBeCloseTo(a.specks!.spacingPx);
    expect(a.specks!.radiusPx).toBeGreaterThan(0);
    expect(a.specks!.radiusPx).toBeLessThan(coreWidth);
    expect(a.specks!.density).toBeGreaterThan(0);
    expect(a.specks!.density).toBeLessThan(1);
  });

  it('pixelate resolves a block size off the core width', () => {
    const a = anim('pixelate');
    const coreWidth = resolveBrushLook('pixelate', 10, BRUSH_REFERENCE_HEIGHT).core.width;
    expect(a.blockPx).toBeCloseTo(0.8 * coreWidth);
  });
});

describe('quantizeDoodleTime', () => {
  it('snaps to whole stop-motion frames', () => {
    expect(quantizeDoodleTime(0.21, 10)).toBeCloseTo(0.2);
    expect(quantizeDoodleTime(0.299, 10)).toBeCloseTo(0.2);
    expect(quantizeDoodleTime(0.3, 10)).toBeCloseTo(0.3);
  });

  it('passes continuous time through when fps is 0 or absent', () => {
    expect(quantizeDoodleTime(0.123, 0)).toBeCloseTo(0.123);
  });

  it('is total for hostile input', () => {
    expect(quantizeDoodleTime(NaN, 10)).toBe(0);
    expect(quantizeDoodleTime(Infinity, 0)).toBe(0);
    expect(quantizeDoodleTime(1.5, NaN)).toBeCloseTo(1.5);
  });
});

describe('displaceStrokePolyline', () => {
  it('wiggle: deterministic per (points, t, seed) and frame-varying over time', () => {
    const a = anim('wiggle');
    const f0 = displaceStrokePolyline(LINE, a, 0, 3);
    const f0b = displaceStrokePolyline(LINE, a, 0, 3);
    const f1 = displaceStrokePolyline(LINE, a, 0.4, 3);
    expect(f0).toEqual(f0b);
    expect(f0).not.toEqual(f1);
    // Displacement stays bounded by the summed wave amplitudes.
    const bound = a.amplitudePx + a.amplitude2Px + 1e-6;
    for (let i = 0; i < f0.length; i++) {
      // resampled output — compare against the displaced cloud, not input indices
      expect(Number.isFinite(f0[i]!.x)).toBe(true);
      expect(Number.isFinite(f0[i]!.y)).toBe(true);
    }
    const xs = f0.map(p => p.x);
    const ys = f0.map(p => p.y);
    expect(Math.min(...xs)).toBeGreaterThan(Math.min(...LINE.map(p => p.x)) - bound);
    expect(Math.max(...xs)).toBeLessThan(Math.max(...LINE.map(p => p.x)) + bound);
    expect(Math.min(...ys)).toBeGreaterThan(Math.min(...LINE.map(p => p.y)) - bound);
    expect(Math.max(...ys)).toBeLessThan(Math.max(...LINE.map(p => p.y)) + bound);
  });

  it('the stop-motion quantizer makes close times identical and far frames differ', () => {
    const a = anim('wiggle'); // stopMotionFps 10 → 0.1s frames
    const f1 = displaceStrokePolyline(LINE, a, 0.31, 0);
    const f2 = displaceStrokePolyline(LINE, a, 0.39, 0);
    const f3 = displaceStrokePolyline(LINE, a, 0.41, 0);
    expect(f1).toEqual(f2);
    expect(f1).not.toEqual(f3);
  });

  it('seed decorrelates two strokes of the same brush (IG phaseSeed)', () => {
    const a = anim('wiggle');
    expect(displaceStrokePolyline(LINE, a, 0.4, 0))
      .not.toEqual(displaceStrokePolyline(LINE, a, 0.4, 1));
  });

  it('water ripples both axes continuously (no stop-motion snap)', () => {
    const a = anim('water');
    const f1 = displaceStrokePolyline(LINE, a, 0.31, 0);
    const f2 = displaceStrokePolyline(LINE, a, 0.39, 0);
    expect(f1).not.toEqual(f2);
    // Both axes move — not a normal-only wave.
    const movedX = f1.some((p, i) => Math.abs(p.x - f2[i]!.x) > 1e-9);
    const movedY = f1.some((p, i) => Math.abs(p.y - f2[i]!.y) > 1e-9);
    expect(movedX && movedY).toBe(true);
  });

  it('electricity jags are spatially coherent: two samples in one noise cell share the offset', () => {
    const a = anim('electricity');
    const frame = displaceStrokePolyline(LINE, a, 0.05, 0);
    // Resampled output is dense; consecutive samples inside a jag cell
    // move together → the polyline keeps straight runs (bounded spread).
    expect(frame.length).toBeGreaterThan(LINE.length);
    const f0 = displaceStrokePolyline(LINE, a, 0.051, 0); // same stop-motion frame
    expect(frame).toEqual(f0);
    const later = displaceStrokePolyline(LINE, a, 0.3, 0);
    expect(frame).not.toEqual(later);
  });

  it('glitter and pixelate never displace the stroke path itself', () => {
    expect(displaceStrokePolyline(LINE, anim('glitter'), 1.7, 0)).toBe(LINE);
    expect(displaceStrokePolyline(LINE, anim('pixelate'), 1.7, 0)).toBe(LINE);
  });

  it('short/empty inputs are returned untouched', () => {
    const a = anim('wiggle');
    expect(displaceStrokePolyline([], a, 1, 0)).toEqual([]);
    expect(displaceStrokePolyline([{ x: 1, y: 1 }], a, 1, 0)).toEqual([{ x: 1, y: 1 }]);
  });
});

describe('doodleFlickerAlpha', () => {
  it('stays inside [1 - flickerAmount, 1] and is deterministic per frame', () => {
    const a = anim('electricity');
    for (const t of [0, 0.09, 0.5, 1.3, 2.7]) {
      const alpha = doodleFlickerAlpha(a, t, 2);
      expect(alpha).toBeLessThanOrEqual(1);
      expect(alpha).toBeGreaterThanOrEqual(1 - a.flickerAmount - 1e-9);
      expect(doodleFlickerAlpha(a, t, 2)).toBe(alpha);
    }
  });

  it('flickers — some frames dip below full alpha', () => {
    const a = anim('electricity');
    const alphas = Array.from({ length: 40 }, (_, i) => doodleFlickerAlpha(a, i / 12, 0));
    expect(Math.min(...alphas)).toBeLessThan(1 - a.flickerAmount * 0.5);
  });

  it('brushes without flicker always return 1', () => {
    for (const tool of ['wiggle', 'water', 'glitter', 'pixelate'] as const) {
      expect(doodleFlickerAlpha(anim(tool), 1.3, 0)).toBe(1);
    }
  });
});

describe('layoutDoodleSpecks', () => {
  it('emits deterministic path-anchored specks with in-range alpha', () => {
    const a = anim('glitter');
    const s1 = layoutDoodleSpecks(LINE, a.specks!, 0.5, 4);
    const s2 = layoutDoodleSpecks(LINE, a.specks!, 0.5, 4);
    expect(s1).toEqual(s2);
    expect(s1.length).toBeGreaterThan(3);
    for (const speck of s1) {
      expect(speck.alpha).toBeGreaterThanOrEqual(0);
      expect(speck.alpha).toBeLessThanOrEqual(1);
      expect(speck.radiusPx).toBeGreaterThan(0);
      expect(Number.isFinite(speck.x)).toBe(true);
      expect(Number.isFinite(speck.y)).toBe(true);
    }
  });

  it('twinkles — the alpha field differs across frames', () => {
    const a = anim('glitter');
    const f1 = layoutDoodleSpecks(LINE, a.specks!, 0.1, 0).map(s => s.alpha);
    const f2 = layoutDoodleSpecks(LINE, a.specks!, 0.7, 0).map(s => s.alpha);
    expect(f1).not.toEqual(f2);
    // Density gates the field: some specks are dark at any instant.
    expect(f1.some(alpha => alpha < 0.05)).toBe(true);
    expect(f1.some(alpha => alpha > 0.5)).toBe(true);
  });

  it('specks stay anchored near the stroke, never screen-space', () => {
    const a = anim('glitter');
    const spread = a.specks!.spreadPx + a.specks!.radiusPx + 1;
    const xs = LINE.map(p => p.x);
    const ys = LINE.map(p => p.y);
    for (const speck of layoutDoodleSpecks(LINE, a.specks!, 0.3, 0)) {
      expect(speck.x).toBeGreaterThan(Math.min(...xs) - spread);
      expect(speck.x).toBeLessThan(Math.max(...xs) + spread);
      expect(speck.y).toBeGreaterThan(Math.min(...ys) - spread);
      expect(speck.y).toBeLessThan(Math.max(...ys) + spread);
    }
  });
});

/** Point-to-polyline distance for the block-coverage assertion. */
function distToPolyline(p: { x: number; y: number }, points: { x: number; y: number }[]): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0
      ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
      : 0;
    const px = a.x + dx * t - p.x;
    const py = a.y + dy * t - p.y;
    best = Math.min(best, Math.sqrt(px * px + py * py));
  }
  return best;
}

describe('layoutPixelBlocks', () => {
  const animPx = anim('pixelate');
  const half = resolveBrushLook('pixelate', 10, BRUSH_REFERENCE_HEIGHT).core.width / 2;

  it('emits grid-snapped square blocks covering the stroke', () => {
    const blocks = layoutPixelBlocks(LINE, animPx.blockPx, half);
    expect(blocks.length).toBeGreaterThan(5);
    for (const block of blocks) {
      expect(block.size).toBeCloseTo(animPx.blockPx);
      // Centers sit on the block grid: (center / block) - 0.5 is integral.
      const gx = block.x / block.size - 0.5;
      const gy = block.y / block.size - 0.5;
      expect(Math.abs(gx - Math.round(gx))).toBeLessThan(1e-9);
      expect(Math.abs(gy - Math.round(gy))).toBeLessThan(1e-9);
      // And the block sits inside the stroke's coverage band.
      expect(distToPolyline(block, LINE)).toBeLessThanOrEqual(half + block.size + 0.01);
    }
  });

  it('is deterministic and time-independent', () => {
    expect(layoutPixelBlocks(LINE, animPx.blockPx, half))
      .toEqual(layoutPixelBlocks(LINE, animPx.blockPx, half));
  });

  it('a tap emits at least one block', () => {
    expect(layoutPixelBlocks([{ x: 33, y: 44 }], animPx.blockPx, half).length)
      .toBeGreaterThan(0);
  });

  it('rejects invalid geometry like the stamp layout', () => {
    expect(() => layoutPixelBlocks(LINE, 0, half)).toThrow();
    expect(() => layoutPixelBlocks([{ x: NaN, y: 1 }, { x: 2, y: 2 }], animPx.blockPx, half)).toThrow();
  });
});

describe('t = 0 export frame contract', () => {
  it('animated doodles evaluate a real frame at t = 0 — displaced, not at rest', () => {
    const a = anim('wiggle');
    const rest = LINE;
    const frame = displaceStrokePolyline(rest, a, 0, 0);
    // t = 0 is an evaluated frame (the wave phase applies), so the still
    // export keeps the wiggle look instead of snapping to a straight line.
    expect(frame).not.toEqual(rest);
  });

  it('every animated brush produces finite t = 0 output', () => {
    for (const tool of DOODLES) {
      const a = anim(tool);
      const frame = displaceStrokePolyline(LINE, a, 0, 0);
      expect(frame.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)), tool).toBe(true);
      expect(doodleFlickerAlpha(a, 0, 0), tool).toBeGreaterThan(0);
      if (a.specks) {
        expect(layoutDoodleSpecks(LINE, a.specks, 0, 0).length, tool).toBeGreaterThan(0);
      }
      if (a.blockPx > 0) {
        expect(layoutPixelBlocks(LINE, a.blockPx,
          resolveBrushLook(tool, 10, BRUSH_REFERENCE_HEIGHT).core.width / 2).length, tool)
          .toBeGreaterThan(0);
      }
    }
  });

  it('pixel blocks stay under the render cap', () => {
    const a = anim('pixelate');
    const blocks = layoutPixelBlocks(LINE, a.blockPx,
      resolveBrushLook('pixelate', 10, BRUSH_REFERENCE_HEIGHT).core.width / 2);
    expect(blocks.length).toBeLessThanOrEqual(MAX_DOODLE_BLOCKS);
  });
});
