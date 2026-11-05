/**
 * SurfaceThemeScope — scoped semantic color overrides for a subtree.
 *
 * Why this exists (fresh REA evidence, 2026-11-01 wave):
 * - eBay's EVO design system composes its theme through an override layer:
 *   `DsTheme(..., SemanticColorsOverrides, BespokeColorsOverrides)` where the
 *   semantic contract is eight roles — backgroundPrimary, backgroundSecondary,
 *   backgroundElevated, foregroundPrimary, foregroundSecondary, borderStrong,
 *   borderMedium, borderSubtle — and only a subset is override-able
 *   (`.flagship/references/evidence/ebay-2026-11-01.md`, EBAY-001). Leaf
 *   modules wrap themselves in a scoped theme; the app never forks the root
 *   palette to give one vertical a different surface treatment.
 * - Before this module, the only override mechanism here was the global
 *   high-contrast overlay in ThemeContext — a whole-app fork for a
 *   subtree-level need.
 *
 * Contract:
 * - Overrides are sealed to eight semantic surface roles (the mapping of the
 *   EVO roles onto ours below). Status colors, brand colors, media-overlay
 *   roles and type/motion tokens are NOT overridable here — a scope may
 *   recolor the surfaces and primary ink it owns, nothing else.
 * - Unscoped behavior is unchanged: outside a ThemedSurface every consumer
 *   sees exactly the root ThemeContext value.
 * - Scopes compose: an inner scope overrides the outer scope's values for its
 *   own subtree, in the ordinary provider-nesting order.
 * - Values must be theme-consistent pairs: a scope that overrides `surface`
 *   must be tested for contrast against both themes' ink, or against the
 *   override's ink, before shipping. This module makes the mechanism safe;
 *   it does not make an arbitrary pairing correct.
 */
import React, { useMemo } from 'react';
import { ThemeContext, useAppTheme, type ThemeColors } from './ThemeContext';

/**
 * The sealed override vocabulary, mapped from the EVO semantic roles
 * (EBAY-001) onto the equivalent keys of ThemeColors:
 *   backgroundPrimary   → background
 *   backgroundSecondary → surface
 *   backgroundElevated  → surfaceElevated
 *   (surfaceAlt is our third structural surface — included so a scope can
 *    re-layer a whole surface stack coherently)
 *   foregroundPrimary   → textPrimary
 *   foregroundSecondary → textSecondary
 *   borderStrong        → border
 *   borderSubtle        → borderSubtle
 */
export const SURFACE_OVERRIDE_KEYS = [
  'background',
  'surface',
  'surfaceAlt',
  'surfaceElevated',
  'textPrimary',
  'textSecondary',
  'border',
  'borderSubtle',
] as const;

export type SurfaceOverrideKey = (typeof SURFACE_OVERRIDE_KEYS)[number];

/** Partial, sealed override set — the TypeScript-level contract. */
export type SurfaceThemeOverrides = Partial<Record<SurfaceOverrideKey, string>>;

/**
 * Merge an override set onto a base palette. Keys outside the sealed eight —
 * or values that are not strings — are dropped at runtime too, so an
 * untyped caller cannot smuggle a brand or status recolor into a surface
 * scope.
 */
export function mergeSurfaceOverrides(
  base: ThemeColors,
  overrides: SurfaceThemeOverrides
): ThemeColors {
  const merged: ThemeColors = { ...base };
  for (const key of SURFACE_OVERRIDE_KEYS) {
    const value = overrides[key];
    if (typeof value === 'string' && value.length > 0) {
      merged[key] = value;
    }
  }
  return merged;
}

/**
 * Re-provides the app theme context with merged colors for its subtree only.
 * Children keep using `useAppTheme()` unchanged — they simply observe the
 * scoped values. All non-color context fields (preferences, setters,
 * resolvedTheme) pass through untouched.
 */
export function ThemedSurface({
  overrides,
  children,
}: {
  overrides: SurfaceThemeOverrides;
  children: React.ReactNode;
}): React.ReactElement {
  const base = useAppTheme();
  const value = useMemo(
    () => ({ ...base, colors: mergeSurfaceOverrides(base.colors, overrides) }),
    [base, overrides]
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
