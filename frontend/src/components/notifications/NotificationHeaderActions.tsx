import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { AnimatedPressable } from '../AnimatedPressable';
import { Control } from '../../theme/designTokens';

export interface NotificationHeaderActionsProps {
  unreadCount: number;
  isMarkingAllRead: boolean;
  onOpenPreferences: () => void;
  onMarkAllRead: () => void;
}

export function NotificationHeaderActions({ unreadCount, isMarkingAllRead, onOpenPreferences, onMarkAllRead }: NotificationHeaderActionsProps) {
  const { t } = useAppTranslation('notifications');
  return (
    <View style={styles.actions}>
      {unreadCount > 0 || isMarkingAllRead ? (
        <AnimatedPressable
          style={styles.target}
          onPress={onMarkAllRead}
          disabled={isMarkingAllRead}
          accessibilityRole="button"
          accessibilityLabel={t('header.markAllReadA11y', { count: unreadCount })}
          accessibilityState={{ busy: isMarkingAllRead, disabled: isMarkingAllRead }}
          hapticFeedback="none"
        >
          <AppIcon name="checkmark-done-outline" size="standard" color={isMarkingAllRead ? 'textMuted' : 'textPrimary'} decorative />
        </AnimatedPressable>
      ) : null}
      <AnimatedPressable
        style={styles.target}
        onPress={onOpenPreferences}
        accessibilityRole="button"
        accessibilityLabel={t('header.preferencesA11y')}
        hapticFeedback="light"
      >
        <AppIcon name="settings-outline" size="standard" color="textSecondary" decorative />
      </AnimatedPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center' },
  target: { width: Control.row, height: Control.row, alignItems: 'center', justifyContent: 'center' },
});
