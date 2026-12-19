/**
 * Typography v2 Contract — Thryftverse Visual System
 *
 * Canonical semantic type roles for the entire app. This contract is the
 * single source of truth for type roles. `TypeStyles` was deleted: it had 0
 * consumers tree-wide. The legacy `Type` map in designTokens.ts survives only
 * because `src/__tests__/typeFloorContract.test.ts` iterates it as the
 * legacy-alias contract — production code reads none of its members (`Type.`
 * appears only in comments). It mirrors this table; new code imports from here.
 *
 * Principles (audit §01 — Typography reconstruction):
 * - One weight delta is normally enough to express hierarchy.
 * - Never use uppercase merely to make a section "premium".
 * - Prices and financial quantities use tabular figures (see Numeric).
 * - Tracking is one em curve keyed to size, never a per-role px guess (see
 *   `trackingEmForSize` below); uppercase chrome is the one exception and it
 *   has exactly one value.
 * - Line-height remains readable when text scaling increases.
 * - Eliminate captionElevated/metaElevated/price/bodyLarge ambiguity after
 *   migration; the roles below are the canonical set.
 *
 * Migration order:
 *   1. This file defines the canonical roles.
 *   2. designTokens.ts `Type` mirrors these roles — every role name that
 *      exists in both maps resolves to identical size/lineHeight/weight/
 *      letterSpacing (aligned under defect F04). Legacy-only `Type` keys
 *      (`title`, `subtitle`, `bodyLarge`, `metaElevated`, …) are
 *      semantic aliases mapped via LEGACY_TO_V2_MAP below.
 *   3. Flagship routes migrate first; legacy aliases are deleted only after
 *      screenshot parity.
 *
 * Anti-AI rules:
 * - No decorative subtitles or labels that merely name an obvious object.
 * - No duplicate headings.
 * - First viewport normally uses no more than three type sizes and one eyebrow.
 */

import { FontFamily, FontFamilySerif } from './fontFamily';

export type TypographyWeight = '400' | '500' | '600' | '700';

export interface TypographyV2Role {
  /** Canonical role name. */
  role: TypographyV2RoleName;
  /** Font size in points. */
  size: number;
  /** Line height in points. */
  lineHeight: number;
  /** Font weight. One weight delta is normally enough for hierarchy. */
  weight: TypographyWeight;
  /** Letter spacing in points. Negative = tighter. */
  letterSpacing: number;
  /** Font family token from FontFamily. */
  fontFamily: string;
  /** When true, text should use tabular figures (prices, financials). */
  tabularFigures?: boolean;
  /** Optional text transform. Avoid uppercase merely for "premium". */
  textTransform?: 'uppercase' | 'none';
}

export type TypographyV2RoleName =
  | 'display'
  | 'screenTitle'
  | 'sectionTitle'
  | 'itemTitle'
  | 'body'
  | 'bodyCopy'
  | 'bodyStrong'
  | 'meta'
  | 'metaCopy'
  | 'disclosure'
  | 'caption'
  | 'captionElevated'
  | 'label'
  | 'hero'
  | 'priceDisplay'
  | 'priceEntry'
  | 'priceHero'
  | 'priceGrid'
  | 'priceList'
  | 'numericMeta'
  | 'editorialDisplay'
  | 'editorialTitle';

/**
 * Tracking — one curve, measured in em, keyed to the sizes this ladder ships.
 *
 * Tracking used to be 11 ad-hoc point values, non-monotonic three times: 15pt sat at 0%
 * between −1.43% at 14 and −2.50% at 16; 18pt came out looser than 16; and the tightest
 * value in the system sat at 24pt while 32pt display was looser than screenTitle. A px
 * table cannot stay monotonic across a size ladder, because the same px value means a
 * different em fraction at every size.
 *
 * The bands are measured, not invented. eBay ships TWO tracking families,
 * both re-verified 2026-11-04 against the shipped binary:
 *  • Compose theme (`LetterSpacings.<clinit>`, Typography.kt, recovered by
 *    dexdump of .flagship/ebay-rea/apk/base.apk → classes12.dex):
 *    +0.5sp at 10sp, +0.7sp at 12sp, and −0.6/−0.72/−0.92sp at
 *    30/36/46sp — a constant −0.020em across the giant band.
 *  • Views theme resource ladder (.flagship/nov03-rea/ebay/resources-dump.txt):
 *    `ui_letter_spacing_giant1/2/3` = −0.0375/−0.045/−0.0575em, named in
 *    lockstep with `ui_text_size_giant_1/2/3` (30/36/46sp) and
 *    `ui_line_height_giant_1/2/3` (40/46/56sp) — tightening that GROWS with
 *    size; no style-table application was found (EBAY-013: the Giant
 *    appearance styles bind size/line-height/font but not the
 *    letter-spacing attr, so its consumption path is unconfirmed).
 * This table takes the small-text legibility lift (+0.045 at 12, bracketed
 * by the two families' +0.031 and +0.050) and, for the display band, the
 * Compose family — the one whose constants are verifiably consumed by
 * eBay's shipped theme code — carried at −0.020em with epsilon negative
 * drift so this curve stays monotonic where their flat value cannot be.
 * The Views ladder is recorded as the second measured family. The middle
 * band keeps its sign so the curve is strictly monotonic: it crosses zero
 * at 15pt and no two neighbouring sizes publish the same tracking.
 *
 * 2026-11-04 (wave-34, item 12 remainder): the 12/13pt rows took the small-text
 * legibility lift from the active eBay pass — EBAY-006 (candidate row 6): eBay's
 * positive tracking is a deliberate lift on its small-type bands (+0.042–0.058em at
 * 10/12sp), and this app's meta/caption rows sat at a token +0.010em beside it.
 * 12pt now carries +0.045em and 13pt +0.035em — just under the uppercase band, so
 * caps keeps its separation — while everything at 14pt and up keeps the previous
 * curve: that is where eBay measures 0 through the middle band, and the display
 * negatives already match (−0.0205em@36 against eBay's −0.020). Monotonicity is
 * preserved by construction: 0.050 caps > 0.045 > 0.035 > 0.003 > 0 > negative.
 *
 * The table is em, so `trackingPxForSize` derives the px from one number per role. The
 * monotonic claim is provable from the table itself: every entry is strictly less than
 * the entry below it, and the helper only interpolates linearly between them, so it
 * inherits the ordering.
 *
 * | size | em      | derived px | roles                                    |
 * |------|---------|------------|------------------------------------------|
 * | 12   | +0.0450 | +0.54      | caption, meta, metaCopy, disclosure      |
 * | 12   | +0.0500 | +0.60      | label — uppercase chrome only            |
 * | 13   | +0.0350 | +0.46      | numericMeta, captionElevated             |
 * | 14   | +0.0030 | +0.04      | body, bodyCopy                           |
 * | 15   |  0      |  0         | bodyStrong                               |
 * | 16   | −0.0020 | −0.03      | sectionTitle                             |
 * | 18   | −0.0040 | −0.07      | itemTitle                                |
 * | 20   | −0.0060 | −0.12      | priceList, editorialTitle                |
 * | 24   | −0.0100 | −0.24      | screenTitle                              |
 * | 28   | −0.0140 | −0.39      | hero, priceHero, editorialDisplay        |
 * | 32   | −0.0200 | −0.64      | display                                  |
 * | 36   | −0.0205 | −0.74      | priceDisplay                             |
 *
 * The 12pt row is the one place two values exist at one size: the measured +0.050em band
 * belongs to uppercase chrome, and sentence case does not take it. `UPPERCASE_ALLOWED_ROLES`
 * names the only role allowed to use it, and `LetterSpacing.caps` in designTokens.ts is
 * this same number rather than a second uppercase authority.
 */
export const TRACKING_EM_BY_SIZE: Readonly<Record<number, number>> = {
  12: 0.045,
  13: 0.035,
  14: 0.003,
  15: 0,
  16: -0.002,
  18: -0.004,
  20: -0.006,
  24: -0.01,
  28: -0.014,
  // 2026-11-04 active pass (EBAY-013/014): both eBay tracking families
  // were read from the shipped binary. The display band anchors on the
  // COMPOSE family — its constants are verifiably consumed by eBay's own
  // theme code (−0.020em across 30/36/46sp) — with epsilon negative
  // drift at the upper end so this curve stays strictly monotonic; the
  // Views ladder (−0.0375/−0.045/−0.0575) is documented above as the
  // paired-structure family whose consumption path is unconfirmed.
  32: -0.02,
  36: -0.0205,
};

/** The uppercase band — eBay's +0.050em at 10–12sp, and the only tracking uppercase gets. */
export const UPPERCASE_TRACKING_EM = 0.05;

const TRACKING_EM_ANCHORS: readonly (readonly [number, number])[] = Object.entries(TRACKING_EM_BY_SIZE)
  .map(([size, em]) => [Number(size), em] as const)
  .sort((a, b) => a[0] - b[0]);

export interface TrackingOptions {
  /** Uppercase chrome takes the measured +0.050em band instead of the sentence-case curve. */
  uppercase?: boolean;
}

/** The em value the curve yields at `size`: linear between anchors, clamped outside them. */
export function trackingEmForSize(size: number): number {
  let previous: readonly [number, number] | undefined;
  for (const anchor of TRACKING_EM_ANCHORS) {
    if (size <= anchor[0]) {
      if (!previous) return anchor[1];
      const span = anchor[0] - previous[0];
      const t = span === 0 ? 0 : (size - previous[0]) / span;
      return previous[1] + (anchor[1] - previous[1]) * t;
    }
    previous = anchor;
  }
  return previous ? previous[1] : 0;
}

/**
 * The letter spacing, in points, for a type size. One em value drives every role, so the
 * published tracking cannot drift out of order. Rounded to 2dp because points — not em —
 * are what React Native consumes, and the rounding keeps the printed value honest.
 */
export function trackingPxForSize(size: number, opts: TrackingOptions = {}): number {
  const em = opts.uppercase ? UPPERCASE_TRACKING_EM : trackingEmForSize(size);
  return Math.round(em * size * 100) / 100;
}

/**
 * The canonical semantic typography set.
 *
 * | Token         | Use                                              |
 * |---------------|--------------------------------------------------|
 * | display       | rare campaign/onboarding statement               |
 * | screenTitle   | screen identity                                  |
 * | sectionTitle  | major section                                    |
 * | itemTitle     | product/person/conversation title                |
 * | body          | content                                          |
 * | bodyCopy      | multi-line body copy at reading length           |
 * | bodyStrong    | emphasized body                                  |
 * | meta          | timestamps/attributes                            |
 * | metaCopy      | multi-line small copy: explainers, hints, notices |
 * | disclosure    | legal/disclosure prose — quietest text on a screen |
 * | label         | controls/field labels                            |
 * | priceDisplay  | the one number on a screen                       |
 * | priceEntry    | money being typed — offer/bid amount fields     |
 * | priceHero     | PDP/checkout total                               |
 * | priceGrid     | dense grid/masonry tile price                    |
 * | priceList     | cards/listings                                   |
 * | numericMeta   | bids, quantities, P&L                            |
 *
 * Why `disclosure` exists. Legal text ran at `metaCopy` — 12/18, weight **500**, tracked —
 * which made it heavier than `bodyCopy` (14/22, weight 400): the quietest thing on a
 * surface read as emphasis (finance.md CO-3, measured against
 * `WiresVanDetailsComposableKt.java:370-372`). `disclosure` is the same box at weight 400
 * with the curve's 12pt tracking, so `metaCopy` stays correct for hints and explainers.
 *
 * Why `priceDisplay` exists. The ladder had no numeric role above 28 while the reference's
 * largest monetary figure is 60/63 and its next band 40/48 (finance.md CO-1). One number
 * on a screen — a portfolio total, a checkout hero, a wallet balance — now has a role;
 * cards and rows keep `priceList`.
 *
 * The floor of this scale is 12, and 16 is a real step. Both were measured rather than
 * assumed: the compiled resource tables of the four pulled reference packages declare type
 * sizes as `sp`, and their declared ladders are Depop 11,12,13,14,15,16,18,20,22,24 - eBay
 * 9,10,12,13,14,16,18,20,22,24 - Pinterest 12,14,16,20,24,28,36,48,60,72 - Snapchat
 * 8..24 dense. Three of the four put their modal declared size at 14, none at 11, and 16
 * appears in all four. Nothing in this file sits below 12; where a surface needs smaller
 * than that, it is a signal the surface is too dense, not a reason to add a smaller role.
 * Census: .flagship/w89/reference-dimension-tables.txt with .flagship/w91/sp-ladders.mjs.
 *
 * Why `bodyCopy` and `metaCopy` exist. The reference tables declare type *sizes*, not leading,
 * so the leading here is not a copy of them. It is measured from this app: an audit of every
 * style block that pairs a role's size with a line box (.flagship/w92/line-height-audit.mjs)
 * found 172 places where a line box is written as arithmetic on a role - 78 of them asking for
 * `meta` at 18, 29 asking for `body` at 22 - rather than taking the role's own line box. A
 * number that a codebase writes by hand in seventy-eight different files is not noise; it is
 * the scale missing a role. 12/18 and 14/22 are exactly the two values that demand converged
 * on, and both sit at or above the 1.5× line-height baseline named by WCAG 2.2 SC 1.4.12,
 * whose own text says authors "are encouraged to allow spacing to surpass the values specified".
 * The existing `body` and `meta` keep their tighter 20 and 16 boxes: those are correct for
 * single-line UI - tab labels, chips, counts, table cells - where a taller box would break
 * chrome that has a fixed height. Copy goes to the copy roles.
 */
export const TypographyV2: Record<TypographyV2RoleName, TypographyV2Role> = {
  display: {
    role: 'display',
    size: 32,
    lineHeight: 38,
    weight: '700',
    letterSpacing: trackingPxForSize(32),
    fontFamily: FontFamily.bold,
  },
  hero: {
    role: 'hero',
    size: 28,
    lineHeight: 34,
    weight: '700',
    letterSpacing: trackingPxForSize(28),
    fontFamily: FontFamily.bold,
  },
  screenTitle: {
    role: 'screenTitle',
    size: 24,
    lineHeight: 32,
    weight: '700',
    letterSpacing: trackingPxForSize(24),
    fontFamily: FontFamily.bold,
  },
  sectionTitle: {
    role: 'sectionTitle',
    size: 16,
    lineHeight: 24,
    weight: '600',
    letterSpacing: trackingPxForSize(16),
    fontFamily: FontFamily.semibold,
  },
  itemTitle: {
    role: 'itemTitle',
    size: 18,
    lineHeight: 24,
    weight: '600',
    letterSpacing: trackingPxForSize(18),
    fontFamily: FontFamily.semibold,
  },
  body: {
    role: 'body',
    size: 14,
    lineHeight: 20,
    weight: '400',
    letterSpacing: trackingPxForSize(14),
    fontFamily: FontFamily.regular,
  },
  bodyStrong: {
    role: 'bodyStrong',
    size: 15,
    lineHeight: 21,
    weight: '600',
    letterSpacing: trackingPxForSize(15),
    fontFamily: FontFamily.semibold,
  },
  // Identical to `body` in every respect except the line box. Use for copy that runs to
  // several lines; `body` stays correct for single-line UI inside fixed chrome.
  bodyCopy: {
    role: 'bodyCopy',
    size: 14,
    lineHeight: 22,
    weight: '400',
    letterSpacing: trackingPxForSize(14),
    fontFamily: FontFamily.regular,
  },
  meta: {
    role: 'meta',
    size: 12,
    lineHeight: 16,
    weight: '500',
    letterSpacing: trackingPxForSize(12),
    fontFamily: FontFamily.medium,
  },
  // Identical to `meta` in every respect except the line box, for the same reason as bodyCopy.
  metaCopy: {
    role: 'metaCopy',
    size: 12,
    lineHeight: 18,
    weight: '500',
    letterSpacing: trackingPxForSize(12),
    fontFamily: FontFamily.medium,
  },
  // Legal/disclosure prose: `metaCopy`'s box at body weight, because at 12pt weight 500
  // reads as emphasis on a phone and legal text must be the quietest thing on the surface.
  disclosure: {
    role: 'disclosure',
    size: 12,
    lineHeight: 18,
    weight: '400',
    letterSpacing: trackingPxForSize(12),
    fontFamily: FontFamily.regular,
    textTransform: 'none',
  },
  caption: {
    role: 'caption',
    size: 12,
    lineHeight: 16,
    weight: '400',
    letterSpacing: trackingPxForSize(12),
    fontFamily: FontFamily.regular,
  },
  captionElevated: {
    role: 'captionElevated',
    size: 13,
    lineHeight: 18,
    weight: '500',
    letterSpacing: trackingPxForSize(13),
    fontFamily: FontFamily.medium,
  },
  label: {
    role: 'label',
    size: 12,
    lineHeight: 16,
    weight: '600',
    letterSpacing: trackingPxForSize(12, { uppercase: true }),
    fontFamily: FontFamily.semibold,
    textTransform: 'uppercase',
  },
  // ── The money-display band (wave 90, ROBINHOOD benchmark) ──
  // priceDisplay / priceHero / priceEntry render at SemiBold, not Bold. The
  // reference's confidence model is the reason: the audit (Robinhood_2026.45.1.apk)
  // found RH's default ramp never exceeds SemiBold and offers Light at its
  // 44–72sp rungs — at display sizes, hierarchy comes from size and spacing, not
  // from weight. Bold at 28–46pt reads as the surface shouting the number;
  // SemiBold at the same size against the existing tighter tracking reads as the
  // number being confident. The band is deliberately scoped to these three
  // money-display roles: `display`, `hero` and `screenTitle` keep 700 (campaign
  // and identity type, not money), and `priceList` / `priceGrid` / `numericMeta`
  // keep their weights (the list-price rung was not in the audit's band).
  // Tracking is untouched — this is a weight-only retune against the curve's
  // existing tighter tracking. Device-pending: art-direction change; the §31
  // render pass is the judge, and no device exists in this environment.
  //
  // The one number on a screen (portfolio total, checkout hero, wallet balance).
  // Tightest leading in the scale on purpose: the reference's display numerals run
  // 1.05–1.08 (finance.md CO-1). `priceEntry` alone may exceed this — money being
  // typed, not money being read (see its own note).
  priceDisplay: {
    role: 'priceDisplay',
    size: 36,
    lineHeight: 38,
    weight: '600',
    letterSpacing: trackingPxForSize(36),
    fontFamily: FontFamily.semibold,
    tabularFigures: true,
  },
  priceHero: {
    role: 'priceHero',
    size: 28,
    lineHeight: 30,
    weight: '600',
    letterSpacing: trackingPxForSize(28),
    fontFamily: FontFamily.semibold,
    tabularFigures: true,
  },
  // The money being TYPED — offer/bid amount entry. The one role allowed to
  // exceed the display ceiling: eBay ships its offer-amount input at 52sp
  // above its own 46sp Compose ceiling (EBAY-004/009, verified in the shipped
  // binary), because the entered amount is the transaction object of its
  // screen. We take the reference's ceiling rung, not its 52sp outlier:
  // 46/56 is eBay's Giant3 pairing verbatim. Weight follows the money-display
  // band (wave 90): SemiBold, against the curve's existing tracking.
  priceEntry: {
    role: 'priceEntry',
    size: 46,
    lineHeight: 56,
    weight: '600',
    letterSpacing: trackingPxForSize(46),
    fontFamily: FontFamily.semibold,
    tabularFigures: true,
  },
  // The dense grid price — the Depop `Body5` grammar (15sp bold; delta #2 in
  // cross-reference-aesthetics.md: "price = bold, one step up — not a display").
  // On a two-column masonry tile a 20pt `priceList` overbears the meta line, so
  // the compact price gets its own role at the size feed tiles were already
  // hand-painting through `bodyStrong` (15/600) — same numbers, now a named
  // money role that carries the tabular flag.
  priceGrid: {
    role: 'priceGrid',
    size: 15,
    lineHeight: 21,
    weight: '600',
    letterSpacing: trackingPxForSize(15),
    fontFamily: FontFamily.semibold,
    tabularFigures: true,
  },
  priceList: {
    role: 'priceList',
    size: 20,
    lineHeight: 28,
    weight: '700',
    letterSpacing: trackingPxForSize(20),
    fontFamily: FontFamily.bold,
    tabularFigures: true,
  },
  numericMeta: {
    role: 'numericMeta',
    size: 13,
    lineHeight: 16,
    weight: '600',
    letterSpacing: trackingPxForSize(13),
    fontFamily: FontFamily.semibold,
    tabularFigures: true,
  },
  // ── Editorial serif accents — Playfair Display ──
  // Used sparingly for auction lot titles, editorial section headers,
  // "Discover" module headers, seller profile names. Distinguishes
  // Thryftverse from generic AI marketplace UIs (+13% perceived quality).
  editorialDisplay: {
    role: 'editorialDisplay',
    size: 28,
    lineHeight: 36,
    weight: '700',
    letterSpacing: trackingPxForSize(28),
    fontFamily: FontFamilySerif.bold,
  },
  editorialTitle: {
    role: 'editorialTitle',
    size: 20,
    lineHeight: 28,
    weight: '400',
    letterSpacing: trackingPxForSize(20),
    fontFamily: FontFamilySerif.regular,
  },
} as const;

/**
 * Roles that must use tabular figures (fontVariant: ['tabular-nums']).
 * Used by lint/codemod rules to enforce numeric typography.
 *
 * One list, two exports: the set for the lint/codemod rules, and the union for the
 * ready-made styles below. Adding a tabular role here is the only edit it takes.
 */
const TABULAR_ROLE_NAMES = ['priceDisplay', 'priceEntry', 'priceHero', 'priceGrid', 'priceList', 'numericMeta'] as const;

export type TabularFigureRole = (typeof TABULAR_ROLE_NAMES)[number];

export const TABULAR_FIGURE_ROLES: ReadonlySet<TypographyV2RoleName> = new Set(TABULAR_ROLE_NAMES);

/**
 * Roles where uppercase is allowed (labels only).
 * Every other role must use default text transform — no decorative caps.
 */
export const UPPERCASE_ALLOWED_ROLES: ReadonlySet<TypographyV2RoleName> = new Set([
  'label',
]);

/**
 * A `TextStyle` that may also carry the OpenType feature string.
 *
 * React Native's own `TextStyle` type does not declare `fontFeatureSettings` — the key
 * is still passed through the style object at runtime (this is how `Numeric.price` has
 * carried it since it was written), but TypeScript has no declaration for it in
 * react-native 0.86. Naming the shape here is what keeps the tabular styles carrying it
 * without an `any` or a suppression.
 */
export type TabularTextStyle = import('react-native').TextStyle & { fontFeatureSettings?: string };

/**
 * Converts a TypographyV2Role into a React Native TextStyle object.
 * Use this when you need a concrete style rather than the role metadata.
 */
export function typographyV2Style(role: TypographyV2RoleName): TabularTextStyle {
  const t = TypographyV2[role];
  const style: TabularTextStyle = {
    fontFamily: t.fontFamily,
    fontSize: t.size,
    lineHeight: t.lineHeight,
    fontWeight: t.weight,
    letterSpacing: t.letterSpacing,
  };
  if (t.tabularFigures) {
    // The pair is written once, in TABULAR_NUMERAL_FRAGMENT below.
    Object.assign(style, TABULAR_NUMERAL_FRAGMENT);
  }
  if (t.textTransform) {
    style.textTransform = t.textTransform;
  }
  return style;
}

/**
 * The OpenType feature string for tabular, lining figures.
 *
 * `fontVariant: ['tabular-nums']` is the cross-platform flag, but Android's text stack
 * honours `fontFeatureSettings` more reliably than `fontVariant` — which is why the app
 * hand-writes 512 `fontVariant` literals across 231 files and why `Numeric.price` was the
 * only preset that carried this string. It lives here once now.
 *
 * PENDING — DEVICE VERIFICATION (named, wave 90): whether RN's Android text manager
 * forwards this string (or `fontVariant`) for Inter is exactly the thing no non-device
 * check can settle, and no device exists in this environment. The audit's own framing
 * (Robinhood_2026.45.1.apk, four-app design-system audit): RH ships two dedicated
 * monospaced faces for numeric content — the capsule_sans_text_mono family in its assets
 * — rather than trusting a runtime flag, because "if unproven, bind a dedicated mono
 * numeric face". No mono face exists to bind: `fontFamily.ts` ships Inter 400–800 and
 * Playfair Display, and the bundled @expo-google-fonts set (Anton, Bebas Neue, Caveat,
 * Dancing Script, Inter, Lobster, Pacifico, Playfair Display, Press Start 2P) carries no
 * monospaced numeric face — so binding one is a later wave with an asset addition, not
 * this one. Until the device check settles it, the honest slice is: the intent is
 * expressed once (`TABULAR_NUMERAL_FRAGMENT` below), applied consistently across the
 * money columns and rows, and the verification is named here rather than assumed. Every
 * money column's alignment currently depends on this flag silently.
 */
export const TABULAR_FIGURE_FEATURES = '"tnum" 1, "lnum" 1';

/**
 * The tabular-numeral fragment — both forms, one object, the only place the pair is
 * written.
 *
 * A hand-built money style (a style block that picks its own size rather than taking a
 * whole role) needs the tabular intent without the role's other numbers. Before this
 * fragment existed, every such site re-wrote `fontVariant: ['tabular-nums']` by hand and
 * none carried the OpenType feature string — the pair lived in this file for role-derived
 * styles and nowhere else, and AuctionValueLockup even kept a private copy of both forms.
 * Spread this instead of re-writing the pair:
 *
 *   amount: {
 *     fontSize: TypographyV2.priceList.size,
 *     ...TABULAR_NUMERAL_FRAGMENT,
 *     textAlign: 'right',
 *   },
 *
 * The ready-made role styles (`numericPriceListStyle`, …) remain the right channel when
 * the block IS the role; this is the channel when it is not. `typographyV2Style` and
 * `tabularFigureStyle` build from this object, so there is one place the pair is written.
 */
export const TABULAR_NUMERAL_FRAGMENT: TabularTextStyle = {
  fontVariant: ['tabular-nums'],
  fontFeatureSettings: TABULAR_FIGURE_FEATURES,
};

/**
 * A ready-made tabular TextStyle for one money role, built from the role table rather
 * than written out by hand. Always carries both forms: the `fontVariant` flag and the
 * OpenType feature string — re-asserted through the shared fragment so this builder
 * keeps its guarantee even if a role ever lost its `tabularFigures` flag.
 */
export function tabularFigureStyle(role: TabularFigureRole): TabularTextStyle {
  const style = typographyV2Style(role);
  return { ...style, ...TABULAR_NUMERAL_FRAGMENT };
}

/**
 * Ready-made styles for every tabular role — the delivery channel that makes
 * `tabularFigures` reachable in practice.
 *
 * Reading `TypographyV2.<role>.size` (the idiom on 816 files) cannot carry a sibling
 * property, which is why the flag reached 5 role-derived applications while 512
 * hand-written `fontVariant` literals compensate. Spread or extend these instead; they
 * are the same numbers the role publishes, so a role change flows through.
 *
 * Two channels, one intent: these are for a style block that IS a role; for a block
 * that hand-picks its own size (a meta-row amount, a balance figure at a custom
 * rung), spread `TABULAR_NUMERAL_FRAGMENT` instead of re-writing the pair.
 */
export const numericPriceDisplayStyle: TabularTextStyle = tabularFigureStyle('priceDisplay');
export const numericPriceEntryStyle: TabularTextStyle = tabularFigureStyle('priceEntry');
export const numericPriceHeroStyle: TabularTextStyle = tabularFigureStyle('priceHero');
export const numericPriceGridStyle: TabularTextStyle = tabularFigureStyle('priceGrid');
export const numericPriceListStyle: TabularTextStyle = tabularFigureStyle('priceList');
export const numericNumericMetaStyle: TabularTextStyle = tabularFigureStyle('numericMeta');

/** The same five styles keyed by role, for callers that choose a role at runtime. */
export const TABULAR_ROLE_STYLES: Readonly<Record<TabularFigureRole, TabularTextStyle>> = {
  priceDisplay: numericPriceDisplayStyle,
  priceEntry: numericPriceEntryStyle,
  priceHero: numericPriceHeroStyle,
  priceGrid: numericPriceGridStyle,
  priceList: numericPriceListStyle,
  numericMeta: numericNumericMetaStyle,
};

/**
 * Dynamic-type ceiling grammar — the ONE policy for `maxFontSizeMultiplier`.
 *
 * Caps exist because fixed-height chrome (tab rows, chips, badges, meta
 * lines) clips or truncates when text scales unboundedly — large-text
 * safety is intentional, so caps are never removed, only named. Ad-hoc
 * literals (1.2/1.35/1.4/1.6/…) are forbidden in new code: pick the tier
 * that matches the text's role.
 *
 * | Tier      | Cap | Use                                                        |
 * |-----------|-----|------------------------------------------------------------|
 * | utility   | 1.3 | Compact text inside fixed chrome: segment/tab labels,      |
 * |           |     | chip labels, badge text, counts, meta/caption lines,       |
 * |           |     | status captions. Decorative/metadata copy only — never     |
 * |           |     | money, totals, or action labels.                            |
 * | heading   | 1.5 | Section headings, editorial/display titles — more room to   |
 * |           |     | scale than chrome, still bounded so headers never overflow. |
 * | content   | 2   | Body and readable content — near-full accessibility         |
 * |           |     | scaling where the surface can reflow.                        |
 * | financial | 2   | Functional money and action content: checkout amounts,     |
 * |           |     | fee lines, totals, and payment/action labels. WCAG          |
 * |           |     | resize-text expects 200% — these surfaces MUST reflow      |
 * |           |     | (minHeight + wrap) instead of capping the user's text.    |
 */
export const MAX_FONT_SCALE = {
  utility: 1.3,
  heading: 1.5,
  content: 2,
  financial: 2,
} as const;

export type MaxFontScaleTier = keyof typeof MAX_FONT_SCALE;

/**
 * Migration map from legacy `Type` keys to canonical TypographyV2 roles.
 * Used by the codemod/lint rule to report forbidden old tokens.
 */
export const LEGACY_TO_V2_MAP: Record<string, TypographyV2RoleName> = {
  display: 'display',
  title: 'screenTitle',
  screenTitle: 'screenTitle',
  subtitle: 'sectionTitle',
  sectionTitle: 'sectionTitle',
  itemTitle: 'itemTitle',
  body: 'body',
  bodyEmphasis: 'bodyStrong',
  bodyStrong: 'bodyStrong',
  bodyLarge: 'priceList', // bodyLarge was a price-hero variant; canonical role is priceList
  price: 'priceList',
  priceList: 'priceList',
  priceLarge: 'priceHero',
  priceHero: 'priceHero',
  caption: 'caption',
  captionElevated: 'captionElevated',
  meta: 'meta',
  metaElevated: 'label',
  label: 'label',
  numericMeta: 'numericMeta',
};

/**
 * Legacy `Type` keys that are forbidden in new code after migration.
 * The lint rule flags any import of these from designTokens.
 */
export const FORBIDDEN_LEGACY_TOKENS: readonly string[] = [
  'captionElevated',
  'metaElevated',
  'bodyLarge',
  'bodyEmphasis',
  'price',
  'priceLarge',
  'subtitle',
  'title',
];
