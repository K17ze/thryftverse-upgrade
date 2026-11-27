import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, FontFamily, HitSlop, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { AppSearchBar } from '../ui/AppSearchBar';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { RootStackParamList } from '../../navigation/types';
import type { InboxSegment } from '../../hooks/inbox';

type NavT = NativeStackNavigationProp<RootStackParamList>;

interface InboxFiltersProps {
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  segment: InboxSegment;
  onSelectSegment: (segment: InboxSegment) => void;
  onSelectSecondaryFilter: (segment: InboxSegment) => void;
  filterExpanded: boolean;
  onToggleFilters: () => void;
  buyingUnreadCount: number;
  sellingUnreadCount: number;
  requestsCount: number;
}

export function InboxFilters({
  searchQuery,
  onSearchQueryChange,
  segment,
  onSelectSegment,
  onSelectSecondaryFilter,
  filterExpanded,
  onToggleFilters,
  buyingUnreadCount,
  sellingUnreadCount,
  requestsCount,
}: InboxFiltersProps) {
  const { colors } = useAppTheme();
  const navigation = useNavigation<NavT>();
  const { t } = useAppTranslation('messaging');

  const folders = [
    { key: 'all', label: t('inbox.all'), count: 0 },
    { key: 'buying', label: t('inbox.buying'), count: buyingUnreadCount },
    { key: 'selling', label: t('inbox.selling'), count: sellingUnreadCount },
    { key: 'requests', label: t('inbox.requests'), count: requestsCount },
  ] as const;
  const filters = [
    { key: 'unread', label: t('inbox.unreadLabel') },
    { key: 'archived', label: t('inbox.archived') },
    { key: 'groups', label: t('inbox.groups') },
  ] as const;
  const activeFilter = filters.find((item) => item.key === segment);

  return (
    <View>
      <View style={styles.searchRow}>
        <AppSearchBar
          placeholder={t('inbox.searchPlaceholder')}
          value={searchQuery}
          onChangeText={onSearchQueryChange}
          onCameraPress={() => navigation.navigate('VisualSearch')}
          containerStyle={styles.search}
        />
        <AnimatedPressable
          testID="inbox-more-filters"
          style={styles.filterButton}
          hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          onPress={onToggleFilters}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('inbox.moreFilters')}
          accessibilityState={{ expanded: filterExpanded }}
        >
          <AppIcon
            concept="filter"
            size="standard"
            variant={filterExpanded || activeFilter ? 'filled' : 'outline'}
            color={filterExpanded || activeFilter ? 'textPrimary' : 'textSecondary'}
            decorative
          />
        </AnimatedPressable>
      </View>
      <View style={[styles.folderStrip, { borderBottomColor: colors.border }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.folderContent}
        >
          <View style={styles.folderRail} accessibilityRole="tablist">
            {folders.map((folder) => {
              const selected = folder.key === segment;
              const countLabel = folder.count > 0
                ? t(folder.key === 'requests' ? 'inbox.badgePending' : 'inbox.badgeUnread', { count: folder.count })
                : '';
              return (
                <AnimatedPressable
                  key={folder.key}
                  testID={`inbox-folder-${folder.key}`}
                  style={styles.folderButton}
                  hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
                  onPress={() => onSelectSegment(folder.key)}
                  hapticFeedback="light"
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${folder.label}${countLabel}`}
                >
                  <Text style={[styles.folderLabel, { color: selected ? colors.textPrimary : colors.textSecondary }]}>
                    {folder.label}
                  </Text>
                  {folder.count > 0 && (
                    <Text style={[styles.count, { color: colors.brand }]}>
                      {folder.count > 99 ? '99+' : folder.count}
                    </Text>
                  )}
                  {selected && <View style={[styles.selectionLine, { backgroundColor: colors.textPrimary }]} />}
                </AnimatedPressable>
              );
            })}
          </View>
        </ScrollView>
      </View>
      {filterExpanded ? (
        <View style={styles.secondaryRail} accessibilityRole="tablist" accessibilityLabel={t('inbox.moreFilters')}>
          {filters.map(({ key, label }) => {
            const selected = key === segment;
            return (
              <AnimatedPressable
                key={key}
                testID={`inbox-filter-${key}`}
                style={[styles.secondaryButton, selected && { backgroundColor: colors.surfaceAlt }]}
                hitSlop={HitSlop.around(Control.row)}
                onPress={() => onSelectSecondaryFilter(key)}
                hapticFeedback="light"
                accessibilityRole="tab"
                accessibilityLabel={label}
                accessibilityState={{ selected }}
              >
                <Text style={[styles.folderLabel, { color: selected ? colors.textPrimary : colors.textSecondary }]}>
                  {label}
                </Text>
              </AnimatedPressable>
            );
          })}
        </View>
      ) : activeFilter ? (
        <Text style={[styles.activeFilter, { color: colors.textSecondary }]} accessibilityRole="header">
          {activeFilter.label}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
  },
  search: {
    flex: 1,
    minWidth: 0,
  },
  filterButton: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  folderStrip: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  folderContent: {
    paddingHorizontal: Space.md,
  },
  folderRail: {
    flexDirection: 'row',
    gap: Space.sm,
  },
  folderButton: {
    minHeight: Control.row,
    minWidth: Control.hit,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xs,
    gap: Space.xs,
  },
  folderLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  count: {
    fontSize: TypographyV2.label.size,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
    lineHeight: TypographyV2.meta.lineHeight,
  },
  selectionLine: {
    position: 'absolute',
    start: 0,
    end: 0,
    bottom: 0,
    height: Stroke.emphasis,
  },
  secondaryRail: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
  },
  secondaryButton: {
    minHeight: Control.row,
    justifyContent: 'center',
    paddingHorizontal: Space.smMd,
  },
  activeFilter: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
  },
});
