/**
 * Design Tokens — Thryftverse Visual System
 * Production Art Direction: Editorial + tactile + trustworthy + fashion-native + commerce-precise.
 *
 * Quality comes from composition, hierarchy, rhythm, contrast and restraint —
 * not from shadows on every surface, cards around every element, gradients
 * everywhere, glass effects, or excessive animation.
 *
 * Anti-AI principles:
 * - No generic blue-purple gradients
 * - No glassmorphism on content cards
 * - No decorative orbs, glitter, or breathing icons
 * - No shadows on every surface
 * - No card-on-card composition
 * - Luxury from geometry and typography, not gold ornament
 *
 * Use these tokens instead of random inline values.
 */

import { IconHitTarget, IconSize } from './iconTokens';

// ============================================================================
// SPACING SCALE (4px base grid, with the reference stops named beside it)
// ============================================================================
// Midpoints of two published rungs compound the two rung names (`smMd`,
// `xsSm`, `mdLg`, `xlXxl`). A stop that is not such a midpoint takes
// `<lower rung>Plus` (`smPlus`) and states its evidence in its own comment.
// The two off-grid stops — 6 and 10 — are registered in
// src/__tests__/spacingGridContract.test.ts, the same mechanism the shape
// contract uses for Radius.plate/rail/chat.
export const Space = {
  /** 2px - Hairline gaps, sub-token adjustments */
  xxs: 2,
  /** 3px - Midpoint of xxs(2) and xs(4), so it takes the compound name per
   *  the naming rule above. Depop names `space_3dp` outright in its dimens
   *  (nov03 dump, its space_N series runs 1,2,3,4,5,6,7,8,9,10,11,12), and
   *  11 call sites here already wrote gap: 3 for dense meta stacks (chat
   *  bubble meta rows, coown card internals). Registered in
   *  spacingGridContract like the 6 and 10 stops. */
  xxsXs: 3,
  /** 4px - Micro adjustments, icon gaps */
  xs: 4,
  /** 6px - Midpoint of xs(4) and sm(8). Off the 4px base on purpose: the
   *  reference applications ship 6dp as a named step (Depop `space_6dp` x35,
   *  eBay x34, Pinterest x144, Snapchat x90 in the decoded arsc histograms),
   *  and ~49 call sites here wrote `gap: 6` / `padding: 6` with nothing to
   *  name it by. Registered off-grid in spacingGridContract. */
  xsSm: 6,
  /** 8px - Tight spacing, inline elements, grid gaps */
  sm: 8,
  /** 10px - Between sm(8) and smMd(12) - not a midpoint of two rungs, so the
   *  pair name would stutter. Depop names `space_10dp` outright, 10dp is
   *  Snapchat's second most common dimension (x155), and ~17 call sites wrote
   *  it. Registered off-grid in spacingGridContract. */
  smPlus: 10,
  /** 12px - Medium-tight spacing, grid gaps, rail gaps */
  smMd: 12,
  /** 16px - Default padding, card padding, section gaps */
  md: 16,
  /** 20px - Midpoint of md(16) and lg(24). The heaviest missing stop in every
   *  reference table: Depop x36, eBay x43, Pinterest x135, Snapchat x100. */
  mdLg: 20,
  /** 24px - Section breaks, major separators */
  lg: 24,
  /** 32px - Major sections, hero spacing */
  xl: 32,
  /** 40px - Midpoint of xl(32) and xxl(48). All four references use 40dp
   *  heavily (x22/32/39/76); sheet/panel paddings here wrote it ~11 times. */
  xlXxl: 40,
  /** 48px - Large hero sections, onboarding */
  xxl: 48 } as const;

// ============================================================================
// BORDER RADIUS (Intentional, consistent shapes)
// ============================================================================
export const Radius = {
  /** 0 - Images (full-bleed), sharp edges. This is the most common shape in every
   *  reference application: eBay names it `card_corner_radius = 0dp`, and 104 of
   *  Depop's own shape drawables, 87 of eBay's and 115 of Pinterest's draw a corner
   *  radius of zero. Media that carries meaning meets the edge. */
  none: 0,
  /** 2px - The hairline corner: rounding a small media bar, a skeleton line, a
   *  gallery thumbnail - a corner that should read as not-quite-sharp without
   *  becoming a visible shape. Off the four-unit base and registered in the
   *  shape contract alongside rail/plate/chat. Reference grammar: Pinterest's
   *  dimen table ships 2dp corner radii (e.g.
   *  `ad_quiz_results_image_corner_radius`), and five call sites here already
   *  drew 2px without a name. */
  xs: 2,
  /** 4px - Buttons, inputs, small elements. Every published step here is a multiple
   *  of four, which is also how the references derive theirs: Pinterest ships a
   *  primitive named `base_rounding_unit` worth 4dp, and its whole rounding system
   *  (`sema_rounding_*`) is generated from it. */
  sm: 4,
  /** 8px - Small cards, chips, badges. eBay's `corner_radius_medium` is 8dp and
   *  `rounded_corner_radius` (8dp) is referenced by 41 of its own drawables - the
   *  single most-used shape value in that application. */
  md: 8,
  /** 12px - Grouped content blocks and larger panels: eBay's `corner_radius_large`.
   *  Not a sheet: a sheet is `Radius.sheet`. */
  lg: 12,
  /** 16px - Inset dialogs and menus that float above the page. eBay's
   *  `dialog_rounded_corner_radius` is 16dp. */
  xl: 16,
  /** 20px - Chat bubbles, and capsules generally: eBay's `capsule_corner_radius` is
   *  20dp. A bubble is a capsule, so the two share one value deliberately. */
  chat: 20,
  /** 24px - Navigation docks and genuinely dominant panels only. */
  xxl: 24,
  /** A bottom sheet is a takeover surface: it covers the page it came from. eBay's
   *  `bottom_sheet_corner_radius` is 24dp and 27 of its shape drawables reference it.
   *  This used to be 20, which was not a value any reference application uses for a
   *  sheet (Depop puts its sheets at `space_8dp` and eBay at 24) and which contradicted
   *  the published `sheetDialog` role in surfaceRadiusRules.ts, which mapped "sheet"
   *  to 12. One surface had two published numbers; 20 belonged to neither.
   *  Not device-verified: no Android device is connected in this environment. */
  sheet: 24,
  /** 18px - Floating rail / dock capsule corners. Kept: it is a rounded bar rather
   *  than a card, and Pinterest's own radius table includes 18dp. Registered as an
   *  off-ladder value in the shape contract rather than rounded to a step. */
  rail: 18,
  /** 10px - On-media tool backplates (a 32pt plate with softened corners). A
   *  rectangle that must read as pressable but not as a card. Depop's own radius
   *  values include 10dp. Moved here from the deprecated EditorRadius table, which
   *  held a duplicate copy of every shape token. */
  plate: 10,
  /** 999px - Pills, avatars, floating buttons, tags. 999 is what the references write
   *  for "fully rounded": Pinterest's radius table uses 999dp at twelve named entries.
   *  React Native clamps a corner to half the shorter side, so one value produces a
   *  perfect circle at any size and nothing has to be halved by hand. */
  full: 999 } as const;

// ============================================================================
// TYPOGRAPHY (Inter — editorial scale with clear relationships)
// ============================================================================
interface TypeStyle {
  size: number;
  lineHeight: number;
  weight: '400' | '500' | '600' | '700';
  letterSpacing: number;
}

// ============================================================================
// FONT FAMILIES (Inter set)
// ============================================================================
import { FontFamily, FontFamilySerif } from './fontFamily';
import { TABULAR_FIGURE_FEATURES, TypographyV2 } from './typography.v2';
export { FontFamily, FontFamilySerif };



/**
 * Legacy size ladder — the four rungs production code still reads, each
 * reconciled against the canonical scale (`TypographyV2`) beside it. The
 * display-band keys (`title` 21, `heading` 30, `display` 40, `hero` 56,
 * `giant` 72) were deleted 2026-12-15: zero consumers tree-wide (grep
 * `FontSize.<key>` → 0 hits outside this file), and every one contradicted
 * the canonical role of the same name — `title` 21 against `screenTitle` 24,
 * `heading` 30 against `sectionTitle` 16, `display` 40 against `display` 32,
 * `hero`/`giant` against no role at all. A legacy table whose numbers disagree
 * with the scale it aliases is two type scales; the canonical set is
 * `TypographyV2`, and a surface that needs 21/30/40/56/72 asks a role there
 * (or grows one) rather than reading a dead rung here. Codemod mapping for any
 * out-of-tree consumer: title→`TypographyV2.screenTitle`,
 * heading→`TypographyV2.sectionTitle`, display→`TypographyV2.display`,
 * hero→`TypographyV2.hero` (28 — not 56), giant→no role exists at 72.
 */
export const FontSize = {
  /** 12 — the type floor (see typography.v2.ts): the smallest size any
   *  reference app ships as UI type in the disciplined ladders. Same rung as
   *  `caption` and as `TypographyV2.caption/meta`. */
  micro: 12,
  /** 12 — the same floor rung under the name its call sites use. */
  caption: 12,
  /** 15 — NOT `TypographyV2.body` (14/400); this rung's size is
   *  `TypographyV2.bodyStrong`'s (15/600). The weight its call sites render
   *  depends on the face they pair it with; the role that owns 15 is
   *  bodyStrong. */
  body: 15,
  /** 16 — `TypographyV2.sectionTitle`'s size (16/600). */
  bodyLarge: 16 } as const;

export const LetterSpacing = {
  tight: -0.42,
  normal: 0,
  wide: 0.12,
  /** 12pt uppercase chrome. ONE uppercase tracking value: this reads the `label` role's
   *  derived tracking (`TypographyV2.label.letterSpacing`, +0.050em = +0.6pt) instead of
   *  being a second authority. It used to be 0.82 — +6.83% em against `label`'s +4.17%:
   *  one uppercase job, two values, 64% apart (audit §2.4). The three legacy px fields
   *  above stay until their 47 importing files are migrated; they are not role-derived. */
  caps: TypographyV2.label.letterSpacing } as const;

// ============================================================================
// SEMANTIC TYPOGRAPHY — Editorial type scale
// One weight delta is normally enough to express hierarchy.
// Prices and financial quantities use tabular figures (see Numeric below).
// ============================================================================
/**
 * @deprecated Use `TypographyV2` from `./typography.v2` — it is the canonical
 * semantic type contract. `Type` is a mirror, not an authority: every role that
 * exists in both maps resolves to identical size/lineHeight/weight/letterSpacing
 * (aligned under defect F04), and this wave re-derived its tracking and its three
 * financial line boxes from `TypographyV2` in the same edit (audit CO-2/CO-5).
 * Legacy-only keys (`title`, `subtitle`, `bodyLarge`, `bodyEmphasis`,
 * `metaElevated`) are semantic aliases mapped via `LEGACY_TO_V2_MAP`.
 *
 * Why it still exists at all: production code reads **zero** members of this map
 * (`Type.` matches comments only, tree-wide), but
 * `src/__tests__/typeFloorContract.test.ts` iterates the map as the legacy-alias
 * contract — the floor, the reference-size screening, the mirror assertion and the
 * line-box check all walk it. Deleting it would break a passing test file that this
 * wave is not allowed to edit, so it stays, mirroring, until that test is retired
 * with it.
 *
 * Its duplicate 14pt price preset (`price`) is deleted: `Numeric.price` and
 * `TypographyV2.priceList` were two shipped price sizes and there is now one (20/28).
 * `LEGACY_TO_V2_MAP.price` still maps the old name to `priceList`.
 *
 * Do not add new roles here — add them to `TypographyV2`.
 */
export const Type = {
  // ── Display / campaign ──
  /** 32/38/700 — Auth hero, empty state titles, rare campaign statement (mirrors TypographyV2.display) */
  display: { size: 32, lineHeight: 38, weight: '700', letterSpacing: -0.64 },
  /** 28/34/700 — Hero campaign statements, splash headlines (mirrors TypographyV2.hero) */
  hero: { size: 28, lineHeight: 34, weight: '700', letterSpacing: -0.39 },

  // ── Screen identity ──
  /** 24/32/700 — Hero titles, screen headers, profile names (mirrors TypographyV2.screenTitle) */
  title: { size: 24, lineHeight: 32, weight: '700', letterSpacing: -0.24 },
  /** 24/32/700 — Semantic alias: screen identity (mirrors TypographyV2.screenTitle) */
  screenTitle: { size: 24, lineHeight: 32, weight: '700', letterSpacing: -0.24 },

  // ── Section / item titles ──
  /** 16/24/600 — Section titles, card headers, product names, feed item titles (mirrors TypographyV2.sectionTitle) */
  heading: { size: 16, lineHeight: 24, weight: '600', letterSpacing: -0.03 },
  /** 16/24/600 — Section titles, card headers, product names */
  subtitle: { size: 16, lineHeight: 24, weight: '600', letterSpacing: -0.03 },
  /** 16/24/600 — Semantic alias: major section (maps to subtitle) */
  sectionTitle: { size: 16, lineHeight: 24, weight: '600', letterSpacing: -0.03 },
  /** 18/24/600 — Product/person/conversation title in lists */
  itemTitle: { size: 18, lineHeight: 24, weight: '600', letterSpacing: -0.07 },

  // ── Body ──
  /** 14/20/400 — Body text, descriptions, general content */
  body: { size: 14, lineHeight: 20, weight: '400', letterSpacing: 0.04 },
  /** 15/21/600 — Strong body, picker values, emphasized descriptions */
  bodyEmphasis: { size: 15, lineHeight: 21, weight: '600', letterSpacing: 0 },
  /** 15/21/600 — Semantic alias: emphasized body (maps to bodyEmphasis) */
  bodyStrong: { size: 15, lineHeight: 21, weight: '600', letterSpacing: 0 },
  /** 16/22/700 — Card price hero, emphasized numeric values (legacy-only; maps to priceList) */
  bodyLarge: { size: 16, lineHeight: 22, weight: '700', letterSpacing: -0.2 },

  // ── Price / financial ──
  /** 20/28/700 — Prices in lists, totals (mirrors TypographyV2.priceList) */
  priceList: { size: 20, lineHeight: 28, weight: '700', letterSpacing: -0.12 },
  /** 28/30/600 — Hero prices, checkout totals (mirrors TypographyV2.priceHero —
   *  the money-display band dropped to SemiBold in wave 90; the mirror follows) */
  priceLarge: { size: 28, lineHeight: 30, weight: '600', letterSpacing: -0.39 },
  /** 28/30/600 — Semantic alias: PDP/checkout total (maps to priceLarge) */
  priceHero: { size: 28, lineHeight: 30, weight: '600', letterSpacing: -0.39 },

  // ── Caption / metadata ──
  /** 12/16/400 — Captions, metadata, timestamps, hints (mirrors TypographyV2.caption) */
  caption: { size: 12, lineHeight: 16, weight: '400', letterSpacing: 0.12 },
  /** 13/18/500 — Metadata, timestamps, hints (elevated) (mirrors TypographyV2.captionElevated) */
  captionElevated: { size: 13, lineHeight: 18, weight: '500', letterSpacing: 0.08 },
  /** 12/16/500 — Small metadata, seller handles */
  meta: { size: 12, lineHeight: 16, weight: '500', letterSpacing: 0.12 },
  /** 12/16/600 — Labels, badges, section headers (elevated) */
  metaElevated: { size: 12, lineHeight: 16, weight: '600', letterSpacing: 0.6 },
  /** 12/16/600 — Semantic alias: controls/field labels (maps to metaElevated) */
  label: { size: 12, lineHeight: 16, weight: '600', letterSpacing: 0.6 },

  // ── Numeric metadata ──
  /** 13/16/600 — Bids, quantities, P&L (tabular figures via Numeric.numericMeta) */
  numericMeta: { size: 13, lineHeight: 16, weight: '600', letterSpacing: 0.08 } } as const satisfies Record<string, TypeStyle>;

// REMOVED (to reduce visual chaos):
// - captionEmphasis (merged into caption or price)
// - bodyEmphasis (merged into price)
// - headline (renamed to subtitle)
// - title3, title2, title1 (consolidated to title only)
// - Multiple letterSpacing values (standardized)
//
// `TypeStyles` — deleted in wave F1. It had 0 references tree-wide (grep
// `TypeStyles` → this file only) and was a third copy of the role numbers.
// Codemod mapping for any out-of-tree consumer: display→display, hero→hero,
// heading→sectionTitle, title→screenTitle, body→body, bodyEmphasis→bodyStrong,
// bodyStrong→bodyStrong, caption→caption, metadata→meta, overline→label,
// button→bodyStrong — or, better, `typographyV2Style(role)` / the
// `numeric*Style` objects, which carry the tabular flag the map never could.

// ============================================================================
// BACKWARD-COMPATIBLE TYPOGRAPHY RE-EXPORT (Phase 0 Migration)
// Use FontFamily / Type / FontSize directly in new code.
// ============================================================================
export const Typography = {
  family: FontFamily,
  size: FontSize,
  tracking: LetterSpacing } as const;

// ============================================================================
// ELEVATION / SHADOWS — deliberate depth, not decoration
// Use depth only to clarify hierarchy, touchability, or modal separation.
// Avoid shadows on every card, cards inside cards, and decorative badges.
// ============================================================================
export interface ShadowConfig {
  shadowColor: string;
  shadowOffset: { width: number; height: number };
  shadowOpacity: number;
  shadowRadius: number;
  elevation: number;
}

export const Elevation = {
  /** No shadow — flat elements, default utility structure */
  none: {
    shadowColor: 'transparent',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0 },
  /** Hairline — barely perceptible separation for grouped content.
   *  Use for cards that need to float above a same-colour canvas. */
  subtle: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1 },
  /** Card — elevated cards, buttons. Deliberate but restrained. */
  card: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3 },
  /** Floating — FABs, sticky docks, overlays. Separates from scroll content. */
  floating: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.10,
    shadowRadius: 14,
    elevation: 6 },
  /** Dock — the floating rung cast upward. A bar pinned to the bottom of the
   *  screen has to throw its shadow onto the content above it or it separates
   *  from nothing. Same light as floating (0.10/14/elevation 6); only the
   *  offset direction differs, and publishing it here is what keeps a bottom
   *  dock from hand-rolling its own radius (VNT-012: elevation as a closed
   *  enum of token references; wave-34 item 10, 2026-11-04, re-deciding the
   *  hand-written r8/e8 bottom dock in CreateAuctionScreen). */
  dock: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.10,
    shadowRadius: 14,
    elevation: 6 },
  /** Modal — bottom sheets, dialogs. Clear material separation. */
  modal: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 22,
    elevation: 12 } } as const satisfies Record<string, ShadowConfig>;

// ============================================================================
// SEMA ELEVATION — Pinterest's measured shadow params, published for adoption
// ============================================================================
/**
 * The three shadow levels Pinterest's Gestalt/SEMA system ships
 * (`unthemed_sema_elevation_shadow_*`, sema-tokens.md §3):
 *
 *   surface  — blur 3,  y 0.5  (a control resting on its surface: slider handle)
 *   raised   — blur 6,  y 1.5  (a card lifted above the feed)
 *   floating — blur 12, y 3    (the Gestalt comp-container default: toolbar,
 *                               headerbar, sheet, dropdown, banner, button)
 *
 * Blur and y-offset are measured from the compiled dimen table (calico
 * canonical; the `denimelevation` theme alone lifts raised/floating blur to
 * 16/16). Pinterest's matching `shadow_*_opacity` companions are fraction-type
 * resources absent from the dimen dump (§11 — unresolved), so `shadowOpacity`
 * and the Android `elevation` here keep the positions the app's own `Elevation`
 * ramp already ships rather than invent a second lightness scale.
 *
 * `Elevation` above stays the authored app ladder — its values are pinned to
 * the compiled token source (`tokenSourceParity`), so the SEMA params land as
 * their own named roles for the parity waves to consume instead of silently
 * redefining a pinned table.
 */
export const SemaElevation = {
  /** `sema_elevation_shadow_surface` — blur 3 / y 0.5. */
  surface: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 0.5 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1 },
  /** `sema_elevation_shadow_raised` — blur 6 / y 1.5. */
  raised: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1.5 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 3 },
  /** `sema_elevation_shadow_floating` — blur 12 / y 3. */
  floating: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.10,
    shadowRadius: 12,
    elevation: 6 } } as const satisfies Record<string, ShadowConfig>;

// ============================================================================
// LAYOUT CONSTANTS
// ============================================================================
import { Dimensions } from 'react-native';

export const Layout = {
  get screenWidth() { return Dimensions.get('window').width; },
  get screenHeight() { return Dimensions.get('window').height; } };
  // The legacy grid fields (gridItemWidth / contentWidth / gridColumns /
  // gridGap) were removed 2026-11-03: nothing consumed them, and their
  // formulas disagreed with the published feed geometry (a `md * 3` gutter
  // vs the shipped 16pt rails + 8pt gutter). Grid geometry is FeedLayout's
  // alone — see the column ladder there.

// ============================================================================
// Z-INDEX SCALE
// ============================================================================
export const ZIndex = {
  base: 0,
  elevated: 10,
  sticky: 100,
  dropdown: 200,
  modal: 300,
  toast: 400,
  overlay: 500 } as const;

// ============================================================================
// STICKY DOCK GEOMETRY
// ============================================================================
// CoOwnStickyActionDock and CommerceStickyDock both have minHeight: 72.
// Use these to compute scroll bottom padding instead of hardcoded spacers.
export const DockConstants = {
  /** Base dock content height (minHeight from dock styles) */
  baseHeight: 72,
  /** Single-action dock (one full-width button) — typical total */
  singleActionHeight: 104,
  /** Two-action dock (cancel + confirm side by side) — typical total */
  dualActionHeight: 140,
  /** Stacked compact dock (buttons stacked vertically) — typical total */
  stackedActionHeight: 188,
  /** Primary button height per Design.md button-primary spec (52px). Measured basis,
   *  2026-11-20: this exact number appears in none of the eight reference packages'
   *  top-20 literal dimension values; the band those packages use for a bar's dominant
   *  action is 54-60dp (ebay 54, snapchat 56, robinhood 60 ×30), and their in-surface
   *  control rung is 48dp. 52 is this product's deliberate choice below that band for
   *  the one full-width CTA, and it stays a device-pass value, not a reference claim. */
  primaryButtonHeight: 52,
  /** The narrowest box a dock's primary action will take. 120pt is what the commerce detail dock already
   *  declares for its primary action (so a one-word label like “Offer” still reads as a dominant control
   *  rather than a chip); the number is this product's, not a reference value. It is a token because the
   *  loading silhouette of that same dock has to reserve the same box: `CommerceStateCanvas` reads this pair
   *  instead of typing its own 112 × 40, which is 12pt narrower and 12pt shorter than the button that
   *  replaces it. */
  primaryActionMinWidth: 120,
  /** The quiet button in a dock: the same box as `Control.row` (48pt).
   *  It used to be 44 - the floor a glyph-only control gets. eBay sizes a text
   *  button from `ui_ebaybutton_height` = 48dp and Depop from
   *  `min_touch_area_size` = 48dp, and Design.md's own bands run to 48.
   *  This table is defined before `Control`, so it states the number rather than
   *  reading the token. The two dock call sites keep naming this field - a dock's
   *  arithmetic belongs in one place - and read 48 from it. */
  secondaryButtonHeight: 48,
  /** Dock top padding — breathing room above action buttons */
  dockTopPadding: 10 } as const;

// ============================================================================
// EXCHANGE LAYOUT GEOMETRY — Co-Own market surfaces
// Deterministic geometry for skeletons to match final layouts.
// ============================================================================
export const ExchangeLayout = {
  // Order ticket sheet snap points (bottom sheet on mobile)
  ticketSnapCollapsed: 120,
  ticketSnapExpanded: '80%' as const,
  // Order book row height — deterministic for skeleton match (44pt touch target)
  bookRowHeight: 44,
  bookVisibleLevels: 5,      // mobile default; 10 on tablet
  // Market-status strip height
  statusStripHeight: 36,
  // Value strip (last/bid/ask/mid/NAV) row height
  valueStripRowHeight: 44,
  // Chart hero min height on AssetDetail
  chartHeroMinHeight: 220,
  /** The "More from {issuer}" related-asset rail: the column a chip takes, and the media that fills it.
   *  112 = 140 ÷ 5/4, the published `MediaAspect.productPortrait`. The rail and its loading state used to
   *  state 140 × 84 independently — two owners for one shape, and 84 a landscape box: the only media in this
   *  app drawn wider than tall, against a media grammar whose published ratio is portrait and against the
   *  reference measurement (`.flagship/ops/wave75ReferenceRowMediaPairs.cjs` — every non-square media pair in
   *  the reference packages is taller than wide: Pinterest 100×150, 50×64; square where media is not the
   *  subject). `components/coown/asset-detail/RelatedAssetsRail.tsx` and
   *  `CoOwnRelatedAssetsRailSkeleton` in `components/coown/CoOwnSkeletons.tsx` now read this pair, so the
   *  rail and its placeholder cannot drift apart. */
  relatedRailChipWidth: 140,
  relatedRailMediaHeight: 112 } as const;

// ============================================================================
// NUMERIC TYPOGRAPHY — tabular figures for all 1ZE values
// Inter supports tnum via fontVariant: ['tabular-nums'] — no new font needed.
// Every 1ZE amount, unit count, percentage, P&L uses a Numeric.* style.
//
// Every preset is now a *projection of a TypographyV2 role*, not a parallel set of
// numbers: two price sizes shipped before this (`Numeric.price` was 14/20/600 from
// the legacy `Type.price`, while `TypographyV2.priceList` was 20/24/700), and the
// 14pt one painted the P&L rows. There is one price size now.
//
// The field shape (`size`/`lineHeight`/`weight`/`letterSpacing`) is kept deliberately:
// `CoOwnNumericText` indexes this map at runtime (`Numeric[size]`) and reads `.weight`
// to pick a face, and ~10 call sites read `.size` / `.lineHeight` / `.letterSpacing` /
// `.fontVariant` field by field. All six presets also carry the OpenType form now —
// previously only `price` did, which is why every other preset relied on `fontVariant`
// alone (the form Android honours less reliably).
//
// For a real `TextStyle` rather than this field bag, use the ready-made styles in
// `typography.v2.ts`: `numericPriceDisplayStyle`, `numericPriceHeroStyle`,
// `numericPriceGridStyle`, `numericPriceListStyle`, `numericNumericMetaStyle`.
// ============================================================================
const numericRolePreset = (role: keyof typeof TypographyV2) => ({
  size: TypographyV2[role].size,
  lineHeight: TypographyV2[role].lineHeight,
  weight: TypographyV2[role].weight,
  letterSpacing: TypographyV2[role].letterSpacing,
  fontVariant: ['tabular-nums'] as ['tabular-nums'],
  fontFeatureSettings: TABULAR_FIGURE_FEATURES,
});

export const Numeric = {
  /** @deprecated Alias of `priceList` — 20/28/700. The 14pt price preset is deleted;
   *  the key survives because `CoOwnNumericText` defaults its `size` prop to `'price'`
   *  and `CoOwnNumericSize = keyof typeof Numeric`, so removing the key would break the
   *  component's default plus 15 explicit `size="price"` call sites in 6 files, all
   *  outside this wave's ownership. Two more sites read `.size` / `.lineHeight` /
   *  `.letterSpacing` from it field by field (`portfolioScreenStyles.ts:89-92`,
   *  `CoOwnPortfolioPerformanceChart.tsx:247-250`). */
  price: numericRolePreset('priceList'),
  /** Prices in lists, totals — TypographyV2.priceList (20/28/700). */
  priceList: numericRolePreset('priceList'),
  /** Grid-tile prices — TypographyV2.priceGrid (15/21/600 tabular), the dense
   *  card price. */
  priceGrid: numericRolePreset('priceGrid'),
  /** Hero prices, checkout totals — TypographyV2.priceHero (28/30/600, the
   *  money-display band's SemiBold rung since wave 90). */
  priceLarge: numericRolePreset('priceHero'),
  /** Hero portfolio / wallet value — TypographyV2.display (32/38/700). Same metrics it
   *  already had, now read from the role instead of a literal. The audit listed this
   *  preset as dead; it is not — `CoOwnNumericText size="display"` resolves it through
   *  `Numeric[size]` at `CoOwnWalletBreakdown.tsx:120-125` (the spendable-balance hero),
   *  which is why it is re-pointed rather than removed. `priceDisplay` (36/38) is the
   *  role for that surface one day; adopting it here would grow a shipped screen's
   *  balance by 4pt, and that is a consumer change for the wave that owns screens. */
  display: numericRolePreset('display'),
  /** Bids, quantities, P&L — TypographyV2.numericMeta (13/16/600). */
  numericMeta: numericRolePreset('numericMeta'),
  /** Order book, depth, stats grids — TypographyV2.captionElevated (13/18/500),
   *  the role whose metrics `mono` had already copied by hand. */
  mono: numericRolePreset('captionElevated') } as const;

// ============================================================================
// CONTROL GEOMETRY (hit area and visible chrome are deliberately separate)
// ============================================================================
export const Control = {
  /**
   * The box a full-width control declares for itself: a list row, a settings
   * row, a dock button. 48pt, read out of the reference applications' compiled
   * layouts rather than their resource tables (.flagship/w101/axml-surface-census.py,
   * 4,126 layouts; every `@dimen` they cite resolved against that same package's
   * aapt2-decoded table):
   *   - eBay declares `min_touch_target_unit` = 48dp and uses it 154 times across
   *     73 layouts (53 of them as `layout_height`, 42 as `minHeight`), plus
   *     `ui_ebaybutton_height` = 48dp 20 times across 14 layouts.
   *   - Depop declares `space_48dp` = 48dp and uses it 251 times across 126
   *     layouts (112 `minHeight`, 82 `layout_height`), plus `min_touch_area_size`
   *     = 48dp 36 times.
   *   - Pinterest declares `button_height_large` = 48dp (20 uses) and reaches
   *     Material's `mtrl_min_touch_target_size` = 48dp 13 times.
   * In all four packages' dimension tables 48dp is the second most common value
   * in the 24-72dp band and it outweighs 44dp in every one of them - 52 to 8 in
   * Depop, 63 to 3 in eBay, 81 to 43 in Pinterest, 73 to 27 in Snapchat, whose
   * dimension names its build strips (3,809 of 3,864), so that pair of counts is
   * by value alone. See docs/flagship-elevation/REA-SURFACE-GEOMETRY-2026-10.md.
   *
   * com.instagram.android was decoded the same way afterwards (5.7 MB
   * resources.arsc, 567 named `dimen` entries - its names survive where
   * Snapchat's do not): it sizes a sheet title container at this row height,
   * `question_bottom_sheet_title_container_height` = 48dp, so the fifth package
   * agrees with the four on rows even though it disagrees on inline glyph boxes
   * (see `hit`).
   *
   * This replaced `Control.hit` at 349 `minHeight` declarations and at the
   * default `minHeight` of FlatRow and FlagshipNavigationRow. Rows stack, so a
   * taller row does not run into a neighbour; square icon controls did not move,
   * and the reason is written on `hit`.
   *
   * Not looked at on a device - there is no device in this environment. Rows are
   * 4pt taller than they were, stated here rather than claimed as seen.
   */
  row: 48,
  /** The floor every target must reach.
   *
   * For a square icon-only control - a header action, a toolbar glyph - this is
   * also the right box: the box *is* the minimum target, and what it draws is
   * smaller (`chrome`, `chromeCompact`). That is what the references do at the
   * other end of the range too: Pinterest names
   * `closeup_action_button_size` = 44dp and uses it 25 times across 7 layouts,
   * `anket_inline_survey_btn_height` = 44dp 10 times, while eBay sizes the same
   * control from `min_touch_target_unit` = 48dp (`layout_width` 46 uses,
   * `layout_height` 53). The references disagree, so a control that sits beside
   * other controls in a bar 52-58pt tall keeps the lower of the two, and the
   * move to 48 stays open debt rather than a guess made without a device.
   *
   * com.instagram.android lands on the same lower box for an icon that sits in a
   * sheet rather than a bar: `add_to_story_dual_destination_share_sheet_avatar_icon_size`
   * = 44dp, next to its 48dp sheet title container. So the 44/48 split above is
   * not this codebase's compromise - a named 44dp inline icon inside a 48dp sheet
   * is what two of the five references draw.
   *
   * It is not a row height. A full-width control declares `row`. */
  hit: 44,
  /** Compact visible background used only when a control needs containment. */
  chromeCompact: 32,
  /** Visible background a contained control draws. Deliberately smaller than the
   *  box the control declares: a 44pt box with 36pt of chrome reads as a control
   *  you can press; a 44pt grey square reads as a tile. */
  chrome: 36,
  /** Standard navigation/action glyph. An alias, not a second answer: the
   *  number is owned by `IconSize.standard`, which is where a glyph size is
   *  named. Kept under `Control` because a control reaches for its glyph size
   *  from its own scale. */
  icon: IconSize.standard,
  /** Compact inline glyph. Alias of `IconSize.compact`. */
  iconCompact: IconSize.compact,
  /** Stable explanation strip in a purchase sheet: a full-width info row that
   *  states how the flow works, declared tall enough to read as a card rather
   *  than a caption. 54pt, read from the 2026-11-01 Depop pass (DEP-035/
   *  DEP-038): the make-offer sheet's explainer `CardView` carries
   *  `android:minHeight="54dp"` between the item card and the price entry —
   *  the sheet explains before it asks for money. */
  explainerRow: 54,
  /** Full-width top chrome — an app header, context bar or ribbon that sits
   *  above content and carries centered actions. 56pt, read from Vinted's
   *  named structural dimensions (VNT-022, 2026-11-01 pass): `nav_height`
   *  56dp and the theme override `actionBarSize` 56dp (13× in layouts),
   *  plus `bundle_items_header_height` 56 — a bar is not a row: rows stack
   *  at `row`, bars are chrome. Corroborated 2026-11-21 against the compiled layouts of the eight reference
    *  packages: 56dp is the only literal bar height any of them writes (snapchat x4), and their
    *  chrome geometry is otherwise `@dimen/...` references to one authored widget - depop's own
    *  `DepopToolbar` in 42 layouts, ebay's `MaterialToolbar` in 41
    *  (.flagship/ops/wave69ReferenceNavigationChrome.cjs). Design.md publishes this value as
    *  `components.screen-chrome`, whose only implementation is
    *  `components/flagship/FlagshipHeader.tsx`. */
  topBar: 56,
  /** Extra touch area for a control whose only content is a glyph, so that its
   *  target reaches IconHitTarget.preferred (48) - (48 - 18) / 2 = 15 - and
   *  covers the compact glyph and covers `icon` too. This is for glyph-only
   *  controls. 48 is measured here, not inherited: the reference APKs' compiled
   *  resource tables use 48dp far more often than 44dp in the 40-64dp band (52,
   *  58, 80, 60 entries versus 8, 3, 43, 25). A control that declares its own target box, or that is sized by a text label, does not need this - padding overlaps a neighbour and makes it harder to hit.
   *  This is `HitSlop.around(Control.iconCompact)` - the same number, and the
   *  shape contract test fails if the two ever disagree. */
  glyphHitSlop: 15 } as const;

// ============================================================================
// TOUCH AREA DERIVATION (a control's box, plus what is left up to the target)
// ============================================================================
/**
 * A touch area is a derived quantity: the box a control draws, plus what is left
 * between that box and the target every default control meets. `hitSlop={8}` states
 * the remainder without stating the box, which is how the same kind of control ends
 * up with 8 on one screen and 10 on another.
 *
 * Measured, not assumed. Across this app's own stylesheets
 * (.flagship/w101/measure-hit-slop.mjs, 682 `hitSlop` call sites) the hand-written
 * values produced 212 controls whose drawn box plus slop falls below the 44pt floor
 * this theme already declares: a 16pt glyph given 8pt of slop is a 32pt target, and
 * nothing at the call site says so. The largest groups - 8pt at 230 sites, 12pt at
 * 202 - were written as though every small control were the same size.
 *
 * The reference applications declare the box instead of padding around it. Depop's
 * in-app message close button declares `click_area_height = 48dp`; ExoPlayer's
 * scrubber declares `exo_styled_progress_touch_target_height = 48dp`; Android's own
 * `abc_action_button_min_height_material` is 48dp. In all four reference APKs the
 * named touch dimensions are 48dp and they live in the resource table, not in a
 * layout file. Evidence and how it was decoded:
 * docs/flagship-elevation/REA-SURFACE-GEOMETRY-2026-10.md.
 *
 * `HitSlop.around(<the box the control draws>)` makes the call site state the box
 * and compute the remainder, so the number carries its own reason and follows the
 * glyph it belongs to. Where a control's box can be grown rather than padded, grow
 * the box - `Control.chrome`, `Control.hit` and the icon ramp are the boxes.
 */
const HIT_TARGET = IconHitTarget.preferred;

/** What is left between a control that draws `drawnBox` and the target. */
export const hitSlopFor = (drawnBox: number, target: number = HIT_TARGET): number =>
  Math.max(0, Math.ceil((target - drawnBox) / 2));

export const HitSlop = {
  /** 48pt - every reference application's own named touch dimension. */
  target: HIT_TARGET,
  /** 44pt - nothing may be smaller than this, and 212 sites currently are. */
  floor: IconHitTarget.min,
  /** Prefer the derivation: it follows the box the control actually draws. */
  around: hitSlopFor,
  /** Visible control boxes this system ships. */
  chrome: hitSlopFor(Control.chrome),
  chromeCompact: hitSlopFor(Control.chromeCompact),
  icon: hitSlopFor(Control.icon),
  iconCompact: hitSlopFor(Control.iconCompact),
  /** Glyph-only controls: a glyph with no box of its own is the box. */
  glyphMicro: hitSlopFor(IconSize.micro),
  glyphXs: hitSlopFor(IconSize.xs),
  glyphSm: hitSlopFor(IconSize.sm),
  glyphMd: hitSlopFor(IconSize.md),
  glyphLg: hitSlopFor(IconSize.lg),
  glyphXl: hitSlopFor(IconSize.xl) } as const;

// ============================================================================
// BUTTON GEOMETRY — the canonical labelled-button box
// ============================================================================
/**
 * The labelled button's drawn box, in the two sizes the reference ships.
 * Pinterest's Gestalt component table (`comp_button_*`, sema-tokens.md §9)
 * publishes exactly this pair:
 *
 *   large — min height 48, radius 16, padding 16 horizontal / 8 vertical
 *           (`comp_button_large_min_height`, `comp_button_rounding_lg`,
 *           `comp_button_large_horizontal/vertical_padding`)
 *   small — min height 36, radius 12, padding 12 / 6
 *           (the `comp_button_small_*` set)
 *
 * The corner radius is part of the size, not a separate per-call-site choice:
 * 16 at 48pt and 12 at 36pt are the values Gestalt writes, which is also how
 * `Radius.xl`/`Radius.lg` read here. eBay's `ui_ebaybutton_height` = 48dp and
 * Depop's `min_touch_area_size` = 48dp agree on the large box; eBay draws it
 * as a pill and Depop draws it square — both are the same height decision.
 *
 * Label type is `comp_button_large_text_size` = 16sp / `comp_button_small_text_size`
 * = 14sp (Gestalt `ui_300`/`ui_200`, weight 500). `textSize` carries the
 * reference size for callers that still draw their own label; the label itself
 * should come from a type role.
 *
 * ── Which rung for which role (measured 2026-11-20, and this is the part that
 * was not written down before) ──
 *
 * This object draws 48pt with 16pt corners. The app also publishes a dominant
 * full-width CTA at 52pt on a pill — Design.md:213 `components.button-primary`
 * (height 52px, `{rounded.full}`, typography body-strong) and
 * `DockConstants.primaryButtonHeight` = 52, read by 26 declarations in 16 files
 * plus `creator/controls/CreatorPrimaryButton`. `ButtonGeometry` itself has 60
 * references in 14 files, including `components/ui/AppButton.tsx`, `ActionDock`,
 * `HoldToSubmitButton` and the profile surfaces.
 *
 * Those two grammars are both in production. The one file that drew both inside a
 * single sheet — `components/profile/ProfileSheets.tsx` — was settled on 2026-11-20:
 * its full-width CTA keeps the 52pt pill at :464, and its two companion buttons now
 * take `ButtonGeometry.lg` as a pair (48pt with `radius` 16) instead of taking this
 * rung's height and the other rung's corner, which is the "no one owned the system"
 * tell. The roles are named here rather than left to be inferred from two objects:
 *
 *   `ButtonGeometry.lg` / `.sm` — a labelled action **inside** a surface: a
 *       follow button, a modal's secondary confirm, a chip-row action, a button
 *       beside content. 48pt and 36pt, corners 16 and 12. These are the sizes
 *       the reference packages publish for a button that sits among other things — and
 *       that is now measured, not asserted: read from the compiled layouts of the eight
 *       reference packages (.flagship/ops/wave68ReferenceLayoutMetrics.cjs →
 *       .flagship/metrics/reference-layout-geometry-wave68.json), 48dp is the only
 *       control height present in every package that names control classes (depop 15
 *       heights and 10 minHeight, coinbase 4 and 3, ebay 2, snapchat 3, robinhood 1),
 *       with 40/44/50 below it, and 52dp appears in none of their top-20 literal values.
 *   `DockConstants.primaryButtonHeight` + `Radius.full` — the **dominant action
 *       of a sheet or dock**, the one full-width CTA the user is meant to hit.
 *       52pt on a pill, label at `TypographyV2.bodyStrong`, as Design.md publishes.
 *
 * A surface uses at most one of them for its primary action. Where a sheet has
 * a full-width CTA, that CTA is the 52pt rung and any companion button is
 * `ButtonGeometry`. `CreatorPrimaryButton` is the implementation of the second
 * row and is what new primary CTAs should go through.
 *
 * No value in this object moved. 60 call sites draw these boxes today and there
 * is no device in this environment to re-measure them against; the change here is
 * the role boundary, which is what the numbers were missing.
 */
export const ButtonGeometry = {
  /** 48pt × radius 16 — a labelled action inside a surface. For the dominant
   *  full-width CTA of a sheet or dock, use `DockConstants.primaryButtonHeight`
   *  on `Radius.full` (Design.md:213) instead. */
  lg: {
    minHeight: 48,
    radius: Radius.xl,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    textSize: 16,
    /** `comp_button_icon_size` = 16; `comp_button_icon_padding` = 6. */
    iconSize: 16,
    iconGap: Space.xsSm,
  },
  /** 36pt × radius 12 — the compact labelled action (chips-in-rows, quiet CTAs). */
  sm: {
    minHeight: 36,
    radius: Radius.lg,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.xsSm,
    textSize: 14,
    iconSize: 16,
    iconGap: Space.xsSm,
  },
  /** `comp_buttongroup_*_gap` = 4 — the gap between adjacent buttons in a group. */
  groupGap: Space.xs } as const;

// ============================================================================
// CHROME GEOMETRY — canonical heights for the app's persistent chrome
// ============================================================================
/**
 * The bar and field heights screens share. Each is the measured value from the
 * reference that owns that surface in the parity grammar (sema-tokens.md §9,
 * cross-reference-aesthetics.md §4 delta #13):
 *
 *   tabBar      56 — Depop's nav bar (`space_56dp`). Pinterest's own
 *                    `bottom_nav_height` measures 54 and `comp_tabs_height` 44 —
 *                    the references differ, and the decided target for this
 *                    app's bar is Depop's 56.
 *   sheetHeader 64 — Pinterest `comp_sheet_header_min_height`. `SheetChrome`
 *                    reads this for `header.minHeight` so the sheet authority
 *                    and the chrome grammar stay one number.
 *   searchField 48 — Pinterest `comp_searchfield_minimum_height`; eBay's
 *                    measured home search capsule is also 48dp.
 *   formField  52 — the height Design.md publishes for `components.form-field`.
 *                    Unlike the three above this is not a reference measurement:
 *                    the measured field rung in the references is 48dp (the line
 *                    above), and 52 is this product's deliberate choice above it
 *                    for a committed text entry, the same status class as the
 *                    dock's primary CTA height. It was published here on
 *                    2026-11-21 because the value had no owner at all while
 *                    Design.md published it: three call sites wrote 52 by hand
 *                    and the control-height ledger had been holding "text inputs"
 *                    as undecided since 2026-11-04 for exactly this reason.
 *                    Device pass pending, stated rather than claimed.
 */
export const ChromeGeometry = {
  tabBar: 56,
  sheetHeader: 64,
  searchField: 48,
  /** A committed text entry — Design.md `components.form-field`. A search capsule
   *  declares `searchField` (48) instead; a field that shares a bar with other
   *  controls declares `Control.hit` (44) for its box. Those are the three field
   *  shapes this app has; a screen writes none of them as a number. */
  formField: 52,
  /** Bottom scroll inset — the layout contract the shop grid spells out in
   *  UserProfileList (SHOP_GRID_BOTTOM_INSET) and nine screens already wrote
   *  identically: the bar floats over content at ChromeGeometry.tabBar (56)
   *  and the device safe-area adds more above it. eBay insets its storefront
   *  river by 48dp for exactly this reason (ebayPadding6x, com.ebay.mobile
   *  6.277 decode); our bar is taller and floats, so the same rule lands on
   *  120. A layout contract with the bar — not a taste value. */
  scrollBottomInset: 120,
  /** Bottom clearance for full-bleed screens OUTSIDE the tab shell — a root
   *  Stack push renders opaque over MainTabs, so no tab bar floats over it;
   *  what the list must clear is the device home-indicator band plus the
   *  comfort margin the purchase-history screen already documents at 80
   *  (PURCHASE_HISTORY_LIST_BOTTOM_INSET; eBay ui_base_padding 8dp×10,
   *  com.ebay.mobile 6.277 decode). Half the bar contract, different
   *  physics: no bar above these surfaces. */
  screenBottomInset: 80 } as const;

/**
 * Field and text-block height. A field is authored in **lines**, not pixels: the height it declares is the number
 * of lines it means to show, of the type it is set in, plus the padding it puts around that text. A block of
 * fixed-height text (a card title that reserves two lines so a grid stays aligned) is the same arithmetic.
 *
 * Measured 2026-11-22 across the compiled layout XML of all eight reference packages (.flagship/ops/
 * wave76ReferenceFieldGeometry.cjs → .flagship/metrics/reference-field-geometry-wave76.json): 278 input elements
 * in 44,793 layout files (coinbase 86, depop 102, ebay 24, pinterest 21, snapchat 25, robinhood 11, tiktok 9,
 * instagram 0). **277 of them author no height at all** — no `layout_height`, no `minHeight`. What they author
 * is a line count: coinbase `pi2_ui_*_field.xml` authors 17 fields as `lines=1`, depop authors 23 as `maxLines=1`
 * behind **one** shared `minHeight` resource reused on 34 fields, and eBay authors a message field as
 * `lines=6 maxLines=6` on three separate product screens (`best_offer_decline_offer`, `best_offer_decline_experience`,
 * `bo_ux_settings_message_field`). The only literal heights on an input anywhere in those binaries sit in library
 * layouts, not product ones — an AndroidX IME test activity's `minHeight=200px` (four packages) and an AndroidX
 * preference dialog's `minHeight=48dp` (eBay). Only two packages author a fixed product field height at all:
 * pinterest 121dp ×2 and 112dp ×1, snapchat 80dp ×1. Nothing else in eight shipped apps sizes a text field by
 * writing a number into the field.
 *
 * The reason it matters is a number in this app's own primitive: `AppInput` resolved every multiline field's floor
 * as `120` regardless of what the field was for — 21 multiline fields across return cases, support conversations,
 * collections, syndicates, the gallery desk and the bot builder all inherited it. A field's height is a decision
 * about the text it is for; it cannot be one number shared by all of them.
 *
 * A single-line field is not this ladder's subject: it already has its published rung — `ChromeGeometry.formField`
 * for a committed entry, `ChromeGeometry.searchField` for a search capsule, `Control.hit` for a field sharing a
 * bar, and `Control.row` (48) for the wrapped `AppInput` variant, whose height is measured from coinbase's
 * `comp_textfield_min_height_no_label`. This ladder is what a field that *grows*, or a block of text that reserves
 * lines, is made of.
 */
export const FieldGeometry = {
  /** The height a block of `rows` lines of `role` occupies. Use it for a text block that reserves a fixed number
   *  of lines (a card title in a grid) so the reservation is exactly the lines it reserves: a reservation smaller
   *  than the text it holds overflows and the grid shifts, which is the defect the reservation existed to stop. */
  text: (rows: number, role: { lineHeight: number }) => rows * role.lineHeight,
  /** The floor a multiline field declares: `rows` lines of `role` inside its own `padding` (its paddingVertical /
   *  padding — the border is decoration on top and is not counted), never smaller than a committed text entry.
   *  `rows` is the field's intent, written by the screen that knows what the field is for. */
  multiline: (rows: number, role: { lineHeight: number }, padding: number) => Math.max(
    ChromeGeometry.formField,
    rows * role.lineHeight + padding * 2,
  ),
  /** The ceiling a field caps its own growth at, expressed the same way. A field with no ceiling grows into the
   *  surface around it; a field in a sheet or a composer caps itself so the controls below it stay reachable. */
  cap: (rows: number, role: { lineHeight: number }, padding: number) => rows * role.lineHeight + padding * 2,
  /** What a field that has not been told how tall it is defaults to. Three lines: enough to start a sentence and
   *  see what you are typing, short enough that the surface under the field still shows its controls. A screen
   *  that wants a different field says so with `rows`. */
  defaultRows: 3 } as const;

/**
 * Row geometry. A list row is not a control and does not take a control rung: it either declares only the
 * target it must offer, or it declares the height its media block produces. Nothing else.
 *
 * Measured 2026-11-21 across the compiled layout XML of the reference packages (.flagship/ops/
 * wave73ReferenceRowGeometry.cjs → .flagship/metrics/reference-row-geometry-wave73.json): 2,960 layout files
 * those apps themselves name as rows/items/cells/threads/conversations/orders (coinbase 415, depop 464,
 * ebay 1,055, pinterest 706, robinhood 310, snapchat 10). Two things came out of it.
 *
 * 1. They almost never state a row height as a number. Across those 2,960 files there are 213 literal height
 *    values in total, against 571 height attributes that resolve to a dimen in the resource table
 *    (ebay ~230, depop ~150, pinterest ~110, coinbase ~35, robinhood ~18). A row whose height is a literal
 *    in the layout is the exception, and where the literal exists it is 48dp — coinbase `LinearLayout
 *    layout_height=48dp` ×10, pinterest `FrameLayout 48dp` ×7 and `LinearLayout 48dp` ×6, robinhood
 *    `ImageView 48dp` ×4, depop ×3, ebay ×3. That is `Control.row`, reached independently.
 * 2. The only two-line row any of them fixes is the platform's own: `abc_search_dropdown_item_icons_2line.xml`
 *    declares `RelativeLayout layout_height=58dp` around `ImageView layout_height=48dp`, and that file is
 *    present in all five of those packages. 58dp row, 48dp media — the media is the row, and the padding is
 *    whatever is left. A row that carries more than this (eBay's `RemoteImageView` at 70/100/136/160,
 *    Pinterest's 80×47 and 150×150 thumbnails) declares its media and leaves the row's height to it.
 *
 * `withMedia` is therefore 48 (the media block, `AvatarSize.thread`) + Space.xs ×2 = 56. The reference number
 * is 58 and the 2pt difference is this app's spacing scale, which has no 5pt step (2, 3, 4, 6, 8, 10, 12,
 * 16…): 4+4 is the nearest expressible padding to the measured 5+5. 56 also sits inside Design.md's published
 * 52–64 data-row band and is the width the inbox avatar column already uses (INBOX_AVATAR_SLOT_WIDTH 56) and
 * the height the media-browser album row already uses — three places landing on the same number independently.
 * Device pass pending on the row-height change itself; it is stated, not claimed.
 */
export const RowGeometry = {
  /** The floor a row that carries no media may declare, and the only one it may declare. Its height comes
   *  from its own content — title, metadata, the controls inside it — exactly as it does in the references. */
  target: Control.hit,
  /** A row that carries a 48pt media block: the media is the row's height plus the padding around it.
   *  Inbox conversation rows, request rows, album rows. A row that carries larger media declares the media
   *  and leaves this alone. */
  withMedia: 56 } as const;

export const Stroke = {
  /** Subtle separators and grouped-list hairlines. */
  hairline: 0.5,
  /** Fields and intentionally outlined controls. One point is what the references
   *  write for an outline: Depop's circular-border drawable points its stroke at
   *  @dimen/space_1dp, 1dp is the dominant named stroke width in Pinterest's table
   *  (193 entries), and eBay's are written as 1px hairlines - one device pixel,
   *  deliberately thinner than a dp. This is the default field weight; `soft` below
   *  is the half-step a field takes when it is being typed into or is in error. */
  standard: 1,
  /** 1.5 — the soft / tapped / error input weight, and nothing else.
   *
   *  The comment on `standard` used to argue that "1.5pt is in no grammar" and that a
   *  1.5pt ring beside a 1pt outline is the kind of near-miss that reads as assembled
   *  rather than designed. That was true of the three resource tables that were
   *  measured and false of this app: a soft input outline (and the error weight an
   *  input takes while it holds focus) is 1.5pt, and there was no name for it, so
   *  nothing could draw it. Reserving the value for that one surface is what stops it
   *  becoming a fifth arbitrary number.
   *
   *  Two rules keep it from becoming that: it applies to an input's outline only —
   *  never a card, a divider, or a selection/focus ring (`emphasis` = 2 owns those) —
   *  and it is never drawn beside a 1pt outline on the same control, which is the
   *  near-miss the old note was right about. The 1pt and 2pt roles are untouched.
   *
   *  No source file writes `borderWidth: 1.5` as a literal (0 hits across 2,575
   *  files), and `shapeRoleContract` only inspects literal widths, so a consumer
   *  must reach for this token — a literal 1.5 still fails that gate. */
  soft: 1.5,
  /** Selection/focus only; never routine card decoration. */
  emphasis: 2,
  /** A ring whose job is to separate media from media, not to outline a control:
   *  overlapping avatars in a group hero, the cut-out around a skeleton avatar, the
   *  selected swatch in a colour picker. The chrome grammar above has no role for
   *  this surface, so nine call sites had been writing 3pt, 4pt and 2.5pt for the
   *  same thing - three numbers for one purpose, which is the defect, not the
   *  numbers themselves. The references name these per purpose rather than reusing
   *  a chrome value: eBay's own resource table carries `partial_error_border_width`,
   *  `member_chat_filter_counter_icon_stroke_width` and `camera_focus_thickness` as
   *  named dimensions. This is the same move, at the size the media here needs.
   *  Three of those nine call sites drew 4pt and one drew 2.5pt; they now draw 3.
   *  That is a visible change on group-photo stacks and it is not device-verified. */
  mediaRing: 3 } as const;

// ============================================================================
// INTERACTION STATE — the opacity a disabled control paints at
// ============================================================================
/**
 * Disabled opacity, by control class.
 *
 * These two numbers live here because this file owns the state vocabulary and they
 * are the non-typographic pair a later wave needs by name. They are deliberately not
 * one number, because "disabled" means two different things:
 *
 * - `disabledOpacity` (0.48) is for an **action**. A disabled button is a statement
 *   about the future — "you cannot do this yet" — and the label is the least
 *   important thing on it. Letting it recede to roughly half contrast is what makes
 *   the enabled control beside it read as the live one; a disabled button that stays
 *   fully legible competes with the action the screen is actually asking for.
 *
 * - `disabledInputOpacity` (0.60) is for an **input**. A locked field still holds the
 *   reader's own data — an email, a price, a delivery address — and that value is
 *   content, not only a control state: people need to read it to understand what is
 *   locked and why. Disabled controls are exempt from WCAG 1.4.3, but that exemption
 *   is about the *control*, not about text a person still has to read, and 0.48 on a
 *   12–14pt value is where it stops being comfortably readable at arm's length. So an
 *   input recedes less than a button does. The gap between the two numbers is the
 *   whole point of having two.
 *
 * Both are alpha values applied with `opacity`, so they compose with whatever fill
 * and text colour the theme paints. Neither is device-verified: there is no device in
 * this environment, so the pair is stated as a design decision to be checked on
 * hardware, not as an observed measurement.
 */
export const State = {
  /** 0.48 — disabled actions: a button, a CTA, a menu row that cannot be used. */
  disabledOpacity: 0.48,
  /** 0.60 — disabled inputs: a locked field whose value must stay readable. */
  disabledInputOpacity: 0.60,
  /** 0.86 — the pressed dim. Design.md `interaction-physics.press-in`
   *  publishes it ("scale 0.98 and/or opacity 0.86") and
   *  `AnimatedPressable`'s `activeOpacity` default reads it. The primitive
   *  used to default to 0.65 — a 35% dip, the heaviest press in the app and
   *  published nowhere — while 172 call sites already passed 0.85 explicitly
   *  to escape it: child-layer compensation for a primitive default that
   *  contradicted the grammar. 0.86 (a 14% dip) pairs with
   *  `PressScale.standard` (0.98) as the one press feedback, per the charter's
   *  restraint rule (§27.9: feedback intensity matched to significance, not
   *  maximised). Not device-verified — there is no device in this
   *  environment, so the pair is stated as a design decision to be checked on
   *  hardware. */
  pressedOpacity: 0.86 } as const;

// ============================================================================
// THUMBNAIL & AVATAR SIZES — canonical dimensions for card media and identity
// Replaces hardcoded IMAGE_SIZE / AVATAR_SIZE in flagship primitives (audit M16).
// ============================================================================
export const ThumbSize = {
  /** 40px — sticky dock anchor thumbnail */
  dock: 40,
  /** 48px — the media a list row or a sheet item summary carries. Measured 2026-11-21 in the compiled
   *  layouts of the reference packages (`.flagship/ops/wave73ReferenceRowGeometry.cjs` →
   *  `.flagship/metrics/reference-row-geometry-wave73.json`, read again per-element with paired dimensions by
   *  `.flagship/ops/wave75ReferenceRowMediaPairs.cjs`): across the row-named layout files of coinbase, depop,
   *  eBay, Pinterest and Robinhood the media size that repeats is 48dp — eBay's row images carry it as a
   *  literal (`ImageView 48dp`) while its larger media resolves to a dimen (70/100/136/160), coinbase has
   *  `ImageView`/`ImageButton 48dp` as the only repeated block size, depop 48dp and 50dp, Pinterest 48dp
   *  beside its 80×47 card tiles, and the platform's own two-line item is a 48dp image in a 58dp row.
   *  `RowGeometry.withMedia` (56) is this rung plus `Space.xs` ×2, which is why a row that names one rung
   *  does not also have to name a height. Sizes below this are icons (`<=32`), sizes above it are
   *  media-led cards (`sm` and up), not rows. */
  row: 48,
  /** 64px — larger row/card thumbnail (media-led cards, order and asset cards) */
  sm: 64,
  /** 72px — standard list row thumbnail (order cards, asset cards) */
  md: 72,
  /** 80px — large list row thumbnail (asset cards) */
  lg: 80 } as const;

/**
 * MEDIA TILES — the media that IS the surface: product rails, listing heroes, creator drafts and covers.
 * `ThumbSize` sizes media *inside* a row or a compact card; this sizes the tile a user looks at.
 *
 * Measured 2026-11-21 on both sides. In this app (.flagship/ops/wave75AppMediaAspect.cjs →
 * .flagship/metrics/app-media-aspect-wave75.json): 50 style blocks declare a fixed media pair, 38 of them
 * square, and the 11 portrait ones all draw taller-than-wide media at 4:5 except three strays — a 160×213
 * (3:4) recommendation card beside a 160×200 (4:5) looks card on the same Product Detail screen, a 52×60
 * (13:15) preview, and a 140×175 draft tile no other surface uses. In the reference binaries
 * (.flagship/ops/wave75ReferenceRowMediaPairs.cjs → .flagship/metrics/reference-row-media-pairs-wave75.json,
 * 2,960 row-named layout files across coinbase, depop, eBay, Pinterest, Robinhood, every file walked to its
 * end): 333 media elements author both dimensions, 250 of them as a reference into their own resource table,
 * and the literals are overwhelmingly square — 48×48 appears in all five packages, then 128×128 (coinbase ×4),
 * 150×150 and 70/100/136 (eBay, Pinterest). Non-square media appears in exactly one package, the media-led
 * one: Pinterest draws 80×47 ×9, 100×150 (2:3) ×4, 50×64 (4:5) ×3, 44×68 — aspect changes only where the
 * media is the subject, and there it is portrait, taller than wide.
 *
 * So the app's existing 4:5 behaviour becomes a decision instead of a coincidence: one portrait ratio, four
 * widths, and every rail in one screen drawing the same tile. 2:3 stays available as `MediaAspect.tallTile`
 * for a full-bleed masonry grid if one is ever built; nothing in this app renders one today.
 */
export const MediaAspect = {
  /** Comparison contexts: jewellery, watches, anything where two items must be judged side by side. */
  square: 1,
  /** 5/4 — the product portrait. What every media-bearing surface in this app already draws. */
  productPortrait: 5 / 4,
  /** 3/2 — a full-bleed discovery grid. Reserved; no surface in this app renders it today. */
  tallTile: 3 / 2 } as const;

export const MediaTile = {
  /** 64×80 — a compact tile in a picker or a settings rail. The reference analogue is Pinterest's 50×64. */
  xs: { width: 64, height: 80 },
  /** 96×120 — the hero of a compact management surface and the item media of an order summary. */
  sm: { width: 96, height: 120 },
  /** 120×150 — a tile in a wrapping grid: two columns remain on a 360pt viewport with Space.md gaps. */
  md: { width: 120, height: 150 },
  /** 160×200 — the horizontal rail tile. Two are visible across a phone viewport; a third is the scroll cue. */
  lg: { width: 160, height: 200 } } as const;

export const AvatarSize = {
  /** 24px — inline metadata avatar (comment rows, chat list) */
  inline: 24,
  /** 32px — compact avatar (notification rows) */
  sm: 32,
  /** 40px — standard list avatar (chat list, seller row) */
  md: 40,
  /** 48px — the avatar a media-bearing row or card carries. Named from the inbox: eBay's
   *  `ConversationCardConstants` (shipped DEX, `<clinit>`) declares the container at 56dp with the avatar
   *  art at 48dp large (32dp small), and the row reserves the container and draws this rung inside it.
   *  It is the same 48dp the reference packages put inside their other row layouts (see `ThumbSize.row`), so
   *  a person in a connection list, a forwarding sheet or a commerce party strip is drawn at this rung too,
   *  not at a hand-typed 44 or 46 beside it. Deliberately not `md` (40): a row avatar is one step larger
   *  than a compact list avatar, and reading `md` here would make the two roles unauditable. */
  thread: 48,
  /** 56px — utility rail avatar */
  lg: 56,
  /** 76px — edit preview avatar */
  edit: 76,
  /** 84px — identity hero avatar */
  identity: 84,
  /** 88px — standard profile hero avatar */
  hero: 88,
  /** 104px — large profile hero avatar */
  xl: 104 } as const;

// ============================================================================
// AVATAR RING — the hairline that separates a single avatar from arbitrary
// media behind it (wave 91, Pinterest 14.43 cluster)
// ============================================================================
//
// Pinterest ships a 1dp theme-invariant container border on avatars drawn over
// arbitrary backgrounds. This app had no name for that edge: the story
// viewer's author avatar sat directly on poster media, and the profile hero
// hand-rolls its own heavier 2×`Stroke.emphasis` background ring for its
// cover overlap. The hairline below is the lighter, chrome-level job —
// applied ONLY where a single avatar's background is arbitrary media (under
// a scrim or directly), never on a flat surface, where a ring would be
// decorative chrome (§4). Colour is chosen at the site from the scrim/surface
// family (`scrimTextTertiary` over media scrims); the token owns the width.
//
// Distinct from the chat `AvatarRing` COMPONENT, whose ring is the unread
// status signal at 2pt brand — a different job at a different weight.
export const AvatarRing = {
  /** 1px — one device pixel of edge. Theme-invariant by construction: the
   *  width never changes with theme, only the site's scrim/surface colour. */
  hairline: 1,
} as const;

// ============================================================================
// ICON GRAMMAR — one icon family, one optical size band, stable outline/filled rule
// Ionicons is the single icon family. Filled state = selected/active/saved.
// ============================================================================
export const IconGrammar = {
  /** Standard navigation/action glyph. 20–24pt optical band. */
  standard: IconSize.standard,
  /** Compact inline glyph for metadata rows. 14–18pt optical band. */
  metadata: IconSize.sm,
  /** Small badge/indicator glyph. 12–14pt optical band. */
  badge: IconSize.micro,
  /** Hero/empty-state glyph. 28–32pt optical band. */
  hero: IconSize.xl,
  /** Outline = default/resting state. Filled = selected/active/saved.
   *  Only filled (selected-state) glyph names belong here — outline names
   *  are the default, not a filled state. Used by semantic state pairs at
   *  consuming controls (saved/unsaved, sound-on/muted, visibility-on/hidden). */
  filledStates: ['heart', 'bookmark', 'star'] as readonly string[] } as const;

// ============================================================================
// PRESS FEEDBACK — scale values for press interactions
// Press scale: 0.97–0.985 per Design.md motion patterns
// ============================================================================
/**
 * The press-depth ladder. Four rungs, one band (0.97–0.985, Design.md motion
 * patterns / AGENTS.md §17), each naming the role that presses at it:
 *
 *   `standard` — the canonical press depth. Design.md
 *     `interaction-physics.press-in` publishes it ("90-120ms to scale 0.98
 *     and/or opacity 0.86"), and `AnimatedPressable` — the canonical pressable
 *     underneath the whole app — presses at it by default. It used to be an
 *     unlisted 0.98 literal in that component with no rung to name it by,
 *     which is how a published value ends up looking like a magic number.
 *   `tap`      — one step crisper, for a control whose press IS the action.
 *   `icon`     — for a transparent header/overlay glyph target, where the
 *                scale must stay quieter than the tint it accompanies.
 *   `gentle`   — the shallowest press, for a large surface where a deep dip
 *                would read as the whole screen moving.
 *
 * The companion opacity is `State.pressedOpacity` (Design.md's 0.86) — scale
 * and opacity are one grammar with two properties, not two grammars.
 * Reference practice: Instagram and Pinterest both name press state as a
 * first-class resource per surface (`actionBarPressedColor`,
 * `answer_row_background_pressable`, `button_circular_pressed/unpressed` —
 * aapt2 resource dumps of Instagram 454 and Pinterest 14.43.0, 2026-12-15),
 * i.e. the pressed appearance is authored once per control class, never
 * hand-tuned per call site. These rungs are that authoring, app-wide.
 */
export const PressScale = {
  /** 0.98 — the canonical press depth (Design.md interaction-physics.press-in;
   *  `AnimatedPressable`'s default). */
  standard: 0.98,
  /** Crisp tap — buttons, list rows */
  tap: 0.97,
  /** Gentle press — large surfaces, cards */
  gentle: 0.985,
  /** Icon-only press — subtle scale for transparent header/overlay controls (0.97–0.985 band) */
  icon: 0.975 } as const;

// ============================================================================
// ASPECT RATIOS (width / height)
// 2026 standard: portrait 3:4 imagery (Poshmark March 2026 redesign).
// Use these tokens instead of inline numeric ratios so media geometry stays
// consistent across discovery, detail, and creator surfaces.
// ============================================================================
export const AspectRatio = {
  /** 1:1 — legacy/default square */
  square: 1,
  /** 3:4 — Poshmark 2026 portrait standard */
  portrait: 3 / 4,
  /** 9:16 — story / tall portrait format */
  portraitTall: 9 / 16,
  /** 4:3 — landscape */
  landscape: 4 / 3,
  /** 16:9 — wide */
  wide: 16 / 9,
  /** 4:5 — marketplace standard (Depop, Instagram) */
  marketplace: 4 / 5 } as const;

// ============================================================================
// FEED LAYOUT GEOMETRY — Home and discovery feed surfaces
// Replaces hardcoded constants in HomeScreen with tokenized values.
// ============================================================================
export const FeedLayout = {
  /** Expanded header height (wordmark + actions visible) */
  headerExpanded: 58,
  /** Collapsed header height (compact, scrolled state) */
  headerCollapsed: 52,
  /** Grid gap between masonry columns (8pt — the shipped gutter; the cell pad is half of this) */
  gridGap: Space.sm,
  /** Screen edge → tile visual edge (16pt keyline, shared with feed chrome) */
  gridEdgeMargin: Space.md,
  /** Feed content-container inset — the per-cell pad completes it to gridEdgeMargin */
  gridContentInset: Space.smMd,
  /**
   * The published column ladder (wave-34 item 4; candidate row 1 of the
   * 2026-11-01 Vinted pass: "Publish browse-grid column count as a
   * width-qualified token … with full-span insert rows", VNT-024/VNT-038,
   * verdict VNT-059). Vinted reads its column count from a qualified
   * resource — `R$integer.grid_columns` = 2 default, 3 at sw600dp, 4 at
   * sw720dp — consumed through a span-aware adapter roster so banners and
   * no-results rows always span the whole row. VNT-059's verdict: "their
   * mechanism is on-target and better: density is a design decision
   * expressible per screen-width configuration without a code change."
   * Depop could not show its column grammar at all (DEP-016 `[unknown]`).
   *
   * The rungs are the ladder this app already ships and tests (2 default;
   * 3 at 590 dp — the sw600-class boundary; 4 at 900 dp — past the
   * sw720-class boundary; 5 at 1200 dp, the desktop-class tier the
   * packaged masonry ships). Where a 720–900 dp window reads 4 columns in
   * Vinted's smallest-width-qualified ladder but 3 in a
   * container-width-qualified one, the app keeps the conservative
   * container-width reading — claiming four true-media columns inside
   * that band is `[inferred]` at best and no shipped artifact proves it.
   *
   * Single-source rule: every grid surface resolves its columns through
   * `columnsFor` and clamps spans to that count; no screen hard-codes a
   * column count again.
   */
  feedColumns: 2,
  columnRungs: [
    { minWidth: 590, columns: 3 },
    { minWidth: 900, columns: 4 },
    { minWidth: 1200, columns: 5 },
  ] as const,
  /** Columns for a container width. Monotonic and bounded by construction. */
  columnsFor(containerWidth: number): number {
    let columns: number = FeedLayout.feedColumns;
    for (const rung of FeedLayout.columnRungs) {
      if (containerWidth >= rung.minWidth) columns = rung.columns;
    }
    return columns;
  },
  /**
   * Visible tile width for `columns` columns on `containerWidth`: the edge
   * rails twice and one gutter between neighbours. Byte-for-byte the formula
   * the shared masonry renderer already applies — the app now states it once.
   * `edgeMargin` defaults to the compact 16pt keyline; window-aware callers
   * (eBay EBAY-003 window-size gutters) pass the resolved window gutter so
   * tile width tracks the widened rail on medium/expanded windows.
   */
  tileWidth(containerWidth: number, columns: number, edgeMargin?: number): number {
    const edge = edgeMargin ?? FeedLayout.gridEdgeMargin;
    const gutters = edge * 2 + FeedLayout.gridGap * (columns - 1);
    return Math.max(1, Math.floor((containerWidth - gutters) / columns));
  },
  /** Poster rail card width */
  posterCardWidth: 76,
  /** Poster rail card height (9:16-ish aspect) */
  posterCardHeight: 135,
  /** Listing card chrome height (title + price + seller row) */
  listingCardChromeHeight: 110,
  /** Skeleton height variation ratios for natural masonry rhythm */
  skeletonHeightRatios: [1.25, 1.08, 1.32, 1.16] as readonly number[],
  /** Missing media fallback height ratio */
  missingMediaHeightRatio: 0.78,
  /** Feed tab indicator height */
  tabIndicatorHeight: 2,
  /** Feed tab horizontal padding */
  tabPaddingH: Space.md,
  /** Feed tab vertical padding */
  tabPaddingV: Space.sm,
  /** Pull-to-refresh distance threshold */
  refreshDistance: 80 } as const;

// ============================================================================
// PROFILE LAYOUT GEOMETRY — Profile and identity surfaces
// Replaces 7 different hardcoded COVER_HEIGHT and 5 AVATAR_SIZE values
// with a single canonical token set.
// ============================================================================
export const ProfileLayout = {
  /** Standard cover height — used by ProfileHero and UserProfileScreen */
  coverHeight: 160,
  /** Skeleton cover height — matches coverHeight for no-shift loading */
  coverHeightSkeleton: 160,
  /** Edit preview cover height — smaller for edit profile sheet */
  coverHeightEdit: 120,
  /** Skeleton avatar — matches the rendered seam avatar (Depop avatar_large / profile_image_large_size = 100dp) */
  avatarSkeleton: 100,
  /** Avatar overlap into cover — half the rendered 100pt seam avatar */
  avatarOverlap: 50,
  /** Tab rail height (44pt touch target per AGENTS.md §13) */
  tabRailHeight: 44 } as const;

// ============================================================================
// SEARCH LAYOUT GEOMETRY — Search and explore surfaces
// ============================================================================
export const SearchLayout = {
  /** Search bar height — reads `ChromeGeometry.searchField`: Pinterest
   *  `comp_searchfield_minimum_height` = 48dp, and eBay's measured home search
   *  capsule is 48dp too. */
  searchBarHeight: ChromeGeometry.searchField,
  /** Search bar corner — Pinterest `comp_searchfield_rounding` = 16dp, the same
   *  `rounding_400` the card grammar uses. Was `Radius.lg` (12). */
  searchBarRadius: Radius.xl,
  /** Tab bar height (44pt touch target) */
  tabBarHeight: 44,
  /** Tab indicator height */
  tabIndicatorHeight: 2,
  /** Recent search pill height */
  recentPillHeight: 36,
  /** Recent search pill radius */
  recentPillRadius: Radius.full,
  /** Suggestion row height (44pt touch target) */
  suggestionRowHeight: 44,
  /** Filter chip height */
  filterChipHeight: 32,
  /** Filter chip radius */
  filterChipRadius: Radius.full,
  /** Trending search pill height */
  trendingPillHeight: 36,
  /** Editorial card height */
  editorialCardHeight: 120,
  /** Explore grid gap */
  exploreGridGap: Space.smMd } as const;

// ============================================================================
// COMMERCE DETAIL LAYOUT — Product detail hardcoded dimensions
// Replaces hardcoded card widths, image heights, zoom constants.
// ============================================================================
export const CommerceLayout = {
  /** Related rail card width */
  relatedCardWidth: 148,
  /** Related rail card image height */
  relatedCardImageHeight: 168,
  /** Related rail badge offset */
  relatedBadgeOffset: Space.sm,
  /** Bundle upsell thumbnail size */
  bundleThumbSize: 72,
  /** Checkout item card media (96×120). These are the AspectRatio.marketplace
   *  ratio at card width — the number is published here so the card and its
   *  skeleton draw the same box: VNT-039 (skeleton cells derive from the same
   *  layout parameters as live cells) and EBAY-010's reserved-geometry lists
   *  make the loading state declare the final geometry, not an approximation
   *  (wave-34 item 11, 2026-11-04). */
  checkoutItemMediaWidth: 96,
  checkoutItemMediaHeight: 120,
  /** Dock thumbnail size (anchoring product in sticky dock) */
  dockThumbnailSize: 40,
  /** Dock protection strip icon size */
  dockProtectionIcon: 16,
  /** Media stage max zoom */
  mediaMaxZoom: 4,
  /** Media stage min zoom */
  mediaMinZoom: 1,
  /** Media stage double-tap zoom target (normal motion) */
  mediaDoubleTapZoom: 2.5,
  /** Media stage double-tap zoom target (reduced motion) */
  mediaDoubleTapZoomReduced: 2,
  /** Fullscreen viewer max zoom */
  fullscreenMaxZoom: 5,
  /** Fullscreen viewer swipe-to-dismiss threshold */
  fullscreenDismissThreshold: 100,
  /** Price chart height */
  priceChartHeight: 120,
  /** Price chart padding */
  priceChartPadding: Space.sm,
  /** Price chart min width */
  priceChartMinWidth: 280,
  /** Price chart max width */
  priceChartMaxWidth: 440,
  /** Candle chart height */
  candleChartHeight: 140,
  /** Candle chart volume section height */
  candleChartVolumeHeight: 30,
  /** Candle width */
  candleWidth: 6,
  /** Candle gap */
  candleGap: 2 } as const;

// ============================================================================
// EDITOR CHROME — 2026 flagship media-editor grammar
// Glass materials for FLOATING editor chrome (sheets, rails, plates) over
// media. Design.md forbids glass on CONTENT cards — these tokens are for
// floating chrome only, matching IG Stories / Snapchat editor patterns.
// Calibrated against Aug 2026 teardowns (see .devin/reports/flagship-editor-upgrade-analysis.md).
// ============================================================================

/** Blur tint names compatible with expo-blur BlurView `tint` prop. */
export type EditorBlurTint =
  | 'light'
  | 'dark'
  | 'default'
  | 'systemUltraThinMaterial'
  | 'systemThinMaterial'
  | 'systemMaterial'
  | 'systemThickMaterial'
  | 'systemUltraThinMaterialDark'
  | 'systemThinMaterialDark'
  | 'systemMaterialDark'
  | 'systemThickMaterialDark';

export interface EditorMaterialSpec {
  /** expo-blur BlurView intensity (0–100). */
  blurIntensity: number;
  /** expo-blur BlurView tint. */
  tint: EditorBlurTint;
  /** Overlay color painted on top of the blur (adds legibility/depth). */
  overlay: string;
  /** Hairline border color for the glass edge. */
  hairline: string;
}

/**
 * @deprecated Glass material tokens — glass/blur effects are an AI tell on
 * content chrome per AGENTS.md §4. The `sheet` material is no longer used
 * by the canonical SheetContainer/GlassSheet (they use solid surfaceElevated
 * + hairline). The `plate` and `rail` materials still have external consumers
 * and are kept for backward compatibility; do not add new uses.
 */
export const EditorMaterial = {
  /** Editor sheet / tray — glass panel over media (effects, overflow, sticker). */
  sheet: {
    blurIntensity: 90,
    tint: 'systemThickMaterialDark' as EditorBlurTint,
    overlay: 'rgba(20,20,20,0.55)',
    hairline: 'rgba(255,255,255,0.10)' },
  /** Floating tool rail / dock over media (timeline, bottom rail). */
  rail: {
    blurIntensity: 24,
    tint: 'dark' as EditorBlurTint,
    overlay: 'rgba(0,0,0,0.35)',
    hairline: 'rgba(255,255,255,0.12)' },
  /** Single on-media control plate (32pt tool backplate, loading pill). */
  plate: {
    blurIntensity: 16,
    tint: 'dark' as EditorBlurTint,
    overlay: 'rgba(0,0,0,0.30)',
    hairline: 'rgba(255,255,255,0.14)' } } as const satisfies Record<string, EditorMaterialSpec>;

/** Theme-independent authored-media canvas. Creator tools use a dark canvas
 * in both app themes so media, white glyphs and scrim text remain predictable. */
export const EditorCanvas = '#0C0C0D';

/**
 * @deprecated Role-based radii for editor chrome. Every value here is now an alias of
 * the one shape table above, so there is no second place to edit. Kept for backward
 * compatibility with external consumers; new code uses `Radius.sheet`, `Radius.rail`,
 * `Radius.plate`, `Radius.full` and the roles in surfaceRadiusRules.ts.
 */
export const EditorRadius = {
  /** Sheet top corners. Alias of `Radius.sheet` (24) - it was 20 here and 12 in the
   *  role table at the same time, which is how one surface ended up with two numbers. */
  sheet: Radius.sheet,
  /** Floating rail / dock capsule corners. Alias of `Radius.rail`. */
  rail: Radius.rail,
  /** Tool backplate. Alias of `Radius.plate`. */
  plate: Radius.plate,
  /** Slider thumbs / pills. Alias of `Radius.full`. */
  thumb: Radius.full } as const;

/** On-media glyph & text legibility — single source of truth.
 *  Replaces 26+ files of hand-rolled textShadow values with divergent
 *  radii/offsets. Apply via `style={GlyphShadow.glyph}` on white-on-media
 *  Text/glyph elements. */
export const GlyphShadow = {
  /** 22–24pt glyph on media. */
  glyph: {
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3 },
  /** 11pt label under glyph. */
  label: {
    textShadowColor: 'rgba(0,0,0,0.40)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2 },
  /** 17pt sheet title / larger text on media. */
  title: {
    textShadowColor: 'rgba(0,0,0,0.50)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4 } } as const;

/** Scrim gradients for top/bottom/side edges over media.
 *  Consumed via expo-linear-gradient `<LinearGradient colors={Scrim.top.colors} locations={Scrim.top.locations} />`. */
export const Scrim = {
  /** Top edge scrim — fades from 45% black to transparent. */
  top: {
    colors: ['rgba(0,0,0,0.45)', 'rgba(0,0,0,0.18)', 'transparent'],
    locations: [0, 0.6, 1] },
  /** Bottom edge scrim — fades from transparent to 55% black. */
  bottom: {
    colors: ['transparent', 'rgba(0,0,0,0.22)', 'rgba(0,0,0,0.55)'],
    locations: [0, 0.5, 1] },
  /** Side edge scrim — for left/right tool columns. */
  edge: {
    colors: ['rgba(0,0,0,0.30)', 'transparent'],
    locations: [0, 1] },
  /**
   * Named scrim levels, and the rule that goes with them.
   *
   * The colour audit measured secondary ink over these stops: on a 0.55 gradient stop it
   * reads 3.94:1 and on a 0.45 stop 2.10:1, while only the 0.60 stop clears 4.5:1
   * (4.69:1). No single token value can rescue that — the fix is to name the levels and
   * say which content each one may carry:
   *
   *  - **body or secondary text is never drawn below `text` (0.60)**. A scrim lighter
   *    than that is decoration, not a text ground.
   *  - `chrome` (0.30) and `soft` (0.45) are for **glyph and divider scrims only** — a
   *    back chevron, a hairline, a progress tick under an icon. Glyphs clear contrast at
   *    a lighter ground than 12–14pt text does.
   *  - `medium` (0.55) is the legacy bottom-edge weight: still not a text ground, and the
   *    stop that measures 3.94:1 for secondary ink.
   *  - `strong` (0.72) is for the tint behind a full-width caption block or a sheet
   *    handle area, where the scrim itself is the surface.
   *
   * Additive: `top`/`bottom`/`edge` above keep working and are not re-pointed at these
   * levels in this wave. Not device-verified — no device in this environment.
   */
  levels: {
    /** 0.30 — glyph and divider scrims only, never text. */
    chrome: 0.30,
    /** 0.45 — glyph and divider scrims only (2.10:1 for secondary ink). */
    soft: 0.45,
    /** 0.55 — the legacy bottom-edge weight; still not a text ground (3.94:1). */
    medium: 0.55,
    /** 0.60 — the lightest stop body/secondary text may sit on (4.69:1). */
    text: 0.60,
    /** 0.72 — a scrim that is itself the surface under a caption block. */
    strong: 0.72 } } as const;

// ============================================================================
// COIN GRADIENT — 1ZE coin icon gradient
// The signature gold gradient for the OnezeCoinIcon component. Replaces
// hardcoded inline hex values with a single source of truth.
/**
 * @deprecated Coin gradient — has one external consumer (OnezeCoinIcon).
 * Kept for backward compatibility; do not add new uses.
 */
// ============================================================================
export const CoinGradient = {
  start: '#f4d27b',
  end: '#c68a2d' } as const;

// ============================================================================
// ICONOGRAPHY TOKENS (Optical size scale, stroke weights, hit targets)
// ============================================================================
export {
  IconSize,
  IconHitTarget,
  IconOpticalOffset,
  SemanticIconMap,
} from './iconTokens';

export type {
  IconSizeKey,
  IoniconsGlyphName,
  SemanticIconName,
  SemanticIconDef,
  OpticalOffset,
} from './iconTokens';

// ============================================================================
// AVATAR PALETTE — deterministic avatar placeholder fills
// Curated palette of 8 distinct fills (Telegram/WhatsApp pattern). Every fill
// holds ≥4.5:1 against white semibold initials — those initials are text, so
// the 3:1 non-text floor this file previously claimed was the wrong bar, and
// 3 of the 8 fills missed even that (2.03–2.77:1, audit §4.4g / CO-9).
// Measured against AVATAR_INITIALS_TEXT #FFFFFF: #C62828 5.62, #B45309 5.02,
// #2F7D32 5.12, #0369A1 5.93, #4338CA 7.90, #7E22CE 6.98, #BE185D 6.04,
// #0F766E 5.47 — minimum 5.02:1. Hue spread preserved (red→amber→green→
// blue→indigo→purple→pink→teal, 0°/26°/122°/201°/245°/272°/335°/175°) so the
// fills stay distinguishable in a dense chat list. Theme-neutral — identical
// in light and dark mode because the fills are the recognition token, not a
// themed surface.
// ============================================================================
export const AVATAR_PALETTE: readonly string[] = [
  '#C62828', // red
  '#B45309', // amber
  '#2F7D32', // green
  '#0369A1', // blue
  '#4338CA', // indigo
  '#7E22CE', // purple
  '#BE185D', // pink
  '#0F766E', // teal
];


