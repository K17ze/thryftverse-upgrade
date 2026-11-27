/**
 * AccessibilityPreferencesContext — app-wide accessibility preferences.
 *
 * Provides persisted user-controlled accessibility settings that supplement
 * the OS-level accessibility features. Per AGENTS.md §11 (Truthful UI),
 * every toggle in the AccessibilitySettingsScreen must perform the
 * represented action — this context makes that possible.
 *
 * `reducedMotion` is published to `platform/haptics/hapticGate` as well as
 * served through the context, so the toggle governs haptics too — including in
 * code that cannot read a hook. A setting that only reduced animation would not
 * be the setting the label says it is.
 *
 * Per audit 12: "reduced motion verified", "all flagship screens work at
 * 200% text", "no essential action is color-only".
 */
import React from 'react';
import {
  AccessibilityPreferences,
  DEFAULT_ACCESSIBILITY_PREFERENCES,
  TextSize,
  TEXT_SIZE_SCALE,
  getStoredAccessibilityPreferences,
  setStoredAccessibilityPreferences,
} from '../preferences/accessibilityPreferences';
import { setAppReducedMotion } from '../platform/haptics/hapticGate';

interface AccessibilityPreferencesContextValue {
  /** User-selected text size. */
  textSize: TextSize;
  /** Scale factor for the selected text size (1.0 = medium). */
  textSizeScale: number;
  /** In-app reduced motion. ORs with OS Reduce Motion. */
  reducedMotion: boolean;
  /** High contrast — strengthens text/background contrast globally. */
  highContrast: boolean;
  /** Whether the stored preferences have been hydrated from disk. */
  isHydrated: boolean;
  /** Update a single preference. Persists to AsyncStorage. */
  setTextSize: (size: TextSize) => void;
  setReducedMotion: (enabled: boolean) => void;
  setHighContrast: (enabled: boolean) => void;
}

const AccessibilityPreferencesContext = React.createContext<
  AccessibilityPreferencesContextValue | undefined
>(undefined);

export function AccessibilityPreferencesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [prefs, setPrefs] = React.useState<AccessibilityPreferences>(
    DEFAULT_ACCESSIBILITY_PREFERENCES
  );
  const [isHydrated, setIsHydrated] = React.useState(false);
  /**
   * Whether a preference has been changed in this session. A deliberate change
   * is already written to storage, so it outranks an in-flight hydrate read.
   */
  const userEdited = React.useRef(false);

  // Hydrate from AsyncStorage on mount
  React.useEffect(() => {
    let mounted = true;
    getStoredAccessibilityPreferences()
      .then((stored) => {
        if (!mounted) return;
        // A read that started before a user change must not overwrite it.
        // Without this guard, a preference toggled in the window between mount
        // and hydration silently reverts to the stored value — a control that
        // looks like it did nothing (AGENTS.md §11).
        if (!userEdited.current) {
          setPrefs(stored);
        }
        setIsHydrated(true);
      })
      .catch(() => {
        if (mounted) setIsHydrated(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const updatePref = React.useCallback(
    <K extends keyof AccessibilityPreferences>(
      key: K,
      value: AccessibilityPreferences[K]
    ) => {
      userEdited.current = true;
      setPrefs((prev) => ({ ...prev, [key]: value }));
      void setStoredAccessibilityPreferences({ [key]: value });
    },
    []
  );

  const setTextSize = React.useCallback(
    (size: TextSize) => updatePref('textSize', size),
    [updatePref]
  );
  const setReducedMotion = React.useCallback(
    (enabled: boolean) => updatePref('reducedMotion', enabled),
    [updatePref]
  );
  const setHighContrast = React.useCallback(
    (enabled: boolean) => updatePref('highContrast', enabled),
    [updatePref]
  );

  /**
   * Publish the in-app reduced-motion preference to the haptics gate.
   *
   * Haptics are fired from places that cannot read a hook — plain helpers and
   * Reanimated worklets — so the gate holds its own copy of the setting. It can
   * only honour the in-app half if the owner of that preference pushes it,
   * which is what this does: the setting takes effect for haptics the moment it
   * is changed or hydrated, and no surface has to wire it (AGENTS.md §11, §18).
   */
  React.useEffect(() => {
    setAppReducedMotion(prefs.reducedMotion);
  }, [prefs.reducedMotion]);

  const value = React.useMemo<AccessibilityPreferencesContextValue>(
    () => ({
      textSize: prefs.textSize,
      textSizeScale: TEXT_SIZE_SCALE[prefs.textSize],
      reducedMotion: prefs.reducedMotion,
      highContrast: prefs.highContrast,
      isHydrated,
      setTextSize,
      setReducedMotion,
      setHighContrast,
    }),
    [
      prefs,
      isHydrated,
      setTextSize,
      setReducedMotion,
      setHighContrast,
    ]
  );

  return (
    <AccessibilityPreferencesContext.Provider value={value}>
      {children}
    </AccessibilityPreferencesContext.Provider>
  );
}

const DEFAULT_CONTEXT_VALUE: AccessibilityPreferencesContextValue = {
  textSize: DEFAULT_ACCESSIBILITY_PREFERENCES.textSize,
  textSizeScale: 1.0,
  reducedMotion: DEFAULT_ACCESSIBILITY_PREFERENCES.reducedMotion,
  highContrast: DEFAULT_ACCESSIBILITY_PREFERENCES.highContrast,
  isHydrated: true,
  setTextSize: () => {},
  setReducedMotion: () => {},
  setHighContrast: () => {},
};

export function useAccessibilityPreferences(): AccessibilityPreferencesContextValue {
  const ctx = React.useContext(AccessibilityPreferencesContext);
  return ctx ?? DEFAULT_CONTEXT_VALUE;
}
