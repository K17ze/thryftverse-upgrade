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

// ── Delta tone — the direction-hue / state-hue boundary (published wave 90) ──
//
// Before this rule existed the same signed value could wear three different treatments
// inside one card: CoOwnPositionCard rendered its P&L rows at textPrimary, its premium
// row at coownUp/coownDown, and its buy/sell controls at the same two hues for a third
// reason again. The references are consistent about the boundary, and the audit
// (Robinhood_2026.45.1.apk, four-app design-system audit) found the same split there:
// direction hue belongs to a value that MOVED; state hue belongs to a thing that IS.
//
// The rule, one lane each:
//
//   • Direction hue (coownUp / coownDown) — signed value changes ONLY: P&L
//     (unrealised, realised), deltas, premium/discount percentages. Sign > 0 wears up,
//     sign < 0 wears down, exactly zero wears the neutral secondary ink. A value that
//     did not move never wears direction hue.
//   • State hue (the STATUS_ACCENTS vocabulary above) — status labels, settlement
//     chips, badges. Colour says what happened to the thing, not which way a number
//     went.
//   • State overrides direction when a value is not final: pending money recedes and
//     failed money alarms regardless of sign. The wallet ledger's settlement gate
//     (resolveLedgerAmountTone) is this lane already in action — a chip saying
//     "Pending" beside a direction-toned amount is the surface contradicting itself.
//   • Static money — balances, prices, totals, order totals — wears neither. A price
//     did not move; hue on it would assert a change that did not happen.
//   • Side hue on trading controls (buy/sell) is the order-book family's bid/ask
//     grammar, not delta tone. It is never reused on a value, and a value never
//     borrows it.
//
// The sign grammar that travels with this rule lives in utils/currency:
// `formatDelta(amount, renderer)` — sign glyph outside the digits, true minus, zero
// unsigned. Tone and sign are separate decisions: this file owns tone, the money
// module owns the string.
//
// ── Wave 94 (2026-12-20): server tone hints — evaluated, RULED OUT ──
//
// The design audit proposed that backend money payloads carry semantic tone
// hints (delta direction, pending/settled) alongside the data. Both halves
// were checked at source, and neither adds a fact the client does not hold:
//
//  - Direction tone is a pure function of the signed value the server already
//    sends. resolveDeltaTone below derives it from the sign — fail-closed on
//    missing/non-finite — and every money surface reads the rule (the
//    deltaGrammar lock). A `toneHint` field beside a signed amount would be
//    a second authority for one fact: when hint and sign disagreed, the
//    client would have to pick, and the signed value IS the data.
//  - Pending/settled is already server-STATED data, not an inference. The
//    ledger DTO carries `settlementStatus` ('pending' | 'complete' |
//    'failed' | 'canceled' | null); resolveLedgerSettlement gates it
//    fail-closed and resolveLedgerAmountTone is the state-overrides-direction
//    lane above, already in action on both ledger list paths. A tone hint
//    would restate settlementStatus in a second field.
//
// The reference evidence says the same: Robinhood and Coinbase state the
// lifecycle per row and apply their own published tone mapping (the REA note
// in ledgerViewModels.ts) — no tone field ships in either. Building a hint
// field would create the one thing this file exists to prevent: two sources
// for what a row's colour means. Ruled out — no hint field is built; the
// rule above stays the single authority, derived from data the server sends.

/** The tone a signed delta resolves to. Closed set, like StatusAccent. */
export type DeltaTone = 'up' | 'down' | 'flat';

/**
 * Delta tone → `ThemeColors` member. Identity on purpose, same shape as
 * STATUS_ACCENTS: `coownUp`/`coownDown` are the direction hues the Co-Own book and
 * the premium/discount fills already publish; `flat` is the neutral secondary ink —
 * a stated zero is information, not chrome, so it does not recede to textMuted.
 */
export const DELTA_TONE_ACCENTS = {
  up: 'coownUp',
  down: 'coownDown',
  flat: 'textSecondary',
} as const satisfies Record<DeltaTone, keyof ThemeColors>;

/** Every declared delta tone, for audit tooling and tests (the STATUS_ACCENT_KEYS pattern). */
export const DELTA_TONE_KEYS = Object.freeze(Object.keys(DELTA_TONE_ACCENTS) as DeltaTone[]);

/**
 * The tone a signed delta wears. Fail-closed in both directions: a missing or
 * non-finite value is `flat` (no direction is claimed for a number the caller does
 * not have), and zero is `flat` — exactly zero did not move.
 */
export function resolveDeltaTone(delta: number | null | undefined): DeltaTone {
  if (delta == null || !Number.isFinite(delta)) return 'flat';
  if (delta > 0) return 'up';
  if (delta < 0) return 'down';
  return 'flat';
}

/**
 * Resolve a delta tone to theme ink. Same closed-set contract as
 * resolveStatusAccent: a tone the contract does not declare fails to compile rather
 * than falling through to a default.
 */
export function resolveDeltaAccent(colors: ThemeColors, tone: DeltaTone): string {
  return colors[DELTA_TONE_ACCENTS[tone]];
}
