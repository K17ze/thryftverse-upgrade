import { StyleSheet } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import { Typography, Radius, Space, Stroke, Control, LetterSpacing, DockConstants } from '../../theme/designTokens';
import { SheetChrome } from '../../theme/sheetChrome';
import { TypographyV2 } from '../../theme/typography.v2';

/**
 * Filter-chrome geometry that no shared token owns yet, measured from
 * com.ebay.mobile 6.277.0.3. Both values were decoded with aapt2 from that
 * package's `resources.arsc` and its refinement-panel layouts:
 * - `applyCtaMaxWidth` — the refinement panel's primary Apply CTA
 *   (`search_result_refine_panel_fragment_xp.xml`) declares a 360dp maximum
 *   width. Above that the dock leaves the CTA centred instead of stretching it.
 * - `resetActionSlotWidth` — the panel header's trailing Reset action
 *   (`search_result_filter_*_evolved.xml`) occupies a fixed 114dp slot.
 *
 * These are not `SheetChrome` values: that table owns the sheet host's own
 * geometry (grabber, header cell, 640dp cap), not this panel's dock and header
 * actions. They live here, beside the styles that consume them, so the number
 * and its citation cannot drift apart.
 */
export const FilterChrome = {
  applyCtaMaxWidth: 360,
  resetActionSlotWidth: 114,
} as const;

// Shared stylesheet for the filter sheet and every extracted section
// component. The sheet container itself lives in FilterScreen (it depends on
// window dimensions); everything else is theme-only and lives here so each
// section component renders identically to the original monolith.
export function createFilterStyles(colors: ThemeColors) {
  return StyleSheet.create({
  // This family drew its own grabber — 36 x 5pt, "iOS grabber geometry" — while
  // BottomSheet draws the measured one, so two sheet families disagreed about the
  // same element. The measured one wins: SheetChrome.grabber is 32 x 4 from
  // Pinterest, Depop and eBay's
  // `m3_comp_sheet_bottom_docked_drag_handle_width/height`, and the 20dp below it
  // is their `m3_bottom_sheet_drag_handle_bottom_padding`. SheetChrome is the
  // single owner; a sheet does not redraw the handle from local numbers.
  handleContainer: {
    alignItems: 'center',
    paddingTop: Space.smPlus,
    paddingBottom: SheetChrome.handle.bottomPadding },
  // Fill is set by the header (border in dark, 20% black in light) matching the
  // house BottomSheet.
  handle: {
    width: SheetChrome.grabber.width,
    height: SheetChrome.grabber.height,
    borderRadius: SheetChrome.grabber.borderRadius,
    backgroundColor: colors.borderSubtle },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm },
  headerTitle: { fontSize: TypographyV2.sectionTitle.size, fontFamily: TypographyV2.sectionTitle.fontFamily, color: colors.textPrimary, letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  activeCountBadge: {
    minWidth: Space.lg + 2,
    height: Space.lg + 2,
    borderRadius: Radius.full,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xsSm },
  activeCountBadgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.bold,
    color: colors.textInverse },
  // Transparent 44pt close target — visible shape is the ~22pt glyph only.
  closeBtn: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -Space.sm },
  statusRow: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.smPlus },
  catalogueContext: { flex: 1, gap: Space.xxs },
  statusMeta: {
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  contextActionRow: {
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm },
  contextIdentity: {
    flex: 1,
    minHeight: Control.chromeCompact,
    borderRadius: Radius.lg,
    borderWidth: Stroke.hairline,
    borderColor: colors.border,
    backgroundColor: 'transparent',
    paddingHorizontal: Space.smPlus,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 3 },
  contextText: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },

  // Filter presets — flat canvas, no card container (hairline separators only)
  presetsWrap: {
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    paddingVertical: Space.smPlus,
    paddingHorizontal: 0,
    borderRadius: Radius.none,
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderColor: 'transparent',
    borderTopWidth: Stroke.hairline,
    borderTopColor: colors.border,
    borderBottomWidth: Stroke.hairline,
    borderBottomColor: colors.border },
  presetsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.sm },
  presetsLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase' },
  presetsSaveLink: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.brand },
  presetsScroll: {
    gap: Space.sm },
  presetChipWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderRadius: Radius.full,
    borderWidth: Stroke.hairline,
    borderColor: colors.border,
    minHeight: Control.chrome,
    paddingHorizontal: Space.smPlus },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm },
  presetChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary,
    maxWidth: Space.xxl + Space.xxl + Space.lg },
  presetRemoveBtn: {
    width: Space.lg + Space.xs,
    height: Space.lg + Space.xs,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: Space.xs },
  presetInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  presetInput: {
    flex: 1,
    height: Space.xl + Space.xs + 2,
    borderRadius: Radius.lg,
    borderWidth: Stroke.hairline,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: Space.md,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  presetSaveBtn: {
    width: Space.xl + Space.xs + 2,
    height: Space.xl + Space.xs + 2,
    borderRadius: Radius.lg,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center' },
  presetSaveBtnDisabled: {
    opacity: 0.4 },
  presetCancelBtn: {
    width: Space.xl + Space.xs + 2,
    height: Space.xl + Space.xs + 2,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center' },
  presetsEmptyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md + 2,
    borderRadius: Radius.none,
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderColor: 'transparent' },
  presetsEmptyCtaText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.brand },

  syncRetryBanner: {
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    backgroundColor: colors.surface },
  syncRetryBtn: {
    backgroundColor: colors.surface },

  // Bottom padding clears the floating action dock so the last section is
  // never obscured at the resting detent.
  scrollContent: { paddingTop: Space.xs, paddingBottom: DockConstants.singleActionHeight },
  loadingStateWrap: {
    paddingHorizontal: Space.md,
    gap: Space.xl + 2 },
  loadingSection: {
    gap: Space.sm },
  loadingRowsWrap: {
    gap: Space.lg + Space.xs,
    paddingVertical: Space.sm },

  sectionHeading: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    paddingHorizontal: Space.md,
    marginBottom: 0,
    letterSpacing: TypographyV2.body.letterSpacing },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Space.xsSm,
    flex: 1 },
  collapsibleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: Space.md,
    paddingVertical: Space.md,
    minHeight: Control.row },
  sectionHeaderValue: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  sectionHeaderMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  sectionCountBadge: {
    minWidth: Space.md + 2,
    height: Space.md + 2,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xs },
  sectionCountBadgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.bold,
    color: colors.textSecondary },
  seeAllRow: {
    paddingHorizontal: Space.md,
    minHeight: Control.row,
    justifyContent: 'center' },
  // Inline facet search — the refinement panel's one-line search field under a
  // section header (leading search glyph, clear action). Shared by the brand
  // section and the size section; the key names keep their original `brand`
  // prefix because FilterBrandSection is the older consumer.
  brandSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    height: Space.xl + Space.xs + 2,
    borderRadius: Radius.lg,
    borderWidth: Stroke.hairline,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: Space.md },
  brandSearchIcon: { marginRight: Space.sm },
  brandSearchInput: {
    flex: 1,
    height: '100%',
    padding: 0,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  // The quiet-action colour grammar (transparent fill, transparent stroke,
  // brand ink) is owned by AppButton's `tertiary` variant (wave 91) — these
  // two keep only the genuinely local geometry: the compact rung beside a
  // dense field. The radius normalises to the sm rung's (12) for both, which
  // is what `brandSearchClear` already drew; `seeAllBtn` used to hand-roll a
  // 16 beside it — one role, one radius.
  brandSearchClear: {
    minHeight: Control.chromeCompact,
    paddingHorizontal: Space.sm },
  seeAllBtn: {
    minHeight: Control.chromeCompact,
    paddingHorizontal: Space.sm },

  emptySectionText: {
    paddingHorizontal: Space.md,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    fontStyle: 'italic' },

  // ── Option rows / quiet grid cells (FilterOptionRow) ──
  // The sheet's single option grammar: hairline-separated rows, label as the
  // object, brand check (radio) or hairline checkbox square (multi). No
  // fills, no pills, no boxed options.
  optionList: {
    marginHorizontal: Space.md,
    borderTopWidth: Stroke.hairline,
    borderTopColor: colors.border },
  optionGridRow: { flexDirection: 'row' },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    // eBay names its refine row outright: `best_offer_simple_refine_item_height` =
    // 56dp in com.ebay.mobile 6.277.0.3's decoded resource table. This row borrowed
    // the 48dp settings floor; a filter option carries a control plus a count, which
    // is why the reference draws it taller.
    minHeight: SheetChrome.refineRow.minHeight,
    paddingVertical: Space.xs },
  optionCell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    minHeight: SheetChrome.refineRow.minHeight,
    paddingVertical: Space.xs,
    paddingRight: Space.sm },
  optionDivider: {
    borderBottomWidth: Stroke.hairline,
    borderBottomColor: colors.border },
  optionCellDivider: {
    borderLeftWidth: Stroke.hairline,
    borderLeftColor: colors.border,
    paddingLeft: Space.md },
  optionText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  optionTextSelected: { fontFamily: TypographyV2.bodyStrong.fontFamily },
  // Dynamic facet count — quiet trailing meta on the option row, the
  // refinement panel's Caption1 text_result_count. Plain parentheses, no
  // fill: the number informs, it doesn't badge.
  optionCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  optionCheckSlot: {
    width: Space.lg,
    alignItems: 'flex-end' },
  optionCheckbox: {
    width: Space.lg - 2,
    height: Space.lg - 2,
    borderRadius: Radius.sm,
    borderWidth: Stroke.hairline,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center' },
  optionCheckboxSelected: { borderColor: colors.brand },
  optionQuietAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    marginHorizontal: Space.md,
    marginTop: Space.smPlus,
    minHeight: Control.row },
  optionQuietActionText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.brand },

  // ── Facet stack (FacetStack) ──
  // The separator row grammar the container owns (VNT-041: nine `filter_cell`
  // includes divided by the stack's own divider type and spacer; DEP-048:
  // separators `style="@style/Divider"` `marginTop=8dp` `marginHorizontal=
  // keyline`). Eight dp above the hairline, keyline at the sides; the space
  // below the line is the next facet's own header padding — a facet never
  // pads a boundary of its own. The old `sectionDivider` (14 pt above and
  // below, hand-inserted seven times by the screen) is retired with this.
  facetSeparator: {
    height: Stroke.hairline,
    backgroundColor: colors.border,
    marginTop: Space.sm,
    marginHorizontal: Space.md },
  // A lone facet row — a single boolean like "Open to offers" — shares the
  // keyline inset every section gives its option list.
  facetRowWrap: {
    marginHorizontal: Space.md },

  // Floating action dock — rendered outside the sheet's transformed view,
  // pinned to the screen's bottom edge by FilterScreen's dock wrapper. The
  // sheet surface and dock share one material (surfaceElevated); separation
  // is a single hairline, not a second fill.
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    // The eBay refinement panel's Apply CTA is capped at 360dp wide; below that
    // cap it is the full dock width, and above it the dock centres what is left
    // over instead of pinning the button to one edge.
    justifyContent: 'center',
    paddingHorizontal: Space.md,
    paddingTop: Space.md - 2,
    paddingBottom: Space.md,
    backgroundColor: colors.surfaceElevated,
    borderTopWidth: Stroke.hairline,
    borderTopColor: colors.border },
  applyBtn: {
    flex: 1,
    // `search_result_refine_panel_fragment_xp.xml` (com.ebay.mobile 6.277.0.3,
    // aapt2-decoded): the panel's primary Apply CTA declares a 360dp maximum
    // width. Named in FilterChrome, never typed here at the point of drawing.
    maxWidth: FilterChrome.applyCtaMaxWidth,
    minHeight: Space.xxl + Space.xs,
    borderRadius: Radius.xl },
  applyBtnDisabled: { opacity: 0.6 },
  applyBtnText: {
    color: colors.textPrimary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: LetterSpacing.wide },
  applyBtnTextDisabled: { color: colors.textMuted },

  // ── Price range ──
  // The field itself moved to the shared price component
  // (`components/ui/PriceInput` — one component across filter entry, offer
  // composer and buyout entry, per VNT-043/044); only the range's own layout
  // (labels, the dash between bounds) lives here now. The old `priceInputShell`
  // composed its height as `Space.xxl - Space.xs`; the shared component
  // declares `Control.hit` instead, and that arithmetic site left the gate tree.
  priceRangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    gap: Space.sm },
  priceInputWrap: { flex: 1 },
  priceInputLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginBottom: Space.xs },
  priceRangeDash: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    marginTop: Space.mdLg },
  // Per-facet clear — the refinement panel's section-level Reset affordance
  // (search_result_filter_custom_price_evolved reset_button): a quiet text
  // action, never a contained button.
  priceClearRow: {
    paddingHorizontal: Space.md,
    marginTop: Space.sm,
    minHeight: Control.chromeCompact,
    justifyContent: 'center',
    alignSelf: 'flex-start' },
  priceClearText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.brand },
  priceRangeError: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText,
    paddingHorizontal: Space.md,
    marginTop: Space.sm },
  // ── Price distribution histogram ──
  // The web slider draws the endpoint's buckets as thin bars rising above
  // its track (the eBay SRP price grammar, web RangeSlider). This sheet has
  // no slider, so the same read draws as one quiet strip above the min/max
  // fields: one muted bar per bucket, 1pt gaps (the web's 1px gutter — a
  // geometry fact, not a spacing token), the tallest bucket full height, a
  // zero-count gap drawing nothing and a non-zero bucket keeping a visible
  // sliver so sparse tails don't vanish.
  priceHistogramRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 24,
    gap: 1,
    paddingHorizontal: Space.md,
    marginBottom: Space.sm },
  priceHistogramBar: {
    flex: 1 },

  // ── Applied-selection rail (FilterAppliedRail) ──
  // The selected-refinements strip: one hairline chip per draft selection
  // with per-facet removal, trailing quiet "Clear all" — mirrors the
  // preset-chip grammar so the sheet keeps one chip vocabulary.
  appliedRail: {
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    paddingBottom: Space.smPlus },
  appliedRailScroll: {
    gap: Space.sm,
    alignItems: 'center',
    paddingRight: Space.md },
  appliedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    minHeight: Space.xl,
    paddingLeft: Space.smPlus,
    paddingRight: Space.xs,
    borderRadius: Radius.full,
    borderWidth: Stroke.hairline,
    borderColor: colors.border },
  appliedChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary,
    maxWidth: Space.xxl * 4 },
  appliedChipRemove: {
    width: Space.lg + Space.xs,
    height: Space.lg + Space.xs,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  appliedClearAll: {
    minHeight: Space.xl,
    justifyContent: 'center',
    paddingHorizontal: Space.xsSm },
  appliedClearAllText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.brand },

  // Header "Clear all" — the refinement panel's header-level Reset: a quiet
  // text action beside the close target, never a second contained button.
  // `search_result_filter_*_evolved.xml` (com.ebay.mobile 6.277.0.3, aapt2)
  // gives the panel header's trailing Reset action a fixed 114dp slot. Ours is
  // text-only at 12pt, so the slot is fixed while the ink stays quiet: the
  // label centres inside the measured width rather than the action being
  // padded out with hit-slop it does not need.
  headerClearBtn: {
    width: FilterChrome.resetActionSlotWidth,
    minHeight: Control.chromeCompact,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.sm },
  headerClearText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.brand },
  headerClearTextDisabled: { color: colors.textMuted } });
}

export type FilterStyles = ReturnType<typeof createFilterStyles>;
