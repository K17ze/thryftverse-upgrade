/**
 * hapticVocabulary — the app's haptic language, implemented once.
 *
 * `theme/HAPTIC_GRAMMAR.md` describes this vocabulary and names
 * `hooks/useHaptic.ts` as its source of truth. In the code it was not: the
 * primitives lived in `hooks/useHaptic.ts` while the compound patterns
 * (`haptic.patterns.*`, which is what the app actually uses for like / save /
 * purchase / bid / delete) were built on top of the *superseded*
 * `utils/haptics.ts` module. So the documented gates — platform support,
 * Reduce Motion, silent degradation — applied to the primitives and not to the
 * patterns, and the patterns logged `console.warn` on devices without haptics
 * instead of degrading silently as the grammar requires.
 *
 * Everything the app fires goes through this module now: the primitive levels,
 * the compound patterns, and the textured engine patterns. One vocabulary, one
 * gate (`./hapticGate`), one native path (`./HapticsEngine`).
 *
 * Every method is synchronous, fire-and-forget and safe from a Reanimated
 * worklet; a call site never needs to know whether haptics exist.
 *
 * @see theme/HAPTIC_GRAMMAR.md
 * @see AGENTS.md §27.9 — micro-interaction grammar (S0–S4)
 */

import { mayFire } from './hapticGate';
import { HapticsEngine } from './HapticsEngine';
import type { HapticPattern } from './types';

/**
 * The primitive levels the grammar defines.
 *
 * The `HapticType` enum in `utils/haptics.ts` carries these same strings as its
 * values, which is what lets the legacy call sites resolve through this
 * vocabulary by name instead of by a mapping table.
 */
export type HapticLevel =
  | 'light'
  | 'medium'
  | 'heavy'
  | 'soft'
  | 'rigid'
  | 'selection'
  | 'success'
  | 'error'
  | 'warning';

/**
 * Fire one named haptic if the gate allows it.
 *
 * The gate classifies the name (outcome vs decorative) and the engine checks
 * native availability and the global switch. Neither is the caller's problem.
 */
function fire(name: string): void {
  if (!mayFire(name)) return;
  switch (name) {
    case 'light':
    case 'medium':
    case 'heavy':
    case 'soft':
    case 'rigid':
      HapticsEngine.triggerImpact(name);
      return;
    case 'success':
    case 'warning':
    case 'error':
      HapticsEngine.triggerNotification(name);
      return;
    case 'selection':
      HapticsEngine.triggerSelection();
      return;
    case 'confirm':
      HapticsEngine.confirm();
      return;
    case 'reject':
      HapticsEngine.reject();
      return;
    case 'gestureStart':
      HapticsEngine.gestureStart();
      return;
    case 'gestureEnd':
      HapticsEngine.gestureEnd();
      return;
    case 'segmentTick':
      HapticsEngine.segmentTick();
      return;
    case 'toggleOn':
      HapticsEngine.toggleOn();
      return;
    case 'toggleOff':
      HapticsEngine.toggleOff();
      return;
    case 'increment':
      HapticsEngine.increment();
      return;
    case 'decrement':
      HapticsEngine.decrement();
      return;
    case 'successCelebration':
      HapticsEngine.successCelebration();
      return;
    case 'errorShake':
      HapticsEngine.errorShake();
      return;
    default:
      // An unclassified name is not a haptic the app is allowed to invent at
      // the call site. Adding a word means adding it to this vocabulary.
      return;
  }
}

/**
 * Compound patterns — timed sequences that name a product moment.
 *
 * These are authored gestures, not decorative noise: each step is a vocabulary
 * level, and each step is gated on its own classification, so a purchase
 * confirmation still lands under Reduce Motion while its impact step does not.
 *
 * Delay is intentional: the sequence is what distinguishes "you committed" from
 * "it completed". Under reduced motion the decorative step is dropped and the
 * outcome step still fires, so the pattern degrades to its meaning instead of
 * disappearing.
 */
export const HapticPatterns = {
  /** Like / double-tap heart: two quick taps — a tactile heartbeat. */
  like: () => {
    fire('light');
    setTimeout(() => fire('light'), 60);
  },

  /** Order or payment succeeded: commitment, then result. */
  purchaseComplete: () => {
    fire('medium');
    setTimeout(() => fire('success'), 100);
  },

  /** Bid accepted: the commitment tick, then the confirmation. */
  bidPlaced: () => {
    fire('selection');
    setTimeout(() => fire('light'), 50);
  },

  /** Outbid: urgency without alarm. */
  outbid: () => fire('warning'),

  /** Destructive removal: heavy impact, then the result. */
  delete: () => {
    fire('heavy');
    setTimeout(() => fire('error'), 80);
  },

  /** End-of-feed boundary: a tick that says the list is finished. */
  feedEnd: () => fire('selection'),

  /** Pull-to-refresh released. */
  refresh: () => fire('medium'),

  /** Tab or segment changed. */
  tabSwitch: () => fire('selection'),

  /** An on/off control changed state. */
  toggle: () => fire('light'),

  /** Long-press reveal. */
  longPress: () => fire('heavy'),

  /** A Co-Own unit was taken. */
  coOwnUnit: () => {
    fire('success');
    setTimeout(() => fire('light'), 120);
  },

  /** Auction won: the app's rare S4 moment, deliberately doubled. */
  auctionWon: () => {
    fire('success');
    setTimeout(() => fire('success'), 200);
  },

  /** Saved to a collection / closet. */
  save: () => {
    fire('light');
    setTimeout(() => fire('selection'), 40);
  },
} as const;

/**
 * The vocabulary. Referentially stable (module-level), so it is safe in
 * dependency arrays and cheap to hand to a worklet or a plain helper.
 */
export const HapticVocabulary = {
  /** Taps, selection, navigation, icon toggles. */
  light: () => fire('light'),
  /** Commit actions: purchase, bid, offer, send. */
  medium: () => fire('medium'),
  /** Destructive: delete, destructive confirm, long-press reveal. */
  heavy: () => fire('heavy'),
  /** iOS 16+ soft texture; the engine falls back where it is unsupported. */
  soft: () => fire('soft'),
  /** iOS 16+ crisp texture; the engine falls back where it is unsupported. */
  rigid: () => fire('rigid'),
  /** Result: completed purchase / win / publish. */
  success: () => fire('success'),
  /** Result: the action failed. */
  error: () => fire('error'),
  /** Result: outbid, threshold crossed. */
  warning: () => fire('warning'),
  /** Tab switch, segment change, picker tick. */
  selection: () => fire('selection'),

  /**
   * Fire a level by name.
   *
   * The entry point for callers whose level is a value rather than a literal —
   * the `HapticType` adapter in `utils/haptics.ts`, and anything resolving a
   * stored preference. A name this vocabulary does not define is dropped rather
   * than guessed at, which is what keeps the grammar closed.
   */
  fireLevel: (level: string) => fire(level),

  /** Compound product moments. */
  patterns: HapticPatterns,

  /** Textured sequences for high-salience moments, via the platform engine. */
  playPattern: (name: HapticPattern) => fire(name),
} as const;

export type HapticVocabulary = typeof HapticVocabulary;
