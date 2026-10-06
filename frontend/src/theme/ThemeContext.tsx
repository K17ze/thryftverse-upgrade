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
  /** @deprecated Premium accent — many external consumers remain. Do not
   *  add new uses; creator surfaces should use neutral tokens per AGENTS.md §4. */
  bronzeSubtle: string;
  /** @deprecated Premium accent from Design.md proposed-luxury. Used sparingly for
   * verified status, authenticated value, or curated distinction. Do not add
   * new uses; creator surfaces should use neutral tokens per AGENTS.md §4. */
  antiqueGold: string;
  /** @deprecated Premium accent — many external consumers remain. Do not
   *  add new uses; creator surfaces should use neutral tokens per AGENTS.md §4. */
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

interface ThemeContextValue {
  themePreference: ThemePreference;
  accentPreset: AccentPreset;
  resolvedTheme: ThemeMode;
  colors: ThemeColors;
  isDark: boolean;
  setThemePreference: (preference: ThemePreference) => void;
  setAccentPreset: (preset: AccentPreset) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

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