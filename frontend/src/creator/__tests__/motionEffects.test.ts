/**
 * motionEffects — evaluator contract tests.
 *
 * The Motion family is the animated transform overlay on media layers:
 * the same pure evaluator drives the canvas preview (LayerRenderer /
 * useLayerTemporalPlayback), the shared scene evaluator (evaluateScene —
 * viewer + export-still paths), and the backend FFmpeg staircase. These
 * tests pin determinism, seed behaviour, the t=0 rest-pose contract, the
 * schema round-trip, and the salvage grammar.
 */
import { describe, expect, it } from 'vitest';
import {
  evaluateMotionEffect,
  IDENTITY_MOTION,
  motionClipDurationMs,
  MOTION_EFFECT_IDS,
  normalizeMotionEffect,
} from '../../../modules/thryft-media-export/src/motionEffects';
import { CreatorLayerSchema } from '../core/projectStore/composition';
import { evaluateScene } from '../engine/evaluateScene';
import type { RenderProfile } from '../engine/renderProfiles';
import { createEmptyDocument, type CreatorLayer } from '../core/projectStore/composition';

const ALL: readonly string[] = MOTION_EFFECT_IDS;

// ── normalizeMotionEffect ────────────────────────────────────────────

describe('normalizeMotionEffect', () => {
  it('round-trips every authored id', () => {
    for (const id of ALL) {
      const n = normalizeMotionEffect({ id, intensity: 0.7 });
      expect(n?.id).toBe(id);
      expect(n?.intensity).toBeCloseTo(0.7);
    }
  });

  it('defaults intensity to 1 when absent', () => {
    expect(normalizeMotionEffect({ id: 'handheld' })?.intensity).toBe(1);
  });

  it('rejects unknown ids (forward-compat degrade to no motion)', () => {
    expect(normalizeMotionEffect({ id: 'vortex-2099', intensity: 1 })).toBeUndefined();
    expect(normalizeMotionEffect('handheld')).toBeUndefined();
    expect(normalizeMotionEffect(null)).toBeUndefined();
    expect(normalizeMotionEffect({})).toBeUndefined();
  });

  it('clamps out-of-range intensity', () => {
    expect(normalizeMotionEffect({ id: 'swerve', intensity: 5 })?.intensity).toBe(1);
    expect(normalizeMotionEffect({ id: 'swerve', intensity: -1 })?.intensity).toBe(0);
    expect(normalizeMotionEffect({ id: 'swerve', intensity: Number.NaN })?.intensity).toBe(1);
  });
});

// ── Determinism + seeding ────────────────────────────────────────────

describe('evaluateMotionEffect — determinism', () => {
  it('same inputs produce identical output (pure evaluation)', () => {
    for (const id of ALL) {
      const a = evaluateMotionEffect({ id, intensity: 1 }, 1200, 5000, 'layer_1');
      const b = evaluateMotionEffect({ id, intensity: 1 }, 1200, 5000, 'layer_1');
      expect(a).toEqual(b);
    }
  });

  it('is not constant in time — every transform effect actually moves', () => {
    for (const id of ALL) {
      // grid-zoom is exempt BY DESIGN: its transform is permanently at
      // rest — the effect is a 3×3 tiled layout resolved on
      // resolvedLayer.gridLayout (gridZoomPatternScale), not a
      // transform. Its motion lives in the layout, not this overlay.
      if (id === 'grid-zoom') continue;
      const a = evaluateMotionEffect({ id, intensity: 1 }, 400, 5000, 'layer_1');
      const b = evaluateMotionEffect({ id, intensity: 1 }, 2000, 5000, 'layer_1');
      const delta =
        Math.abs(a.dx - b.dx) + Math.abs(a.dy - b.dy) +
        Math.abs(a.scale - b.scale) + Math.abs(a.rotationDeg - b.rotationDeg);
      expect(delta).toBeGreaterThan(0.0001);
    }
    // And the exemption is total — the transform never moves at all.
    const a = evaluateMotionEffect({ id: 'grid-zoom', intensity: 1 }, 400, 5000, 'layer_1');
    const b = evaluateMotionEffect({ id: 'grid-zoom', intensity: 1 }, 2000, 5000, 'layer_1');
    expect(a).toEqual(IDENTITY_MOTION);
    expect(b).toEqual(IDENTITY_MOTION);
  });

  it('seed changes the handheld curve (per-layer distinctness)', () => {
    const a = evaluateMotionEffect({ id: 'handheld', intensity: 1 }, 1234, 5000, 'layer_A');
    const b = evaluateMotionEffect({ id: 'handheld', intensity: 1 }, 1234, 5000, 'layer_B');
    expect(a).not.toEqual(b);
  });

  it('seed changes the ken-burns drift direction', () => {
    const seen = new Set<string>();
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const m = evaluateMotionEffect({ id: 'ken-burns', intensity: 1 }, 5000, 5000, seed);
      seen.add(`${Math.sign(m.dx)},${Math.sign(m.dy)}`);
    }
    // Not every seed may produce a unique corner, but there must be more
    // than one direction across five seeds.
    expect(seen.size).toBeGreaterThan(1);
  });

  it('identity when effect is absent, unknown, or intensity 0', () => {
    expect(evaluateMotionEffect(undefined, 100, 5000, 'x')).toEqual(IDENTITY_MOTION);
    expect(evaluateMotionEffect({ id: 'nope' }, 100, 5000, 'x')).toEqual(IDENTITY_MOTION);
    expect(evaluateMotionEffect({ id: 'swerve', intensity: 0 }, 100, 5000, 'x')).toEqual(IDENTITY_MOTION);
  });

  it('intensity eases every channel toward identity', () => {
    for (const id of ALL) {
      const full = evaluateMotionEffect({ id, intensity: 1 }, 2500, 5000, 'seed');
      const half = evaluateMotionEffect({ id, intensity: 0.5 }, 2500, 5000, 'seed');
      expect(Math.abs(half.dx)).toBeCloseTo(Math.abs(full.dx) * 0.5, 5);
      expect(Math.abs(half.dy)).toBeCloseTo(Math.abs(full.dy) * 0.5, 5);
      expect(half.scale).toBeCloseTo(1 + (full.scale - 1) * 0.5, 5);
      expect(half.rotationDeg).toBeCloseTo(full.rotationDeg * 0.5, 5);
    }
  });
});

// ── Rest-pose contract (still export) ────────────────────────────────

describe('evaluateMotionEffect — t=0 rest pose', () => {
  it('every effect rests at (or negligibly near) identity at t=0', () => {
    for (const id of ALL) {
      const m = evaluateMotionEffect({ id, intensity: 1 }, 0, 5000, 'layer_1');
      expect(Math.abs(m.dx)).toBeLessThan(0.001);
      expect(Math.abs(m.dy)).toBeLessThan(0.001);
      expect(Math.abs(m.rotationDeg)).toBeLessThan(0.01);
      // handheld's overscan pad is the documented exception.
      expect(m.scale).toBeGreaterThanOrEqual(id === 'handheld' ? 1.0 : 0.99);
      expect(m.scale).toBeLessThanOrEqual(id === 'handheld' ? 1.05 : 1.001);
    }
  });
});

// ── Effect shapes ────────────────────────────────────────────────────

describe('effect curves', () => {
  it('ken-burns drifts one-way: scale grows through the window', () => {
    const start = evaluateMotionEffect({ id: 'ken-burns', intensity: 1 }, 0, 5000, 's');
    const end = evaluateMotionEffect({ id: 'ken-burns', intensity: 1 }, 5000, 5000, 's');
    expect(start.scale).toBeCloseTo(1, 5);
    expect(end.scale).toBeGreaterThan(1.08);
  });

  it('zoom-blur pulses and returns to rest at both ends', () => {
    const a = evaluateMotionEffect({ id: 'zoom-blur', intensity: 1 }, 0, 3000, 's');
    const b = evaluateMotionEffect({ id: 'zoom-blur', intensity: 1 }, 500, 3000, 's');
    const c = evaluateMotionEffect({ id: 'zoom-blur', intensity: 1 }, 3000, 3000, 's');
    expect(a.scale).toBeCloseTo(1, 5);
    expect(b.scale).toBeGreaterThan(1.05);
    expect(c.scale).toBeCloseTo(1, 5);
  });

  it('grid-zoom carries no transform — it resolves as a grid layout instead', () => {
    // video_grid_zoom is a renderer-level tiling (the iglu samples
    // fract(uv·3·scale)); the transform overlay stays at rest for the
    // whole clip so the real 3×3 grid — resolved on
    // resolvedLayer.gridLayout — is never double-zoomed.
    for (let t = 0; t <= 5000; t += 250) {
      const m = evaluateMotionEffect({ id: 'grid-zoom', intensity: 1 }, t, 5000, 's');
      expect(m).toEqual(IDENTITY_MOTION);
    }
  });

  it('roulette shakes horizontally and settles to rest (iglu intro)', () => {
    let maxDx = 0;
    for (let t = 0; t <= 5000; t += 50) {
      const m = evaluateMotionEffect({ id: 'roulette', intensity: 1 }, t, 5000, 's');
      maxDx = Math.max(maxDx, Math.abs(m.dx));
    }
    const end = evaluateMotionEffect({ id: 'roulette', intensity: 1 }, 5000, 5000, 's');
    // The wrap-scroll reads as a horizontal shake — dx dominates; the
    // intro lands by ~40% of the clip and rests afterwards.
    expect(maxDx).toBeGreaterThan(0.03);
    expect(Math.abs(end.dx)).toBeLessThan(0.001);
    expect(Math.abs(end.rotationDeg)).toBeLessThan(0.001);
    const late = evaluateMotionEffect({ id: 'roulette', intensity: 1 }, 2500, 5000, 's');
    expect(Math.abs(late.dx)).toBeLessThan(0.0001);
    expect(late.scale).toBeCloseTo(1, 5);
    expect(Math.abs(late.rotationDeg)).toBeLessThan(0.001);
  });

  it('swerve surges to a zoom-out peak early and settles (iglu intro)', () => {
    let maxScale = 0;
    let maxRot = 0;
    for (let t = 0; t <= 5000; t += 50) {
      const m = evaluateMotionEffect({ id: 'swerve', intensity: 1 }, t, 5000, 's');
      maxScale = Math.max(maxScale, m.scale);
      maxRot = Math.max(maxRot, m.rotationDeg);
    }
    // The iglu zooms OUT from 2.86× to 1× with a −4° → +13.6° kick —
    // the port compresses that read into the clip's first quarter.
    expect(maxScale).toBeGreaterThan(2);
    expect(maxRot).toBeGreaterThan(10);
    const end = evaluateMotionEffect({ id: 'swerve', intensity: 1 }, 5000, 5000, 's');
    expect(end).toEqual(IDENTITY_MOTION);
  });

  it('handheld stays bounded — the wobble never leaves the overscan', () => {
    for (let t = 0; t <= 20000; t += 137) {
      const m = evaluateMotionEffect({ id: 'handheld', intensity: 1 }, t, 5000, 's');
      expect(Math.abs(m.dx)).toBeLessThanOrEqual(0.02);
      expect(Math.abs(m.dy)).toBeLessThanOrEqual(0.02);
      expect(m.scale).toBeGreaterThanOrEqual(1.0);
    }
  });
});

// ── motionClipDurationMs ─────────────────────────────────────────────

describe('motionClipDurationMs', () => {
  it('image layers use the page duration', () => {
    expect(motionClipDurationMs({ mediaType: 'image' }, 5000)).toBe(5000);
  });

  it('video uses the trimmed window over speed', () => {
    expect(motionClipDurationMs({
      mediaType: 'video', trimStartMs: 1000, trimEndMs: 9000, speed: 2,
    }, 5000)).toBe(4000);
  });

  it('video without trim uses videoDurationMs', () => {
    expect(motionClipDurationMs({ mediaType: 'video', videoDurationMs: 8000 }, 5000)).toBe(8000);
  });

  it('falls back when the video window is empty', () => {
    expect(motionClipDurationMs({ mediaType: 'video', trimStartMs: 100, trimEndMs: 50 }, 4000)).toBe(4000);
  });
});

// ── Schema round-trip ────────────────────────────────────────────────

describe('motionEffect schema', () => {
  const mediaLayer = (motionEffect: unknown): Record<string, unknown> => ({
    id: 'media_1',
    type: 'media',
    x: 0.5, y: 0.5, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 0,
    locked: false, hidden: false, opacity: 1,
    payload: {
      mediaUri: 'https://cdn.example.com/v.mp4',
      mediaType: 'video',
      contentFit: 'cover',
      opacity: 1,
      motionEffect,
    },
  });

  it('round-trips a valid motionEffect through CreatorLayerSchema', () => {
    const parsed = CreatorLayerSchema.parse(mediaLayer({ id: 'handheld', intensity: 0.8 }));
    expect(parsed.type).toBe('media');
    if (parsed.type === 'media') {
      expect(parsed.payload.motionEffect?.id).toBe('handheld');
      expect(parsed.payload.motionEffect?.intensity).toBeCloseTo(0.8);
    }
  });

  it('defaults intensity to 1', () => {
    const parsed = CreatorLayerSchema.parse(mediaLayer({ id: 'ken-burns' }));
    if (parsed.type === 'media') {
      expect(parsed.payload.motionEffect?.intensity).toBe(1);
    }
  });

  it('drops an unknown id to undefined — the layer survives (salvage)', () => {
    const parsed = CreatorLayerSchema.parse(mediaLayer({ id: 'spin-max' }));
    if (parsed.type === 'media') {
      expect(parsed.payload.motionEffect).toBeUndefined();
    }
  });

  it('absent field stays absent (no default motion)', () => {
    const raw = mediaLayer(undefined);
    delete (raw.payload as Record<string, unknown>)['motionEffect'];
    const parsed = CreatorLayerSchema.parse(raw);
    if (parsed.type === 'media') {
      expect(parsed.payload.motionEffect).toBeUndefined();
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

const mediaLayerWithMotion = (): CreatorLayer => ({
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
    motionEffect: { id: 'grid-zoom', intensity: 1 },
  },
});

describe('evaluateScene — motion overlay', () => {
  const sceneAt = (clipTimeMs: number, layer = mediaLayerWithMotion()) => {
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

  it('grid-zoom resolves as a synthetic 3×3 grid, not a transform', () => {
    // The iglu opens tiled and zooms into the centre cell over the
    // fixedIntro — resolvedLayer.gridLayout carries the layout while
    // the transform stays at the authored pose at every time.
    const start = sceneAt(0).layers[0]!;
    const mid = sceneAt(400).layers[0]!;
    const end = sceneAt(2500).layers[0]!;
    expect(start.transform.scale).toBeCloseTo(1, 5);
    expect(mid.transform.scale).toBeCloseTo(1, 5);
    expect(start.gridLayout).toEqual({ size: 3, patternScale: 1 / 3 });
    expect(mid.gridLayout!.size).toBe(3);
    expect(mid.gridLayout!.patternScale).toBeGreaterThan(1 / 3);
    expect(mid.gridLayout!.patternScale).toBeLessThan(1);
    expect(end.gridLayout).toEqual({ size: 3, patternScale: 1 });
  });

  it('rests at the authored transform at t=0', () => {
    const t = sceneAt(0).layers[0]!.transform;
    expect(t.x).toBeCloseTo(0.5 * 360, 3);
    expect(t.y).toBeCloseTo(0.5 * 640, 3);
    expect(t.scale).toBeCloseTo(1, 3);
  });

  it('leaves non-media layers untouched', () => {
    const doc = createEmptyDocument('poster');
    const deco: CreatorLayer = {
      id: 'deco', type: 'decorative',
      x: 0.5, y: 0.5, width: 0.2, height: 0.2,
      scale: 1, rotation: 0, zIndex: 1,
      locked: false, hidden: false, opacity: 1,
      payload: { shape: 'circle', color: '#fff', opacity: 1 },
    };
    const document = { ...doc, pages: [{ ...doc.pages[0], durationMs: 5000, layers: [mediaLayerWithMotion(), deco] }] };
    const scene = evaluateScene({
      document,
      page: document.pages[0],
      clipTimeMs: 2500,
      viewport: { width: 360, height: 640 },
      profile,
    });
    const d = scene.layers.find((rl) => rl.layer.id === 'deco')!.transform;
    expect(d.scale).toBeCloseTo(1, 5);
  });

  it('static evaluation (no clock) renders the authored transform', () => {
    const doc = createEmptyDocument('poster');
    const document = { ...doc, pages: [{ ...doc.pages[0], layers: [mediaLayerWithMotion()] }] };
    const scene = evaluateScene({
      document,
      page: document.pages[0],
      viewport: { width: 360, height: 640 },
      profile,
    });
    expect(scene.layers[0]!.transform.scale).toBeCloseTo(1, 5);
  });
});
