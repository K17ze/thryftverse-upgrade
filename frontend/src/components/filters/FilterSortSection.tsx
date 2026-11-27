import React from 'react';
import { View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { FilterSection } from './FilterSection';
import { FilterOptionRow } from './FilterOptionRow';
import type { SortOptionChoice } from './useContextualSortOptions';
import { createFilterStyles } from './filterStyles';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  expanded: boolean;
  onToggle: () => void;
  options: SortOptionChoice[];
  value: string;
  onChange: (next: SortOptionChoice['value']) => void;
}

// Sort section — single-select radio list. Hairline-separated rows with a
// check on the selected option (the auction FilterSheet idiom); the
// collapsed header echoes the active sort instead of hiding it. The option
// rows read their words from the shared sort vocabulary (that file owns the
// words and the spoken form together), so this section cannot invent a second
// name for a sort the browse menu and the category menu already name.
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
            accessibilityLabel={option.accessibilityLabel}
          />
        ))}
      </View>
    </FilterSection>
  );
}

const FilterSortSection = React.memo(FilterSortSectionBase);
FilterSortSection.displayName = 'FilterSortSection';
export { FilterSortSection };
