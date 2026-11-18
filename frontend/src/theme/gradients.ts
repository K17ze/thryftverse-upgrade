/**
 * Sanctioned raw-color source for artwork gradient tones (theme/ is a token
 * source exempt from the no-hardcoded-color gate). These are artwork tones,
 * not theme roles: they sit a half-shade warmer than the surface ramp so a
 * placeholder reads as "paper awaiting content". Values are moved verbatim
 * from components/common/mediaPlaceholderGradients.ts and the skeleton
 * shimmer — centralizing them here changes no pixel, it only gives the
 * palette one named, auditable home (the drift the reference apps avoid).
 */

/** Light-mode placeholder pairs, indexed by seed. */
export const PLACEHOLDER_GRADIENT_PAIRS_LIGHT: [string, string][] = [
  ['#F5F0EB', '#EDE8E1'],
  ['#EAE5DE', '#E2DDD6'],
  ['#F0EBE6', '#E8E3DC'],
  ['#EDE8E1', '#E5E0D9'],
];

/** Dark-mode placeholder pairs, indexed by seed. */
export const PLACEHOLDER_GRADIENT_PAIRS_DARK: [string, string][] = [
  ['#1A1A1A', '#141414'],
  ['#1F1F1F', '#181818'],
  ['#1C1C1C', '#161616'],
  ['#222222', '#1B1B1B'],
];

/** Avatar fallback — one fixed pair per variant (not part of the rotation). */
export const AVATAR_FALLBACK_GRADIENT: { light: [string, string]; dark: [string, string] } = {
  light: ['#F0EBE6', '#E2DDD6'],
  dark: ['#1F1F1F', '#161616'],
};

/** Shimmer highlight peaks — light carries more presence; dark stays subtle. */
export const SHIMMER_PEAK_LIGHT = 'rgba(255,255,255,0.20)';
export const SHIMMER_PEAK_DARK = 'rgba(255,255,255,0.14)';