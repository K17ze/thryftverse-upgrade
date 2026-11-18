import { StyleSheet } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

/**
 * Geometry for the shared price component (wave-34 item 6).
 *
 * Vinted runs every price entry — filter price entry (`filter_price_layout`),
 * price suggestion (`fragment_price_suggestion`) and the pricing-details
 * surfaces (`bottom_sheet_pricing_details` / `container_pricing_details`) —
 * through ONE view class, `VintedPriceInputView` (VNT-043/044, candidate row 6).
 * Depop draws the same conclusion from the other side: offer entry is text
 * entry (DEP-035), and the price facet's field carries its currency symbol
 * inside the field at all times (DEP-048 `showCurrencySymbolAlways`).
 *
 * This file is the single owner of that geometry. Two grammars, one family:
 * - `field` — the bounded entry (filter min/max, buyout offer): 44 pt declared
 *   box, hairline border, currency glyph inside. Replaces the old
 *   `Space.xxl - Space.xs` composition that computed 44 out of two rungs; the
 *   box is now declared as `Control.hit`, the number the reference floors name.
 * - `amount` — the dominant entry (offer composer): the amount is the visual
 *   object at the `priceEntry` money role (eBay's 46sp ceiling rung — the
 *   documented stand-in for its 52sp offer input, EBAY-004/009), hairline
 *   underline, currency glyph at the fixed 24sp `screenTitle` step.
 *   Same text behaviour and tabular figures as the field.
 */
export function createPriceStyles(colors: ThemeColors) {
  return StyleSheet.create({
    fieldShell: {
      // Declared box, not composed: the entry target is `Control.hit` (44 pt).
      height: Control.hit,
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: Stroke.hairline,
      borderColor: colors.border,
      borderRadius: Radius.md,
      paddingHorizontal: Space.md,
      gap: Space.xsSm,
      backgroundColor: colors.background },
    fieldCurrency: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted },
    fieldInput: {
      flex: 1,
      height: '100%',
      padding: 0,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      // Money edits are tabular: digits keep their width as the value changes.
      fontVariant: ['tabular-nums'] },

    amountRow: {
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomWidth: Stroke.emphasis,
      paddingBottom: Space.xs },
    amountCurrency: {
      // `best_offer_field_currency_text_size` = 24sp — the mark is its own
      // role at the ladder's screenTitle step and never scales with the
      // amount beside it (the same split MakeOfferSheet's OFFER_CURRENCY_ROLE
      // documents).
      fontSize: TypographyV2.screenTitle.size,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      color: colors.brand,
      marginRight: Space.sm },
    amountInput: {
      flex: 1,
      // EBAY-009 `best_offer_field_text_size` = 52sp has no counterpart on
      // this ladder; `priceEntry` (46/56/700, tabular) is the published money
      // role that takes eBay's own 46sp ceiling rung (EBAY-004 Giant3) as the
      // stand-in — the same role MakeOfferSheet's OFFER_AMOUNT_ROLE names,
      // so both offer composers paint one amount at one size.
      fontSize: TypographyV2.priceEntry.size,
      lineHeight: TypographyV2.priceEntry.lineHeight,
      fontFamily: TypographyV2.priceEntry.fontFamily,
      letterSpacing: TypographyV2.priceEntry.letterSpacing,
      paddingVertical: Space.sm,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'] },
  });
}

export type PriceStyles = ReturnType<typeof createPriceStyles>;
