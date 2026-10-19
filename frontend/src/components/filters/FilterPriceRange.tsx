import React from 'react';
import { View, Text, TextInput } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { FilterSection } from './FilterSection';
import { createFilterStyles } from './filterStyles';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  expanded: boolean;
  onToggle: () => void;
  /** Raw input strings — empty string means "no bound" (matches store semantics). */
  priceMin: string;
  priceMax: string;
  onChangeMin: (next: string) => void;
  onChangeMax: (next: string) => void;
  /** Clears both bounds — the refinement panel's per-facet Reset. */
  onClear: () => void;
  /** Inline validation message (e.g. min > max) — renders under the inputs. */
  error?: string;
}

// Price Range section — paired min/max numeric inputs. The refinement
// grammar's price facet: currency glyph always inside the field
// (showCurrencySymbolAlways), Next on the min keyboard jumps into max
// (nextFocusForward), select-all on focus, and a quiet section Clear.
function FilterPriceRangeBase({ expanded, onToggle, priceMin, priceMax, onChangeMin, onChangeMax, onClear, error }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);
  const { currencySymbol } = useFormattedPrice();
  const maxInputRef = React.useRef<TextInput>(null);

  const hasBound = priceMin.trim() !== '' || priceMax.trim() !== '';

  return (
    <FilterSection
      sectionKey="price"
      title={t('sections.priceRange')}
      expanded={expanded}
      onToggle={onToggle}
      count={[priceMin.trim() !== '', priceMax.trim() !== ''].filter(Boolean).length}
    >
      <View style={styles.priceRangeRow}>
        <View style={styles.priceInputWrap}>
          <Text style={styles.priceInputLabel}>{t('price.min')}</Text>
          <View style={styles.priceInputShell}>
            <Text style={styles.priceCurrencyPrefix}>{currencySymbol}</Text>
            <TextInput
              style={styles.priceInput}
              placeholder="0"
              placeholderTextColor={colors.textMuted}
              value={priceMin}
              onChangeText={onChangeMin}
              keyboardType="numeric"
              returnKeyType="next"
              blurOnSubmit={false}
              selectTextOnFocus
              onSubmitEditing={() => maxInputRef.current?.focus()}
              accessibilityLabel={t('price.minA11y')}
            />
          </View>
        </View>
        <Text style={styles.priceRangeDash}>—</Text>
        <View style={styles.priceInputWrap}>
          <Text style={styles.priceInputLabel}>{t('price.max')}</Text>
          <View style={styles.priceInputShell}>
            <Text style={styles.priceCurrencyPrefix}>{currencySymbol}</Text>
            <TextInput
              ref={maxInputRef}
              style={styles.priceInput}
              placeholder={t('price.noLimit')}
              placeholderTextColor={colors.textMuted}
              value={priceMax}
              onChangeText={onChangeMax}
              keyboardType="numeric"
              returnKeyType="done"
              selectTextOnFocus
              accessibilityLabel={t('price.maxA11y')}
            />
          </View>
        </View>
      </View>
      {hasBound ? (
        <AnimatedPressable
          style={styles.priceClearRow}
          onPress={onClear}
          disableAnimation
          activeOpacity={0.6}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('price.clearA11y')}
        >
          <Text style={styles.priceClearText}>{t('price.clear')}</Text>
        </AnimatedPressable>
      ) : null}
      {error ? (
        <Text style={styles.priceRangeError} accessibilityLiveRegion="polite">{error}</Text>
      ) : null}
    </FilterSection>
  );
}

const FilterPriceRange = React.memo(FilterPriceRangeBase);
FilterPriceRange.displayName = 'FilterPriceRange';
export { FilterPriceRange };
