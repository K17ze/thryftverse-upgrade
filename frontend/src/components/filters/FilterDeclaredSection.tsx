import React from 'react';
import { Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppButton } from '../ui/AppButton';
import { FilterSection } from './FilterSection';
import { FilterOptionRow } from './FilterOptionRow';
import { createFilterStyles } from './filterStyles';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** One selectable declared value — `value` is the stored (lowercase) string
 *  the server binds; `label` is the display spelling. */
export interface DeclaredOption {
  value: string;
  label: string;
  /** Server or snapshot count; null/absent = unknown (never shown as 0). */
  count?: number | null;
}

interface Props {
  /** 'colour' | 'material' — the i18n section key and a11y wording. */
  sectionKey: 'colour' | 'material';
  expanded: boolean;
  onToggle: () => void;
  options: DeclaredOption[];
  selected: string[];
  onToggleValue: (value: string) => void;
  /** Browse-mode local counts keyed by lowercased declared value. Live mode
   *  carries counts on the options themselves and passes this as undefined. */
  counts?: Record<string, number>;
  /** Live-mode facet fetch state — while pending/failed the rows carry no
   *  counts rather than fabricated ones. */
  countsKnown?: boolean;
}

/** The declared-value window before "See all" — brand's 8-row window is the
 *  sheet's own grammar; declared vocabularies (colour ~30, material ~16)
 *  fit the same rhythm. */
const VISIBLE_WINDOW = 8;

/** Title-case a stored lowercase value for display — pure presentation; the
 *  selected VALUE stays the stored string the server binds. */
function displayLabel(value: string): string {
  return value.replace(/(^|\s|\/|-)\S/g, (match) => match.toUpperCase());
}

/**
 * FilterDeclaredSection — the Colour/Material facet sections (migration 418).
 * One grammar for both declared dimensions: a checkbox list of the values
 * the catalogue actually declares in the current scope, each with its
 * count, selected values pinned to the top so they stay reachable while
 * the list is long. Options come from the server facet in live search
 * mode and from the loaded snapshot in browse mode — the same two-source
 * rule the brand/size sections follow.
 */
function FilterDeclaredSectionBase({
  sectionKey,
  expanded,
  onToggle,
  options,
  selected,
  onToggleValue,
  counts,
  countsKnown = true,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);
  const [showAll, setShowAll] = React.useState(false);

  const isSelected = React.useCallback(
    (value: string) => {
      const key = value.trim().toLowerCase();
      return selected.some((s) => s.trim().toLowerCase() === key);
    },
    [selected],
  );

  // Selected values pin to the top — the brand section's own rule, so a
  // long declared vocabulary never hides what the buyer already chose.
  const ordered = React.useMemo(() => {
    const sel = options.filter((option) => isSelected(option.value));
    const rest = options.filter((option) => !isSelected(option.value));
    return [...sel, ...rest];
  }, [options, isSelected]);

  const visible = showAll ? ordered : ordered.slice(0, VISIBLE_WINDOW);
  const title = t(`sections.${sectionKey}`);

  return (
    <FilterSection
      sectionKey={sectionKey}
      title={title}
      expanded={expanded}
      onToggle={onToggle}
      count={selected.length}
    >
      {visible.length > 0 ? (
        <View style={styles.optionList}>
          {visible.map((option, index) => {
            const count =
              option.count != null
                ? (countsKnown ? option.count : null)
                : counts
                  ? (counts[option.value.trim().toLowerCase()] ?? null)
                  : null;
            return (
              <FilterOptionRow
                key={option.value}
                role="checkbox"
                label={option.label || displayLabel(option.value)}
                selected={isSelected(option.value)}
                count={count ?? undefined}
                onPress={() => onToggleValue(option.value)}
                showDivider={index < visible.length - 1}
                accessibilityLabel={t('declared.toggleA11y', { section: title, value: option.label || displayLabel(option.value) })}
              />
            );
          })}
        </View>
      ) : (
        <Text style={styles.emptySectionText}>
          {t('declared.empty', { defaultValue: 'Nothing declared in this scope yet' })}
        </Text>
      )}
      {!showAll && ordered.length > VISIBLE_WINDOW ? (
        <View style={styles.seeAllRow}>
          <AppButton
            title={t('declared.seeAll', { count: ordered.length, defaultValue: 'See all ({{count}})' })}
            onPress={() => setShowAll(true)}
            variant="tertiary"
            size="sm"
            style={styles.seeAllBtn}
          />
        </View>
      ) : null}
      {showAll && ordered.length > VISIBLE_WINDOW ? (
        <View style={styles.seeAllRow}>
          <AppButton
            title={t('declared.showLess', { defaultValue: 'Show less' })}
            onPress={() => setShowAll(false)}
            variant="tertiary"
            size="sm"
            style={styles.seeAllBtn}
          />
        </View>
      ) : null}
    </FilterSection>
  );
}

const FilterDeclaredSection = React.memo(FilterDeclaredSectionBase);
FilterDeclaredSection.displayName = 'FilterDeclaredSection';
export { FilterDeclaredSection };