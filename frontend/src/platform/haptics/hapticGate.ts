/**
 * hapticGate — the only place that decides whether a haptic may fire.
 *
 * The app previously decided this three times, differently:
 *   - `utils/haptics.ts` subscribed to `AccessibilityInfo.isReduceMotionEnabled`
 *     and let outcome haptics through.
 *   - `hooks/useHaptic.ts` kept its own copy of that subscription and policy.
 *   - `platform/haptics/useHaptics.ts` read `useReducedMotion()` and suppressed
 *     everything, including outcome haptics.
 *
 * Two consequences of that, both user-visible:
 *   1. Reduce Motion was read from the OS only. `useReducedMotion` also honours
 *      the in-app preference from `AccessibilityPreferencesContext`, so a user
 *      who turned on reduced motion in Settings got reduced animation across the
 *      app and full haptics — the setting was not truthful (AGENTS.md §11).
 *   2. The same outcome moment — a failed action, a completed purchase — either
 *      fired or was swallowed depending on which primitive the surface author
 *      happened to import, contradicting `theme/HAPTIC_GRAMMAR.md`, which says
 *      outcome haptics survive Reduce Motion because they communicate result.
 *
 * This module owns one OS subscription and one published in-app value, and it
 * applies the documented classification once, for every caller.
 *
 * Classification (AGENTS.md §27.9, `theme/HAPTIC_GRAMMAR.md`):
 *   OUTCOME  — success / error / warning and their textured equivalents.
 *              Says *what happened*. Not decoration, so Reduce Motion keeps it.
 *   DECORATIVE — impact styles, selection ticks, gesture and control textures.
 *              Says *how it moved*. Punctuation, so Reduce Motion drops it.
 *
 * Haptics disabled at the engine level suppress both classes; that switch lives
 * in `HapticsEngine`, which also owns native availability.
 */

import { AccessibilityInfo } from 'react-native';

/**
 * Haptics that communicate a result. They survive Reduce Motion.
 */
export const OUTCOME_HAPTICS = new Set([
  'success',
  'error',
  'warning',
  'successCelebration',
  'errorShake',
]);

/**
 * Haptics that communicate movement or commitment. They are punctuation, and
 * punctuation is dropped when the user has asked the interface to be calm.
 */
export const DECORATIVE_HAPTICS = new Set([
  'light',
  'medium',
  'heavy',
  'soft',
  'rigid',
  'selection',
  'confirm',
  'reject',
  'gestureStart',
  'gestureEnd',
  'segmentTick',
  'toggleOn',
  'toggleOff',
  'increment',
  'decrement',
]);

type GateSource = 'os' | 'app';

const reducedMotionSources: Record<GateSource, boolean> = {
  os: false,
  app: false,
};

/**
 * The OS-level "Reduce Motion" setting.
 *
 * Subscribed once for the whole app. Non-React callers (the adapter in
 * `utils/haptics.ts`, worklet-side helpers) have no hook to read, so the gate
 * has to hold this itself — that is exactly why it used to be duplicated.
 */
function subscribeToOsSetting(): void {
  try {
    if (!AccessibilityInfo || typeof AccessibilityInfo.isReduceMotionEnabled !== 'function') return;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled: boolean) => {
        reducedMotionSources.os = enabled;
      })
      .catch(() => {
        reducedMotionSources.os = false;
      });
    AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled: boolean) => {
      reducedMotionSources.os = enabled;
    });
  } catch {
    // Platforms without the accessibility API keep the gate open; the engine
    // still gates on native availability.
  }
}

subscribeToOsSetting();

/**
 * Publish the in-app reduced-motion preference into the gate.
 *
 * Called by `AccessibilityPreferencesContext` whenever the preference changes.
 * This is what makes the in-app setting truthful for haptics too: the preference
 * owner pushes, the gate applies, and no surface has to wire it.
 */
export function setAppReducedMotion(enabled: boolean): void {
  reducedMotionSources.app = enabled;
}

/**
 * Whether the user has asked for a calm interface, from either source.
 * Mirrors `useReducedMotion()` so the hook path and the imperative path can
 * never disagree.
 */
export function isReducedMotion(): boolean {
  return reducedMotionSources.os || reducedMotionSources.app;
}

/**
 * Gate a named haptic. Returns `true` when it may fire.
 *
 * `name` is the vocabulary/engine name of the haptic being considered. With
 * Reduce Motion off, every name the vocabulary defines may fire. With it on,
 * only the outcome class may: a decorative name is refused, and so is a name in
 * neither class, because an unclassified haptic is not automatically entitled to
 * reach a user who asked for a calm interface.
 */
export function mayFire(name: string): boolean {
  if (!isReducedMotion()) return true;
  if (DECORATIVE_HAPTICS.has(name)) return false;
  return OUTCOME_HAPTICS.has(name);
}
