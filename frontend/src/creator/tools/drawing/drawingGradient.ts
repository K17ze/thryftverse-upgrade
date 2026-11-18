/**
 * drawingGradient — the three gradient color bars for the drawing tool.
 *
 * Snap parity (§A.4 `color_gradient_default` / `color_gradient_bright` /
 * `color_gradient_grayscale`): the quick color picker is a set of draggable
 * gradient strips — a full spectrum, a bright tonal ramp, and a grayscale
 * ramp. Each strip is described by its color stops so the rendered
 * `LinearGradient` and the picked color share one source of truth:
 * `gradientBarColorAt(mode, t)` returns the color at position `t` (0–1) on
 * the bar — the same value the gradient renders under the finger.
 *
 * Pure module — no RN imports.
 */
import type { CreatorColor } from '../../color/ColorTypes';
import { fromHexString, normalize } from '../../color/ColorMath';

export type DrawingGradientMode = 'spectrum' | 'bright' | 'grayscale';

export interface DrawingGradientBar {
  mode: DrawingGradientMode;
  /** i18n key for the strip name (display + a11y frame). */
  labelKey: string;
  /** i18n key for the lowercase strip name used mid-sentence in hints. */
  labelLowerKey: string;
  /** Color stops in bar order — fed to LinearGradient and to the picker. */
  stops: string[];
}

/** The three bars, in display order (Snap: default / bright / grayscale). */
export const DRAWING_GRADIENT_BARS: readonly DrawingGradientBar[] = [
  {
    mode: 'spectrum',
    labelKey: 'drawing.gradientSpectrum',
    labelLowerKey: 'drawing.gradientSpectrumLower',
    // Matches the hue slider's ramp — saturated hues, red → violet → red.
    stops: ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000'],
  },
  {
    mode: 'bright',
    labelKey: 'drawing.gradientBright',
    labelLowerKey: 'drawing.gradientBrightLower',
    // White head bleeding into the vivid ramp — the light tonal family.
    stops: ['#ffffff', '#ffe600', '#00ff85', '#00cfff', '#7a5cff', '#ff5ce1', '#ff3b30'],
  },
  {
    mode: 'grayscale',
    labelKey: 'drawing.gradientGrayscale',
    labelLowerKey: 'drawing.gradientGrayscaleLower',
    stops: ['#000000', '#ffffff'],
  },
];

interface ParsedStop {
  position: number;
  r: number;
  g: number;
  b: number;
}

const PARSED_BARS: Record<DrawingGradientMode, ParsedStop[]> = (() => {
  const bars = {} as Record<DrawingGradientMode, ParsedStop[]>;
  for (const bar of DRAWING_GRADIENT_BARS) {
    bars[bar.mode] = bar.stops.map((hex, index) => {
      const color = fromHexString(hex) ?? { space: 'srgb' as const, r: 0, g: 0, b: 0, a: 1 };
      return {
        position: bar.stops.length === 1 ? 0 : index / (bar.stops.length - 1),
        r: color.r,
        g: color.g,
        b: color.b,
      };
    });
  }
  return bars;
})();

/**
 * The color at position `t` (clamped 0–1) on a gradient bar — linear RGB
 * interpolation between the bar's stops, identical to what LinearGradient
 * renders. Always returns an opaque normalized srgb color.
 */
export function gradientBarColorAt(mode: DrawingGradientMode, t: number): CreatorColor {
  const stops = PARSED_BARS[mode];
  const clamped = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
  if (clamped <= stops[0]!.position) {
    const s = stops[0]!;
    return normalize({ space: 'srgb', r: s.r, g: s.g, b: s.b, a: 1 });
  }
  const last = stops[stops.length - 1]!;
  if (clamped >= last.position) {
    return normalize({ space: 'srgb', r: last.r, g: last.g, b: last.b, a: 1 });
  }
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (clamped >= a.position && clamped <= b.position) {
      const span = b.position - a.position;
      const k = span === 0 ? 0 : (clamped - a.position) / span;
      return normalize({
        space: 'srgb',
        r: a.r + (b.r - a.r) * k,
        g: a.g + (b.g - a.g) * k,
        b: a.b + (b.b - a.b) * k,
        a: 1,
      });
    }
  }
  return normalize({ space: 'srgb', r: last.r, g: last.g, b: last.b, a: 1 });
}
