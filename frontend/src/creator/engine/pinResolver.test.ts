/**
 * pinResolver — object-pin transform math.
 *
 * Covers the contract every consumer shares: evaluateScene (preview/
 * viewer/export scene state), the canvas playback hook, the pin
 * gesture commit, and the export serializers. The math is pure — no RN,
 * no Skia — so these tests run anywhere.
 */
import { describe, expect, it } from 'vitest';

import type { CreatorDocument, CreatorLayer, CreatorPage } from '../core/projectStore/composition';
import {
  anchorFromCanvasPoint,
  bakePinsForStill,
  compilePinsToKeyframes,
  resolveAnimatedTransform,
  PIN_KEYFRAME_SAMPLE_MS,
  type PinResolveContext,
} from './pinResolver';

// ── Fixtures ────────────────────────────────────────────────────────

const mediaPayload = { mediaUri: 'file:///a.jpg', mediaType: 'image' as const, contentFit: 'cover' as const, opacity: 1 };

function layer(partial: { id: string; type: CreatorLayer['type'] } & Record<string, unknown>): CreatorLayer {
  return {
    x: 0.5, y: 0.5, width: 0.5, height: 0.5, scale: 1, rotation: 0,
    zIndex: 1, locked: false, hidden: false, opacity: 1,
    ...partial,
  } as unknown as CreatorLayer;
}

/** A full-bleed-ish target photo: centre 0.5/0.5, 80%×80% of canvas. */
const target = (over: Partial<CreatorLayer> = {}) =>
  layer({ id: 'target', type: 'media', width: 0.8, height: 0.8, payload: mediaPayload, ...over });

/** A sticker pinned to `target` at the given normalized anchor. */
const pinned = (over: Partial<CreatorLayer> = {}, anchor = { x: 0.5, y: 0.5 }) =>
  layer({
    id: 'sticker', type: 'decorative', width: 0.2, height: 0.2,
    pin: { layerId: 'target', anchor },
    ...over,
  });

const viewport = { width: 1000, height: 1000 };

function ctxFor(layers: CreatorLayer[], over: Partial<PinResolveContext> = {}): PinResolveContext {
  return {
    viewport,
    layersById: new Map(layers.map((l) => [l.id, l])),
    ...over,
  };
}

// ── resolveAnimatedTransform ────────────────────────────────────────

describe('resolveAnimatedTransform — unpinned', () => {
  it('returns the authored transform when no pin is set', () => {
    const l = layer({ id: 'a', type: 'text', x: 0.3, y: 0.7, scale: 2, rotation: 15 });
    const t = resolveAnimatedTransform(l, ctxFor([l]));
    expect(t).toMatchObject({ x: 0.3, y: 0.7, scale: 2, rotationDeg: 15 });
  });

  it('interpolates position/scale/rotation keyframes at clip time', () => {
    const l = layer({
      id: 'a', type: 'text', x: 0.1, y: 0.1, scale: 1, rotation: 0,
      keyframes: [
        { id: 'k1', layerId: 'a', property: 'positionX', timeMs: 0, value: 0.1, easing: 'linear' },
        { id: 'k2', layerId: 'a', property: 'positionX', timeMs: 1000, value: 0.9, easing: 'linear' },
        { id: 'k3', layerId: 'a', property: 'scale', timeMs: 0, value: 1, easing: 'linear' },
        { id: 'k4', layerId: 'a', property: 'scale', timeMs: 1000, value: 3, easing: 'linear' },
      ],
    });
    const mid = resolveAnimatedTransform(l, ctxFor([l], { clipTimeMs: 500 }));
    expect(mid.x).toBeCloseTo(0.5, 5);
    expect(mid.scale).toBeCloseTo(2, 5);
    // Static context ignores keyframes entirely.
    const stat = resolveAnimatedTransform(l, ctxFor([l]));
    expect(stat.x).toBeCloseTo(0.1, 5);
    expect(stat.scale).toBeCloseTo(1, 5);
  });
});

describe('resolveAnimatedTransform — pinned', () => {
  it('places the sticker centre on the target anchor (centre anchor = target centre)', () => {
    const t = target();
    const s = pinned({}, { x: 0.5, y: 0.5 });
    const r = resolveAnimatedTransform(s, ctxFor([t, s]));
    // Target centre is (0.5, 0.5) → sticker centre lands there too.
    expect(r.x).toBeCloseTo(0.5, 6);
    expect(r.y).toBeCloseTo(0.5, 6);
    // Scale ratio 1 → authored scale preserved.
    expect(r.scale).toBeCloseTo(1, 6);
    expect(r.rotationDeg).toBeCloseTo(0, 6);
  });

  it('offsets the anchor inside the target box (top-left anchor)', () => {
    const t = target(); // 0.8×0.8 centred → half extents 0.4
    const s = pinned({}, { x: 0, y: 0 });
    const r = resolveAnimatedTransform(s, ctxFor([t, s]));
    // Anchor (0,0) = target's top-left corner = centre − half extents.
    expect(r.x).toBeCloseTo(0.5 - 0.4, 6);
    expect(r.y).toBeCloseTo(0.5 - 0.4, 6);
  });

  it('follows the target keyframed position', () => {
    const t = target({
      keyframes: [
        { id: 'k1', layerId: 'target', property: 'positionX', timeMs: 0, value: 0.2, easing: 'linear' },
        { id: 'k2', layerId: 'target', property: 'positionX', timeMs: 1000, value: 0.8, easing: 'linear' },
        { id: 'k3', layerId: 'target', property: 'positionY', timeMs: 0, value: 0.5, easing: 'linear' },
        { id: 'k4', layerId: 'target', property: 'positionY', timeMs: 1000, value: 0.5, easing: 'linear' },
      ],
    });
    const s = pinned({}, { x: 0.5, y: 0.5 });
    const r = resolveAnimatedTransform(s, ctxFor([t, s], { clipTimeMs: 1000 }));
    expect(r.x).toBeCloseTo(0.8, 6);
    expect(r.y).toBeCloseTo(0.5, 6);
  });

  it('scales with the target scale RATIO (authored rest excluded)', () => {
    // Target authored scale 2, animated scale 4 → ratio 2 → sticker ×2.
    const t = target({ scale: 2 });
    const s = pinned({ scale: 0.5 }, { x: 0.5, y: 0.5 });
    const staticR = resolveAnimatedTransform(s, ctxFor([t, s]));
    // Static: targetTransform.scale = 2 (authored), restScale = 2 → ratio 1.
    expect(staticR.scale).toBeCloseTo(0.5, 6);
    const tAnim = target({
      scale: 2,
      keyframes: [
        { id: 'k1', layerId: 'target', property: 'scale', timeMs: 0, value: 2, easing: 'linear' },
        { id: 'k2', layerId: 'target', property: 'scale', timeMs: 1000, value: 4, easing: 'linear' },
      ],
    });
    const s2 = pinned({ scale: 0.5 }, { x: 0.5, y: 0.5 });
    const r = resolveAnimatedTransform(s2, ctxFor([tAnim, s2], { clipTimeMs: 1000 }));
    expect(r.scale).toBeCloseTo(1, 6); // 0.5 × (4/2)
  });

  it('inherits only the target rotation DELTA, not static tilt', () => {
    // Static tilted target (rotation 30 authored) → sticker stays upright.
    const tilted = target({ rotation: 30 });
    const s = pinned({}, { x: 0.5, y: 0.5 });
    const rStatic = resolveAnimatedTransform(s, ctxFor([tilted, s]));
    expect(rStatic.rotationDeg).toBeCloseTo(0, 6);
    // Target rotating 0→90 over time → sticker picks up the delta.
    const rotating = target({
      keyframes: [
        { id: 'k1', layerId: 'target', property: 'rotation', timeMs: 0, value: 0, easing: 'linear' },
        { id: 'k2', layerId: 'target', property: 'rotation', timeMs: 1000, value: 90, easing: 'linear' },
      ],
    });
    const rAnim = resolveAnimatedTransform(s, ctxFor([rotating, s], { clipTimeMs: 1000 }));
    expect(rAnim.rotationDeg).toBeCloseTo(90, 6);
  });

  it('rotates the anchor offset with the target', () => {
    // Anchor at target's right edge (x=1,y=0.5); target rotated 90° CW
    // carries that edge to the bottom of the canvas.
    const t = target({
      keyframes: [
        { id: 'k1', layerId: 'target', property: 'rotation', timeMs: 0, value: 0, easing: 'linear' },
        { id: 'k2', layerId: 'target', property: 'rotation', timeMs: 1000, value: 90, easing: 'linear' },
      ],
    });
    const s = pinned({}, { x: 1, y: 0.5 });
    const r = resolveAnimatedTransform(s, ctxFor([t, s], { clipTimeMs: 1000 }));
    // Local offset (0.4·1000, 0) rotated 90° CW → (0, +0.4·1000) px.
    // Centre (500,500) + (0,400) → normalised (0.5, 0.9).
    expect(r.x).toBeCloseTo(0.5, 5);
    expect(r.y).toBeCloseTo(0.9, 5);
  });

  it('falls back to the authored transform when the target is deleted', () => {
    const s = pinned({ x: 0.25, y: 0.75 });
    const r = resolveAnimatedTransform(s, ctxFor([s])); // no 'target' in map
    expect(r.x).toBeCloseTo(0.25, 6);
    expect(r.y).toBeCloseTo(0.75, 6);
  });

  it('terminates on pin cycles', () => {
    const a = layer({ id: 'a', type: 'text', pin: { layerId: 'b', anchor: { x: 0.5, y: 0.5 } } });
    const b = layer({ id: 'b', type: 'text', pin: { layerId: 'a', anchor: { x: 0.5, y: 0.5 } } });
    const r = resolveAnimatedTransform(a, ctxFor([a, b]));
    // Must terminate — result is some finite transform, never a hang.
    expect(Number.isFinite(r.x)).toBe(true);
    expect(Number.isFinite(r.y)).toBe(true);
  });
});

// ── anchorFromCanvasPoint ───────────────────────────────────────────

describe('anchorFromCanvasPoint', () => {
  it('maps the target centre drop to anchor (0.5, 0.5)', () => {
    const t = target();
    const anchor = anchorFromCanvasPoint(t, { x: 0.5, y: 0.5 }, ctxFor([t]));
    expect(anchor.x).toBeCloseTo(0.5, 6);
    expect(anchor.y).toBeCloseTo(0.5, 6);
  });

  it('maps a drop at the target top-left to anchor (0, 0)', () => {
    const t = target(); // half extents 0.4 → top-left at (0.1, 0.1)
    const anchor = anchorFromCanvasPoint(t, { x: 0.1, y: 0.1 }, ctxFor([t]));
    expect(anchor.x).toBeCloseTo(0, 5);
    expect(anchor.y).toBeCloseTo(0, 5);
  });

  it('round-trips: anchor → placement → same canvas point', () => {
    const t = target();
    const drop = { x: 0.3, y: 0.6 };
    const anchor = anchorFromCanvasPoint(t, drop, ctxFor([t]));
    const s = pinned({}, anchor);
    const placed = resolveAnimatedTransform(s, ctxFor([t, s]));
    // The sticker's centre should land at the drop point.
    expect(placed.x).toBeCloseTo(drop.x, 5);
    expect(placed.y).toBeCloseTo(drop.y, 5);
  });
});

// ── bakePinsForStill / compilePinsToKeyframes ───────────────────────

function docWith(layers: CreatorLayer[]): CreatorDocument {
  const page: CreatorPage = { id: 'page', layers } as CreatorPage;
  return {
    id: 'doc', type: 'poster',
    canvas: { aspectRatio: 1, background: { type: 'color', value: '#000' } },
    pages: [page],
  } as unknown as CreatorDocument;
}

describe('bakePinsForStill', () => {
  it('writes the resolved pose into x/y/scale/rotation and strips pin', () => {
    const t = target();
    const s = pinned({}, { x: 0, y: 0 }); // top-left anchor → (0.1, 0.1)
    const baked = bakePinsForStill(docWith([t, s]), 'page');
    const bakedSticker = baked.pages[0].layers.find((l) => l.id === 'sticker')!;
    expect(bakedSticker.pin).toBeUndefined();
    expect(bakedSticker.x).toBeCloseTo(0.1, 6);
    expect(bakedSticker.y).toBeCloseTo(0.1, 6);
    // Untouched layers pass through by reference.
    expect(baked.pages[0].layers.find((l) => l.id === 'target')).toBe(t);
    // The source document is never mutated.
    expect(s.pin).toBeDefined();
  });
});

describe('compilePinsToKeyframes', () => {
  it('replaces transform tracks with dense pin-resolved samples, keeps opacity', () => {
    const t = target({
      keyframes: [
        { id: 'k1', layerId: 'target', property: 'positionX', timeMs: 0, value: 0.2, easing: 'linear' },
        { id: 'k2', layerId: 'target', property: 'positionX', timeMs: 1000, value: 0.8, easing: 'linear' },
      ],
    });
    const s = pinned({
      keyframes: [
        { id: 'o1', layerId: 'sticker', property: 'opacity', timeMs: 0, value: 1, easing: 'linear' },
        { id: 'o2', layerId: 'sticker', property: 'opacity', timeMs: 1000, value: 0, easing: 'linear' },
        { id: 'p1', layerId: 'sticker', property: 'positionX', timeMs: 0, value: 0.9, easing: 'linear' },
      ],
    }, { x: 0.5, y: 0.5 });
    const page: CreatorPage = { id: 'page', durationMs: 1000, layers: [t, s] } as CreatorPage;
    const doc = { ...docWith([t, s]), pages: [page] } as CreatorDocument;
    const compiled = compilePinsToKeyframes(doc);
    const cs = compiled.pages[0].layers.find((l) => l.id === 'sticker')!;
    expect(cs.pin).toBeUndefined();
    const props = new Set(cs.keyframes!.map((k) => k.property));
    // positionX authored track is gone (pin owns position); opacity kept.
    expect(props.has('opacity')).toBe(true);
    expect(cs.keyframes!.filter((k) => k.property === 'opacity')).toHaveLength(2);
    // Dense samples exist for all four transform channels.
    for (const prop of ['positionX', 'positionY', 'scale', 'rotation'] as const) {
      const samples = cs.keyframes!.filter((k) => k.property === prop);
      expect(samples.length).toBeGreaterThanOrEqual(2);
      expect(samples[0].timeMs).toBe(0);
    }
    // First sample follows the target's t=0 pose (x=0.2).
    const firstX = cs.keyframes!.find((k) => k.property === 'positionX' && k.timeMs === 0)!;
    expect(firstX.value).toBeCloseTo(0.2, 5);
    // Sample step is the documented cadence.
    const times = [...new Set(cs.keyframes!.map((k) => k.timeMs))].sort((a, b) => a - b);
    expect(times[1] - times[0]).toBe(PIN_KEYFRAME_SAMPLE_MS);
  });

  it('returns the same document reference when nothing is pinned', () => {
    const doc = docWith([target(), layer({ id: 't', type: 'text' })]);
    expect(compilePinsToKeyframes(doc)).toBe(doc);
    expect(bakePinsForStill(doc)).toBe(doc);
  });
});
