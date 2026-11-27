/**
 * Compound haptic patterns — "haptics-as-language" sequences that name a
 * product moment through a timed tactile gesture (like, purchase, bid, outbid,
 * save, delete, end-of-feed, …).
 *
 * Re-exported from `platform/haptics/hapticVocabulary.ts`, which is the only
 * implementation. This module used to *define* these patterns on top of the
 * legacy `utils/haptics.ts` primitives, which meant the compound patterns the
 * app actually fires — the ones behind a save, a like, a purchase — bypassed
 * the platform capability check and the Reduce Motion policy that the primitive
 * levels honoured, and warned on the console where haptics were unavailable.
 *
 * Every pattern now carries the same gates as every primitive, and each step is
 * classified on its own: under Reduce Motion a pattern keeps the step that says
 * *what happened* and drops the step that says *how it moved*.
 *
 * @see theme/HAPTIC_GRAMMAR.md
 */

export { HapticPatterns } from '../platform/haptics/hapticVocabulary';
