import { describe, expect, it } from 'vitest';
import { evaluateAllKeyframes, evaluateKeyframes } from '../../core/playback/KeyframeEvaluator';
import { evaluateScene } from '../../engine/evaluateScene';
import type { RenderProfile } from '../../engine/renderProfiles';
import { createEmptyDocument, type CreatorLayer } from '../../core/projectStore/composition';
import type { Keyframe } from './KeyframeTypes';

// Keyframe authoring audit: every property the editor can author must be
// evaluated on BOTH render paths — the interactive canvas
// (useLayerTemporalPlayback, which already covers the six properties)
// and the export/still path (evaluateAllKeyframes → evaluateScene).
// `positionX`/`positionY` were evaluatable-but-unauthorable; they are now
// authored, so this test pins that the evaluator and the export renderer
// actually apply them.

const profile: RenderProfile = {
  id: 'export',
  column: 'export',
  activeCapabilities: new Set(),
  skiaVideoFrames: false,
  videoEffects: false,
  audio: false,
  interactive: false,
};

const kf = (property: Keyframe['property'], timeMs: number, value: number): Keyframe =>
  ({ id: `${property}_${timeMs}`, layerId: 'deco', property, timeMs, value, easing: 'linear' });

const KEYFRAMES: Keyframe[] = [
  kf('positionY', 0, 0.2),
  kf('positionY', 1000, 0.8),
  kf('positionX', 0, 0.9),
  kf('scale', 0, 2),
];

const layerWithKeyframes = (): CreatorLayer => ({
  id: 'deco',
  type: 'decorative',
  x: 0.5, y: 0.5, width: 0.2, height: 0.2,
  scale: 1, rotation: 0, zIndex: 0, locked: false, hidden: false, opacity: 1,
  payload: { shape: 'circle', color: '#ffffff', opacity: 1 },
  keyframes: KEYFRAMES,
});

describe('keyframe audit — evaluatable properties', () => {
  it('evaluates positionX/positionY alongside the authored set', () => {
    const values = evaluateAllKeyframes(KEYFRAMES, 500);
    expect(values.positionX).toBeCloseTo(0.9, 5);
    // Midpoint of the 0.2 → 0.8 linear ramp at t=500ms.
    expect(values.positionY).toBeCloseTo(0.5, 5);
    expect(values.scale).toBe(2);
    // Per-property evaluation agrees (the interactive path's grammar).
    expect(evaluateKeyframes(KEYFRAMES, 500, 'positionY')).toBeCloseTo(0.5, 5);
  });
});

describe('keyframe audit — export render path', () => {
  it('applies positionX/positionY to the resolved transform', () => {
    const doc = createEmptyDocument('poster');
    const layer = layerWithKeyframes();
    const document = { ...doc, pages: [{ ...doc.pages[0], layers: [layer] }] };
    const scene = evaluateScene({
      document,
      page: document.pages[0],
      clipTimeMs: 500,
      viewport: { width: 360, height: 640 },
      profile,
    });
    const resolved = scene.layers.find((rl) => rl.layer.id === 'deco');
    expect(resolved).toBeDefined();
    // Same grammar as the canvas renderer: positionX wins over the
    // legacy `position` track; positionY drives the vertical axis.
    expect(resolved!.transform.x).toBeCloseTo(0.9 * 360, 3);
    expect(resolved!.transform.y).toBeCloseTo(0.5 * 640, 3);
    expect(resolved!.transform.scale).toBe(2);
  });

  it('falls back to the authored layer transform with no keyframes', () => {
    const doc = createEmptyDocument('poster');
    const layer = { ...layerWithKeyframes(), keyframes: undefined };
    const document = { ...doc, pages: [{ ...doc.pages[0], layers: [layer] }] };
    const scene = evaluateScene({
      document,
      page: document.pages[0],
      clipTimeMs: 500,
      viewport: { width: 360, height: 640 },
      profile,
    });
    expect(scene.layers[0].transform.x).toBeCloseTo(0.5 * 360, 3);
    expect(scene.layers[0].transform.y).toBeCloseTo(0.5 * 640, 3);
  });
});
