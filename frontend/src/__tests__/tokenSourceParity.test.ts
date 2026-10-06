/**
 * tokenSourceParity.test.ts — mobile drift gate for @thryft/tokens.
 *
 * Asserts the hand-authored mobile token tables still equal the compiled
 * token source (tokens/tokens.json → theme/coreTokens.generated.ts).
 * Call sites are intentionally NOT migrated (wave-27 C brief) — this test is
 * the explicit source-vs-hand-file drift check, so a hand-edit to any covered
 * token fails here and in `node scripts/tokens/compile.mjs --check`.
 *
 * Change tokens in tokens/tokens.json and recompile — never hand-edit the
 * generated module or patch the mirrors out of sync with the source.
 */
import { describe, expect, it } from 'vitest';
import { CORE_TOKENS } from '../theme/coreTokens.generated';
import { DARK_COLORS, LIGHT_COLORS } from '../constants/colors';
import { Elevation, Radius, Space } from '../theme/designTokens';
import { Motion } from '../theme/motionTokens';
import { ACCENT_PRESETS } from '../theme/accentPreference';
import { DENSITY_CONFIGS } from '../theme/density';

type AnyRec = Record<string, unknown>;

describe('@thryft/tokens — mobile source parity', () => {
  it('DARK_COLORS holds every compiled color value', () => {
    for (const [key, value] of Object.entries(CORE_TOKENS.color.dark)) {
      expect((DARK_COLORS as AnyRec)[key], `DARK_COLORS.${key}`).toBe(value);
    }
  });

  it('LIGHT_COLORS holds every compiled color value', () => {
    for (const [key, value] of Object.entries(CORE_TOKENS.color.light)) {
      expect((LIGHT_COLORS as AnyRec)[key], `LIGHT_COLORS.${key}`).toBe(value);
    }
  });

  it('Radius equals the compiled radius grammar', () => {
    expect({ ...Radius }).toEqual(CORE_TOKENS.radius);
  });

  it('Space equals the compiled spacing scale', () => {
    expect({ ...Space }).toEqual(CORE_TOKENS.space);
  });

  it('Elevation tiers equal the compiled shadow grammar', () => {
    for (const [name, spec] of Object.entries(CORE_TOKENS.elevation)) {
      const tier = (Elevation as AnyRec)[name] as {
        shadowRadius: number;
        shadowOpacity: number;
        shadowOffset: { height: number };
      };
      expect(tier, `Elevation.${name}`).toBeDefined();
      expect(tier.shadowRadius, `Elevation.${name}.shadowRadius`).toBe(spec.radius);
      expect(tier.shadowOpacity, `Elevation.${name}.shadowOpacity`).toBe(spec.opacity);
      expect(tier.shadowOffset.height, `Elevation.${name}.shadowOffset.height`).toBe(spec.offsetY);
    }
  });

  it('Motion duration / tier / stagger equal the compiled scale', () => {
    for (const [key, ms] of Object.entries(CORE_TOKENS.motion.duration)) {
      expect((Motion.duration as AnyRec)[key], `Motion.duration.${key}`).toBe(ms);
    }
    expect({ ...Motion.tier }).toEqual(CORE_TOKENS.motion.tier);
    expect({ ...Motion.stagger }).toEqual(CORE_TOKENS.motion.stagger);
  });

  it('Motion transitions equal the compiled presets', () => {
    for (const [name, spec] of Object.entries(CORE_TOKENS.motion.transitions)) {
      const t = (Motion.transitions as AnyRec)[name] as AnyRec;
      expect(t, `Motion.transitions.${name}`).toBeDefined();
      expect(t.duration, `Motion.transitions.${name}.duration`).toBe(spec.duration);
      expect(t.easing, `Motion.transitions.${name}.easing`).toBe(spec.easing);
      if ('translateY' in spec) expect(t.translateY).toBe(spec.translateY);
      if ('translateX' in spec) expect(t.translateX).toBe(spec.translateX);
      if ('delay' in spec) expect(t.delay).toBe(spec.delay);
    }
  });

  it('Motion gestures equal the compiled thresholds', () => {
    for (const [key, value] of Object.entries(CORE_TOKENS.motion.gestures)) {
      expect((Motion.gestures as AnyRec)[key], `Motion.gestures.${key}`).toBe(value);
    }
  });

  it('ACCENT_PRESETS equal the compiled accent tokens', () => {
    for (const [id, preset] of Object.entries(CORE_TOKENS.accent)) {
      const live = ACCENT_PRESETS.find((p) => p.id === id);
      expect(live, `ACCENT_PRESETS.${id}`).toBeDefined();
      expect(live!.label).toBe(preset.label);
      for (const theme of ['dark', 'light'] as const) {
        for (const key of ['brand', 'brandPressed', 'brandSubtle', 'brandBorder'] as const) {
          expect(live![theme][key], `accent ${id}.${theme}.${key}`).toBe(preset[theme][key]);
        }
      }
    }
  });

  it('DENSITY_CONFIGS equal the compiled density modes', () => {
    for (const [id, spec] of Object.entries(CORE_TOKENS.density)) {
      const live = (DENSITY_CONFIGS as AnyRec)[id] as AnyRec;
      expect(live, `DENSITY_CONFIGS.${id}`).toBeDefined();
      for (const [key, value] of Object.entries(spec)) {
        expect(live[key], `DENSITY_CONFIGS.${id}.${key}`).toBe(value);
      }
    }
  });
});
