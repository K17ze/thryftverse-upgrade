import React, { useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppButton } from '../ui/AppButton';
import { FilterSection } from './FilterSection';
import { FilterOptionRow } from './FilterOptionRow';
import { createFilterStyles } from './filterStyles';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** A selectable brand row — `keywords` carry the taxonomy synonyms/display
 *  keys so in-facet search matches "lv" → "Louis Vuitton". */
export interface BrandOption {
  name: string;
  keywords: string[];
  value?: string;
  count?: number;
}

interface Props {
  expanded: boolean;
  onToggle: () => void;
  /** Curated taxonomy brands merged with any snapshot-only values. */
  brandOptions: BrandOption[];
  selectedBrands: string[];
  onToggleBrand: (brand: string) => void;
  /** Dynamic facet counts keyed by lowercased brand name (absent = no
   *  count shown). */
  counts?: Record<string, number>;
}

// Brand section — searchable checkbox list backed by the curated brand
// taxonomy. Selected brands pin to the top so they stay visible while
// searching; the collapsed window shows the first 8.
function FilterBrandSectionBase({ expanded, onToggle, brandOptions, selectedBrands, onToggleBrand, counts }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);
  const [query, setQuery] = useState('');
  const [showAllBrands, setShowAllBrands] = useState(false);

  const orderedOptions = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? brandOptions.filter((option) =>
          selectedBrands.includes(option.value ?? option.name) ||
          option.name.toLowerCase().includes(q) ||
          option.keywords.some((keyword) => keyword.toLowerCase().includes(q)))
      : brandOptions;
    const selected = filtered.filter((option) => selectedBrands.includes(option.value ?? option.name));
    const rest = filtered.filter((option) => !selectedBrands.includes(option.value ?? option.name));
    return [...selected, ...rest];
  }, [brandOptions, query, selectedBrands]);

  const isFiltering = query.trim().length > 0;
  const visibleBrandOptions =
    isFiltering || showAllBrands ? orderedOptions : orderedOptions.slice(0, 8);

  return (
    <FilterSection
      sectionKey="brand"
      title={t('sections.brand')}
      expanded={expanded}
      onToggle={onToggle}
      count={selectedBrands.length}
    >
      {brandOptions.length > 8 ? (
        <View style={styles.brandSearchWrap}>
          <AppIcon
            concept="search"
            size={IconSize.sm}
            color="textMuted"
            style={styles.brandSearchIcon}
            accessible={false}
          />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('brands.searchPlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={styles.brandSearchInput}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel={t('brands.searchPlaceholder')}
          />
          {isFiltering ? (
            <AppButton
              title={t('brands.clear')}
              variant="secondary"
              size="sm"
              style={styles.brandSearchClear}
              titleStyle={styles.seeAllText}
              onPress={() => setQuery('')}
              accessibilityLabel={t('brands.clearA11y')}
            />
          ) : null}
        </View>
      ) : null}
      {visibleBrandOptions.length > 0 ? (
        <View style={styles.optionList}>
          {visibleBrandOptions.map((option, index) => (
            <FilterOptionRow
              key={option.value ?? option.name}
              role="checkbox"
              label={option.name}
              selected={selectedBrands.includes(option.value ?? option.name)}
              count={option.count ?? counts?.[option.name.toLowerCase()]}
              onPress={() => onToggleBrand(option.value ?? option.name)}
              showDivider={index < visibleBrandOptions.length - 1}
              accessibilityLabel={t('brands.toggleA11y', { brand: option.name })}
            />
          ))}
        </View>
      ) : (
        <Text style={styles.emptySectionText}>
          {isFiltering ? t('brands.noMatch', { query: query.trim() }) : t('brands.empty')}
        </Text>
      )}
      {!isFiltering && brandOptions.length > 8 ? (
        <View style={styles.seeAllRow}>
          <AppButton
            title={showAllBrands ? t('brands.showLess') : t('brands.seeAll', { count: brandOptions.length })}
            onPress={() => setShowAllBrands((current) => !current)}
            variant="secondary"
            size="sm"
            style={styles.seeAllBtn}
            titleStyle={styles.seeAllText}
            accessibilityLabel={showAllBrands ? t('brands.showLessA11y') : t('brands.showAllA11y')}
          />
        </View>
      ) : null}
    </FilterSection>
  );
}

const FilterBrandSection = React.memo(FilterBrandSectionBase);
FilterBrandSection.displayName = 'FilterBrandSection';
export { FilterBrandSection };
