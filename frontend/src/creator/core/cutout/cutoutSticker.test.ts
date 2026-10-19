import { describe, expect, it } from 'vitest';

import { CreatorLayerSchema } from '../projectStore/composition';
import {
  buildCutoutStickerLayer,
  cutoutContentAspect,
} from './cutoutSticker';
import type { CutoutResult } from './CutoutService';

const RESULT: CutoutResult = {
  uri: 'file:///original.jpg',
  maskUri: 'file:///mask.png',
  maskRef: {
    type: 'alpha-mask',
    uri: 'file:///mask.png',
    sourceAssetId: 'file:///original.jpg',
    modelVersion: 'skia-brush-v1',
  },
  featherPx: 2,
  invert: false,
};

describe('cutoutContentAspect', () => {
  it('derives w/h from opaque bounds', () => {
    expect(
      cutoutContentAspect({ x: 10, y: 20, width: 100, height: 50 }),
    ).toBeCloseTo(2, 5);
  });

  it('returns null for empty or degenerate bounds', () => {
    expect(cutoutContentAspect(null)).toBeNull();
    expect(cutoutContentAspect({ x: 0, y: 0, width: 0, height: 10 })).toBeNull();
  });
});

describe('buildCutoutStickerLayer', () => {
  it('produces a schema-valid media layer', () => {
    const layer = buildCutoutStickerLayer(RESULT, { contentAspect: 1.5 });
    expect(() => CreatorLayerSchema.parse(layer)).not.toThrow();
  });

  it('carries the original URI and the mask reference non-destructively', () => {
    const layer = buildCutoutStickerLayer(RESULT, { contentAspect: 1 });
    if (layer.type !== 'media') throw new Error('expected media layer');
    expect(layer.payload.mediaUri).toBe('file:///original.jpg');
    expect(layer.payload.contentFit).toBe('contain');
    expect(layer.maskRef).toBe('file:///mask.png');
  });

  it('centres the sticker and sizes it to the subject aspect', () => {
    const layer = buildCutoutStickerLayer(RESULT, { contentAspect: 2 });
    expect(layer.x).toBe(0.5);
    expect(layer.y).toBe(0.5);
    expect(layer.width).toBeCloseTo(0.5, 5);
    expect(layer.height).toBeCloseTo(0.25, 5);
    expect(layer.rotation).toBe(0);
    expect(layer.scale).toBe(1);
  });

  it('clamps height for extreme aspects inside the schema bounds', () => {
    const tall = buildCutoutStickerLayer(RESULT, { contentAspect: 0.05 });
    expect(tall.height).toBeLessThanOrEqual(1);
    expect(tall.height).toBeGreaterThan(0);
    const wide = buildCutoutStickerLayer(RESULT, {
      contentAspect: 100,
      width: 0.9,
    });
    expect(wide.width).toBeLessThanOrEqual(1);
    expect(() => CreatorLayerSchema.parse(wide)).not.toThrow();
  });

  it('assigns a unique stable-prefixed id per sticker', () => {
    const a = buildCutoutStickerLayer(RESULT);
    const b = buildCutoutStickerLayer(RESULT);
    expect(a.id).toMatch(/^cutout_/);
    expect(a.id).not.toBe(b.id);
  });
});
