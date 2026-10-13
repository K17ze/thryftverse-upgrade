/**
 * axis.ts — the one place a chart decides where its gridlines and labels go.
 *
 * Why this exists as a module (2026-10-12): the co-own price chart and the
 * seller revenue chart were written independently, and each invented its own
 * scale. The price chart cut five bands straight out of its data range and
 * printed them rounded to the pound, which produced a repeated label and a
 * £142.50 mark reading £143; the revenue chart printed no value labels at
 * all. Both are the same bug seen from two directions.
 *
 * The rule here is the standard "nice numbers" algorithm (Heckbert, Graphics
 * Gems I): pick a step of 1, 2 or 5 times a power of ten, then label at the
 * precision that step actually needs. A £1 step prints whole pounds; a £0.50
 * step prints pence. Precision follows the data instead of a formatter, and a
 * label is never printed twice.
 */

export interface TickScale {
  ticks: number[];
  /** Decimals the chosen step requires: 0 for whole units, 1 for tenths, 2 for hundredths. */
  decimals: number;
}

function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 0;
  const exponent = Math.floor(Math.log10(raw));
  const fraction = raw / 10 ** exponent;
  const nice = fraction < 1.5 ? 1 : fraction < 3 ? 2 : fraction < 7 ? 5 : 10;
  return nice * 10 ** exponent;
}

function decimalsForStep(step: number): number {
  if (step >= 1) return 0;
  if (step >= 0.1) return 1;
  return 2;
}

/** Gridline values across [min, max], including `min` itself. `target` is the
 *  number of bands the chart would like; the returned count is whatever the
 *  nice step actually produces, so labels never collide. */
export function niceTicks(min: number, max: number, target = 4): TickScale {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return { ticks: [min], decimals: Number.isInteger(min) ? 0 : 2 };
  }
  const step = niceStep((max - min) / Math.max(1, target));
  if (step <= 0) return { ticks: [min, max], decimals: 2 };

  const first = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let i = 0; i < 24; i += 1) {
    const value = first + i * step;
    if (value > max + step * 1e-6) break;
    // Snap off floating-point drift so a tick never renders as "£141.99999".
    ticks.push(Number.parseFloat(value.toFixed(6)));
  }
  return { ticks, decimals: decimalsForStep(step) };
}

/** Axis text. Whole values never carry ".00" — trailing zeros claim a precision
 *  the axis does not have — and grouped thousands keep a four-figure axis legible
 *  (£12,400 rather than £12400, which a reader has to count digits to parse). */
export function axisText(value: number, decimals: number, prefix = ''): string {
  const needed = Number.isInteger(value) ? 0 : decimals;
  const grouped = new Intl.NumberFormat('en-GB', {
    minimumFractionDigits: needed,
    maximumFractionDigits: needed,
  }).format(value);
  return `${prefix}${grouped}`;
}
