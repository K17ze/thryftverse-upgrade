/**
 * Sell-form surface styles — static layout geometry plus the themed colour
 * overlay, extracted verbatim from SellScreen. Follows the same convention
 * as components/listing/editListingStyles.ts: section components import
 * `sellFormStyles` and `useSellFormThemedStyles` directly instead of
 * receiving a themed bag through props.
 */
import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { FieldGeometry, Space, Radius, FontFamily, Control, Stroke} from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';

export const sellFormStyles = StyleSheet.create({
  root: {
    flex: 1 },

  /* -- nav header -- */
  navHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth },
  navTitle: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.priceList.letterSpacing },
  navDraftStatus: {
    minWidth: Space.xlXxl,
    alignItems: 'flex-end' },
  navDraftSavedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs },
  navDraftText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold },

  /* -- seller momentum (Depop listing-screen grammar, OBSERVED via REA) -- */
  momentumRow: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm },
  momentumText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular },

  /* -- scroll -- */
  scroll: {
    flex: 1 },
  scrollContent: {
    paddingBottom: Space.md },

  /* -- sections -- */
  autofillCard: {
    marginHorizontal: Space.md,
    marginTop: Space.sm,
    padding: Space.md,
    borderRadius: RadiusRoleValue.contentBlock,
    borderWidth: 0 },
  autofillHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    marginBottom: Space.xs },
  autofillTitle: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  autofillDesc: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginBottom: Space.sm },
  autofillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.xsSm,
    borderBottomWidth: Stroke.hairline },
  autofillRowLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    textTransform: 'uppercase',
    letterSpacing: TypographyV2.label.letterSpacing },
  autofillRowValue: {
    flex: 1,
    marginLeft: Space.sm,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textAlign: 'right' },
  autofillChipLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    textTransform: 'uppercase',
    letterSpacing: TypographyV2.label.letterSpacing },
  autofillChipValue: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xs },
  autofillApplyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    borderWidth: 0,
    alignSelf: 'flex-start',
    marginTop: Space.xs },
  autofillApplyText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing },
  /* Section spacing 24pt (Space.lg). Section heading is a restrained eyebrow. */
  sectionGroup: {
    paddingTop: Space.lg,
    paddingHorizontal: Space.md },
  sectionHeading: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: FontFamily.bold,
    textTransform: 'uppercase',
    letterSpacing: TypographyV2.label.letterSpacing,
    marginBottom: Space.sm },

  /* -- fields -- */
  /* Field spacing 16pt: paddingVertical 8 + hairline marginTop 8 = 16pt rhythm. */
  fieldGroup: {
    paddingVertical: Space.sm },
  /* Labels: TypographyV2.bodyStrong — clear, legible, heavier than input text. */
  fieldLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    marginBottom: Space.xs },
  /* Inputs: TypographyV2.body — comfortable reading weight. */
  fieldInput: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.body.letterSpacing,
    paddingVertical: Space.sm,
    paddingHorizontal: 0,
    minHeight: Control.row + Space.sm },
  fieldInputMultiline: {
    // Three lines of body inside the Space.sm padding `fieldInput` already gives this field. The extra
    // `paddingTop: Space.sm` this block carried padded the same edge twice, which is why the field's height could
    // not be read from its own declaration.
    minHeight: FieldGeometry.multiline(3, TypographyV2.body, Space.sm),
    textAlignVertical: 'top' },
  /* Hints: TypographyV2.meta — supportive but recessed. */
  fieldHelper: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xs },
  fieldError: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    marginTop: Space.xs },
  charCount: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xs,
    textAlign: 'right' },
  hairline: {
    height: StyleSheet.hairlineWidth,
    marginTop: Space.sm },

  /* -- picker rows -- */
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm,
    minHeight: Control.row + Space.sm },
  pickerRowInner: {
    flex: 1 },
  pickerValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.body.letterSpacing },
  pickerPlaceholder: {},
  /* Whole-field mute for a disabled input block (offer floor while offers
     are off) — dims label, input and helper as one unit. */
  fieldMuted: {
    opacity: 0.45 },

  /* -- price input -- */
  /* The price field is the financial center of the listing — larger
     currency symbol matches the input size for visual cohesion. */
  priceInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Space.sm,
    minHeight: Control.row + Space.sm },
  currencySymbol: {
    fontSize: TypographyV2.priceHero.size,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
    marginRight: Space.xsSm },
  priceInput: {
    fontSize: TypographyV2.priceHero.size,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
    minWidth: Space.xxl + Space.lg + Space.sm,
    padding: 0 },
  discountPreview: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    marginTop: Space.xs },
  soldCompsHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xs,
    paddingVertical: Space.xs },
  soldCompsText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    flex: 1,
    fontVariant: ['tabular-nums'] },
  soldCompsAction: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold },

  /* -- toggles -- */
  toggleRow: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.xs },
  togglePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: Control.hit },
  togglePillActive: {},
  toggleText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium },
  toggleTextActive: {
    fontFamily: FontFamily.bold },

  /* -- co-own auth photos -- */
  authPhotoRow: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.sm },
  authThumb: {
    width: Space.xxl + Space.xs,
    height: Space.xxl + Space.xs,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    overflow: 'hidden' },
  authThumbImage: {
    width: Space.xxl + Space.xs,
    height: Space.xxl + Space.xs },
  authThumbRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.full },
  authAddBtn: {
    width: Space.xxl + Space.xs,
    height: Space.xxl + Space.xs,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    borderWidth: Stroke.standard,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center' },

  /* -- inline error -- */
  inlineErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  inlineErrorText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold },

  /* -- compact review summary (auction/co_own) -- */
  /* Per audit 04 P1: compact review state before publish for high-value
     formats. Flat inline — no card chrome (§4 surface budget). */
  reviewSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 1,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  reviewSummaryText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing },

  /* -- price suggestion block -- */
  priceSuggestionBlock: {
    marginTop: Space.xs,
    gap: 0 },

  /* -- seller proceeds estimate -- */
  /* Per audit 04 P1: seller-proceeds preview beside price.
     Flat inline row — no card chrome (§4 surface budget).
     The amount uses priceList weight to read as a financial figure. */
  proceedsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm,
    marginTop: Space.xs },
  proceedsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 1 },
  proceedsLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.medium,
    marginTop: 0 },
  proceedsRight: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs },
  proceedsAmount: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'] },
  proceedsFeeHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    marginTop: 0 },

  /* -- field validation -- */
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.xs },
  fieldRequiredHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing },

  /* -- contextual hints (field-specific, not a dashboard) -- */
  contextualHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 1,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs },
  contextualHintText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing },

  /* -- category-aware completeness indicator (flat inline) -- */
  completenessRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs + 1,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  completenessTextWrap: {
    flex: 1,
    gap: Space.xxs },
  completenessLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing },
  completenessHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing },

  /* -- shipping summary row + bottom sheet -- */
  shippingSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Space.smMd,
    paddingHorizontal: Space.md,
    minHeight: Control.row,
    borderBottomWidth: StyleSheet.hairlineWidth },
  shippingSummaryLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    marginBottom: Space.xxs },
  /* The published contract, stacked in reading order: what is charged, how it
     is posted, what happens on a return. */
  shippingSummaryCopy: {
    flex: 1,
    gap: Space.xxs },
  shippingSummaryValue: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.meta.lineHeight },
  /* -- draft hint (flat inline) -- */
  draftHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 1,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xsSm },
  draftHintText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing },

  /* -- quick actions row (transparent targets, no chrome) -- */
  sellQuickActions: {
    flexDirection: 'row',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    gap: Space.xs },
  sellQuickAction: {
    flex: 1,
    alignItems: 'center',
    gap: Space.xxs,
    paddingVertical: Space.sm,
    minHeight: Control.row,
    justifyContent: 'center' },
  sellQuickActionLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing } });

export type SellFormThemedStyles = ReturnType<typeof useSellFormThemedStyles>;

/**
 * Theme-aware colour overlays for `sellFormStyles`. The static sheet carries
 * only non-colour geometry; every colour comes from here so the surface
 * stays dark-mode compatible. Extracted verbatim from the screen's `themed`
 * memo.
 */
export function useSellFormThemedStyles() {
  const { colors } = useAppTheme();
  return useMemo(() => ({
    root: { backgroundColor: colors.background },
    navHeader: { borderBottomColor: colors.border, backgroundColor: colors.background },
    navTitle: { color: colors.textPrimary },
    navDraftText: { color: colors.textMuted },
    autofillDesc: { color: colors.textMuted },
    autofillApplyText: { color: colors.brand },
    sectionHeading: { color: colors.textSecondary },
    fieldLabel: { color: colors.textMuted },
    fieldInput: { color: colors.textPrimary },
    fieldHelper: { color: colors.textMuted },
    fieldError: { color: colors.dangerText },
    charCount: { color: colors.textMuted },
    hairline: { backgroundColor: colors.border },
    pickerValue: { color: colors.textPrimary },
    pickerPlaceholder: { color: colors.textMuted },
    currencySymbol: { color: colors.textMuted },
    priceInput: { color: colors.textPrimary },
    discountPreview: { color: colors.dangerText },
    soldCompsText: { color: colors.textMuted },
    soldCompsAction: { color: colors.brand },
    togglePill: { backgroundColor: colors.surface, borderColor: colors.border },
    togglePillActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    toggleText: { color: colors.textPrimary },
    toggleTextActive: { color: colors.textInverse },
    authThumb: { backgroundColor: colors.surfaceAlt },
    authAddBtn: { borderColor: colors.border, backgroundColor: colors.surface },
    inlineErrorText: { color: colors.dangerText },
    priceSuggestion: { color: colors.brand },
    priceMarketHigh: { color: colors.warningText },
    priceMarketLow: { color: colors.textMuted },
    priceMarketGood: { color: colors.successText },
    priceNoCompsHint: { color: colors.textMuted },
    charCountWarn: { color: colors.warningText },
    fieldRequiredHint: { color: colors.textMuted },
    autofillCard: { backgroundColor: colors.brandSubtle },
    autofillTitle: { color: colors.textPrimary },
    autofillChipLabel: { color: colors.textMuted },
    autofillChipValue: { color: colors.textPrimary },
    autofillApplyBtn: { borderColor: colors.brandBorder, backgroundColor: colors.brandSubtle } }), [colors]);
}
