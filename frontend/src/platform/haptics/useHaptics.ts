/**
 * useHaptics — the React view over the app's haptic authority.
 *
 * Provides the Core Haptics API: custom AHAP patterns, the v3 haptic types
 * (confirm, reject, gestureStart, toggleOn, …) and worklet-compatible triggers.
 *
 * ## Accessibility — reduced motion
 *
 * Gating is not decided here. It comes from `./hapticGate`, the one place that
 * reads Reduce Motion — the OS setting *and* the in-app accessibility preference
 * — and classifies each named haptic as outcome or decorative (AGENTS.md §18,
 * `theme/HAPTIC_GRAMMAR.md`).
 *
 * This used to suppress *everything* under Reduce Motion, including the outcome
 * signals. That contradicted the grammar, which says success / error / warning
 * communicate a result rather than a movement and must still fire — so a toggle
 * or checkbox in this layer went silent for exactly the users the grammar says
 * to keep informed, while every other surface in the app kept informing them.
 *
 * ## Rate limiting
 *
 * Decorative haptics from this layer are coalesced inside a short window. The
 * burst this protects against is the JS-thread one: segment ticks during a fast
 * scroll, or several primitives toggling in the same frame. It is deliberately
 * not applied to outcome signals, and the engine stays ungated for direct
 * worklet callers, which keep their low-latency path.
 *
 * ## Worklet compatibility
 *
 * `react-native-haptic-feedback` is JSI-backed on the New Architecture, so
 * `trigger()` / `triggerPattern()` are synchronous native invocations that do
 * not cross the JS bridge and are safe from a Reanimated worklet. Call the
 * engine directly from a worklet — a hook cannot run there:
 *
 * ```ts
 * import { confirm } from '@/platform/haptics';
 *
 * const gesture = Gesture.Tap().onEnd(() => {
 *   'worklet';
 *   confirm(); // safe — synchronous JSI call
 * });
 * ```
 *
 * @example
 * const haptics = useHaptics();
 * haptics.impact('medium');     // medium impact
 * haptics.confirm();            // crisp double-tap confirmation
 * haptics.toggleOn();           // warm rising toggle-on pattern
 */

import { useCallback, useMemo } from 'react';

import { HapticsEngine } from './HapticsEngine';
import { mayFire } from './hapticGate';
import type {
  HapticImpactStyle,
  HapticNotificationType,
  HapticsAPI,
} from './types';

/**
 * Window, in milliseconds, inside which two decorative haptics from this layer
 * collapse into one. Outcome signals are never coalesced.
 */
const HAPTIC_RATE_LIMIT_MS = 50;

let _lastHookHapticTs = 0;

/**
 * True when this decorative fire is allowed through the rate-limit window.
 */
function rateLimitAllows(): boolean {
  const now = Date.now();
  if (now - _lastHookHapticTs < HAPTIC_RATE_LIMIT_MS) return false;
  _lastHookHapticTs = now;
  return true;
}

/**
 * Fire one haptic if the gate allows it.
 *
 * @param name - the gate's classification key for this haptic
 * @param run - the engine call to make when it is allowed
 * @param coalesce - whether the rate-limit window applies (decorative only)
 */
function fire(name: string, run: () => void, coalesce: boolean): void {
  if (!mayFire(name)) return;
  if (coalesce && !rateLimitAllows()) return;
  run();
}

/**
 * React hook that provides all haptic methods.
 *
 * @returns A stable `HapticsAPI` object. Methods are no-ops when haptics are
 *          disabled or unavailable, and decorative ones are no-ops under Reduce
 *          Motion; outcome signals still fire.
 */
export function useHaptics(): HapticsAPI {
  // Impact styles are punctuation: Reduce Motion drops them, and a burst inside
  // one frame collapses to one touch.
  const impact = useCallback(
    (style: HapticImpactStyle) => fire(style, () => HapticsEngine.triggerImpact(style), true),
    [],
  );

  // A notification names a result. It is never coalesced and survives Reduce
  // Motion, whatever the specific result is.
  const notification = useCallback(
    (type: HapticNotificationType) => fire(type, () => HapticsEngine.triggerNotification(type), false),
    [],
  );

  const selection = useCallback(() => fire('selection', HapticsEngine.triggerSelection, true), []);
  const confirm = useCallback(() => fire('confirm', HapticsEngine.confirm, true), []);
  const reject = useCallback(() => fire('reject', HapticsEngine.reject, true), []);
  const gestureStart = useCallback(() => fire('gestureStart', HapticsEngine.gestureStart, true), []);
  const gestureEnd = useCallback(() => fire('gestureEnd', HapticsEngine.gestureEnd, true), []);
  const segmentTick = useCallback(() => fire('segmentTick', HapticsEngine.segmentTick, true), []);
  const toggleOn = useCallback(() => fire('toggleOn', HapticsEngine.toggleOn, true), []);
  const toggleOff = useCallback(() => fire('toggleOff', HapticsEngine.toggleOff, true), []);
  const increment = useCallback(() => fire('increment', HapticsEngine.increment, true), []);
  const decrement = useCallback(() => fire('decrement', HapticsEngine.decrement, true), []);
  // The textured equivalents of success and failure are results too, so they
  // follow the same rule as their notification counterparts.
  const successCelebration = useCallback(
    () => fire('successCelebration', HapticsEngine.successCelebration, false),
    [],
  );
  const errorShake = useCallback(() => fire('errorShake', HapticsEngine.errorShake, false), []);

  return useMemo<HapticsAPI>(
    () => ({
      impact,
      notification,
      selection,
      confirm,
      reject,
      gestureStart,
      gestureEnd,
      segmentTick,
      toggleOn,
      toggleOff,
      increment,
      decrement,
      successCelebration,
      errorShake,
    }),
    [
      impact,
      notification,
      selection,
      confirm,
      reject,
      gestureStart,
      gestureEnd,
      segmentTick,
      toggleOn,
      toggleOff,
      increment,
      decrement,
      successCelebration,
      errorShake,
    ],
  );
}
