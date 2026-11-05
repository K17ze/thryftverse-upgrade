import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { createPriceStyles } from './priceStyles';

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
  blurOnSubmit?: boolean;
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
  blurOnSubmit,
  ref,
}: PriceInputProps) {
  const { colors } = useAppTheme();
  const { currencySymbol } = useFormattedPrice();
  const styles = React.useMemo(() => createPriceStyles(colors), [colors]);

  if (variant === 'amount') {
    return (
      <View style={styles.amountRow}>
        <Text style={styles.amountCurrency}>{currencySymbol}</Text>
        <TextInput
          ref={ref}
          style={styles.amountInput}
          value={value}
          onChangeText={onChangeText}
          keyboardType={keyboardType}
          selectionColor={colors.brand}
          placeholderTextColor={colors.textMuted}
          placeholder={placeholder}
          selectTextOnFocus
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          blurOnSubmit={blurOnSubmit}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={accessibilityHint}
        />
      </View>
    );
  }

  return (
    <View style={styles.fieldShell}>
      <Text style={styles.fieldCurrency}>{currencySymbol}</Text>
      <TextInput
        ref={ref}
        style={styles.fieldInput}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        selectionColor={colors.brand}
        placeholderTextColor={colors.textMuted}
        placeholder={placeholder}
        selectTextOnFocus
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        blurOnSubmit={blurOnSubmit}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
      />
    </View>
  );
}

const PriceInput = React.memo(PriceInputBase);
PriceInput.displayName = 'PriceInput';
export { PriceInput };
