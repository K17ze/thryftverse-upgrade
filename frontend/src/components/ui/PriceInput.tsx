import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { CURRENCIES, type SupportedCurrencyCode } from '../../constants/currencies';
import { createPriceStyles } from './priceStyles';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';

/**
 * The shared price entry component (wave-34 item 6).
 *
 * One component serves every money-entry surface, the way Vinted's
 * `VintedPriceInputView` sits behind its filter price entry, price suggestion
 * and pricing-details surfaces (VNT-043/044 — "one price component, two
 * containers"). Depop draws the same line: offer entry is plain text entry
 * with suggestion chips, never a slider (DEP-036), and the currency symbol
 * lives inside the field at all times (DEP-048 `showCurrencySymbolAlways`).
 *
 * Surfaces mounted today: the browse filter's min/max pair (`field`), the
 * offer composer (`amount`), and the co-own buyout offer (`field`) — the
 * last of which previously hard-coded "GBP £" in its label instead of the
 * reader's currency. Tabular figures are uniform: digits keep their width
 * while a money value is being typed.
 */
export interface PriceInputProps {
  /** `field` — bounded entry with a declared 44 pt box (filters, buyout).
   *  `amount` — the dominant offer amount, hairline-underlined. */
  variant: 'field' | 'amount';
  value: string;
  onChangeText: (next: string) => void;
  placeholder?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  keyboardType?: 'numeric' | 'decimal-pad';
  returnKeyType?: 'next' | 'done';
  onSubmitEditing?: () => void;
  onBlur?: () => void;
  onFocus?: () => void;
  blurOnSubmit?: boolean;
  editable?: boolean;
  maxLength?: number;
  /**
   * Denomination override. Defaults to the reader's display currency —
   * correct for fields whose value is converted to GBP at the wire
   * (auction economics, co-own unit price, offer/buyout amounts). Pass
   * `'GBP'` for fields persisted verbatim into a `*Gbp` column (list
   * price, original price, bulk/AI listing price, syndicate coverage):
   * the glyph inside the field must name the currency the number is
   * actually stored in (DEP-048), not a currency it will be relabelled
   * as downstream.
   */
  currencyCode?: SupportedCurrencyCode;
  ref?: React.Ref<TextInput>;
}

function PriceInputBase({
  variant,
  value,
  onChangeText,
  placeholder,
  accessibilityLabel,
  accessibilityHint,
  keyboardType = 'decimal-pad',
  returnKeyType,
  onSubmitEditing,
  onBlur,
  onFocus,
  blurOnSubmit,
  editable,
  maxLength,
  currencyCode,
  ref,
}: PriceInputProps) {
  const { colors } = useAppTheme();
  const { currencySymbol: displayCurrencySymbol } = useFormattedPrice();
  const currencySymbol = currencyCode ? CURRENCIES[currencyCode].symbol : displayCurrencySymbol;
  const styles = React.useMemo(() => createPriceStyles(colors), [colors]);

  if (variant === 'amount') {
    return (
      <View style={styles.amountRow}>
        {/* Money is the financial tier (2) — the dynamic-type policy's cap for
            functional money; the amount row reflows rather than clipping. */}
        <Text style={styles.amountCurrency} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{currencySymbol}</Text>
        <TextInput
          ref={ref}
          style={styles.amountInput}
          maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
          value={value}
          onChangeText={onChangeText}
          keyboardType={keyboardType}
          selectionColor={colors.brand}
          placeholderTextColor={colors.textMuted}
          placeholder={placeholder}
          selectTextOnFocus
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          onBlur={onBlur}
          onFocus={onFocus}
          blurOnSubmit={blurOnSubmit}
          editable={editable}
          maxLength={maxLength}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={accessibilityHint}
        />
      </View>
    );
  }

  return (
    <View style={styles.fieldShell}>
      {/* The field shell declares a fixed 44pt box — unbounded system scaling
          would clip inside it, so the money text takes the financial cap. */}
      <Text style={styles.fieldCurrency} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{currencySymbol}</Text>
      <TextInput
        ref={ref}
        style={styles.fieldInput}
        maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        selectionColor={colors.brand}
        placeholderTextColor={colors.textMuted}
        placeholder={placeholder}
        selectTextOnFocus
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        onBlur={onBlur}
        onFocus={onFocus}
        blurOnSubmit={blurOnSubmit}
        editable={editable}
        maxLength={maxLength}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
      />
    </View>
  );
}

const PriceInput = React.memo(PriceInputBase);
PriceInput.displayName = 'PriceInput';
export { PriceInput };
