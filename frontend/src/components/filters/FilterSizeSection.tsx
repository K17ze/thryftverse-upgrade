import React, { useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppButton } from '../ui/AppButton';
import { useSettingsPreferences } from '../../context/SettingsPreferencesContext';
import { useToast } from '../../context/ToastContext';
import { FilterSection } from './FilterSection';
import { FilterOptionRow } from './FilterOptionRow';
import { createFilterStyles } from './filterStyles';
// Side-effect import: initializes i18next for this component's namespaced
// copy even when mounted outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  expanded: boolean;
  onToggle: () => void;
  /** Distinct size values present in the current listing snapshot. */
  sizeOptions: string[];
  selectedSizes: string[];
  onToggleSize: (size: string) => void;
  /** Dynamic facet counts keyed by lowercased size value. */
  counts?: Record<string, number>;
  catalogueCounts?: ReadonlyMap<string, number>;
}

// Size section — a two-column grid of quiet cells. Snapshot sizes and saved
// "My sizes" share the one grid (saved sizes carry a small star and stay
// selectable even when absent from the snapshot); long-press still saves or
// removes a size from the profile, and a quiet text action saves the whole
// current selection.
function FilterSizeSectionBase({ expanded, onToggle, sizeOptions, selectedSizes, onToggleSize, counts, catalogueCounts }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('filters');
  const styles = React.useMemo(() => createFilterStyles(colors), [colors]);
  const { mySizes, setMySizes, toggleMySize } = useSettingsPreferences();
  const { show } = useToast();
  const [query, setQuery] = useState('');

  // One grid, one vocabulary — saved sizes absent from the snapshot append
  // after the snapshot values so nothing selectable disappears.
  const sizeChoices = React.useMemo(() => {
    const extras = mySizes.filter((size) => !sizeOptions.includes(size));
    return [...sizeOptions, ...extras];
  }, [sizeOptions, mySizes]);

  const isFiltering = query.trim().length > 0;

  // The query narrows the grid the way the brand section's search narrows its
  // list, with one difference that matters here: a selected size always stays
  // visible, even when it does not match, because hiding it would strand the
  // selection behind a search the reader would have to clear to undo it.
  const visibleSizeChoices = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sizeChoices;
    return sizeChoices.filter(
      (size) => size.toLowerCase().includes(q) || selectedSizes.includes(size)
    );
  }, [sizeChoices, query, selectedSizes]);

  const gridRows = React.useMemo(() => {
    const rows: string[][] = [];
    for (let i = 0; i < visibleSizeChoices.length; i += 2) {
      rows.push(visibleSizeChoices.slice(i, i + 2));
    }
    return rows;
  }, [visibleSizeChoices]);

  const allSelectedSaved =
    selectedSizes.length > 0 && selectedSizes.every((size) => mySizes.includes(size));

  return (
    <FilterSection
      sectionKey="size"
      title={t('sections.size')}
      expanded={expanded}
      onToggle={onToggle}
      count={selectedSizes.length}
    >
      {/* Inline facet search — mirrors the brand section's field. The two
          noun-specific strings live in the filters catalogue
          (`sizes.searchPlaceholder`, `sizes.clearA11y`); each call keeps the
          generic wording as its default so a catalogue that has not caught up
          still renders "Search..." / "Clear" instead of a raw key. */}
      {sizeChoices.length > 8 ? (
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
            placeholder={t('sizes.searchPlaceholder', {
              defaultValue: t('common:searchPlaceholder'),
            })}
            placeholderTextColor={colors.textMuted}
            style={styles.brandSearchInput}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel={t('sizes.searchPlaceholder', {
              defaultValue: t('common:searchPlaceholder'),
            })}
          />
          {isFiltering ? (
            <AppButton
              title={t('brands.clear')}
              variant="secondary"
              size="sm"
              style={styles.brandSearchClear}
              titleStyle={styles.seeAllText}
              onPress={() => setQuery('')}
              accessibilityLabel={t('sizes.clearA11y', {
                defaultValue: t('brands.clearA11y', { defaultValue: t('brands.clear') }),
              })}
            />
          ) : null}
        </View>
      ) : null}
      {gridRows.length > 0 ? (
        <View style={styles.optionList}>
          {gridRows.map((row, rowIndex) => (
            <View
              key={row.join('|')}
              style={[styles.optionGridRow, rowIndex < gridRows.length - 1 && styles.optionDivider]}
            >
              {row.map((size, colIndex) => {
                const isActive = selectedSizes.includes(size);
                const isMySize = mySizes.includes(size);
                return (
                  <FilterOptionRow
                    key={size}
                    layout="cell"
                    role="checkbox"
                    label={size.trim()}
                    selected={isActive}
                    count={catalogueCounts?.get(size) ?? counts?.[size.toLowerCase()]}
                    showDivider={false}
                    showLeadingDivider={colIndex === 1}
                    marker={
                      isMySize ? (
                        <AppIcon name="star" size={IconSize.micro} color="brand" accessible={false} />
                      ) : undefined
                    }
                    onPress={() => onToggleSize(size)}
                    onLongPress={() => {
                      toggleMySize(size);
                      show(
                        isMySize ? t('sizes.removedToast', { size }) : t('sizes.savedToast', { size }),
                        'success'
                      );
                    }}
                    accessibilityLabel={t('sizes.cellA11y', {
                      size,
                      action: isMySize ? t('sizes.actionRemove') : t('sizes.actionSave') })}
                  />
                );
              })}
              {/* Keep the grid rectangular when the last row is short. */}
              {row.length === 1 ? <View style={styles.optionCell} /> : null}
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.emptySectionText}>{t('sizes.empty')}</Text>
      )}

      {/* Save current sizes as my sizes — quiet text action, not a button. */}
      {selectedSizes.length > 0 ? (
        allSelectedSaved ? (
          <View style={styles.optionQuietAction} accessibilityRole="text">
            <AppIcon name="checkmark-circle" size={IconSize.xs} color="textMuted" accessible={false} />
            <Text style={[styles.optionQuietActionText, { color: colors.textMuted }]}>
              {t('sizes.savedToYours')}
            </Text>
          </View>
        ) : (
          <AnimatedPressable
            style={styles.optionQuietAction}
            disableAnimation
            activeOpacity={0.6}
            hapticFeedback="light"
            onPress={() => {
              // Merge current selection into my sizes
              const merged = [...new Set([...mySizes, ...selectedSizes])];
              setMySizes(merged);
              show(t('sizes.savedCountToast', { count: selectedSizes.length }), 'success');
            }}
            accessibilityRole="button"
            accessibilityLabel={t('sizes.saveA11y')}
          >
            <AppIcon concept="bookmark" size={IconSize.xs} color="brand" accessible={false} />
            <Text style={styles.optionQuietActionText}>{t('sizes.saveAsMine')}</Text>
          </AnimatedPressable>
        )
      ) : null}
    </FilterSection>
  );
}

const FilterSizeSection = React.memo(FilterSizeSectionBase);
FilterSizeSection.displayName = 'FilterSizeSection';
export { FilterSizeSection };
