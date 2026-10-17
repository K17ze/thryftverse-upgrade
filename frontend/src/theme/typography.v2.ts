/**
 * Typography v2 Contract — Thryftverse Visual System
 *
 * Canonical semantic type roles for the entire app. This contract is the
 * single source of truth for type roles. The legacy `Type` / `TypeStyles`
 * maps in designTokens.ts are kept for backward compatibility during
 * migration; new code should import from here.
 *
 * Principles (audit §01 — Typography reconstruction):
 * - One weight delta is normally enough to express hierarchy.
 * - Never use uppercase merely to make a section "premium".
 * - Prices and financial quantities use tabular figures (see Numeric).
 * - Line-height remains readable when text scaling increases.
 * - Eliminate captionElevated/metaElevated/price/bodyLarge ambiguity after
 *   migration; the roles below are the canonical set.
 *
 * Migration order:
 *   1. This file defines the canonical roles.
 *   2. designTokens.ts `Type` mirrors these roles — every role name that
 *      exists in both maps resolves to identical size/lineHeight/weight/
 *      letterSpacing (aligned under defect F04). Legacy-only `Type` keys
 *      (`title`, `subtitle`, `bodyLarge`, `price`, `metaElevated`, …) are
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
  | 'caption'
  | 'captionElevated'
  | 'label'
  | 'hero'
  | 'priceHero'
  | 'priceList'
  | 'numericMeta'
  | 'editorialDisplay'
  | 'editorialTitle';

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
 * | label         | controls/field labels                            |
 * | priceHero     | PDP/checkout total                               |
 * | priceList     | cards/listings                                   |
 * | numericMeta   | bids, quantities, P&L                            |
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
    letterSpacing: -0.5,
    fontFamily: FontFamily.bold,
  },
  hero: {
    role: 'hero',
    size: 28,
    lineHeight: 34,
    weight: '700',
    letterSpacing: -0.5,
    fontFamily: FontFamily.bold,
  },
  screenTitle: {
    role: 'screenTitle',
    size: 24,
    lineHeight: 32,
    weight: '700',
    letterSpacing: -0.6,
    fontFamily: FontFamily.bold,
  },
  sectionTitle: {
    role: 'sectionTitle',
    size: 16,
    lineHeight: 24,
    weight: '600',
    letterSpacing: -0.4,
    fontFamily: FontFamily.semibold,
  },
  itemTitle: {
    role: 'itemTitle',
    size: 18,
    lineHeight: 24,
    weight: '600',
    letterSpacing: -0.3,
    fontFamily: FontFamily.semibold,
  },
  body: {
    role: 'body',
    size: 14,
    lineHeight: 20,
    weight: '400',
    letterSpacing: -0.2,
    fontFamily: FontFamily.regular,
  },
  bodyStrong: {
    role: 'bodyStrong',
    size: 15,
    lineHeight: 21,
    weight: '600',
    letterSpacing: 0,
    fontFamily: FontFamily.semibold,
  },
  // Identical to `body` in every respect except the line box. Use for copy that runs to
  // several lines; `body` stays correct for single-line UI inside fixed chrome.
  bodyCopy: {
    role: 'bodyCopy',
    size: 14,
    lineHeight: 22,
    weight: '400',
    letterSpacing: -0.2,
    fontFamily: FontFamily.regular,
  },
  meta: {
    role: 'meta',
    size: 12,
    lineHeight: 16,
    weight: '500',
    letterSpacing: 0.15,
    fontFamily: FontFamily.medium,
  },
  // Identical to `meta` in every respect except the line box, for the same reason as bodyCopy.
  metaCopy: {
    role: 'metaCopy',
    size: 12,
    lineHeight: 18,
    weight: '500',
    letterSpacing: 0.15,
    fontFamily: FontFamily.medium,
  },
  caption: {
    role: 'caption',
    size: 12,
    lineHeight: 16,
    weight: '400',
    letterSpacing: 0.1,
    fontFamily: FontFamily.regular,
  },
  captionElevated: {
    role: 'captionElevated',
    size: 13,
    lineHeight: 18,
    weight: '500',
    letterSpacing: 0,
    fontFamily: FontFamily.medium,
  },
  label: {
    role: 'label',
    size: 12,
    lineHeight: 16,
    weight: '600',
    letterSpacing: 0.5,
    fontFamily: FontFamily.semibold,
    textTransform: 'uppercase',
  },
  priceHero: {
    role: 'priceHero',
    size: 28,
    lineHeight: 32,
    weight: '700',
    letterSpacing: -0.5,
    fontFamily: FontFamily.bold,
    tabularFigures: true,
  },
  priceList: {
    role: 'priceList',
    size: 20,
    lineHeight: 24,
    weight: '700',
    letterSpacing: -0.3,
    fontFamily: FontFamily.bold,
    tabularFigures: true,
  },
  numericMeta: {
    role: 'numericMeta',
    size: 13,
    lineHeight: 18,
    weight: '600',
    letterSpacing: 0,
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
    letterSpacing: -0.3,
    fontFamily: FontFamilySerif.bold,
  },
  editorialTitle: {
    role: 'editorialTitle',
    size: 20,
    lineHeight: 28,
    weight: '400',
    letterSpacing: -0.2,
    fontFamily: FontFamilySerif.regular,
  },
} as const;

/**
 * Roles that must use tabular figures (fontVariant: ['tabular-nums']).
 * Used by lint/codemod rules to enforce numeric typography.
 */
export const TABULAR_FIGURE_ROLES: ReadonlySet<TypographyV2RoleName> = new Set([
  'priceHero',
  'priceList',
  'numericMeta',
]);

/**
 * Roles where uppercase is allowed (labels only).
 * Every other role must use default text transform — no decorative caps.
 */
export const UPPERCASE_ALLOWED_ROLES: ReadonlySet<TypographyV2RoleName> = new Set([
  'label',
]);

/**
 * Converts a TypographyV2Role into a React Native TextStyle object.
 * Use this when you need a concrete style rather than the role metadata.
 */
export function typographyV2Style(role: TypographyV2RoleName): import('react-native').TextStyle {
  const t = TypographyV2[role];
  const style: import('react-native').TextStyle = {
    fontFamily: t.fontFamily,
    fontSize: t.size,
    lineHeight: t.lineHeight,
    fontWeight: t.weight,
    letterSpacing: t.letterSpacing,
  };
  if (t.tabularFigures) {
    style.fontVariant = ['tabular-nums'];
  }
  if (t.textTransform) {
    style.textTransform = t.textTransform;
  }
  return style;
}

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
