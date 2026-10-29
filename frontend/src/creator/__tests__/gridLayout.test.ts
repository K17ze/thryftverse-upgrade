/**
 * gridLayout — evaluator + schema contract tests.
 *
 * The grid collage is a renderer-level layout on media layers
 * (`payload.gridLayout`): the same pure evaluator resolves the pattern
 * scale for the Skia preview, the still exporters, and the FFmpeg
 * xstack/crop stage. These tests pin the normalize grammar, the
 * intro curve, the FFmpeg emission, the schema round-trip, and the
 * evaluateScene resolution.
 */
import { describe, expect, it } from 'vitest';
import {
  GRID_ZOOM_INTRO_MS,
  GRID_ZOOM_SIZE,
  gridCellRects,
  gridIntroZoomExpr,
  gridPatternScale,
  gridXstackLayout,
  gridZoomCropExpr,
  gridZoomPatternScale,
  normalizeGridLayout,
} from '../../../modules/thryft-media-export/src/gridLayout';
import { CreatorLayerSchema } from '../core/projectStore/composition';
import { evaluateScene } from '../engine/evaluateScene';
import type { RenderProfile } from '../engine/renderProfiles';
import { createEmptyDocument, type CreatorLayer } from '../core/projectStore/composition';

// ── normalizeGridLayout ──────────────────────────────────────────────

describe('normalizeGridLayout', () => {
  it('round-trips a valid layout', () => {
    expect(normalizeGridLayout({ size: 3, introMs: 2000 }))
      .toEqual({ size: 3, introMs: 2000 });
  });

  it('defaults introMs to 0 (static grid)', () => {
    expect(normalizeGridLayout({ size: 2 })).toEqual({ size: 2, introMs: 0 });
  });

  it('rejects non-objects, non-numbers, and size < 2', () => {
    expect(normalizeGridLayout(undefined)).toBeUndefined();
    expect(normalizeGridLayout(null)).toBeUndefined();
    expect(normalizeGridLayout('3x3')).toBeUndefined();
    expect(normalizeGridLayout({})).toBeUndefined();
    expect(normalizeGridLayout({ size: 'big' })).toBeUndefined();
    expect(normalizeGridLayout({ size: 1 })).toBeUndefined();
    expect(normalizeGridLayout({ size: 0 })).toBeUndefined();
    expect(normalizeGridLayout({ size: Number.NaN })).toBeUndefined();
  });

  it('rounds non-integer sizes and clamps out-of-range values', () => {
    expect(normalizeGridLayout({ size: 3.4 })?.size).toBe(3);
    expect(normalizeGridLayout({ size: 20 })?.size).toBe(8);
    expect(normalizeGridLayout({ size: 3, introMs: 99999 })?.introMs).toBe(5000);
    expect(normalizeGridLayout({ size: 3, introMs: -5 })?.introMs).toBe(0);
  });
});

// ── gridPatternScale — the intro curve ───────────────────────────────

describe('gridPatternScale', () => {
  const layout = { size: 3, introMs: 2000 };

  it('static grid holds 1/size at every time', () => {
    expect(gridPatternScale({ size: 3, introMs: 0 }, 0)).toBeCloseTo(1 / 3);
    expect(gridPatternScale({ size: 3, introMs: 0 }, 5000)).toBeCloseTo(1 / 3);
    expect(gridPatternScale({ size: 4, introMs: 0 }, 100)).toBeCloseTo(1 / 4);
  });

  it('intro runs linear 1 → 1/size over introMs then holds', () => {
    expect(gridPatternScale(layout, 0)).toBeCloseTo(1);
    expect(gridPatternScale(layout, 1000)).toBeCloseTo(0.5 + 1 / 6, 5);
    expect(gridPatternScale(layout, 2000)).toBeCloseTo(1 / 3);
    expect(gridPatternScale(layout, 4000)).toBeCloseTo(1 / 3);
    expect(gridPatternScale(layout, -50)).toBeCloseTo(1);
  });

  it('missing layout is identity (1)', () => {
    expect(gridPatternScale(undefined, 100)).toBe(1);
    expect(gridPatternScale({ size: 1, introMs: 0 }, 100)).toBe(1);
  });
});

// ── gridCellRects ────────────────────────────────────────────────────

describe('gridCellRects', () => {
  it('tiles the layer into N² row-major cells covering the bounds', () => {
    const cells = gridCellRects(3, 300, 600);
    expect(cells).toHaveLength(9);
    expect(cells[0]).toEqual({ x: 0, y: 0, width: 100, height: 200 });
    expect(cells[4]).toEqual({ x: 100, y: 200, width: 100, height: 200 });
    expect(cells[8]).toEqual({ x: 200, y: 400, width: 100, height: 200 });
  });
});

// ── FFmpeg emission ──────────────────────────────────────────────────

describe('FFmpeg helpers', () => {
  it('xstack layout walks cells row-major in w0/h0 units', () => {
    expect(gridXstackLayout(2)).toBe('0_0|w0_0|0_h0|w0_h0');
    expect(gridXstackLayout(3)).toBe(
      '0_0|w0_0|2w0_0|0_h0|w0_h0|2w0_h0|0_2h0|w0_2h0|2w0_2h0',
    );
    expect(gridXstackLayout(3).split('|')).toHaveLength(9);
  });

  it('intro zoom expr decays size → 1 over introMs; null for static', () => {
    const expr = gridIntroZoomExpr({ size: 3, introMs: 2000 });
    expect(expr).toContain('max(1,3-(3-1)*min(1,t/2.0000))');
    expect(gridIntroZoomExpr({ size: 3, introMs: 0 })).toBeNull();
    expect(gridIntroZoomExpr(undefined)).toBeNull();
  });
});

// ── gridZoomPatternScale — the video_grid_zoom fixedIntro ────────────

describe('gridZoomPatternScale', () => {
  it('opens on the 3×3 grid and lands on the untiled frame', () => {
    // The iglu samples fract((uv−0.5)·3·scale+0.5) with scale = mix(1,
    // 1/3, progress): the tile count runs 3 → 1, so the pattern scale
    // runs 1/3 → 1 across the 750 ms fixedIntro.
    expect(gridZoomPatternScale(0)).toBeCloseTo(1 / 3, 5);
    expect(gridZoomPatternScale(GRID_ZOOM_INTRO_MS)).toBeCloseTo(1, 5);
    expect(gridZoomPatternScale(5000)).toBeCloseTo(1, 5);
    expect(gridZoomPatternScale(-10)).toBeCloseTo(1 / 3, 5);
  });

  it('is monotonic and centre-anchored through the intro', () => {
    let prev = 0;
    for (let t = 0; t <= GRID_ZOOM_INTRO_MS; t += 15) {
      const s = gridZoomPatternScale(t);
      expect(s).toBeGreaterThanOrEqual(prev);
      expect(s).toBeGreaterThanOrEqual(1 / 3 - 1e-9);
      expect(s).toBeLessThanOrEqual(1);
      prev = s;
    }
    // exponentialInOut is symmetric — the midpoint sits at e = 0.5,
    // i.e. N = 3−2·0.5 = 2 tiles per axis.
    expect(gridZoomPatternScale(GRID_ZOOM_INTRO_MS / 2)).toBeCloseTo(0.5, 5);
  });
});

describe('gridZoomCropExpr', () => {
  it('emits the reversed container zoom (1 → 3) over the intro window', () => {
    expect(GRID_ZOOM_SIZE).toBe(3);
    const expr = gridZoomCropExpr();
    expect(expr).toContain('min(1,t/0.7500)');
    expect(expr).toContain('pow(2,');
    expect(expr).toContain('lt(');
    // z = 3/(3−2e): full grid at e = 0, centre cell at e = 1.
    expect(expr.startsWith('3/(3-2*')).toBe(true);
  });
});

// ── Schema round-trip + salvage ──────────────────────────────────────

describe('gridLayout schema', () => {
  const mediaLayer = (gridLayout: unknown): Record<string, unknown> => ({
    id: 'media_1',
    type: 'media',
    x: 0.5, y: 0.5, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 0,
    locked: false, hidden: false, opacity: 1,
    payload: {
      mediaUri: 'https://cdn.example.com/i.jpg',
      mediaType: 'image',
      contentFit: 'cover',
      opacity: 1,
      gridLayout,
    },
  });

  it('round-trips a valid gridLayout', () => {
    const parsed = CreatorLayerSchema.parse(mediaLayer({ size: 3, introMs: 1500 }));
    if (parsed.type === 'media') {
      expect(parsed.payload.gridLayout).toEqual({ size: 3, introMs: 1500 });
    }
  });

  it('defaults introMs to 0', () => {
    const parsed = CreatorLayerSchema.parse(mediaLayer({ size: 2 }));
    if (parsed.type === 'media') {
      expect(parsed.payload.gridLayout?.introMs).toBe(0);
    }
  });

  it('drops a malformed gridLayout — the layer survives (salvage)', () => {
    const parsed = CreatorLayerSchema.parse(mediaLayer({ size: 'nine' }));
    if (parsed.type === 'media') {
      expect(parsed.payload.gridLayout).toBeUndefined();
    }
    const parsed2 = CreatorLayerSchema.parse(mediaLayer({ size: 99 }));
    if (parsed2.type === 'media') {
      expect(parsed2.payload.gridLayout).toBeUndefined();
    }
  });
});

// ── evaluateScene integration ────────────────────────────────────────

const profile: RenderProfile = {
  id: 'export',
  column: 'export',
  activeCapabilities: new Set(),
  skiaVideoFrames: false,
  videoEffects: false,
  audio: false,
  interactive: false,
};

const mediaLayerWithGrid = (introMs = 0): CreatorLayer => ({
  id: 'media_1',
  type: 'media',
  x: 0.5, y: 0.5, width: 1, height: 1,
  scale: 1, rotation: 0, zIndex: 0,
  locked: false, hidden: false, opacity: 1,
  payload: {
    mediaUri: 'https://cdn.example.com/i.jpg',
    mediaType: 'image',
    contentFit: 'cover',
    opacity: 1,
    gridLayout: { size: 3, introMs },
  },
});

describe('evaluateScene — grid collage resolution', () => {
  const sceneAt = (clipTimeMs: number | undefined, layer = mediaLayerWithGrid()) => {
    const doc = createEmptyDocument('poster');
    const document = { ...doc, pages: [{ ...doc.pages[0], durationMs: 5000, layers: [layer] }] };
    return evaluateScene({
      document,
      page: document.pages[0],
      clipTimeMs,
      viewport: { width: 360, height: 640 },
      profile,
    });
  };

  it('resolves the settled grid for a static layout', () => {
    const rl = sceneAt(0).layers[0]!;
    expect(rl.gridLayout).toEqual({ size: 3, patternScale: 1 / 3 });
  });

  it('evaluates the intro zoom on the clip clock', () => {
    const layer = mediaLayerWithGrid(2000);
    const start = sceneAt(0, layer).layers[0]!.gridLayout!;
    const mid = sceneAt(1000, layer).layers[0]!.gridLayout!;
    const end = sceneAt(2500, layer).layers[0]!.gridLayout!;
    expect(start.patternScale).toBeCloseTo(1, 5);
    expect(mid.patternScale).toBeCloseTo(0.5 + 1 / 6, 4);
    expect(end.patternScale).toBeCloseTo(1 / 3, 5);
  });

  it('omits gridLayout when the layer carries none', () => {
    const noGrid = mediaLayerWithGrid();
    delete (noGrid.payload as Record<string, unknown>)['gridLayout'];
    expect(sceneAt(0, noGrid).layers[0]!.gridLayout).toBeUndefined();
  });
});

// ── evaluateScene: grid-zoom resolves as a synthetic 3×3 grid ────────

const mediaLayerWithGridZoom = (intensity = 1): CreatorLayer => ({
  id: 'media_1',
  type: 'media',
  x: 0.5, y: 0.5, width: 1, height: 1,
  scale: 1, rotation: 0, zIndex: 0,
  locked: false, hidden: false, opacity: 1,
  payload: {
    mediaUri: 'https://cdn.example.com/i.jpg',
    mediaType: 'image',
    contentFit: 'cover',
    opacity: 1,
    motionEffect: { id: 'grid-zoom', intensity },
  },
});

describe('evaluateScene — grid-zoom resolution', () => {
  const sceneAt = (clipTimeMs: number | undefined, layer = mediaLayerWithGridZoom()) => {
    const doc = createEmptyDocument('poster');
    const document = { ...doc, pages: [{ ...doc.pages[0], durationMs: 5000, layers: [layer] }] };
    return evaluateScene({
      document,
      page: document.pages[0],
      clipTimeMs,
      viewport: { width: 360, height: 640 },
      profile,
    });
  };

  it('opens on the 3×3 grid and zooms into the centre cell over 750 ms', () => {
    expect(sceneAt(0).layers[0]!.gridLayout)
      .toEqual({ size: 3, patternScale: 1 / 3 });
    expect(sceneAt(GRID_ZOOM_INTRO_MS / 2).layers[0]!.gridLayout!.patternScale)
      .toBeCloseTo(0.5, 4);
    expect(sceneAt(GRID_ZOOM_INTRO_MS).layers[0]!.gridLayout)
      .toEqual({ size: 3, patternScale: 1 });
    expect(sceneAt(4000).layers[0]!.gridLayout!.patternScale).toBe(1);
  });

  it('keeps the layer transform at rest — no double-zoom', () => {
    for (const t of [0, 300, 750, 3000]) {
      expect(sceneAt(t).layers[0]!.transform.scale).toBeCloseTo(1, 5);
    }
  });

  it('intensity eases the pattern scale toward the untiled frame', () => {
    const weak = sceneAt(0, mediaLayerWithGridZoom(0.5)).layers[0]!.gridLayout!;
    expect(weak.patternScale).toBeCloseTo(1 + (1 / 3 - 1) * 0.5, 5);
    const off = sceneAt(0, mediaLayerWithGridZoom(0)).layers[0]!.gridLayout;
    expect(off?.patternScale ?? 1).toBeCloseTo(1, 5);
  });

  it('an authored gridLayout wins over the grid-zoom preset', () => {
    const both = mediaLayerWithGridZoom();
    (both.payload as Record<string, unknown>)['gridLayout'] = { size: 4, introMs: 0 };
    const rl = sceneAt(0, both).layers[0]!;
    expect(rl.gridLayout).toEqual({ size: 4, patternScale: 0.25 });
  });
});
