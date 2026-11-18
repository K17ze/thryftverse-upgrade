/**
 * Live vs committed stroke parity — `brushStrokeElements` is the single
 * builder used by BOTH StrokePath and LiveStrokePath; this test renders the
 * same inputs through both call shapes and asserts the element structure
 * is identical (same elements, props, and order — only the key differs).
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

// Skia's native module isn't linked under vitest; the brush graph only
// needs the declarative component names (element types) and Skia.Path.Make.
vi.mock('@shopify/react-native-skia', () => ({
  Group: 'BrushGroup',
  Path: 'BrushPath',
  Paint: 'BrushPaint',
  Rect: 'BrushRect',
  Oval: 'BrushOval',
  Canvas: 'BrushCanvas',
  Blur: 'BrushBlur',
  Morphology: 'BrushMorphology',
  DisplacementMap: 'BrushDisplacementMap',
  Turbulence: 'BrushTurbulence',
  ColorMatrix: 'BrushColorMatrix',
  BlurMask: 'BrushBlurMask',
  Image: 'BrushImage',
  Skia: {
    Path: { Make: () => ({ moveTo: () => {}, lineTo: () => {}, cubicTo: () => {}, dispose: () => {} }) },
    Color: (c: string) => c,
  },
}));
vi.mock('../../core/drawing/EmojiStroke', () => ({ EmojiStroke: () => null }));
import { brushStrokeElements } from '../../core/drawing/drawingSkia';
import { StrokePath, LiveStrokePath } from '../../core/drawing/drawingSkia';

type Node = { type: unknown; props: Record<string, unknown>; key: string | null };
function shape(node: unknown): unknown {
  if (node === null || node === undefined) return node;
  if (Array.isArray(node)) return node.map(shape);
  if (typeof node !== 'object') return node;
  const el = node as Node;
  if (!el.props) return node;
  const type = typeof el.type === 'function'
    ? (el.type as { displayName?: string; name?: string }).name
    : el.type;
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(el.props)) {
    if (k === 'children' || k === 'key') continue;
    props[k] = typeof v === 'function' ? '<fn>' : v === null ? null : typeof v === 'object' ? '<obj>' : v;
  }
  return { type, props, children: shape(el.props['children']) };
}

function hasProp(node: unknown, name: string): boolean {
  if (Array.isArray(node)) return node.some(n => hasProp(n, name));
  if (!node || typeof node !== 'object') return false;
  const n = node as { props?: Record<string, unknown>; children?: unknown };
  if (n.props && name in n.props) return true;
  return hasProp(n.children, name);
}

const shared = {
  path: {} as never,
  size: 8,
  color: '#22ff88',
  userOpacity: 0.9,
  layerWidth: 360,
  layerHeight: 390,
  seed: 3,
};

describe('brushStrokeElements — live/committed parity', () => {
  it('neon produces identical halo+core structure for committed and live inputs', () => {
    const committed = brushStrokeElements({ ...shared, key: 'committed_s1', brushType: 'neon' });
    const live = brushStrokeElements({ ...shared, key: 'live', brushType: 'neon' });
    expect(shape(live)).toEqual(shape(committed));
    // And it really is the halo graph — a BlurMask (blur prop) under the
    // stroked halo path.
    expect(hasProp(shape(committed), 'blur')).toBe(true);
  });

  it('marker produces identical roughened structure for committed and live inputs', () => {
    const committed = brushStrokeElements({ ...shared, key: 'committed_s1', brushType: 'marker' });
    const live = brushStrokeElements({ ...shared, key: 'live', brushType: 'marker' });
    expect(shape(live)).toEqual(shape(committed));
    // The tooth: a DstIn rect and a displacement map appear in the tree.
    const s = shape(committed) as { children?: unknown };
    expect(hasProp(s, 'dstIn')).toBe(false); // blendMode lives on the paint props
    expect(hasProp(s, 'blendMode')).toBe(true);
    expect(hasProp(s, 'scale')).toBe(true); // DisplacementMap scale
  });

  it('pen produces identical plain structure for committed and live inputs', () => {
    const committed = brushStrokeElements({ ...shared, key: 'committed_s1', brushType: 'pen' });
    const live = brushStrokeElements({ ...shared, key: 'live', brushType: 'pen' });
    expect(shape(live)).toEqual(shape(committed));
  });

  it('marker with points renders textured stamps — elliptical marks plus a fiber DstIn mask', () => {
    const points = [
      { x: 40, y: 200 }, { x: 120, y: 190 }, { x: 200, y: 205 }, { x: 300, y: 195 },
    ];
    const committed = brushStrokeElements({ ...shared, key: 'committed_s1', brushType: 'marker', points });
    const s = shape(committed) as { children?: unknown };
    // Stamps: BrushOval elements rotated by per-stamp tangent+jitter.
    const ovals: unknown[] = [];
    let dstInMasks = 0;
    const collect = (node: unknown): void => {
      if (Array.isArray(node)) { node.forEach(collect); return; }
      if (!node || typeof node !== 'object') return;
      const n = node as { type?: unknown; props?: Record<string, unknown>; children?: unknown };
      if (n.type === 'BrushOval') ovals.push(node);
      if (n.props && n.props['blendMode'] === 'dstIn') dstInMasks += 1;
      collect(n.children);
    };
    collect(s);
    expect(ovals.length).toBeGreaterThan(3);
    // Tooth mask + the new anisotropic paper-fiber mask = two DstIn rects.
    expect(dstInMasks).toBe(2);
  });

  it('animated doodles produce identical committed/live structure at the same frame', () => {
    const points = [
      { x: 40, y: 200 }, { x: 120, y: 190 }, { x: 200, y: 205 }, { x: 300, y: 195 },
    ];
    const committed = brushStrokeElements({ ...shared, key: 'committed_s1', brushType: 'wiggle', points, timeSec: 0.35 });
    const live = brushStrokeElements({ ...shared, key: 'live', brushType: 'wiggle', points, timeSec: 0.35 });
    expect(shape(live)).toEqual(shape(committed));
  });

  it('glitter emits speck ovals along the stroke — and the field moves with timeSec', () => {
    const points = [
      { x: 40, y: 200 }, { x: 120, y: 190 }, { x: 200, y: 205 }, { x: 300, y: 195 },
    ];
    const t1 = shape(brushStrokeElements({ ...shared, brushType: 'glitter', points, timeSec: 0.1 }));
    const t2 = shape(brushStrokeElements({ ...shared, brushType: 'glitter', points, timeSec: 0.8 }));
    const ovals: unknown[] = [];
    const collect = (node: unknown): void => {
      if (Array.isArray(node)) { node.forEach(collect); return; }
      if (!node || typeof node !== 'object') return;
      const n = node as { type?: unknown; children?: unknown };
      if (n.type === 'BrushOval') ovals.push(node);
      collect(n.children);
    };
    collect(t1);
    expect(ovals.length).toBeGreaterThan(0);
    // Same stroke, same builder — different frame → a different speck field.
    expect(t1).not.toEqual(t2);
  });

  it('pixelate emits grid blocks instead of a stroked core path', () => {
    const points = [
      { x: 40, y: 200 }, { x: 120, y: 190 }, { x: 200, y: 205 }, { x: 300, y: 195 },
    ];
    const s = shape(brushStrokeElements({ ...shared, brushType: 'pixelate', points, timeSec: 0 }));
    const rects: unknown[] = [];
    const paths: unknown[] = [];
    const collect = (node: unknown): void => {
      if (Array.isArray(node)) { node.forEach(collect); return; }
      if (!node || typeof node !== 'object') return;
      const n = node as { type?: unknown; children?: unknown };
      if (n.type === 'BrushRect') rects.push(node);
      if (n.type === 'BrushPath') paths.push(node);
      collect(n.children);
    };
    collect(s);
    expect(rects.length).toBeGreaterThan(3);
    expect(paths.length).toBe(0);
  });

  it('stamp brushes are deterministic — same inputs, identical structure', () => {
    const points = [{ x: 10, y: 10 }, { x: 100, y: 30 }, { x: 200, y: 20 }];
    const a = shape(brushStrokeElements({ ...shared, brushType: 'chalk', points }));
    const b = shape(brushStrokeElements({ ...shared, brushType: 'chalk', points }));
    expect(a).toEqual(b);
  });

  it('StrokePath and LiveStrokePath render through the same builder', () => {
    // Structural check via source: both functions call brushStrokeElements
    // with the resolved tool — there is no second per-brush table.
    const stroke = { id: 's1', brushType: 'neon' as const, color: '#22ff88', size: 8, opacity: 0.9,
      points: [{ x: 1, y: 1 }, { x: 10, y: 5 }, { x: 20, y: 1 }] };
    const a = shape((StrokePath as unknown as { type: (p: unknown) => unknown }).type({
      stroke, keyPrefix: 'committed', seed: 0, layerWidth: 360, layerHeight: 390 }));
    const b = shape(LiveStrokePath({
      meta: stroke as never, path: {} as never, layerWidth: 360, layerHeight: 390 }));
    expect(b).toEqual(a);
  });
});
