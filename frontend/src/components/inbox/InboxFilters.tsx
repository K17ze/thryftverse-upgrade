import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppSearchBar } from '../ui/AppSearchBar';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { RootStackParamList } from '../../navigation/types';
import type { InboxSegment } from '../../hooks/inbox';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface InboxFiltersProps {
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  segment: InboxSegment;
  /** Primary rail tabs (All / Buying / Selling / Requests). */
  onSelectSegment: (segment: InboxSegment) => void;
  /** Expanded secondary chips (Unread / Archived / Groups) — also collapses the row. */
  onSelectSecondaryFilter: (segment: InboxSegment) => void;
  filterExpanded: boolean;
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
  buyingUnreadCount,
  sellingUnreadCount,
  requestsCount,
}: InboxFiltersProps) {
  const { colors } = useAppTheme();
  const navigation = useNavigation<NavT>();
  const haptic = useHaptic();
  const { t: tr } = useAppTranslation('messaging');
  const t = useMemo(() => ({
    searchWrap: { backgroundColor: colors.surfaceAlt },
    filterChipSecondary: { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
    filterChipSecondaryActive: { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
    filterChipSecondaryText: { color: colors.textSecondary },
    filterChipSecondaryTextActive: { color: colors.textInverse },
    unreadBadgePill: { backgroundColor: colors.brand },
    unreadBadgeText: { color: colors.textInverse },
  }), [colors]);

  return (
    <View style={styles.header}>
      <AppSearchBar
        placeholder={tr('inbox.searchPlaceholder')}
        value={searchQuery}
        onChangeText={onSearchQueryChange}
        onCameraPress={() => navigation.navigate('VisualSearch')}
        containerStyle={[styles.searchWrap, t.searchWrap]}
        inputProps={{
          autoCapitalize: 'none',
          autoCorrect: false,
          accessibilityLabel: tr('inbox.searchA11y'),
        }}
      />
      <View style={styles.filterChipRail}>
        {([
          { key: 'all' as const, label: tr('inbox.all'), badge: 0, badgeKind: null },
          { key: 'buying' as const, label: tr('inbox.buying'), badge: buyingUnreadCount, badgeKind: 'unread' as const },
          { key: 'selling' as const, label: tr('inbox.selling'), badge: sellingUnreadCount, badgeKind: 'unread' as const },
          { key: 'requests' as const, label: tr('inbox.requests'), badge: requestsCount, badgeKind: 'pending' as const },
        ]).map((tab) => {
          const isActive = segment === tab.key;
          // Badge announcements say what the count actually is — unread
          // conversations for Buying/Selling, pending requests for Requests.
          const badgeA11y = tab.badge
            ? tab.badgeKind === 'pending'
              ? tr('inbox.badgePending', { count: tab.badge })
              : tr('inbox.badgeUnread', { count: tab.badge })
            : '';
          return (
            <AnimatedPressable
              key={tab.key}
              style={[
                styles.filterChip,
                t.filterChipSecondary,
                isActive && t.filterChipSecondaryActive,
              ]}
              onPress={() => {
                haptic.light();
                onSelectSegment(tab.key);
              }}
              activeOpacity={0.85}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={tr('inbox.tabA11y', { label: tab.label, badge: badgeA11y })}
            >
              <Text
                style={[
                  styles.filterChipText,
                  t.filterChipSecondaryText,
                  isActive && t.filterChipSecondaryTextActive,
                ]}
                numberOfLines={1}
              >
                {tab.label}
              </Text>
              {(tab.badge ?? 0) > 0 ? (
                <View style={[styles.unreadBadgePill, t.unreadBadgePill, isActive && { backgroundColor: colors.textInverse }]}>
                  <Text style={[styles.unreadBadgeText, t.unreadBadgeText, isActive && { color: colors.textPrimary }]}>
                    {tab.badge! > 99 ? '99+' : tab.badge}
                  </Text>
                </View>
              ) : null}
            </AnimatedPressable>
          );
        })}
      </View>
      {filterExpanded && (
        <View style={styles.filterChips}>
          {([
            { key: 'unread' as const, label: tr('inbox.unreadLabel') },
            { key: 'archived' as const, label: tr('inbox.archived') },
            { key: 'groups' as const, label: tr('inbox.groups') },
          ]).map((chip) => {
            const isActive = segment === chip.key;
            return (
              <AnimatedPressable
                key={chip.key}
                style={[
                  styles.filterChip,
                  t.filterChipSecondary,
                  isActive && t.filterChipSecondaryActive,
                ]}
                onPress={() => {
                  haptic.light();
                  onSelectSecondaryFilter(chip.key);
                }}
                activeOpacity={0.85}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={tr('inbox.filterA11y', { label: chip.label })}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    t.filterChipSecondaryText,
                    isActive && t.filterChipSecondaryTextActive,
                  ]}
                  numberOfLines={1}
                >
                  {chip.label}
                </Text>
              </AnimatedPressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xsSm,
    paddingBottom: 0,
    gap: Space.sm,
  },
  searchWrap: {
    borderRadius: RadiusRoleValue.pillAvatar,
    paddingHorizontal: Space.md,
    minHeight: Space.xxl,
  },
  filterChipRail: {
    flexDirection: 'row',
    gap: Space.sm,
    paddingTop: Space.xs,
    paddingBottom: Space.xs,
  },
  filterChips: {
    flexDirection: 'row',
    gap: Space.sm,
    paddingTop: Space.xs,
    paddingBottom: Space.xs,
  },
  // Measured on device (1080x2400 px @420 dpi, 1 dp = 2.625 px) the chip was
  // only 28.6 dp tall — "All tab" [42,454][148,529], "Requests tab"
  // [554,454][764,529] — because its box was the label plus literal padding and
  // had no height of its own. `Control.hit` is the token this codebase names for
  // the 44 dp secondary/inline control class (the value Pinterest publishes as
  // `closeup_action_button_size`), and 22 other components already declare
  // `minHeight: Control.hit` for the same reason. The drawn box grows; nothing
  // is propped up from outside with `hitSlop`.
  filterChip: {
    minHeight: Control.hit,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.smMd,
    borderRadius: RadiusRoleValue.pillAvatar,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
  },
  unreadBadgePill: {
    borderRadius: RadiusRoleValue.pillAvatar,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    marginLeft: Space.sm,
    minWidth: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: {
    fontSize: TypographyV2.label.size,
    fontFamily: FontFamily.bold,
  },
});
