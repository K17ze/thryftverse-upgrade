import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/designTokens';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when this bar mounts outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { BrowseFilterState } from '../../store/useStore';
import type { BrowseStyles } from './browseStyles';

interface BrowseFilterBarProps {
  styles: BrowseStyles;
  colors: ThemeColors;
  categoryId: string;
  subcategoryId?: string;
  title: string;
  browseFilters: BrowseFilterState;
  hasActiveFilters: boolean;
  sortMenuOpen: boolean;
  onToggleSortMenu: () => void;
  saveSearchLabel: string | undefined;
  isCurrentSaved: boolean;
  onSaveSearch: () => void;
  updateBrowseFilters: (updates: Partial<BrowseFilterState>) => void;
}

export function BrowseFilterBar({
  styles,
  colors,
  categoryId,
  subcategoryId,
  title,
  browseFilters,
  hasActiveFilters,
  sortMenuOpen,
  onToggleSortMenu,
  saveSearchLabel,
  isCurrentSaved,
  onSaveSearch,
  updateBrowseFilters }: BrowseFilterBarProps) {
  const navigation = useNavigation<any>();
  const { t } = useAppTranslation('browse');

  const openFilters = () =>
    navigation.navigate('Filter', { categoryId, subcategoryId, title });

  return (
    <View style={styles.filterBar}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        <AnimatedPressable
          style={[styles.filterPill, hasActiveFilters && styles.filterPillActive]}
          onPress={openFilters}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('filterBar.openFiltersA11y')}
          accessibilityState={{ selected: hasActiveFilters }}
          accessibilityHint={hasActiveFilters ? t('filterBar.filtersAppliedHint') : t('filterBar.openFilterHint')}
        >
          <AppIcon
            name="options"
            size={IconSize.sm}
            color={hasActiveFilters ? 'textPrimary' : 'textMuted'}
            accessible={false}
          />
          <Text style={[styles.filterPillText, hasActiveFilters && styles.filterPillTextActive]}>
            {hasActiveFilters ? t('filterBar.filterOn') : t('filterBar.filter')}
          </Text>
        </AnimatedPressable>
        <AnimatedPressable
          style={[styles.sortTrigger, browseFilters.sort !== 'Recommended' && styles.sortTriggerActive]}
          onPress={onToggleSortMenu}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('filterBar.sortBy', { sort: browseFilters.sort })}
          accessibilityState={{ expanded: sortMenuOpen }}
        >
          <AppIcon
            name="sort"
            size={IconSize.sm}
            color={browseFilters.sort !== 'Recommended' ? 'textPrimary' : 'textMuted'}
            accessible={false}
          />
          <Text style={[styles.sortTriggerText, browseFilters.sort !== 'Recommended' && styles.sortTriggerTextActive]}>{browseFilters.sort}</Text>
          <AppIcon
            name={sortMenuOpen ? 'chevronUp' : 'chevronDown'}
            size={IconSize.micro}
            color={browseFilters.sort !== 'Recommended' ? 'textPrimary' : 'textMuted'}
            accessible={false}
          />
        </AnimatedPressable>
        {/* Facet pills jump straight to the filter sheet — the sheet is the
            single facet editor (a second inline editor would fork the state),
            so each pill is a focused entry point, not a decorative label. */}
        <AnimatedPressable
          style={styles.filterPillOutline}
          onPress={openFilters}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('filterBar.brandA11y')}
          accessibilityHint={browseFilters.brands.length > 0 ? t('filterBar.brandSelectedHint', { count: browseFilters.brands.length }) : t('filterBar.openBrandHint')}
        >
          <Text style={[styles.filterPillText, browseFilters.brands.length > 0 && styles.filterPillTextActive]}>
            {browseFilters.brands.length > 0 ? t('filterBar.brandCount', { count: browseFilters.brands.length }) : t('filterBar.brand')}
          </Text>
          <AppIcon name="chevronDown" size={IconSize.micro} color={browseFilters.brands.length > 0 ? 'textPrimary' : 'textMuted'} accessible={false} />
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.filterPillOutline}
          onPress={openFilters}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('filterBar.sizeA11y')}
          accessibilityHint={browseFilters.sizes.length > 0 ? t('filterBar.sizesSelectedHint', { count: browseFilters.sizes.length }) : t('filterBar.openSizeHint')}
        >
          <Text style={[styles.filterPillText, browseFilters.sizes.length > 0 && styles.filterPillTextActive]}>
            {browseFilters.sizes.length > 0 ? t('filterBar.sizeCount', { count: browseFilters.sizes.length }) : t('filterBar.size')}
          </Text>
          <AppIcon name="chevronDown" size={IconSize.micro} color={browseFilters.sizes.length > 0 ? 'textPrimary' : 'textMuted'} accessible={false} />
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.filterPillOutline}
          onPress={openFilters}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('filterBar.conditionA11y')}
          accessibilityHint={browseFilters.condition !== 'Any' ? t('filterBar.conditionSelectedHint', { condition: browseFilters.condition }) : t('filterBar.openConditionHint')}
        >
          <Text style={[styles.filterPillText, browseFilters.condition !== 'Any' && styles.filterPillTextActive]}>
            {browseFilters.condition !== 'Any' ? browseFilters.condition : t('filterBar.condition')}
          </Text>
          <AppIcon name="chevronDown" size={IconSize.micro} color={browseFilters.condition !== 'Any' ? 'textPrimary' : 'textMuted'} accessible={false} />
        </AnimatedPressable>
        {saveSearchLabel && saveSearchLabel !== 'Browse All' && (
          <AnimatedPressable
            style={[styles.filterPillOutline, isCurrentSaved && styles.saveSearchPillActive]}
            activeOpacity={0.85}
            onPress={isCurrentSaved ? undefined : onSaveSearch}
            accessibilityLabel={isCurrentSaved ? t('filterBar.savedA11y') : t('filterBar.saveA11y')}
            accessibilityRole="button"
            accessibilityState={{ selected: isCurrentSaved }}
            accessibilityHint={isCurrentSaved ? t('filterBar.savedHint') : t('filterBar.saveHint')}
          >
            <AppIcon
              name="flag"
              focused={isCurrentSaved}
              size={IconSize.sm}
              color={isCurrentSaved ? 'brand' : 'textSecondary'}
              accessible={false}
            />
            <Text style={[styles.filterPillText, isCurrentSaved && styles.saveSearchTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {isCurrentSaved ? t('filterBar.saved') : t('filterBar.saveSearch')}
            </Text>
          </AnimatedPressable>
        )}
      </ScrollView>
    </View>
  );
}
