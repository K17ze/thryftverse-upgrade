import type { ThemeColors } from './ThemeContext';

/**
 * Status accents — the one vocabulary for "what colour does this state read as".
 *
 * Added 2026-11-19 (wave 59). Before it, the notification row family carried the contract in five
 * private places: `AuctionNotificationRow`, `CommerceNotificationRow`, `SystemNotificationRow`,
 * `FinancialNotificationRow` and `InAppNotificationBanner` each declared their own union of
 * `ThemeColors` keys for their `accentKey` field — 97 union members across five declarations, four
 * of them different sets (only the auction presenter admitted `textSecondary`, only the commerce one
 * admitted `commerceTrust`, the banner admitted `social` and `discovery` and declared no union at all),
 * and every one of them ended the lookup the same way: `colors[visual.accentKey] ?? colors.brand`. A
 * typo or a renamed palette key was therefore not an error anywhere: it fell through to brand ink, on
 * a surface whose whole job is to make a state legible. The nearest thing to a contract lived in a
 * test — `auctionNotificationGlyphMap.test.ts` keeps its own `VALID_ACCENT_KEYS` set and fails a row
 * for being "outside the accent contract" that the shipped code never declares.
 *
 * The policy those five copies agree on is the reference finding, stated once here:
 * colour carries STATE, never category (2026-11-04 notification-surface pass — EBAY-018, DEP-025,
 * VNT-055: eBay, Depop and Vinted all render feed glyphs monochrome and reserve hue for urgency).
 * The same accent is the ink and the source of the disc tint: `StatusIconChip` tints its disc at
 * `STATUS_ICON_CHIP_ALPHA` of the value it is given, so the accent must be an ink-tuned variant that
 * stays legible on a ~14 % tint of itself. That is why these are the `*Text` members of the palette
 * rather than the saturated fills: `theme/iconTokens.ts` maps the icon colour roles to fill tokens
 * (`danger`, `warning`, `success`) for glyphs on flat surfaces, while a status disc needs the text
 * variants. The two contracts are different on purpose, and this is the second one's owner.
 *
 * A member can only exist with a mapping — `satisfies Record<StatusAccent, keyof ThemeColors>` makes
 * a renamed palette key a compile error instead of a silent fallback to brand ink.
 */
export type StatusAccent =
  /** Neutral or informational accent, and the accepted colour for an event with no outcome valence. */
  | 'brand'
  /** Needs the user's attention: a bid to answer for, a window closing, evidence requested. */
  | 'warningText'
  /** Something failed or was lost: payment failed, auction lost, publication blocked. */
  | 'dangerText'
  /** Something completed in the user's favour: payout, bid won, case resolved. */
  | 'successText'
  /** Trust and provenance state — verified seals, protection-program outcomes. */
  | 'commerceTrust'
  /** Recommendation-surface accent (the palette's `discovery` ink). */
  | 'discovery'
  /** Engagement accent (the palette's `social` ink). */
  | 'social'
  /** Reserved for the unregistered-legacy fallback: a state with no known valence stays quiet. */
  | 'textSecondary';

/** Status accent → `ThemeColors` member. Identity on purpose: these accents ARE the ink variants. */
export const STATUS_ACCENTS = {
  brand: 'brand',
  warningText: 'warningText',
  dangerText: 'dangerText',
  successText: 'successText',
  commerceTrust: 'commerceTrust',
  discovery: 'discovery',
  social: 'social',
  textSecondary: 'textSecondary',
} as const satisfies Record<StatusAccent, keyof ThemeColors>;

/** Every declared accent, for audit tooling and tests (the `ICON_COLOR_ROLES` pattern). */
export const STATUS_ACCENT_KEYS = Object.freeze(Object.keys(STATUS_ACCENTS) as StatusAccent[]);

/**
 * Resolve an accent to theme ink. No default and no fallback: the set is closed, so a call site that
 * names an accent the contract does not declare fails to compile rather than rendering brand ink.
 */
export function resolveStatusAccent(colors: ThemeColors, accent: StatusAccent): string {
  return colors[STATUS_ACCENTS[accent]];
}
