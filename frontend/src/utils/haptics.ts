/**
 * Adapter over the app's single haptic authority.
 *
 * The vocabulary lives in `platform/haptics/hapticVocabulary.ts` and the
 * Reduce Motion / outcome-vs-decoration policy in `platform/haptics/hapticGate.ts`
 * (see `theme/HAPTIC_GRAMMAR.md`). This module exists so the ~350 existing
 * `haptics.*` / `triggerHaptic(...)` call sites keep compiling — it does not
 * implement a haptic, and it must not start to.
 *
 * What changed by routing through the authority, and why each change is a fix
 * rather than a rename:
 *   - No `expo-haptics` here any more. The app has one native path
 *     (`platform/haptics/HapticsEngine`, react-native-haptic-feedback: Core
 *     Haptics on iOS, VibrationEffect on Android) and one capability check.
 *   - No private Reduce Motion subscription. The gate reads the OS setting and
     the in-app accessibility preference; this file could only ever see the OS
     one, so the in-app setting was not honoured here.
 *   - Failures degrade silently. This module used to `console.warn` on every
     haptic on a device without haptics — the grammar says a call site must
     never need to know.
 *   - Nine aliases with no call site anywhere in the app (`like`, `save`,
 *     `scrollSnap`, `priceTick`, `imagePeek`, `auctionTick`, `coOwnPulse`,
 *     `bundleAdd`, `glassTap`) are gone. The grammar is deliberately small and
 *     several of them contradicted it — `save` as a success notification and
 *     `like` as a medium impact are both celebration-grade feedback for what
 *     AGENTS.md §27.9 classes as S1. Product moments live in
 *     `HapticPatterns`, which is where `patterns.save` / `patterns.like`
 *     already live.
 *
 * New code should use `useHaptic()` and name the level or pattern that matches
 * the event. Do not add a word here.
 */

import { HapticVocabulary } from '../platform/haptics/hapticVocabulary';

/**
 * Legacy intensity names. The string values are the vocabulary's own level
 * names, which is what lets `triggerHaptic` resolve a legacy call straight
 * through the authority with no mapping table.
 */
export enum HapticType {
  LIGHT = 'light',
  MEDIUM = 'medium',
  HEAVY = 'heavy',
  SUCCESS = 'success',
  ERROR = 'error',
  WARNING = 'warning',
}

/**
 * Trigger a haptic by legacy intensity name.
 *
 * Kept as a function (not just `HapticVocabulary[level]`) because it is the
 * documented entry point for imperative callers such as
 * `AnimatedPressable`'s `autoHaptic` path and the notification banner.
 *
 * It returns a resolved promise only because one caller treats it as async
 * (`triggerHaptic(...).catch(...)`); the vocabulary itself is synchronous and
 * fire-and-forget, so nothing on a hot path awaits it — the `haptics.*`
 * helpers below call the vocabulary directly.
 */
export async function triggerHaptic(type: HapticType | string): Promise<void> {
  HapticVocabulary.fireLevel(type);
}

/**
 * The load-bearing half of the old helper object, each name resolving to the
 * vocabulary level the grammar assigns that interaction.
 *
 * `tap` is the level for a tap/selection, not a weaker "small haptic": the
 * grammar picks the level by the meaning of the event, and every one of these
 * now carries the same Reduce Motion behaviour as `useHaptic()`.
 */
export const haptics = {
  /** A tap landed, or a selection moved. */
  tap: () => HapticVocabulary.light(),
  /** A deliberate commit: submit, confirm, hold-to-submit. */
  press: () => HapticVocabulary.medium(),
  /** The same commit intensity, spelled by strength for call sites that name it. */
  medium: () => HapticVocabulary.medium(),
  /** A completed result: purchase, payout, published, saved-to-server. */
  success: () => HapticVocabulary.success(),
  /** The action failed. */
  error: () => HapticVocabulary.error(),
  /** Destructive commit or reveal. */
  heavyPress: () => HapticVocabulary.heavy(),
  /** Outbid, threshold crossed, urgency. */
  warning: () => HapticVocabulary.warning(),
  /** Tab / segment / picker tick. */
  selection: () => HapticVocabulary.selection(),
};

/**
 * Map a pressable's scale depth to a haptic level.
 *
 * Only for surfaces that deliberately opt into press haptics. AGENTS.md §27.9
 * is explicit that intensity follows the *significance of the transition*, so
 * a press primitive must not infer meaning from a visual value on its own;
 * `AnimatedPressable` defaults to no haptic and this map is used only when a
 * surface asks for one.
 */
export function hapticForScale(scale: number): HapticType {
  if (scale <= 0.92) return HapticType.HEAVY;
  if (scale <= 0.95) return HapticType.MEDIUM;
  if (scale <= 0.97) return HapticType.LIGHT;
  return HapticType.LIGHT;
}
