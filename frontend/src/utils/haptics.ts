/**
 * LEGACY haptic module — superseded by `useHaptic()` (`src/hooks/useHaptic.ts`)
 * as the canonical API. New code must use the hook: primitives
 * (`haptic.light/medium/heavy/success/error/warning/selection`) for single
 * beats and `haptic.patterns.*` (`src/utils/hapticPatterns.ts`) for compound
 * gestures, per `src/theme/HAPTIC_GRAMMAR.md`.
 *
 * This module stays load-bearing until the migration wave retires it:
 * `HapticPatterns` composes these primitives, `AnimatedPressable` maps
 * `hapticFeedback`/`autoHaptic` onto `triggerHaptic`, and ~400 call sites
 * across ~120 files still import `haptics.*`/`HapticType`. Migrate
 * surface-by-surface — do not mass-rewrite; each call site should adopt the
 * semantic primitive or pattern that matches its event, not a 1:1 rename.
 */
import * as Haptics from 'expo-haptics';

export enum HapticType {
  LIGHT = 'light',
  MEDIUM = 'medium',
  HEAVY = 'heavy',
  SUCCESS = 'success',
  ERROR = 'error',
  WARNING = 'warning',
}

// Lazily-resolved reduced-motion gate — mirrors hooks/useHaptic.ts so the
// ~400 legacy `haptics.*` call sites honour Reduce Motion too. Impact and
// selection haptics are decorative and suppress; notification haptics
// (success/error/warning) communicate outcome and still fire.
let reducedMotionGate = false;
try {
  const { AccessibilityInfo } = require('react-native');
  AccessibilityInfo.isReduceMotionEnabled().then((v: boolean) => {
    reducedMotionGate = v;
  }).catch(() => {});
  AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v: boolean) => {
    reducedMotionGate = v;
  });
} catch {
  // ignore on platforms without AccessibilityInfo
}

/**
 * Trigger haptic feedback for better UX
 * @param type - Type of haptic feedback
 */
export async function triggerHaptic(type: HapticType): Promise<void> {
  try {
    switch (type) {
      case HapticType.LIGHT:
        if (reducedMotionGate) return;
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        break;
      case HapticType.MEDIUM:
        if (reducedMotionGate) return;
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        break;
      case HapticType.HEAVY:
        if (reducedMotionGate) return;
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        break;
      case HapticType.SUCCESS:
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        break;
      case HapticType.ERROR:
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        break;
      case HapticType.WARNING:
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        break;
    }
  } catch (e) {
    // Haptics not available on all devices
    console.warn('Haptics not available:', e);
  }
}

/**
 * Quick haptic helpers for common interactions
 */
export const haptics = {
  tap: () => triggerHaptic(HapticType.LIGHT),
  press: () => triggerHaptic(HapticType.MEDIUM),
  /**
   * Explicit-intensity alias for call sites that name the strength rather than the
   * interaction (e.g. a relist confirmation). Same MEDIUM impact as `press` — one
   * tactile vocabulary, two readable spellings.
   */
  medium: () => triggerHaptic(HapticType.MEDIUM),
  success: () => triggerHaptic(HapticType.SUCCESS),
  error: () => triggerHaptic(HapticType.ERROR),
  like: () => triggerHaptic(HapticType.MEDIUM),
  save: () => triggerHaptic(HapticType.SUCCESS),

  // NEW: Signature tactile vocabulary for Thryftverse
  scrollSnap: () => triggerHaptic(HapticType.LIGHT),
  priceTick: () => triggerHaptic(HapticType.LIGHT),
  imagePeek: () => triggerHaptic(HapticType.LIGHT),
  auctionTick: () => triggerHaptic(HapticType.WARNING),
  coOwnPulse: () => triggerHaptic(HapticType.MEDIUM),
  bundleAdd: () => triggerHaptic(HapticType.SUCCESS),
  glassTap: () => triggerHaptic(HapticType.LIGHT),
  heavyPress: () => triggerHaptic(HapticType.HEAVY),
  warning: () => triggerHaptic(HapticType.WARNING),
  selection: () => triggerHaptic(HapticType.LIGHT),
};

/**
 * Map a pressable scale value to the most appropriate haptic intensity.
 * Used by AnimatedPressable when autoHaptic is enabled.
 */
export function hapticForScale(scale: number): HapticType {
  if (scale <= 0.92) return HapticType.HEAVY;
  if (scale <= 0.95) return HapticType.MEDIUM;
  if (scale <= 0.97) return HapticType.LIGHT;
  return HapticType.LIGHT;
}