import React from 'react';
import { View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { FilterSection } from './FilterSection';
import { FilterOptionRow } from './FilterOptionRow';
import type { SortOption } from './filterTypes';
import { createFilterStyles } from './filterStyles';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  expanded: boolean;
  onToggle: () => void;
  options: Array<{ value: SortOption; label: string; accessibilityLabel: string }>;
  value: SortOption;
  onChange: (next: SortOption) => void;
}

// Sort values are a persisted contract (browseFilters.sort, AsyncStorage
// sort pref, saved searches), so the visible label stays the canonical
// English token; only the spoken label is localized, keyed off the stable
// option value — never the display text.
const SORT_A11Y_KEY: Record<SortOption, string> = {
  Recommended: 'sort.recommendedA11y',
  Newest: 'sort.newestA11y',
  'Price: Low to High': 'sort.priceLowToHighA11y',
  'Price: High to Low': 'sort.priceHighToLowA11y',
  'Most liked': 'sort.mostLikedA11y',
  'Ending soon': 'sort.endingSoonA11y' };

// Sort section — single-select radio list. Hairline-separated rows with a
// check on the selected option (the auction FilterSheet idiom); the
// collapsed header echoes the active sort instead of hiding it.
function FilterSortSectionBase({ expanded, onToggle, options, value, onChange }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);

  return (
    <FilterSection
      sectionKey="sort"
      title={t('sections.sortBy')}
      expanded={expanded}
      onToggle={onToggle}
      summary={options.find((option) => option.value === value)?.label}
    >
      <View style={styles.optionList}>
        {options.map((option, index) => (
          <FilterOptionRow
            key={option.value}
            role="radio"
            label={option.label}
            selected={option.value === value}
            onPress={() => onChange(option.value)}
            showDivider={index < options.length - 1}
            accessibilityLabel={t(SORT_A11Y_KEY[option.value] ?? option.accessibilityLabel)}
          />
        ))}
      </View>
    </FilterSection>
  );
}

const FilterSortSection = React.memo(FilterSortSectionBase);
FilterSortSection.displayName = 'FilterSortSection';
export { FilterSortSection };
