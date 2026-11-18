/**
 * PushNotificationsScreen — channel-specific push delivery sub-screen.
 *
 * Owns this device's push delivery: OS permission state and Expo push-token
 * registration (register/pause via /notifications/devices). Notification
 * categories and quiet hours are NOT duplicated here — they live in the
 * canonical NotificationPreferencesScreen, linked below.
 */
import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Linking } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AppIcon } from '../components/common/AppIcon';
import { Control, Space, HitSlop } from '../theme/designTokens';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useToast } from '../context/ToastContext';
import { useSettingsPreferences } from '../context/SettingsPreferencesContext';
import { parseApiError } from '../lib/apiClient';
import {
  registerCurrentPushDevice,
  deactivateCurrentPushDevice,
  isCurrentDeviceRegistered,
  getStoredPushDeviceId } from '../lib/pushDevice';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { SettingsSection } from '../components/settings/SettingsSection';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { SettingsRow } from '../components/settings/SettingsRow';
import { haptics } from '../utils/haptics';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { TypographyV2 } from '../theme/typography.v2';
import { IconSize } from '../theme/iconTokens';

type Props = NativeStackScreenProps<RootStackParamList, 'PushNotifications'>;

export default function PushNotificationsScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const { show } = useToast();
  const { pushEnabledCount: enabledCount } = useSettingsPreferences();
  const [isSyncingDevice, setIsSyncingDevice] = React.useState(false);
  const [registeredDeviceId, setRegisteredDeviceId] = React.useState<number | null>(null);
  const [isDeviceRegistered, setIsDeviceRegistered] = React.useState(false);
  const [pushPermissionStatus, setPushPermissionStatus] = React.useState<Notifications.NotificationPermissionsStatus | null>(null);

  const styles = useMemo(() => createStyles(colors), [colors]);

  React.useEffect(() => {
    Notifications.getPermissionsAsync()
      .then(setPushPermissionStatus)
      .catch(() => setPushPermissionStatus(null));
  }, []);

  React.useEffect(() => {
    void (async () => {
      try {
        // "This device" is identified by the device id persisted at
        // registration time — server list responses redact tokens, so
        // matching on "any active device" would misreport another device
        // on the account as this one.
        const registered = await isCurrentDeviceRegistered();
        setIsDeviceRegistered(registered);
        if (registered) {
          setRegisteredDeviceId(await getStoredPushDeviceId());
        }
      } catch {
        // best-effort
      }
    })();
  }, []);

  const ensureDeviceRegistration = React.useCallback(async () => {
    setIsSyncingDevice(true);
    try {
      const permission = await Notifications.getPermissionsAsync();
      let finalStatus = permission.status;
      if (finalStatus !== 'granted') {
        const request = await Notifications.requestPermissionsAsync();
        finalStatus = request.status;
      }
      if (finalStatus !== 'granted') {
        show(t('push.toasts.permDenied'), 'error');
        return;
      }
      const device = await registerCurrentPushDevice({
        enabledNotificationTypes: enabledCount });
      setRegisteredDeviceId(device.id);
      setIsDeviceRegistered(true);
      haptics.success();
      show(t('push.toasts.registered'), 'success');
    } catch (error) {
      const parsed = parseApiError(error, t('push.toasts.registerFailed'));
      show(parsed.message, 'error');
    } finally {
      setIsSyncingDevice(false);
    }
  }, [enabledCount, show, t]);

  const disableDeviceRegistration = React.useCallback(async () => {
    if (!registeredDeviceId) {
      setIsDeviceRegistered(false);
      show(t('push.toasts.alreadyUnregistered'), 'info');
      return;
    }
    setIsSyncingDevice(true);
    try {
      await deactivateCurrentPushDevice();
      setIsDeviceRegistered(false);
      setRegisteredDeviceId(null);
      show(t('push.toasts.paused'), 'info');
    } catch (error) {
      const parsed = parseApiError(error, t('push.toasts.pauseFailed'));
      show(parsed.message, 'error');
    } finally {
      setIsSyncingDevice(false);
    }
  }, [registeredDeviceId, show, t]);

  const handleDeliveryToggle = React.useCallback((v: boolean) => {
    haptics.tap();
    if (v) {
      void ensureDeviceRegistration();
    } else {
      void disableDeviceRegistration();
    }
  }, [disableDeviceRegistration, ensureDeviceRegistration]);

  const permissionDenied = pushPermissionStatus?.status === 'denied';

  return (
    <FlagshipScreen header={<FlagshipHeader title={t('push.title')} onBack={() => navigation.goBack()} />}>
      {permissionDenied && (
        <View style={styles.permissionBanner}>
          <AppIcon name="notifications-off-outline" size={Control.iconCompact} color="dangerText" decorative />
          <Text style={styles.permissionBannerText}>
            {t('push.blocked')}
          </Text>
          <AnimatedPressable
            onPress={() => Linking.openSettings()}
            activeOpacity={0.7}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('prefs.openSettingsA11y')}
            hitSlop={HitSlop.around(IconSize.md)}
          >
            <Text style={styles.permissionBannerAction}>{t('prefs.openSettings')}</Text>
          </AnimatedPressable>
        </View>
      )}

      {/* Posture summary — flat canvas, no card chrome */}
      <View style={styles.postureSummary}>
        <Text style={[styles.postureTitle, { color: colors.textPrimary }]}>
          {isDeviceRegistered ? t('push.onForDevice') : t('push.offForDevice')}
        </Text>
        <Text style={[styles.postureSubtitle, { color: colors.textSecondary }]}>
          {isDeviceRegistered
            ? t('push.registeredDesc')
            : t('push.registerDesc')}
        </Text>
      </View>

      <SettingsSection title={t('push.thisDevice')} noCard>
        <SettingsRow
          icon="phone-portrait-outline"
          title={t('push.delivery')}
          subtitle={isDeviceRegistered ? t('push.registered') : t('push.notRegistered')}
          toggleValue={isDeviceRegistered}
          onToggle={handleDeliveryToggle}
          syncing={isSyncingDevice}
          isFirst
          isLast
        />
      </SettingsSection>

      <SettingsSection title={t('push.whatYouReceive')} noCard>
        <SettingsRow
          icon="options-outline"
          title={t('push.categoriesAndQuiet')}
          subtitle={t('push.categoriesAndQuietDesc')}
          onPress={() => navigation.navigate('NotificationPreferences')}
          isFirst
          isLast
        />
      </SettingsSection>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    permissionBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      backgroundColor: colors.surfaceAlt,
      paddingVertical: Space.sm,
      paddingHorizontal: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    permissionBannerText: {
      flex: 1,
      color: colors.textSecondary,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    permissionBannerAction: {
      color: colors.brand,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    postureSummary: {
      paddingHorizontal: Space.md,
      paddingTop: Space.md,
      paddingBottom: Space.sm },
    postureTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing },
    postureSubtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      marginTop: Space.xxs } });
}
