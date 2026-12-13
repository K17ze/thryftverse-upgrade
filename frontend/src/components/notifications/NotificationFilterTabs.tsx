import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppGlyph } from '../common/AppGlyph';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Space, Stroke } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { filterLabelForKey, PRIMARY_FILTERS, type NotificationFilter } from './notificationViewModels';

export interface NotificationFilterTabsProps {
  activeFilter: NotificationFilter;
  unreadCount: number;
  onSelect: (filter: NotificationFilter) => void;
  onOpenFilters: () => void;
}

export function NotificationFilterTabs({ activeFilter, unreadCount, onSelect, onOpenFilters }: NotificationFilterTabsProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const { t: tc } = useAppTranslation('common');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const category = PRIMARY_FILTERS.some(({ key }) => key === activeFilter) ? null : filterLabelForKey(activeFilter);

  return (
    <View style={styles.filterBar}>
      <View style={styles.filterControls}>
        <View style={styles.tabs} accessibilityRole="tablist" accessibilityLabel={t('filters.tabListA11y')}>
          {PRIMARY_FILTERS.map(({ key }) => {
            const selected = activeFilter === key;
            const label = filterLabelForKey(key);
            // Counts are a server-owned trust signal. Only the unread tab carries a
            // badge, sourced from the feed's unread total. All/Orders stay as
            // text-only categories so pagination cannot make badges drift.
            const count = key === 'unread' ? unreadCount : undefined;
            return (
              <AnimatedPressable
                key={key}
                style={[styles.tab, selected && styles.tabSelected]}
                onPress={() => onSelect(key)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={count !== undefined && count > 0
                  ? t('filters.tabA11yWithCount', { label, count })
                  : t('filters.tabA11y', { label })}
                hapticFeedback="light"
              >
                <Text style={[styles.label, selected && styles.selectedLabel]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {label}
                </Text>
                {count !== undefined && count > 0 ? (
                  <Text style={styles.count} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{count > 99 ? '99+' : count}</Text>
                ) : null}
              </AnimatedPressable>
            );
          })}
        </View>
        <AnimatedPressable
          style={styles.filterButton}
          onPress={onOpenFilters}
          accessibilityRole="button"
          accessibilityLabel={t('header.filterA11y')}
          accessibilityState={{ selected: category !== null }}
          hapticFeedback="light"
        >
          <AppGlyph name="effects-filter" size="lg" color={category ? 'brand' : 'textSecondary'} decorative />
        </AnimatedPressable>
      </View>
      {category ? (
        <View style={styles.currentCategoryRow}>
          <AnimatedPressable
            style={styles.currentCategory}
            onPress={onOpenFilters}
            accessibilityRole="button"
            accessibilityLabel={t('filters.rowA11y', { label: category })}
            accessibilityHint={t('header.filterA11y')}
            hapticFeedback="light"
          >
            <Text style={styles.selectedLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{category}</Text>
            <AppGlyph name="dropdown-chevron" size="sm" color="brand" decorative />
          </AnimatedPressable>
          <AnimatedPressable
            style={styles.filterButton}
            onPress={() => onSelect('all')}
            accessibilityRole="button"
            accessibilityLabel={tc('buttons.clearFilters')}
            hapticFeedback="light"
          >
            <AppGlyph name="dismiss-action" size="sm" color="textSecondary" decorative />
          </AnimatedPressable>
        </View>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    filterBar: {
      paddingHorizontal: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    filterControls: { flexDirection: 'row', alignItems: 'stretch', columnGap: Space.sm },
    tabs: { flex: 1, minWidth: 0, flexDirection: 'row', columnGap: Space.xs },
    tab: {
      flex: 1,
      minHeight: Control.row,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'center',
      columnGap: Space.xs,
      paddingVertical: Space.xs,
      borderBottomWidth: Stroke.emphasis,
      borderBottomColor: 'transparent',
    },
    tabSelected: { borderBottomColor: colors.brand },
    label: {
      flexShrink: 1,
      textAlign: 'center',
      color: colors.textSecondary,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
    },
    selectedLabel: {
      flexShrink: 1,
      color: colors.textPrimary,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
    },
    count: {
      color: colors.brand,
      fontVariant: ['tabular-nums'],
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
    },
    filterButton: { minWidth: Control.row, minHeight: Control.row, alignItems: 'center', justifyContent: 'center' },
    currentCategoryRow: { flexDirection: 'row', alignItems: 'center', columnGap: Space.xs },
    currentCategory: { flex: 1, minWidth: 0, minHeight: Control.row, flexDirection: 'row', alignItems: 'center', columnGap: Space.xs },
  });
}
