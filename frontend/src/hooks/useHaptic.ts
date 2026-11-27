import { HapticVocabulary } from '../platform/haptics/hapticVocabulary';

export type { HapticLevel } from '../platform/haptics/hapticVocabulary';
export type { HapticPattern } from '../platform/haptics/types';

/**
 * Haptic grammar for Thryftverse (AGENTS.md §13, §27.9).
 *
 *   light     → taps, selection, navigation, icon toggles
 *   medium    → commit actions: purchase, bid, offer, send
 *   heavy     → destructive: delete, destructive confirm, long-press reveal
 *   soft/rigid→ iOS 16+ texture variants
 *   selection → tab switch, segment change, picker tick
 *   success   → completed purchase / win / publish
 *   error     → failed action
 *   warning   → outbid, threshold urgency
 *
 * This is a thin view over `platform/haptics/hapticVocabulary` — the single
 * implementation of that grammar. It used to implement the grammar itself, with
 * its own `expo-haptics` calls and its own copy of the Reduce Motion
 * subscription, while the compound patterns it handed out (`haptic.patterns.*`)
 * were built on the superseded `utils/haptics.ts` and so were not gated by
 * this file's rules at all.
 *
 * Gating, and where it lives now:
 *   1. Reduce Motion — OS setting *and* the in-app accessibility preference,
 *      read once in `platform/haptics/hapticGate.ts`. Impact and selection are
 *      punctuation and are dropped; outcome signals (success / error / warning)
 *      say what happened and still fire, per `theme/HAPTIC_GRAMMAR.md`.
 *   2. Native availability and the global haptics switch —
 *      `platform/haptics/HapticsEngine`, which degrades silently so no call
 *      site has to know.
 *
 * The returned object is the module-level vocabulary: referentially stable, so
 * it is safe to hold in a dependency array and safe to call from a worklet.
 */
export function useHaptic(): HapticVocabulary {
  return HapticVocabulary;
}
