import { describe, expect, it } from 'vitest';
import { BRUSH_SPECS, SELECTABLE_BRUSHES, brushSpec } from './DrawingBrushes';
import type { BrushType } from '../../core/projectStore/composition/drawingTypes';
import en from '../../../i18n/locales/en.json';

const ALL_BRUSHES: BrushType[] = [
  'pen', 'marker', 'highlighter', 'neon', 'glow', 'chalk',
  'wiggle', 'electricity', 'glitter', 'water', 'pixelate',
  'eraser', 'emoji',
];

describe('DrawingBrushes — parametric brush metadata', () => {
  it('ships a spec for every brush type the stroke schema accepts', () => {
    for (const type of ALL_BRUSHES) {
      expect(BRUSH_SPECS[type].type).toBe(type);
    }
    expect(Object.keys(BRUSH_SPECS).sort()).toEqual([...ALL_BRUSHES].sort());
  });

  it('keeps authored size bounds sane — default inside [min, max]', () => {
    for (const spec of Object.values(BRUSH_SPECS)) {
      expect(spec.minSize).toBeGreaterThan(0);
      expect(spec.minSize).toBeLessThan(spec.maxSize);
      expect(spec.defaultSize).toBeGreaterThanOrEqual(spec.minSize);
      expect(spec.defaultSize).toBeLessThanOrEqual(spec.maxSize);
      expect(spec.defaultOpacity).toBeGreaterThan(0);
      expect(spec.defaultOpacity).toBeLessThanOrEqual(100);
    }
  });

  it('marks eraser and emoji as non-color brushes — the palette stays hidden', () => {
    expect(brushSpec('eraser').usesColor).toBe(false);
    expect(brushSpec('emoji').usesColor).toBe(false);
    for (const type of ['pen', 'marker', 'highlighter', 'neon'] as const) {
      expect(brushSpec(type).usesColor).toBe(true);
    }
  });

  it('mirrors the rasterizer: highlighter previews wider and fainter, marker fainter', () => {
    expect(brushSpec('highlighter').previewWidthFactor).toBeCloseTo(1.8);
    expect(brushSpec('highlighter').previewAlphaFactor).toBeCloseTo(0.3);
    expect(brushSpec('marker').previewAlphaFactor).toBeCloseTo(0.9);
    expect(brushSpec('pen').previewAlphaFactor).toBe(1);
    for (const spec of Object.values(BRUSH_SPECS)) {
      expect(spec.previewWidthFactor).toBeGreaterThan(0);
      expect(spec.previewAlphaFactor).toBeGreaterThan(0);
      expect(spec.previewAlphaFactor).toBeLessThanOrEqual(1);
    }
  });

  it('offers every brush once, in toolbar order, with a resolvable label key', () => {
    expect(SELECTABLE_BRUSHES.map((spec) => spec.type)).toEqual(ALL_BRUSHES);
    for (const spec of SELECTABLE_BRUSHES) {
      expect(typeof spec.labelKey).toBe('string');
      const resolved = spec.labelKey.split('.').reduce<unknown>(
        (node, part) => (node as Record<string, unknown> | undefined)?.[part], en.creator);
      expect(typeof resolved).toBe('string');
      expect(spec).toBe(BRUSH_SPECS[spec.type]);
    }
  });
});
