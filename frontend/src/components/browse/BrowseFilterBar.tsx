import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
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

/**
 * Browse's refinement rail — the one line of controls between the page title
 * and the first result. Every control on it wears the same chip: one height
 * (36pt), one radius (12pt), one hairline stroke, transparent fill, 16pt
 * leading icon, 14sp label. State is stated by stroke and ink, never by a
 * differently shaped or filled control beside its neighbours.
 *
 * The category tree lives here as the first chip. It used to be a full-width
 * disclosure band under the title (FlagshipNavigationRow) that repeated the
 * screen's own heading and spent a fixed 56pt of chrome before any result; the
 * destination, the accessible label and the hint are unchanged. The rail
 * scrolls, so the secondary actions remain one gesture away without inflating
 * permanent chrome.
 */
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
  // The chip shows the same words the sort menu shows. It used to print the
  // persisted value, so Browse read "Sort by Price: Low to High" while the
  // menu underneath it offered "Price: lowest first".
  const sortText = sortLabel(sort);

  return (
    <View style={styles.filterBar}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {/* Category-tree entry — same destination, label and hint as the
            disclosure band it replaces, now as a compact chip. */}
        <AnimatedPressable
          style={styles.filterPill}
          onPress={() => navigation.navigate('CategoryTree')}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('header.allCategories')}
          accessibilityHint={t('header.allCategoriesHint')}
        >
          <AppIcon
            name="dashboard"
            size={IconSize.sm}
            color="textSecondary"
            accessible={false}
          />
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            style={styles.filterPillText}
            numberOfLines={1}
          >
            {t('header.allCategories')}
          </Text>
          <AppIcon
            name="forward"
            size={IconSize.xs}
            color="textMuted"
            accessible={false}
          />
        </AnimatedPressable>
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
            color={hasActiveFilters ? 'textPrimary' : 'textSecondary'}
            accessible={false}
          />
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            style={[styles.filterPillText, hasActiveFilters && styles.filterPillTextActive]}
            numberOfLines={1}>
            {hasActiveFilters ? t('filterBar.filterOn') : t('filterBar.filter')}
          </Text>
        </AnimatedPressable>
        <AnimatedPressable
          style={[styles.filterPill, hasCustomSort && styles.filterPillActive]}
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
            color={hasCustomSort ? 'textPrimary' : 'textSecondary'}
            accessible={false}
          />
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            style={[styles.filterPillText, hasCustomSort && styles.filterPillTextActive]}
            numberOfLines={1}>
            {sortText}
          </Text>
          <AppIcon
            name={sortMenuOpen ? 'chevronUp' : 'chevronDown'}
            size={IconSize.xs}
            color={hasCustomSort ? 'textPrimary' : 'textMuted'}
            accessible={false}
          />
        </AnimatedPressable>
        {canSaveSearch ? (
          <AnimatedPressable
            style={[styles.filterPill, isCurrentSaved && styles.filterPillSaved]}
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
            <Text
              style={[styles.filterPillText, isCurrentSaved && styles.filterPillTextSaved]}
              maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
              numberOfLines={1}
            >
              {isCurrentSaved ? t('filterBar.saved') : t('filterBar.saveSearch')}
            </Text>
          </AnimatedPressable>
        ) : null}
      </ScrollView>
    </View>
  );
}
