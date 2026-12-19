/**
 * The categorical dataviz palette (wave 91) — the published grammar.
 *
 * Pinterest ships a dataviz layer; this app published six contrast-checked
 * hues as theme tokens instead of leaving multi-series charts to hand-roll
 * segment colours (the allocation donut interpolates between two semantic
 * tokens today because no categorical palette existed). What is locked here:
 *
 *   - the six rungs exist in the compiled token source AND in both mobile
 *     theme tables with the same values (light/dark parity — a hue that
 *     exists in only one theme is not a palette);
 *   - every rung clears the 3:1 non-text floor (WCAG 2.2 SC 1.4.11) against
 *     its theme's chart backdrops — surface and surfaceElevated in dark,
 *     surface and surface-alt in light — computed here, not asserted in a
 *     comment;
 *   - the hues stay categorically distinct: minimum pairwise hue separation
 *     holds in both themes, so a re-tune that collapses two rungs together
 *     fails the grammar.
 *
 * The palette is UNWIRED by design — today's charts are single-series or the
 * allocation donut's deliberate neutral rank ramp (Design.md: "allocation
 * segments stay neutral"). These tokens are the published grammar awaiting a
 * multi-series chart; unused tokens are fine when they are the grammar.
 */
import { describe, expect, it } from 'vitest';
import { CORE_TOKENS } from '../theme/coreTokens.generated';
import { DARK_COLORS, LIGHT_COLORS } from '../constants/colors';

const RUNGS = ['dataviz1', 'dataviz2', 'dataviz3', 'dataviz4', 'dataviz5', 'dataviz6'] as const;

// ── WCAG 2.2 relative luminance / contrast ──
function relativeLuminance(hex: string): number {
  const value = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const channel = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function hueDegrees(hex: string): number {
  const value = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta === 0) return 0;
  let hue: number;
  if (max === r) hue = ((g - b) / delta) % 6;
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  return (hue * 60 + 360) % 360;
}

describe('the categorical dataviz palette', () => {
  it('every rung exists in the compiled source and both mobile theme tables', () => {
    for (const rung of RUNGS) {
      const dark: string = CORE_TOKENS.color.dark[rung];
      const light: string = CORE_TOKENS.color.light[rung];
      expect(dark, `CORE_TOKENS.color.dark.${rung}`).toBeTruthy();
      expect(light, `CORE_TOKENS.color.light.${rung}`).toBeTruthy();
      expect(/^#[0-9A-Fa-f]{6}$/.test(dark), `${rung} dark is a hex`).toBe(true);
      expect(/^#[0-9A-Fa-f]{6}$/.test(light), `${rung} light is a hex`).toBe(true);
      // Light/dark parity: the mobile tables carry the same rendered value.
      expect(DARK_COLORS[rung], `DARK_COLORS.${rung}`).toBe(dark);
      expect(LIGHT_COLORS[rung], `LIGHT_COLORS.${rung}`).toBe(light);
      // Parity means both themes render the rung — a one-theme hue is not a
      // palette. The dark and light renderings differ (that is the point of
      // per-theme tokens) but both exist.
      expect(dark).not.toBe(light);
    }
  });

  it('every rung clears the 3:1 non-text floor on its theme\'s chart backdrops', () => {
    const darkBackdrop = [DARK_COLORS.surface, DARK_COLORS.surfaceElevated];
    const lightBackdrop = [LIGHT_COLORS.surface, LIGHT_COLORS.surfaceAlt];
    for (const rung of RUNGS) {
      for (const backdrop of darkBackdrop) {
        const ratio = contrastRatio(DARK_COLORS[rung], backdrop);
        expect(ratio, `${rung} dark vs ${backdrop}`).toBeGreaterThanOrEqual(3);
      }
      for (const backdrop of lightBackdrop) {
        const ratio = contrastRatio(LIGHT_COLORS[rung], backdrop);
        expect(ratio, `${rung} light vs ${backdrop}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('the six hues stay categorically distinct in both themes', () => {
    // Minimum pairwise hue separation. Measured: 39° dark (teal–azure),
    // 37° light (rose–clay). The floor below is deliberately just under the
    // measurement — it fails a re-tune that collapses two rungs together,
    // without pinning the exact geometry.
    const minSeparation = 30;
    for (const theme of [DARK_COLORS, LIGHT_COLORS]) {
      const hues = RUNGS.map((rung) => hueDegrees(theme[rung]));
      for (let i = 0; i < hues.length; i += 1) {
        for (let j = i + 1; j < hues.length; j += 1) {
          const raw = Math.abs(hues[i] - hues[j]);
          const separation = Math.min(raw, 360 - raw);
          expect(
            separation,
            `${RUNGS[i]} vs ${RUNGS[j]} hue separation`,
          ).toBeGreaterThanOrEqual(minSeparation);
        }
      }
    }
  });
});