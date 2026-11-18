import { describe, expect, it } from 'vitest';
import {
  DRAWING_GRADIENT_BARS,
  gradientBarColorAt,
  type DrawingGradientMode,
} from './drawingGradient';
import { toHexString, relativeLuminance } from '../../color/ColorMath';
import en from '../../../i18n/locales/en.json';

const MODES: DrawingGradientMode[] = ['spectrum', 'bright', 'grayscale'];

describe('drawingGradient — three-mode color bars', () => {
  it('ships exactly the Snap bar set in display order', () => {
    expect(DRAWING_GRADIENT_BARS.map((bar) => bar.mode)).toEqual(MODES);
    for (const bar of DRAWING_GRADIENT_BARS) {
      expect(bar.stops.length).toBeGreaterThanOrEqual(2);
      expect(typeof bar.labelKey).toBe('string');
      const resolvedLabel = bar.labelKey.split('.').reduce<unknown>(
        (node, part) => (node as Record<string, unknown> | undefined)?.[part], en.creator);
      expect(typeof resolvedLabel).toBe('string');
      const resolvedLower = bar.labelLowerKey.split('.').reduce<unknown>(
        (node, part) => (node as Record<string, unknown> | undefined)?.[part], en.creator);
      expect(typeof resolvedLower).toBe('string');
      for (const stop of bar.stops) {
        expect(stop).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it('returns the bar endpoints at t = 0 and t = 1', () => {
    for (const bar of DRAWING_GRADIENT_BARS) {
      expect(toHexString(gradientBarColorAt(bar.mode, 0))).toBe(bar.stops[0]);
      expect(toHexString(gradientBarColorAt(bar.mode, 1))).toBe(
        bar.stops[bar.stops.length - 1],
      );
    }
  });

  it('clamps out-of-range and non-finite positions to the endpoints', () => {
    for (const bar of DRAWING_GRADIENT_BARS) {
      const first = toHexString(gradientBarColorAt(bar.mode, 0));
      const last = toHexString(gradientBarColorAt(bar.mode, 1));
      expect(toHexString(gradientBarColorAt(bar.mode, -0.5))).toBe(first);
      expect(toHexString(gradientBarColorAt(bar.mode, 1.5))).toBe(last);
      expect(toHexString(gradientBarColorAt(bar.mode, Number.NaN))).toBe(first);
    }
  });

  it('interpolates between stops — grayscale midpoint is mid gray', () => {
    const mid = gradientBarColorAt('grayscale', 0.5);
    expect(mid.r).toBeCloseTo(0.5, 2);
    expect(mid.g).toBeCloseTo(0.5, 2);
    expect(mid.b).toBeCloseTo(0.5, 2);
    expect(toHexString(mid)).toBe('#808080');
  });

  it('reproduces each stop exactly at its position — picked color matches render', () => {
    for (const bar of DRAWING_GRADIENT_BARS) {
      bar.stops.forEach((stop, index) => {
        const t = index / (bar.stops.length - 1);
        expect(toHexString(gradientBarColorAt(bar.mode, t))).toBe(stop);
      });
    }
  });

  it('always returns an opaque normalized srgb color', () => {
    for (const mode of MODES) {
      for (const t of [0, 0.13, 0.5, 0.87, 1]) {
        const color = gradientBarColorAt(mode, t);
        expect(color.space).toBe('srgb');
        expect(color.a).toBe(1);
        for (const channel of [color.r, color.g, color.b]) {
          expect(channel).toBeGreaterThanOrEqual(0);
          expect(channel).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('grayscale luminance rises monotonically along the bar', () => {
    let previous = -1;
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const lum = relativeLuminance(gradientBarColorAt('grayscale', t));
      expect(lum).toBeGreaterThan(previous);
      previous = lum;
    }
  });
});
