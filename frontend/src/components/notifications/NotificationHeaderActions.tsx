import React from 'react';
import { View, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { haptics } from '../../utils/haptics';
import { Control } from '../../theme/designTokens';
import type { NotificationFilter } from './notificationViewModels';

export interface NotificationHeaderActionsProps {
  activeFilter: NotificationFilter;
  unreadCount: number;
  onOpenFilters: () => void;
  onOpenPreferences: () => void;
  onMarkAllRead: () => void;
}

/**
 * Header right-action cluster: overflow filter funnel (filled when a filter
 * is active), notification preferences, and mark-all-as-read (only rendered
 * while unread notifications exist).
 */
export function NotificationHeaderActions({
  activeFilter,
  unreadCount,
  onOpenFilters,
  onOpenPreferences,
  onMarkAllRead,
}: NotificationHeaderActionsProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  return (
    <View style={styles.headerActions}>
      <AnimatedPressable
        style={styles.headerAction}
        onPress={() => { haptics.tap(); onOpenFilters(); }}
        accessibilityLabel={t('header.filterA11y')}
        accessibilityRole="button"
        hapticFeedback="light"
      >
        <AppIcon
          name={activeFilter !== 'all' ? 'filter' : 'filter-outline'}
          size="md"
          color={activeFilter !== 'all' ? 'brand' : 'textSecondary'}
        />
      </AnimatedPressable>
      <AnimatedPressable
        style={styles.headerAction}
        onPress={onOpenPreferences}
        accessibilityLabel={t('header.preferencesA11y')}
        accessibilityRole="button"
        hapticFeedback="light"
      >
        <AppIcon name="settings-outline" size="md" color="textSecondary" />
      </AnimatedPressable>
      {unreadCount > 0 ? (
        <AnimatedPressable
          style={styles.headerAction}
          onPress={onMarkAllRead}
          accessibilityRole="button"
          accessibilityLabel={t('header.markAllReadA11y', { count: unreadCount })}
          hapticFeedback="light"
        >
          <AppIcon name="checkmark-done-outline" size={Control.icon} color="textPrimary" />
        </AnimatedPressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center' },
  headerAction: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
});
