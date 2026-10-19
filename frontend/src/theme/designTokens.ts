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
export { FontFamily, FontFamilySerif };



export const FontSize = {
  /** Legacy alias. 10 is below the declared type floor (see typography.v2.ts); the
   *  smallest size any reference app ships as UI type is 12 in the disciplined ladders. */
  micro: 12,
  caption: 12,
  body: 15,
  bodyLarge: 16,
  title: 21,
  heading: 30,
  display: 40,
  hero: 56,
  giant: 72 } as const;

export const LetterSpacing = {
  tight: -0.42,
  normal: 0,
  wide: 0.12,
  caps: 0.82 } as const;

// ============================================================================
// SEMANTIC TYPOGRAPHY — Editorial type scale
// One weight delta is normally enough to express hierarchy.
// Prices and financial quantities use tabular figures (see Numeric below).
// ============================================================================
/**
 * @deprecated Use `TypographyV2` from `./typography.v2` — it is the canonical
 * semantic type contract. `Type` is a backward-compatibility alias kept during
 * migration: every role that exists in both maps resolves to identical
 * size/lineHeight/weight/letterSpacing (aligned under defect F04). Legacy-only
 * keys (`title`, `subtitle`, `bodyLarge`, `price`, `metaElevated`, …) are
 * semantic aliases mapped via `LEGACY_TO_V2_MAP` in typography.v2.ts.
 * Do not add new roles here — add them to `TypographyV2`.
 */
export const Type = {
  // ── Display / campaign ──
  /** 32/38/700 — Auth hero, empty state titles, rare campaign statement (mirrors TypographyV2.display) */
  display: { size: 32, lineHeight: 38, weight: '700', letterSpacing: -0.5 },
  /** 28/34/700 — Hero campaign statements, splash headlines (mirrors TypographyV2.hero) */
  hero: { size: 28, lineHeight: 34, weight: '700', letterSpacing: -0.5 },

  // ── Screen identity ──
  /** 24/32/700 — Hero titles, screen headers, profile names (mirrors TypographyV2.screenTitle) */
  title: { size: 24, lineHeight: 32, weight: '700', letterSpacing: -0.6 },
  /** 24/32/700 — Semantic alias: screen identity (mirrors TypographyV2.screenTitle) */
  screenTitle: { size: 24, lineHeight: 32, weight: '700', letterSpacing: -0.6 },

  // ── Section / item titles ──
  /** 16/24/600 — Section titles, card headers, product names, feed item titles (mirrors TypographyV2.sectionTitle) */
  heading: { size: 16, lineHeight: 24, weight: '600', letterSpacing: -0.4 },
  /** 16/24/600 — Section titles, card headers, product names */
  subtitle: { size: 16, lineHeight: 24, weight: '600', letterSpacing: -0.4 },
  /** 16/24/600 — Semantic alias: major section (maps to subtitle) */
  sectionTitle: { size: 16, lineHeight: 24, weight: '600', letterSpacing: -0.4 },
  /** 18/24/600 — Product/person/conversation title in lists */
  itemTitle: { size: 18, lineHeight: 24, weight: '600', letterSpacing: -0.3 },

  // ── Body ──
  /** 14/20/400 — Body text, descriptions, general content */
  body: { size: 14, lineHeight: 20, weight: '400', letterSpacing: -0.2 },
  /** 15/21/600 — Strong body, picker values, emphasized descriptions */
  bodyEmphasis: { size: 15, lineHeight: 21, weight: '600', letterSpacing: 0 },
  /** 15/21/600 — Semantic alias: emphasized body (maps to bodyEmphasis) */
  bodyStrong: { size: 15, lineHeight: 21, weight: '600', letterSpacing: 0 },
  /** 16/22/700 — Card price hero, emphasized numeric values */
  bodyLarge: { size: 16, lineHeight: 22, weight: '700', letterSpacing: -0.2 },

  // ── Price / financial ──
  /** 14/20/600 — Button text, emphasized content, compact prices (LEGACY — prefer priceList for actual prices) */
  price: { size: 14, lineHeight: 20, weight: '600', letterSpacing: -0.2 },
  /** 20/24/700 — Prices in lists, totals */
  priceList: { size: 20, lineHeight: 24, weight: '700', letterSpacing: -0.3 },
  /** 28/32/700 — Hero prices, checkout totals */
  priceLarge: { size: 28, lineHeight: 32, weight: '700', letterSpacing: -0.5 },
  /** 28/32/700 — Semantic alias: PDP/checkout total (maps to priceLarge) */
  priceHero: { size: 28, lineHeight: 32, weight: '700', letterSpacing: -0.5 },

  // ── Caption / metadata ──
  /** 12/16/400 — Captions, metadata, timestamps, hints (mirrors TypographyV2.caption) */
  caption: { size: 12, lineHeight: 16, weight: '400', letterSpacing: 0.1 },
  /** 13/18/500 — Metadata, timestamps, hints (elevated) (mirrors TypographyV2.captionElevated) */
  captionElevated: { size: 13, lineHeight: 18, weight: '500', letterSpacing: 0 },
  /** 12/16/500 — Small metadata, seller handles */
  meta: { size: 12, lineHeight: 16, weight: '500', letterSpacing: 0.15 },
  /** 12/16/600 — Labels, badges, section headers (elevated) */
  metaElevated: { size: 12, lineHeight: 16, weight: '600', letterSpacing: 0.5 },
  /** 12/16/600 — Semantic alias: controls/field labels (maps to metaElevated) */
  label: { size: 12, lineHeight: 16, weight: '600', letterSpacing: 0.5 },

  // ── Numeric metadata ──
  /** 13/18/600 — Bids, quantities, P&L (tabular figures via Numeric.numericMeta) */
  numericMeta: { size: 13, lineHeight: 18, weight: '600', letterSpacing: 0 } } as const satisfies Record<string, TypeStyle>;

// REMOVED (to reduce visual chaos):
// - captionEmphasis (merged into caption or price)
// - bodyEmphasis (merged into price)
// - headline (renamed to subtitle)
// - title3, title2, title1 (consolidated to title only)
// - Multiple letterSpacing values (standardized)

// ============================================================================
// BACKWARD-COMPATIBLE TYPOGRAPHY RE-EXPORT (Phase 0 Migration)
// Use FontFamily / Type / FontSize directly in new code.
// ============================================================================
export const Typography = {
  family: FontFamily,
  size: FontSize,
  tracking: LetterSpacing } as const;

/**
 * @deprecated Use `Type` tokens + `FontFamily` directly. TypeStyles is kept
 * only for backward compatibility and now mirrors `Type` values exactly.
 * Do not add new variants here — use `Type` instead.
 */
export const TypeStyles: { [key: string]: import('react-native').TextStyle } = {
  display: {
    fontFamily: FontFamily.bold,
    fontSize: TypographyV2.display.size,
    letterSpacing: TypographyV2.display.letterSpacing,
    lineHeight: TypographyV2.display.lineHeight },
  hero: {
    fontFamily: FontFamily.bold,
    fontSize: TypographyV2.hero.size,
    letterSpacing: TypographyV2.hero.letterSpacing,
    lineHeight: TypographyV2.hero.lineHeight },
  heading: {
    fontFamily: FontFamily.bold,
    fontSize: TypographyV2.sectionTitle.size,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    lineHeight: TypographyV2.sectionTitle.lineHeight },
  title: {
    fontFamily: FontFamily.bold,
    fontSize: TypographyV2.screenTitle.size,
    letterSpacing: TypographyV2.screenTitle.letterSpacing,
    lineHeight: TypographyV2.screenTitle.lineHeight },
  body: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.body.size,
    letterSpacing: TypographyV2.body.letterSpacing,
    lineHeight: TypographyV2.body.lineHeight },
  bodyEmphasis: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    lineHeight: TypographyV2.bodyStrong.lineHeight },
  bodyStrong: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    lineHeight: TypographyV2.bodyStrong.lineHeight },
  caption: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.caption.size,
    letterSpacing: TypographyV2.caption.letterSpacing,
    lineHeight: TypographyV2.caption.lineHeight },
  metadata: {
    fontFamily: FontFamily.medium,
    fontSize: TypographyV2.meta.size,
    letterSpacing: TypographyV2.meta.letterSpacing,
    lineHeight: TypographyV2.meta.lineHeight },
  overline: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.label.size,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
    lineHeight: TypographyV2.label.lineHeight },
  button: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    letterSpacing: 0,
    lineHeight: TypographyV2.bodyStrong.lineHeight } };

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
  /** Modal — bottom sheets, dialogs. Clear material separation. */
  modal: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 22,
    elevation: 12 } } as const satisfies Record<string, ShadowConfig>;

// ============================================================================
// LAYOUT CONSTANTS
// ============================================================================
import { Dimensions } from 'react-native';


import { TypographyV2 } from '../theme/typography.v2';

export const Layout = {
  get screenWidth() { return Dimensions.get('window').width; },
  get screenHeight() { return Dimensions.get('window').height; },
  /** 2-column masonry grid item width with 16px gaps */
  get gridItemWidth() { return (Dimensions.get('window').width - Space.md * 3) / 2; },
  /** Full width minus padding */
  get contentWidth() { return Dimensions.get('window').width - Space.md * 2; },
  /** Standard grid configuration */
  gridColumns: 2,
  gridGap: Space.sm };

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
  /** Primary button height per Design.md button-primary spec (52px) */
  primaryButtonHeight: 52,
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
  chartHeroMinHeight: 220 } as const;

// ============================================================================
// NUMERIC TYPOGRAPHY — tabular figures for all 1ZE values
// Inter supports tnum via fontVariant: ['tabular-nums'] — no new font needed.
// Every 1ZE amount, unit count, percentage, P&L uses a Numeric.* style.
// ============================================================================
export const Numeric = {
  // Prices in lists, totals
  price: {
    ...Type.price,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
    fontFeatureSettings: '"tnum" 1, "lnum" 1' },
  // Elevated price (20/24/700)
  priceList: {
    ...Type.priceList,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  // Hero price (28/32/700)
  priceLarge: {
    ...Type.priceLarge,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  // Hero portfolio / wallet value (32/38/700)
  display: {
    ...Type.display,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  // Numeric metadata — bids, quantities, P&L (13/18/600)
  numericMeta: {
    ...Type.numericMeta,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] },
  // Order book, depth, stats grids — compact mono feel
  mono: {
    size: 13,
    lineHeight: 18,
    weight: '500' as const,
    letterSpacing: 0,
    fontVariant: ['tabular-nums'] as ['tabular-nums'] } } as const;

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

export const Stroke = {
  /** Subtle separators and grouped-list hairlines. */
  hairline: 0.5,
  /** Fields and intentionally outlined controls. One point is what the references
   *  write for an outline: Depop's circular-border drawable points its stroke at
   *  @dimen/space_1dp, 1dp is the dominant named stroke width in Pinterest's table
   *  (193 entries), and eBay's are written as 1px hairlines - one device pixel,
   *  deliberately thinner than a dp. Nothing in between: 1.5pt is in no grammar,
   *  and a 1.5pt ring beside a 1pt field outline is the kind of near-miss that
   *  makes an interface read as assembled rather than designed. */
  standard: 1,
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
// THUMBNAIL & AVATAR SIZES — canonical dimensions for card media and identity
// Replaces hardcoded IMAGE_SIZE / AVATAR_SIZE in flagship primitives (audit M16).
// ============================================================================
export const ThumbSize = {
  /** 40px — sticky dock anchor thumbnail */
  dock: 40,
  /** 64px — compact list row thumbnail */
  sm: 64,
  /** 72px — standard list row thumbnail (order cards, asset cards) */
  md: 72,
  /** 80px — large list row thumbnail (asset cards) */
  lg: 80 } as const;

export const AvatarSize = {
  /** 24px — inline metadata avatar (comment rows, chat list) */
  inline: 24,
  /** 32px — compact avatar (notification rows) */
  sm: 32,
  /** 40px — standard list avatar (chat list, seller row) */
  md: 40,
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
export const PressScale = {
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
  /** Grid gap between masonry columns */
  gridGap: Space.smMd,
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
  /** Compact cover height — used by MyProfileScreen (slightly shorter for own profile) */
  coverHeightCompact: 152,
  /** Skeleton cover height — matches coverHeight for no-shift loading */
  coverHeightSkeleton: 160,
  /** Edit preview cover height — smaller for edit profile sheet */
  coverHeightEdit: 120,
  /** States cover height — for error/unavailable state canvas */
  coverHeightStates: 168,
  /** Standard avatar size — used by ProfileHero (seam-row composition) */
  avatarStandard: 88,
  /** Identity hero avatar — used by MyProfileIdentityHero */
  avatarIdentity: 84,
  /** Public identity avatar — used by PublicProfileIdentityHero */
  avatarPublic: 88,
  /** Edit preview avatar — smaller for edit profile sheet */
  avatarEdit: 76,
  /** Skeleton avatar — matches the rendered seam avatar (Depop avatar_large / profile_image_large_size = 100dp) */
  avatarSkeleton: 100,
  /** Avatar overlap into cover — half the rendered 100pt seam avatar */
  avatarOverlap: 50,
  /** Stats row height in seam composition */
  statsRowHeight: 44,
  /** Tab rail height (44pt touch target per AGENTS.md §13) */
  tabRailHeight: 44,
  /** Utility rail item size */
  utilityRailItem: 56,
  /** Co-Own portfolio preview card height */
  portfolioPreviewHeight: 72 } as const;

// ============================================================================
// SEARCH LAYOUT GEOMETRY — Search and explore surfaces
// ============================================================================
export const SearchLayout = {
  /** Search bar height (44pt touch target + internal padding) */
  searchBarHeight: 48,
  /** Search bar border radius */
  searchBarRadius: Radius.lg,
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
    locations: [0, 1] } } as const;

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
  IconStroke,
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
// Curated palette of 8 distinct, high-saturation fills (Telegram/WhatsApp
// pattern). All are readable with white semibold initials on top (≥3:1
// contrast). Chosen to be distinguishable in a dense chat list (hue spread
// ~45°). Theme-neutral — identical in light and dark mode because the fills
// are the recognition token, not a themed surface.
// ============================================================================
export const AVATAR_PALETTE: readonly string[] = [
  '#E5484D', // red
  '#F5A623', // amber
  '#46A758', // green
  '#0EA5E9', // sky
  '#6366F1', // indigo
  '#A855F7', // purple
  '#EC4899', // pink
  '#14B8A6', // teal
];


