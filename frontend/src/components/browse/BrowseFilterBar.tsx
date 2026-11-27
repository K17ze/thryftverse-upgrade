import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/designTokens';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useSortLabel } from '../filters/useContextualSortOptions';
import type { RootStackParamList } from '../../navigation/types';
import type { BrowseFilterState } from '../../store/useStore';
import type { BrowseStyles } from './browseStyles';

interface BrowseFilterBarProps {
  styles: BrowseStyles;
  categoryId: string;
  subcategoryId?: string;
  title?: string;
  browseContextKey: string;
  sort: BrowseFilterState['sort'];
  hasActiveFilters: boolean;
  sortMenuOpen: boolean;
  onToggleSortMenu: () => void;
  canSaveSearch: boolean;
  isCurrentSaved: boolean;
  onSaveSearch: () => void;
}

export function BrowseFilterBar({
  styles,
  categoryId,
  subcategoryId,
  title,
  browseContextKey,
  sort,
  hasActiveFilters,
  sortMenuOpen,
  onToggleSortMenu,
  canSaveSearch,
  isCurrentSaved,
  onSaveSearch,
}: BrowseFilterBarProps) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { t } = useAppTranslation('browse');
  const sortLabel = useSortLabel();
  const hasCustomSort = sort !== 'Recommended';
  // The pill shows the same words the sort menu shows. It used to print the
  // persisted value, so Browse read "Sort by Price: Low to High" while the
  // menu underneath it offered "Price: lowest first".
  const sortText = sortLabel(sort);

  return (
    <View style={styles.filterBar}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        <AnimatedPressable
          style={[styles.filterPill, hasActiveFilters && styles.filterPillActive]}
          onPress={() => navigation.navigate('Filter', { categoryId, subcategoryId, title, browseContextKey })}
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
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            style={[styles.filterPillText, hasActiveFilters && styles.filterPillTextActive]}>
            {hasActiveFilters ? t('filterBar.filterOn') : t('filterBar.filter')}
          </Text>
        </AnimatedPressable>
        <AnimatedPressable
          style={[styles.sortTrigger, hasCustomSort && styles.sortTriggerActive]}
          onPress={onToggleSortMenu}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('filters:sortOptions.currentA11y', { label: sortText })}
          accessibilityHint={t('filters:sortOptions.openA11y')}
          accessibilityState={{ expanded: sortMenuOpen }}
        >
          <AppIcon
            name="sort"
            size={IconSize.sm}
            color={hasCustomSort ? 'textPrimary' : 'textMuted'}
            accessible={false}
          />
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            style={[styles.sortTriggerText, hasCustomSort && styles.sortTriggerTextActive]}>
            {sortText}
          </Text>
          <AppIcon
            name={sortMenuOpen ? 'chevronUp' : 'chevronDown'}
            size={IconSize.micro}
            color={hasCustomSort ? 'textPrimary' : 'textMuted'}
            accessible={false}
          />
        </AnimatedPressable>
        {canSaveSearch ? (
          <AnimatedPressable
            style={styles.saveSearchAction}
            activeOpacity={0.85}
            onPress={onSaveSearch}
            disabled={isCurrentSaved}
            accessibilityLabel={isCurrentSaved ? t('filterBar.savedA11y') : t('filterBar.saveA11y')}
            accessibilityRole="button"
            accessibilityState={{ disabled: isCurrentSaved, selected: isCurrentSaved }}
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
        ) : null}
      </ScrollView>
    </View>
  );
}
