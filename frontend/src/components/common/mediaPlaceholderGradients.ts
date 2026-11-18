/**
 * Placeholder-media gradient pairs — one named definition, two consumers.
 *
 * When media is absent (no image yet, media failed to load), the app shows a quiet
 * two-tone placeholder instead of a blank box or a spinner. Two components draw it:
 * ImageEmptyGraphic (empty states, seeded rotation across pairs) and FlagshipProfileMedia's
 * avatar fallback (one fixed tone per variant). Before this file existed, FlagshipProfileMedia
 * hand-wrote its pair inline — tones that sit in the same warm-paper family as
 * ImageEmptyGraphic's ramp but match no entry of it, so the two placeholders could drift
 * apart with nothing in the tree tying them together. That is the drift the reference
 * applications avoid: in the aapt2-decoded resource tables of depok, eBay, Pinterest and
 * Vinted a gradient placeholder is never raw literals per call site but named colour
 * resources pointing at shared base tokens (pinterest alone: 13,201 named colour resources,
 * 10,834 of them layered aliases — .flagship/nov03-rea/reference-color-roles.json).
 *
 * These are artwork tones, not theme roles: they intentionally sit a half-shade warmer
 * than the surface ramp so a placeholder reads as "paper awaiting content", and they are
 * selected by variant (isDark), so they do not go through colors.*. The values are the
 * ones both files already drew — moving them here changes no pixel.
 */

import {
  PLACEHOLDER_GRADIENT_PAIRS_LIGHT,
  PLACEHOLDER_GRADIENT_PAIRS_DARK,
  AVATAR_FALLBACK_GRADIENT,
} from '../../theme/gradients';

// Raw artwork tones live in the sanctioned theme source (theme/gradients.ts);
// this module re-exports them and owns the selection logic only.
export { PLACEHOLDER_GRADIENT_PAIRS_LIGHT, PLACEHOLDER_GRADIENT_PAIRS_DARK, AVATAR_FALLBACK_GRADIENT };

/** A stable per-instance seed: same label/caption draws the same tone. */
export const placeholderGradientSeed = (key?: string | null): number =>
  (key?.length ?? 0) % PLACEHOLDER_GRADIENT_PAIRS_LIGHT.length;

export const placeholderGradientPair = (
  isDark: boolean,
  seed: number,
): [string, string] => {
  const pairs = isDark ? PLACEHOLDER_GRADIENT_PAIRS_DARK : PLACEHOLDER_GRADIENT_PAIRS_LIGHT;
  return pairs[seed % pairs.length];
};
