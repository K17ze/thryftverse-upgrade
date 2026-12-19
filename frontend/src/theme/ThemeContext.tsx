import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { Appearance } from 'react-native';
import {
  getStoredThemePreference,
  applyThemePreference,
  subscribeThemePreferenceChange,
  type ThemePreference,
} from './themePreference';
import {
  getStoredAccentPreference,
  applyAccentPreference,
  subscribeAccentPreferenceChange,
  getAccentColors,
  type AccentPreset,
} from './accentPreference';
import { useAccessibilityPreferences } from '../context/AccessibilityPreferencesContext';
import {
  DARK_COLORS as RAW_DARK_COLORS,
  LIGHT_COLORS as RAW_LIGHT_COLORS,
} from '../constants/colors';

export type ThemeMode = 'dark' | 'light';

export interface ThemeColors {
  background: string;
  surface: string;
  surfaceAlt: string;
  surfaceElevated: string;
  /** Raised surface — between surface and surfaceElevated for clearer dark hierarchy */
  surfaceRaised: string;
  brand: string;
  brandPressed: string;
  /** Subtle brand tint — selected states, active tabs, focused fields */
  brandSubtle: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textInverse: string;
  border: string;
  borderSubtle: string;
  /** Control outline — the 3:1 boundary WCAG 2.2 SC 1.4.11 requires when the
   *  border is what identifies the control (input, outlined button, checkbox,
   *  chip). `border`/`borderSubtle` are decorative hairlines measuring
   *  1.03–1.31:1 in dark and 1.06–1.26:1 in light, and must not be used as
   *  a control boundary. Measured —
   *  light `#828282`: 3.84 background, 3.52 surface, 3.34 surfaceAlt, 3.22
   *  rowPressed; dark `#6E6E6E`: 3.88 background, 3.61 surface, 3.34
   *  surfaceAlt, 3.04 surfaceElevated. High contrast raises both (CO-7). */
  borderInteractive: string;
  /** Focus / selection ring — 2pt stroke at `Stroke.emphasis` with a 2pt
   *  offset. Light `#111111`: 18.88 background, 16.42 surfaceAlt, 15.84
   *  rowPressed. Dark `#F4F0E8`: 17.42 background, 16.21 surface, 13.66
   *  surfaceElevated. Far above the 3:1 non-text bar (CO-8). */
  focusRing: string;
  danger: string;
  /** Subtle danger tint — destructive surface backgrounds, danger badges. Replaces hex-alpha. */
  dangerSubtle: string;
  /** Readable danger FOREGROUND for status words/numbers on plain and
   *  subtle-tinted surfaces — `danger` is a fill/icon accent that fails
   *  WCAG AA as text in dark mode (≈2:1). Use this for text (F08). */
  dangerText: string;
  success: string;
  /** Subtle success tint — positive surface backgrounds, success badges. Replaces hex-alpha. */
  successSubtle: string;
  /** Readable success FOREGROUND for status text — `success` fails AA as
   *  text in dark mode (≈2.3:1). Use this for text (F08). */
  successText: string;
  warning: string;
  /** Subtle warning tint — cautionary surface backgrounds, warning badges. Replaces hex-alpha. */
  warningSubtle: string;
  /** Readable warning FOREGROUND for status text — `warning` fails AA for
   *  normal text in light mode (≈3.1:1). Use this for text (F08). */
  warningText: string;
  /** Star glyph ink for ratings. Icon-only role: the applicable bar is the
   *  3:1 non-text / UI-component floor (SC 1.4.11), not the 4.5:1 text bar —
   *  light `#C47A2E` measures 3.12 on surface (2.85 on rowPressed), dark
   *  `#D49454` 7.16 on surface. Declared here so `colors.ratingStar` is
   *  reachable at all: colors.ts published the key but this interface did
   *  not, so every typed access was a type error (tokens audit §8.1). */
  ratingStar: string;
  /** Label ink for a status FILL — never reuse `textInverse` here. It inverts
   *  against `brand`, so black-on-`danger` measured 2.40:1 in dark and
   *  white-on-`warning` 3.40:1 in light (CO-1). Measured on its own fill:
   *  onDanger `#FFFFFF` 8.74, onSuccess `#FFFFFF` 8.59, onWarning `#000000`
   *  6.17 light / 8.16 dark. */
  onDanger: string;
  onSuccess: string;
  onWarning: string;
  /** Reduced-alpha `textInverse` ink for content ON the `brand` fill —
   *  outgoing-bubble meta text (timestamps, delivery ticks). Mobile-local
   *  derived token; see constants/colors.ts for the alpha contract. */
  onBrandMuted: string;
  /** Faint ink wash on the `brand` fill — control/chrome fills inside
   *  outgoing bubbles (voice play button, speed pill, skeleton shimmer). */
  onBrandSubtle: string;
  /** Hairline ink on the `brand` fill — quote/document rules inside
   *  outgoing bubbles. */
  onBrandBorder: string;
  /** Border-tint variants for status-colored borders. Replaces hex-alpha border concatenation. */
  brandBorder: string;
  warningBorder: string;
  dangerBorder: string;
  successBorder: string;
  coownUpBorder: string;
  coownDownBorder: string;
  commerceTrustBorder: string;
  /** Co-Own financial truth — up/down movement only. Per Design.md
   * proposed-semantic: coown-up #1C5631, coown-down #5F1616.
   * Used for price deltas, position P/L, and market direction. */
  coownUp: string;
  coownDown: string;
  /** Subtle coownUp/coownDown tints — side pills, premium/discount fills. Replaces hex-alpha. */
  coownUpSubtle: string;
  coownDownSubtle: string;
  /** Semantic accent colors from Design.md proposed-semantic section.
   * Used for category icon badges and contextual accents — never decorative. */
  social: string;
  discovery: string;
  commerceTrust: string;
  /** Subtle accent tints — icon-badge fills, category backgrounds. Replaces hex-alpha. */
  commerceTrustSubtle: string;
  discoverySubtle: string;
  /** Categorical dataviz palette (wave 91) — 6 contrast-checked hues for
   *  multi-series charts, published as the grammar. Unconsumed until a chart
   *  needs categorical identity (today's charts are single-series or the
   *  allocation donut's deliberate neutral rank ramp); index order is
   *  series-assignment order, not rank. Measured ratios: tokens.json. */
  dataviz1: string;
  dataviz2: string;
  dataviz3: string;
  dataviz4: string;
  dataviz5: string;
  dataviz6: string;
  /** Sealed legacy premium accents (GAP-STD-02): closed measured consumer sets,
   *  registered and named in __tests__/paletteRoleContract.test.ts. The set may
   *  only shrink; a new use is only representable as a swap. Canvas finishes
   *  already exclude these hues (creatorFinishPaletteContract). */
  bronzeSubtle: string;
  /** Sealed legacy premium accent from Design.md proposed-luxury. It marks the
   *  funded syndicate states, the 'Satisfactory' condition rung and the
   *  info-toast signature — nothing outside the measured register may draw it. */
  antiqueGold: string;
  /** Sealed legacy premium accent — closed measured consumer set. */
  bronze: string;
  /** Text over media scrims — always white regardless of theme, because
   *  scrims are dark-on-image in both light and dark mode. Replaces
   *  hardcoded `#fff` / `rgba(255,255,255,0.88)` in hero/media overlays. */
  scrimTextPrimary: string;
  /** Secondary text over media scrims — slightly translucent white. */
  scrimTextSecondary: string;
  /** Tertiary text/decor over media scrims — low-opacity white for inactive dots. */
  scrimTextTertiary: string;
  /** On-media warning text — theme-stable (~4.6:1 worst-case over the 0.6
   *  scrim); themed warningText fails AA on bright imagery under scrim. */
  scrimWarning: string;
  /** On-media danger text — theme-stable (~4.8:1 worst-case). */
  scrimDanger: string;
  /** Positive price delta over media scrims — light green visible on dark scrim in both themes. */
  scrimDeltaPositive: string;
  /** Negative price delta over media scrims — light red visible on dark scrim in both themes. */
  scrimDeltaNegative: string;
  /** Media overlay — semantic tokens for text/shadows on top of images.
   *  These express intent (media overlay) not mechanism (scrim). Always
   *  white-on-dark-scrim in both themes — identical values in light/dark. */
  mediaOverlayText: string;
  /** Secondary text on images in media overlays. */
  mediaOverlayTextMuted: string;
  /** Dark scrim for legibility behind media-overlay text. */
  mediaOverlayScrim: string;
  /** Text shadow for legibility on images in media overlays. */
  mediaOverlayShadow: string;
  overlay: string;
  input: string;
  inputText: string;
  row: string;
  rowPressed: string;
  tabBar: string;
  header: string;
  shadow: string;
  /** @deprecated Glass/blur surface tokens — many external consumers remain.
   *  Do not add new uses; use surfaceElevated + hairline per AGENTS.md §4. */
  glassBg: string;
  /** @deprecated Glass/blur surface tokens — many external consumers remain.
   *  Do not add new uses; use border (hairline) per AGENTS.md §4. */
  glassBorder: string;
  /** Outfit builder background swatches — warm-paper neutrals for light mode,
   *  muted darks for dark mode. 8 curated tones per theme; replaces the
   *  former static OutfitColors array so the picker respects dark-mode parity. */
  outfitBackgrounds: readonly string[];
}

const DARK_COLORS: ThemeColors = RAW_DARK_COLORS as ThemeColors;

const LIGHT_COLORS: ThemeColors = RAW_LIGHT_COLORS as ThemeColors;

export interface ThemeContextValue {
  themePreference: ThemePreference;
  accentPreset: AccentPreset;
  resolvedTheme: ThemeMode;
  colors: ThemeColors;
  isDark: boolean;
  setThemePreference: (preference: ThemePreference) => void;
  setAccentPreset: (preset: AccentPreset) => void;
}

/** Exported so scoped providers (see SurfaceThemeScope.tsx) can re-provide the
 *  same context with merged colors; ordinary consumers keep using useAppTheme(). */
export const ThemeContext = createContext<ThemeContextValue | null>(null);

function resolveThemeMode(preference: ThemePreference): ThemeMode {
  if (preference === 'system') {
    return Appearance.getColorScheme() === 'light' ? 'light' : 'dark';
  }
  return preference;
}

function getColorsForTheme(mode: ThemeMode, accentPreset: AccentPreset): ThemeColors {
  const base = mode === 'light' ? LIGHT_COLORS : DARK_COLORS;
  const accent = getAccentColors(accentPreset, mode === 'dark');
  return {
    ...base,
    brand: accent.brand,
    brandPressed: accent.brandPressed,
    brandSubtle: accent.brandSubtle,
    brandBorder: accent.brandBorder,
  };
}

/**
 * High-contrast color overrides — applied when the user enables the in-app
 * high contrast accessibility setting. Strengthens text/background separation
 * and border visibility without changing the overall palette identity.
 *
 * Per audit 12: "glass/material chrome remains legible under accessibility
 * settings" and "do not encode state by color alone."
 */
function applyHighContrast(base: ThemeColors, isDark: boolean): ThemeColors {
  if (isDark) {
    return {
      ...base,
      // Strengthen text contrast on dark backgrounds
      textPrimary: '#FFFFFF',
      textSecondary: '#C4C4C4', // was #A3A3A3 — raised for WCAG AAA
      textMuted: '#9A9A9A',     // was #8C8C8C (base) — raised for WCAG AAA
      // Strengthen borders for clearer structural separation
      border: '#3A3A3A',        // was #262626
      borderSubtle: '#2E2E2E',  // was #1E1E1E
      // The control outline has to clear 3:1 in high contrast too — #3A3A3A
      // only reaches 1.56:1 on the high-contrast surface #181818. #7E7E7E
      // measures 4.37 surface / 3.92 surfaceAlt / 3.82 surfaceElevated /
      // 4.88 background (CO-7).
      borderInteractive: '#7E7E7E',
      // Strengthen surface separation
      surface: '#181818',       // was #141414
      surfaceAlt: '#222222',    // was #1C1C1C
    };
  }
  return {
    ...base,
    // Strengthen text contrast on light backgrounds
    textPrimary: '#000000',
    textSecondary: '#4A4A4A', // was #666666 — raised for WCAG AAA
    textMuted: '#5A5A5A',     // was #6A6A6A (base) — raised for WCAG AAA
    // Strengthen borders
    border: '#CCCCCC',        // was #E5E5E5
    borderSubtle: '#DDDDDD',  // was #F0F0F0
    // #CCCCCC only reaches 1.61:1 on white. #6E6E6E measures 4.68 surface /
    // 4.43 surfaceAlt / 4.28 rowPressed / 5.10 background (CO-7).
    borderInteractive: '#6E6E6E',
  };
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>('system');
  const [accentPreset, setAccentPresetState] = useState<AccentPreset>('default');
  const [resolvedTheme, setResolvedTheme] = useState<ThemeMode>('dark');
  const { highContrast } = useAccessibilityPreferences();

  // Initialize on mount — load both theme and accent preferences
  useEffect(() => {
    let mounted = true;
    Promise.all([
      getStoredThemePreference(),
      getStoredAccentPreference(),
    ]).then(([pref, accent]) => {
      if (!mounted) return;
      setThemePreferenceState(pref);
      setAccentPresetState(accent);
      const mode = resolveThemeMode(pref);
      setResolvedTheme(mode);
      applyThemePreference(pref);
      applyAccentPreference(accent);
    });
    return () => { mounted = false; };
  }, []);

  // Listen for system theme changes when preference is 'system'
  useEffect(() => {
    if (themePreference !== 'system') return;
    const sub = Appearance.addChangeListener(({ colorScheme }) => {
      const mode = colorScheme === 'light' ? 'light' : 'dark';
      setResolvedTheme(mode);
    });
    return () => sub.remove();
  }, [themePreference]);

  // Subscribe to manual theme preference changes
  useEffect(() => {
    const unsubscribe = subscribeThemePreferenceChange((pref) => {
      setThemePreferenceState(pref);
      const mode = resolveThemeMode(pref);
      setResolvedTheme(mode);
    });
    return unsubscribe;
  }, []);

  // Subscribe to accent preference changes (from other tabs or settings)
  useEffect(() => {
    const unsubscribe = subscribeAccentPreferenceChange((preset) => {
      setAccentPresetState(preset);
    });
    return unsubscribe;
  }, []);

  const colors = useMemo(() => {
    const base = getColorsForTheme(resolvedTheme, accentPreset);
    return highContrast ? applyHighContrast(base, resolvedTheme === 'dark') : base;
  }, [resolvedTheme, accentPreset, highContrast]);

  const setThemePreference = useCallback((preference: ThemePreference) => {
    applyThemePreference(preference);
    setThemePreferenceState(preference);
    setResolvedTheme(resolveThemeMode(preference));
  }, []);

  const setAccentPreset = useCallback((preset: AccentPreset) => {
    applyAccentPreference(preset);
    setAccentPresetState(preset);
  }, []);

  const value = useMemo(
    () => ({
      themePreference,
      accentPreset,
      resolvedTheme,
      colors,
      isDark: resolvedTheme === 'dark',
      setThemePreference,
      setAccentPreset,
    }),
    [themePreference, accentPreset, resolvedTheme, colors, setThemePreference, setAccentPreset]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useAppTheme must be used within a ThemeProvider');
  }
  return ctx;
}