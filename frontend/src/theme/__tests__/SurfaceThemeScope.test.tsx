/**
 * Contract tests for the scoped surface-override mechanism (Wave-33-B).
 * Rationale: EBAY-001 (scoped semantic-color overrides instead of palette
 * forks) — see .flagship/references/evidence/ebay-2026-11-01.md.
 *
 * What is asserted is the contract itself: sealed key set, pure inheritance
 * outside a scope, and correct composition order when scopes nest. No visual
 * judgment is encoded here — those are device review questions.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { ThemeContext, type ThemeColors, type ThemeContextValue } from '../ThemeContext';
import {
  ThemedSurface,
  mergeSurfaceOverrides,
  SURFACE_OVERRIDE_KEYS,
} from '../SurfaceThemeScope';

const BASE = {
  background: '#0A0A0A',
  surface: '#141414',
  surfaceAlt: '#1C1C1C',
  surfaceElevated: '#242424',
  textPrimary: '#F4F0E8',
  textSecondary: '#A3A3A3',
  border: '#262626',
  borderSubtle: '#1E1E1E',
  brand: '#FF5A3C',
  danger: '#B00020',
} as unknown as ThemeColors;

const baseValue: ThemeContextValue = {
  themePreference: 'dark',
  accentPreset: 'default',
  resolvedTheme: 'dark',
  colors: BASE,
  isDark: true,
  setThemePreference: () => {},
  setAccentPreset: () => {},
};

/** Captures whatever a leaf actually sees, in mount order. */
function makeProbe(seen: ThemeColors[]) {
  return function Probe() {
    // Reading through the same public API every screen uses.
    const ctx = React.useContext(ThemeContext);
    if (!ctx) throw new Error('probe rendered outside a theme context');
    seen.push(ctx.colors);
    return null;
  };
}

describe('mergeSurfaceOverrides', () => {
  it('applies only the sealed eight and drops everything else', () => {
    const merged = mergeSurfaceOverrides(BASE, {
      surface: '#FFFFFF',
      textPrimary: '#000000',
      // Not in the sealed set — must not apply, even though the cast lets a
      // plain-JS caller try it:
      brand: '#00FF00',
      danger: '#00FF00',
    } as Record<string, string>);
    expect(merged.surface).toBe('#FFFFFF');
    expect(merged.textPrimary).toBe('#000000');
    expect(merged.brand).toBe(BASE.brand);
    expect(merged.danger).toBe(BASE.danger);
    expect(Object.keys(merged)).toEqual(Object.keys(BASE));
  });

  it('does not mutate the base palette', () => {
    const merged = mergeSurfaceOverrides(BASE, { surface: '#FFFFFF' });
    expect(BASE.surface).toBe('#141414');
    expect(merged).not.toBe(BASE);
  });

  it('the sealed set is exactly the documented eight roles', () => {
    expect(SURFACE_OVERRIDE_KEYS).toEqual([
      'background', 'surface', 'surfaceAlt', 'surfaceElevated',
      'textPrimary', 'textSecondary', 'border', 'borderSubtle',
    ]);
  });
});

describe('ThemedSurface', () => {
  function render(node: React.ReactElement) {
    let renderer: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(node); });
    return renderer!;
  }

  it('a leaf inside the scope sees the override; unscoped keys are inherited', () => {
    const seen: ThemeColors[] = [];
    const Probe = makeProbe(seen);
    render(
      <ThemeContext.Provider value={baseValue}>
        <ThemedSurface overrides={{ surface: '#F7F3EA', textPrimary: '#111111' }}>
          <Probe />
        </ThemedSurface>
      </ThemeContext.Provider>
    );
    expect(seen).toHaveLength(1);
    expect(seen[0].surface).toBe('#F7F3EA');
    expect(seen[0].textPrimary).toBe('#111111');
    // Everything else — including the whole status/brand layer — passes through.
    expect(seen[0].surfaceAlt).toBe(BASE.surfaceAlt);
    expect(seen[0].brand).toBe(BASE.brand);
    expect(seen[0].textSecondary).toBe(BASE.textSecondary);
  });

  it('outside a scope nothing changes', () => {
    const seen: ThemeColors[] = [];
    const Probe = makeProbe(seen);
    render(
      <ThemeContext.Provider value={baseValue}>
        <Probe />
      </ThemeContext.Provider>
    );
    expect(seen[0]).toBe(BASE); // identity preserved — no hidden copying
  });

  it('nested scopes compose: inner wins inside, outer still holds outside the inner', () => {
    const seen: ThemeColors[] = [];
    const Probe = makeProbe(seen);
    render(
      <ThemeContext.Provider value={baseValue}>
        <ThemedSurface overrides={{ surface: '#EEEEEE', textPrimary: '#101010' }}>
          <Probe /> {/* [0] outer scope */}
          <ThemedSurface overrides={{ surface: '#DDDDDD' }}>
            <Probe /> {/* [1] inner scope only */}
          </ThemedSurface>
          <Probe /> {/* [2] back to outer scope */}
        </ThemedSurface>
        <Probe /> {/* [3] root */}
      </ThemeContext.Provider>
    );
    expect(seen[0].surface).toBe('#EEEEEE');
    expect(seen[1].surface).toBe('#DDDDDD');
    expect(seen[1].textPrimary).toBe('#101010'); // inner does not erase outer
    expect(seen[2].surface).toBe('#EEEEEE');
    expect(seen[3].surface).toBe(BASE.surface);
  });
});
