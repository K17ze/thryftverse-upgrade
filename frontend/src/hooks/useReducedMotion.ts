import React from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { useAccessibilityPreferences } from '../context/AccessibilityPreferencesContext';

/**
 * Tracks the OS-level "Reduce Motion" accessibility setting, ORed with the
 * in-app accessibility preference.
 *
 * On iOS: Settings → Accessibility → Motion → Reduce Motion.
 * On Android: Settings → Accessibility → Remove animations.
 *
 * The in-app preference (from AccessibilityPreferencesContext) is ORed with
 * the OS setting so that a user who enables in-app reduced motion gets
 * reduced motion even if the OS setting is off. This makes the
 * AccessibilitySettingsScreen toggle truthful (AGENTS.md §11).
 *
 * All animated surfaces should branch on this and collapse to instant / simple
 * fade fallbacks (AGENTS.md §17, §18, §27.2). `useMotionConfig` already
 * consumes this hook; callers that need raw access can use this directly.
 */
export function useReducedMotion() {
  const { reducedMotion: inAppReducedMotion } = useAccessibilityPreferences();
  const [osReducedMotion, setOsReducedMotion] = React.useState(false);

  React.useEffect(() => {
    let mounted = true;

    if (typeof AccessibilityInfo?.isReduceMotionEnabled !== 'function') {
      return () => {
        mounted = false;
      };
    }

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) {
          setOsReducedMotion(enabled);
        }
      })
      .catch(() => {
        if (mounted) {
          setOsReducedMotion(false);
        }
      });

    const subscription = AccessibilityInfo.addEventListener?.(
      'reduceMotionChanged',
      (enabled) => {
        if (mounted) {
          setOsReducedMotion(enabled);
        }
      }
    );

    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  return osReducedMotion || inAppReducedMotion;
}

/**
 * Tracks the iOS "Reduce Transparency" accessibility setting.
 *
 * Per AGENTS.md §27.5 (iOS 26 Liquid Glass): glass materials must check this
 * before rendering and fall back to an opaque surface when enabled. On
 * Android this is always `false` (no equivalent setting).
 */
export function useReducedTransparency() {
  // Keep material opaque until the iOS preference has actually been read.
  const [reducedTransparency, setReducedTransparency] = React.useState(Platform.OS === 'ios');

  React.useEffect(() => {
    if (Platform.OS !== 'ios') {
      return;
    }

    let mounted = true;
    let receivedEvent = false;

    const subscription = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      (enabled) => {
        receivedEvent = true;
        if (mounted) setReducedTransparency(enabled);
      }
    );

    AccessibilityInfo.isReduceTransparencyEnabled()
      .then((enabled) => {
        if (mounted && !receivedEvent) {
          setReducedTransparency(enabled);
        }
      })
      .catch(() => {
        // An unavailable preference is not permission to introduce glass.
      });

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  return reducedTransparency;
}
