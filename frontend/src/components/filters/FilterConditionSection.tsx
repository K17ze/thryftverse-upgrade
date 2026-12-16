import React from 'react';
import { View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { FilterSection } from './FilterSection';
import { FilterOptionRow } from './FilterOptionRow';
import type { ConditionOption } from './filterTypes';
import { createFilterStyles } from './filterStyles';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  expanded: boolean;
  onToggle: () => void;
  value: ConditionOption;
  onChange: (next: ConditionOption) => void;
  /** Dynamic facet counts keyed by lowercased condition value. */
  counts?: Record<string, number>;
  /** Server-side catalogue counts keyed by lowercased condition value —
   *  live search mode's source of truth (the snapshot counts are
   *  approximations); takes precedence when present. */
  catalogueCounts?: ReadonlyMap<string, number>;
}

// Condition section — single-select radio list fed by the taxonomy
// conditions, prefixed with "Any". Same row grammar as sort; the collapsed
// header echoes the chosen condition.
function FilterConditionSectionBase({ expanded, onToggle, value, onChange, counts, catalogueCounts }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);
  const { conditions } = useTaxonomy();
  const conditionOptions = React.useMemo(() => [
    { value: 'Any' as const, label: 'Any', accessibilityLabel: t('condition.anyA11y') },
    ...conditions.map(c => ({
      value: c.name as ConditionOption,
      label: c.name,
      accessibilityLabel: c.name })),
  ], [conditions, t]);

  return (
    <FilterSection
      sectionKey="condition"
      title={t('sections.condition')}
      expanded={expanded}
      onToggle={onToggle}
      count={value !== 'Any' ? 1 : 0}
      summary={value !== 'Any' ? value : undefined}
    >
      <View style={styles.optionList}>
        {conditionOptions.map((option, index) => (
          <FilterOptionRow
            key={option.value}
            role="radio"
            label={option.label}
            selected={option.value === value}
            count={option.value === 'Any'
              ? undefined
              : catalogueCounts?.get(option.value.toLowerCase()) ?? counts?.[option.value.toLowerCase()]}
            onPress={() => onChange(option.value)}
            showDivider={index < conditionOptions.length - 1}
            accessibilityLabel={option.accessibilityLabel}
          />
        ))}
      </View>
    </FilterSection>
  );
}

const FilterConditionSection = React.memo(FilterConditionSectionBase);
FilterConditionSection.displayName = 'FilterConditionSection';
export { FilterConditionSection };
