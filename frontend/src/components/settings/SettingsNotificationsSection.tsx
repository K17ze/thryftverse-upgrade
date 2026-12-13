import React from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useSettingsPreferences } from '../../context/SettingsPreferencesContext';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface SettingsNotificationsSectionProps {
  /** OS-level push permission: null until probed (or probe failed). */
  pushPermissionGranted: boolean | null;
  /** True while the enable request is in flight. */
  isTogglingPush: boolean;
  onTogglePushPermission: (enable: boolean) => void;
}

/** NOTIFICATIONS — OS push permission toggle + category/email preferences. */
export function SettingsNotificationsSection({
  pushPermissionGranted,
  isTogglingPush,
  onTogglePushPermission }: SettingsNotificationsSectionProps) {
  const navigation = useNavigation<NavT>();
  const { t: ts } = useAppTranslation('settings');
  const {
    pushEnabledCount,
    pushTotalCount } = useSettingsPreferences();

  const notificationSummary = ts('notificationSummary', {
    enabled: pushEnabledCount,
    total: pushTotalCount,
  });

  return (
    <SettingsSection title={ts('sections.notifications')}>
      <SettingsRow
        glyph={pushPermissionGranted === false ? "notification-muted" : "notification-bell"}
        title={ts('rows.enableNotifications')}
        subtitle={pushPermissionGranted === null ? ts('rows.permissionUnknown') : pushPermissionGranted ? ts('rows.permissionAllowed') : ts('rows.permissionNotAllowed')}
        toggleValue={pushPermissionGranted === true}
        onToggle={(v) => void onTogglePushPermission(v)}
        disabled={isTogglingPush}
        isFirst
      />
      <SettingsRow
        icon="options"
        title={ts('rows.notificationPreferences')}
        subtitle={notificationSummary}
        onPress={() => navigation.navigate('NotificationPreferences')}
      />
      <SettingsRow
        glyph="device-phone"
        title={ts('rows.pushThisDevice')}
        subtitle={ts('rows.pushThisDeviceSubtitle')}
        onPress={() => navigation.navigate('PushNotifications')}
      />
      <SettingsRow
        icon="mail"
        title={ts('rows.emailPreferences')}
        // G1: no notification email sender exists — the per-category store is
        // persisted but nothing reads it. Say so instead of implying the
        // channel is live (the flag behind emailOn/emailOff is local-only).
        subtitle={ts('rows.emailUnavailable')}
        onPress={() => navigation.navigate('EmailNotifications')}
        isLast
      />
    </SettingsSection>
  );
}
