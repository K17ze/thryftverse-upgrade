import React from 'react';
import { View, Text, ScrollView, TextInput } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppButton } from '../ui/AppButton';
import { useAppTheme } from '../../theme/ThemeContext';
import { HitSlop } from '../../theme/designTokens';
import { useHaptic } from '../../hooks/useHaptic';
import { createVisualSearchStyles } from './visualSearchStyles';
import { FacetChipRail } from './FacetChipRail';
import { COLOR_FACETS, STYLE_FACETS } from './visualSearchTypes';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';

interface Props {
  description: string;
  onChangeDescription: (value: string) => void;
  availableCategories: Array<{ category: string; count: number }>;
  selectedCategory: string | null;
  onSelectCategory: (category: string | null) => void;
  selectedColor: string | null;
  onSelectColor: (color: string | null) => void;
  colorCounts?: Record<string, number>;
  selectedStyle: string | null;
  onSelectStyle: (style: string | null) => void;
  styleCounts?: Record<string, number>;
  brand: string;
  onChangeBrand: (value: string) => void;
  minPrice: string;
  onChangeMinPrice: (value: string) => void;
  maxPrice: string;
  onChangeMaxPrice: (value: string) => void;
  currencySymbol: string;
  brandSuggestions: string[];
  hasActiveFilters: boolean;
  onApply: () => void;
  onClear: () => void;
}

// ── Multi-modal refinement bar ────────────────────────────────────────────
// Text description + category rail + F08 colour/style facet rails +
// brand/price fields. Facets are retrieval-scoped — sent to the backend with
// the search request; counts come from the response, never derived locally.
function VisualSearchRefinementBarBase({
  description,
  onChangeDescription,
  availableCategories,
  selectedCategory,
  onSelectCategory,
  selectedColor,
  onSelectColor,
  colorCounts,
  selectedStyle,
  onSelectStyle,
  styleCounts,
  brand,
  onChangeBrand,
  minPrice,
  onChangeMinPrice,
  maxPrice,
  onChangeMaxPrice,
  currencySymbol,
  brandSuggestions,
  hasActiveFilters,
  onApply,
  onClear,
}: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createVisualSearchStyles(colors), [colors]);
  const haptic = useHaptic();
  const { t } = useAppTranslation('visualSearch');

  return (
    <View style={styles.refinementWrap}>
      <Text style={styles.refinementLabel}>{t('refine.describeLabel')}</Text>
      <View style={styles.textInputWrap}>
        <AppIcon name="search-outline" size={IconSize.compact} color={colors.textMuted} style={styles.textInputIcon} accessible={false} />
        <TextInput autoCorrect={false} autoCapitalize="none"
          style={styles.textInput}
          value={description}
          onChangeText={onChangeDescription}
          placeholder={t('refine.describePlaceholder')}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.brand}
          returnKeyType="search"
          onSubmitEditing={onApply}
          accessibilityLabel={t('refine.describeA11y')}
        />
        {description.length > 0 && (
          <AnimatedPressable onPress={() => { haptic.light(); onChangeDescription(''); }} hitSlop={HitSlop.around(IconSize.compact)} accessibilityLabel={t('refine.clearDescription')} accessibilityRole="button" accessibilityHint={t('refine.clearDescriptionHint')}>
            <AppIcon name="close-circle" size={IconSize.compact} color={colors.textMuted} accessible={false} />
          </AnimatedPressable>
        )}
      </View>

      {availableCategories.length > 0 && (
        <ScrollView keyboardShouldPersistTaps="handled"
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.categoryRail}
          contentContainerStyle={styles.categoryRailContent}
        >
          <AnimatedPressable
            style={[styles.categoryPill, !selectedCategory && styles.categoryPillActive]}
            onPress={() => { haptic.selection(); onSelectCategory(null); }}
            activeOpacity={0.85}
            hitSlop={HitSlop.around(IconSize.compact)}
            accessibilityRole="button"
            accessibilityLabel={t('refine.allCategories')}
            accessibilityHint={t('refine.allCategoriesHint')}
            accessibilityState={{ selected: !selectedCategory }}
          >
            <Text style={[styles.categoryPillText, !selectedCategory && styles.categoryPillTextActive]}>{t('refine.all')}</Text>
          </AnimatedPressable>
          {availableCategories.map(({ category, count }, idx) => {
            const active = selectedCategory === category;
            return (
              <AnimatedPressable
                key={`vscat-${idx}-${category}`}
                style={[styles.categoryPill, active && styles.categoryPillActive]}
                onPress={() => { haptic.selection(); onSelectCategory(active ? null : category); }}
                activeOpacity={0.85}
                hitSlop={HitSlop.around(IconSize.compact)}
                accessibilityRole="button"
                accessibilityLabel={t('refine.categoryA11y', { category, count })}
                accessibilityHint={t('refine.categoryHint', { category })}
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.categoryPillText, active && styles.categoryPillTextActive]}>{category}</Text>
              </AnimatedPressable>
            );
          })}
        </ScrollView>
      )}

      {/* F08: Color facet chips — retrieval-scoped; counts come from the
          backend response (`facetCounts`), never derived locally. */}
      <FacetChipRail
        values={COLOR_FACETS}
        selectedValue={selectedColor}
        counts={colorCounts}
        onSelect={onSelectColor}
        allText={t('refine.allColoursText')}
        allAccessibilityLabel={t('refine.allColoursA11y')}
        labelSuffix=""
        keyPrefix="vscol"
      />

      {/* F08: Style facet chips — retrieval-scoped; counts come from the
          backend response (`facetCounts`), never derived locally. */}
      <FacetChipRail
        values={STYLE_FACETS}
        selectedValue={selectedStyle}
        counts={styleCounts}
        onSelect={onSelectStyle}
        allText={t('refine.allStylesText')}
        allAccessibilityLabel={t('refine.allStylesText')}
        labelSuffix={t('refine.styleSuffix')}
        keyPrefix="vsstyle"
      />

      <View style={styles.filterRow}>
        <View style={styles.filterInputWrap}>
          <Text style={styles.filterInputLabel}>{t('refine.brandLabel')}</Text>
          <TextInput
            style={styles.filterInput}
            value={brand}
            onChangeText={onChangeBrand}
            placeholder={t('refine.brandPlaceholder')}
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.brand}
            returnKeyType="done"
            accessibilityLabel={t('refine.brandA11y')}
          />
        </View>
        <View style={styles.filterInputWrap}>
          <Text style={styles.filterInputLabel}>{t('refine.minLabel', { symbol: currencySymbol })}</Text>
          <TextInput
            style={styles.filterInput}
            value={minPrice}
            onChangeText={onChangeMinPrice}
            placeholder={t('refine.minPlaceholder')}
            placeholderTextColor={colors.textMuted}
            keyboardType="numeric"
            selectionColor={colors.brand}
            returnKeyType="done"
            accessibilityLabel={t('refine.minPriceA11y')}
          />
        </View>
        <View style={styles.filterInputWrap}>
          <Text style={styles.filterInputLabel}>{t('refine.maxLabel', { symbol: currencySymbol })}</Text>
          <TextInput
            style={styles.filterInput}
            value={maxPrice}
            onChangeText={onChangeMaxPrice}
            placeholder={t('refine.maxPlaceholder')}
            placeholderTextColor={colors.textMuted}
            keyboardType="numeric"
            selectionColor={colors.brand}
            returnKeyType="done"
            accessibilityLabel={t('refine.maxPriceA11y')}
          />
        </View>
      </View>

      {brandSuggestions.length > 0 && brand.trim().length === 0 && (
        <View style={styles.suggestionRow}>
          <Text style={styles.suggestionLabel}>{t('refine.popularLabel')}</Text>
          {brandSuggestions.slice(0, 4).map((b) => (
            <AnimatedPressable
              key={b}
              style={styles.suggestionChip}
              onPress={() => { haptic.selection(); onChangeBrand(b); }}
              activeOpacity={0.85}
              hitSlop={HitSlop.around(IconSize.compact)}
              accessibilityRole="button"
              accessibilityLabel={t('refine.brandSetA11y', { brand: b })}
              accessibilityHint={t('refine.brandSetHint', { brand: b })}
            >
              <Text style={styles.suggestionText}>{b}</Text>
            </AnimatedPressable>
          ))}
        </View>
      )}

      <View style={styles.refinementActions}>
        <AppButton
          title={t('refine.apply')}
          variant="primary"
          size="md"
          onPress={onApply}
          style={styles.applyBtn}
        />
        {hasActiveFilters && (
          <AnimatedPressable
            style={styles.clearBtn}
            onPress={onClear}
            activeOpacity={0.85}
            hitSlop={HitSlop.around(IconSize.compact)}
            accessibilityRole="button"
            accessibilityLabel={t('refine.clearAll')}
            accessibilityHint={t('refine.clearAllHint')}
          >
            <Text style={styles.clearBtnText}>{t('refine.clear')}</Text>
          </AnimatedPressable>
        )}
      </View>
    </View>
  );
}

const VisualSearchRefinementBar = React.memo(VisualSearchRefinementBarBase);
VisualSearchRefinementBar.displayName = 'VisualSearchRefinementBar';
export { VisualSearchRefinementBar };
