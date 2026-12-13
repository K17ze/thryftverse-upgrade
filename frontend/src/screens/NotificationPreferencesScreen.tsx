/**
 * NotificationPreferencesScreen — consolidated notification control surface.
 *
 * The canonical notification preference editor: a single screen covering the
 * master push control, every per-category toggle (grouped into one section per
 * PUSH_NOTIFICATION_GROUPS category), quiet hours, and notification preview
 * visibility. PushNotificationsScreen is the channel-specific sub-screen —
 * it owns this device's push delivery registration only and links here for
 * categories and quiet hours.
 *
 * Structure follows the settings grammar: a SettingsSection per category
 * (header + SettingsRow switches), and no section is rendered for a category
 * with no settings. The master is a pause gate at the top: it never flips the
 * stored per-channel values, it disables their rows so the mix is preserved.
 *
 * Each toggle row is a single accessibility stop. SettingsRow owns the switch
 * role, label and checked state; its visual PremiumToggle is hidden from the
 * accessibility tree so the row is not announced twice.
 *
 * P0 FIX (report 18): Category toggles now sync to the server via
 * notificationsApi, not just device-local AsyncStorage. The false "Most
 * preferences sync across devices" banner has been removed — preferences
 * DO sync now.
 *
 * Quiet hours and the notification-preview policy are also server-persisted
 * (user-level fields on the preferences PUT). Local state stays as the
 * instant-reactive cache — the server is reconciled on mount and every
 * change is pushed with rollback on failure, matching the category-toggle
 * pattern.
 *
 * The progress meter gamification ("5 of 8 enabled") has been removed.
 * Interruption is not a completion game — per AGENTS.md §4 anti-AI design.
 *
 * Design (per AGENTS.md §4):
 * - Flat composition, hairline separators, no card-on-card
 * - Max two non-avatar radius sizes (Radius.md for cells, Radius.lg for hero)
 * - Max three type sizes per viewport (title, body, caption)
 * - All colors via useAppTheme(), all geometry via design tokens
 *
 * State coverage (per AGENTS.md §14):
 * - Populated: full preference set
 * - Disabled: master pause disables all dependent rows without touching them
 * - Syncing: server preference sync in progress
 * - Error: server sync failed, rollback to last known state
 */
import React from 'react';
import { View, Text, StyleSheet, Linking, ActivityIndicator } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppGlyph } from '../components/common/AppGlyph';
import { AppIcon } from '../components/common/AppIcon';
import { Control, HitSlop, Radius, Space } from '../theme/designTokens';
import * as Notifications from 'expo-notifications';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { SettingsInfoBanner } from '../components/settings/SettingsInfoBanner';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { useSettingsPreferences } from '../context/SettingsPreferencesContext';
import {
  PUSH_NOTIFICATION_DEFINITIONS,
  PUSH_NOTIFICATION_GROUPS } from '../preferences/settingsPreferences';
import {
  getNotificationPreferences,
  sendTestPushNotification,
  updateNotificationPreferences,
  type NotificationPreviewPolicy } from '../services/notificationsApi';
import { BottomSheetPicker } from '../components/BottomSheetPicker';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { TypographyV2 } from '../theme/typography.v2';
import { formatHour } from '../utils/timeFormat';
import { IconSize } from '../theme/iconTokens';

type Props = NativeStackScreenProps<RootStackParamList, 'NotificationPreferences'>;

const SHOW_PREVIEW_KEY = '@thryftverse/notif_prefs_show_preview';

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => i);
const HOUR_LABELS = HOUR_OPTIONS.map((h) => formatHour(h));

const PREVIEW_POLICY_ORDER: NotificationPreviewPolicy[] = ['full', 'sender_only', 'hidden'];

export default function NotificationPreferencesScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const haptic = useHaptic();
  const { show } = useToast();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const {
    pushNotificationToggles: toggles,
    setPushNotificationToggle,
    quietHours,
    setQuietHours } = useSettingsPreferences();

  // Preview policy — server-persisted ('full' | 'sender_only' | 'hidden');
  // AsyncStorage is the first-paint cache until the GET reconciles.
  const [previewPolicy, setPreviewPolicy] = React.useState<NotificationPreviewPolicy>('full');
  const [previewPickerOpen, setPreviewPickerOpen] = React.useState(false);
  const [editingQuietTime, setEditingQuietTime] = React.useState<'start' | 'end' | null>(null);
  const [syncingKeys, setSyncingKeys] = React.useState<Set<string>>(new Set());
  const [prefsLoading, setPrefsLoading] = React.useState(true);
  const [prefsLoadError, setPrefsLoadError] = React.useState(false);
  const [prefsRetryKey, setPrefsRetryKey] = React.useState(0);
  const prefsRequestId = React.useRef(0);
  // Master pause is server-persisted (the 'master' sentinel preference row,
  // enforced at push time). Pausing keeps every per-channel value exactly as
  // stored, so resuming restores the user's mix without rewriting it.
  const [notificationsPaused, setNotificationsPaused] = React.useState(false);
  const [pushPermissionStatus, setPushPermissionStatus] = React.useState<Notifications.NotificationPermissionsStatus | null>(null);

  React.useEffect(() => {
    Notifications.getPermissionsAsync()
      .then(setPushPermissionStatus)
      .catch(() => setPushPermissionStatus(null));
  }, []);

  // Sync server preferences on mount and retry. The local preview value is
  // only a cache: read it alongside the server, then let the server win.
  // Preference controls stay hidden until this read succeeds so context
  // defaults never look like confirmed account settings after a failure.
  React.useEffect(() => {
    let active = true;
    const requestId = ++prefsRequestId.current;
    const isCurrent = () => active && requestId === prefsRequestId.current;
    setPrefsLoading(true);
    setPrefsLoadError(false);
    (async () => {
      try {
        const [cachedPreview, serverPrefs] = await Promise.all([
          AsyncStorage.getItem(SHOW_PREVIEW_KEY).catch(() => null),
          getNotificationPreferences(),
        ]);
        if (!isCurrent()) return;
        for (const [key, enabled] of Object.entries(serverPrefs.preferences)) {
          if (toggles[key] !== undefined && toggles[key] !== enabled) {
            setPushNotificationToggle(key, enabled);
          }
        }
        if (serverPrefs.quietHours) {
          setQuietHours(serverPrefs.quietHours);
        }
        const cachedPolicy: NotificationPreviewPolicy | undefined =
          cachedPreview === 'true' || cachedPreview === 'full' ? 'full'
            : cachedPreview === 'false' || cachedPreview === 'hidden' ? 'hidden'
            : cachedPreview === 'sender_only' ? 'sender_only'
            : undefined;
        const resolvedPreview = serverPrefs.previewPolicy ?? cachedPolicy;
        if (resolvedPreview) {
          setPreviewPolicy(resolvedPreview);
          if (serverPrefs.previewPolicy) {
            AsyncStorage.setItem(SHOW_PREVIEW_KEY, serverPrefs.previewPolicy).catch(() => {});
          }
        }
        // Master pause is server-authoritative — absent means not paused.
        if (serverPrefs.masterEnabled !== undefined) {
          setNotificationsPaused(!serverPrefs.masterEnabled);
        }
      } catch {
        if (isCurrent()) setPrefsLoadError(true);
      } finally {
        if (isCurrent()) setPrefsLoading(false);
      }
    })();
    return () => {
      active = false;
      if (prefsRequestId.current === requestId) prefsRequestId.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsRetryKey]);

  // Preview policy — persisted server-side so the lock-screen posture
  // follows the account, not the device. AsyncStorage stays as the local
  // cache; rollback mirrors the category-toggle pattern.
  const handlePreviewPolicyChange = React.useCallback((policy: NotificationPreviewPolicy) => {
    haptic.selection();
    setPreviewPickerOpen(false);
    if (policy === previewPolicy) return;
    const previous = previewPolicy;
    setPreviewPolicy(policy);
    AsyncStorage.setItem(SHOW_PREVIEW_KEY, policy).catch(() => {});
    updateNotificationPreferences({
      preferences: { ...toggles },
      previewPolicy: policy,
    }).catch(() => {
      setPreviewPolicy(previous);
      AsyncStorage.setItem(SHOW_PREVIEW_KEY, previous).catch(() => {});
      show(t('prefs.toasts.previewFailed'), 'error');
    });
  }, [haptic, previewPolicy, toggles, show, t]);

  // Quiet hours — user-level on the server so every device honours the
  // same DND window. Local state applies instantly; failure rolls back.
  const applyQuietHours = React.useCallback(
    async (patch: Partial<typeof quietHours>) => {
      const previous = quietHours;
      const next = { ...quietHours, ...patch };
      setQuietHours(patch);
      try {
        await updateNotificationPreferences({
          preferences: { ...toggles },
          quietHours: {
            ...next,
            // The window is wall-clock in the user's zone — the server
            // evaluates it there, not UTC.
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        });
      } catch {
        setQuietHours(previous);
        show(t('prefs.toasts.quietFailed'), 'error');
      }
    },
    [quietHours, toggles, setQuietHours, show, t]
  );

  const masterOn = !notificationsPaused;

  // Master is a pause gate, not a bulk edit: turning it off leaves every
  // stored per-channel value untouched — the server suppresses push for all
  // categories (critical forced events excepted) until resumed. The rows
  // render disabled and their toggles are inert while paused so a stray
  // activation cannot persist a change the user did not choose.
  const handleMasterToggle = (v: boolean) => {
    haptic.selection();
    const nextPaused = !v;
    setNotificationsPaused(nextPaused);
    updateNotificationPreferences({
      preferences: { ...toggles },
      masterEnabled: v,
    }).catch(() => {
      setNotificationsPaused(!nextPaused);
      show(t('prefs.toasts.prefFailed'), 'error');
    });
  };

  // Category sections come from the definitions' own group field, so a group
  // with no settings is never rendered and a toggle cannot be filed under a
  // category it does not belong to.
  const categorySections = React.useMemo(
    () =>
      PUSH_NOTIFICATION_GROUPS.map((group) => ({
        ...group,
        items: PUSH_NOTIFICATION_DEFINITIONS.filter((item) => item.group === group.key),
      })).filter((section) => section.items.length > 0),
    []
  );

  const toggleCategory = async (key: string) => {
    // The rows are disabled while paused; this guard keeps a stray activation
    // (or a switch reached through an accessibility service) from persisting.
    if (notificationsPaused) return;
    const nextEnabled = !toggles[key];
    haptic.selection();
    setPushNotificationToggle(key, nextEnabled);
    setSyncingKeys((prev) => new Set(prev).add(key));
    try {
      await updateNotificationPreferences({ preferences: { [key]: nextEnabled } });
    } catch {
      // Rollback on failure
      setPushNotificationToggle(key, !nextEnabled);
      show(t('prefs.toasts.prefFailed'), 'error');
    } finally {
      setSyncingKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handleTestNotification = async () => {
    haptic.medium();
    try {
      const { status } = await Notifications.getPermissionsAsync();
      if (status !== 'granted') {
        show(t('prefs.toasts.enableToTest'), 'error');
        return;
      }
      // Exercise the real pipeline (queue → Expo → device) — a local
      // scheduled notification proves nothing about server delivery.
      await sendTestPushNotification({
        title: t('prefs.toasts.testTitle'),
        body: t('prefs.toasts.testBody'),
      });
      show(t('prefs.toasts.testSent'), 'success');
    } catch {
      show(t('prefs.toasts.testFailed'), 'error');
    }
  };

  return (
    <View style={{ flex: 1 }}>
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('screen.title')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      {/* ── Posture summary — flat, no gamification ── */}
      {pushPermissionStatus?.status === 'denied' && (
        <View
          style={[styles.permissionBanner, { backgroundColor: colors.surfaceAlt }]}
          accessibilityRole="alert"
          accessibilityLabel={t('prefs.blockedA11y')}
        >
          <AppGlyph name="notification-muted" size={Control.iconCompact} color="dangerText" decorative />
          <Text style={[styles.permissionBannerText, { color: colors.textSecondary }]}>
            {t('prefs.blocked')}
          </Text>
          <AnimatedPressable
            scaleValue={0.98}
            hapticFeedback="light"
            onPress={() => Linking.openSettings()}
            accessibilityRole="button"
            accessibilityLabel={t('prefs.openSettingsA11y')}
            hitSlop={HitSlop.around(IconSize.md)}
          >
            <Text style={[styles.permissionBannerAction, { color: colors.brand }]}>{t('prefs.openSettings')}</Text>
          </AnimatedPressable>
        </View>
      )}

      {prefsLoading ? (
        <SettingsSection title={t('prefs.categories')} noCard>
          <View style={styles.prefsLoading} accessibilityRole="progressbar">
            <ActivityIndicator size="small" color={colors.textSecondary} />
            <Text style={[styles.prefsLoadingText, { color: colors.textMuted }]}>
              {t('prefs.loading')}
            </Text>
          </View>
        </SettingsSection>
      ) : prefsLoadError ? (
        <View style={styles.prefsError} accessibilityRole="alert">
          <Text style={[styles.prefsErrorText, { color: colors.textSecondary }]}>
            {t('prefs.loadFailed')}
          </Text>
          <AnimatedPressable
            style={styles.prefsRetry}
            onPress={() => setPrefsRetryKey((value) => value + 1)}
            accessibilityRole="button"
            accessibilityLabel={t('prefs.retryLoad')}
            hapticFeedback="light"
          >
            <Text style={[styles.prefsRetryText, { color: colors.brand }]}>
              {t('common:buttons.retry')}
            </Text>
          </AnimatedPressable>
        </View>
      ) : (
        <>
          {/* ── Master toggle — a pause gate, not a category reset ── */}
          <SettingsSection title={t('prefs.delivery')} noCard>
            <SettingsRow
              glyph={masterOn ? "notification-bell" : "notification-muted"}
              title={t('prefs.pushNotifications')}
              subtitle={masterOn ? t('prefs.alertsReachDevice') : t('prefs.pausedCategoriesKept')}
              toggleValue={masterOn}
              onToggle={(v) => void handleMasterToggle(v)}
              isFirst
              isLast
            />
          </SettingsSection>

          {/* ── Category toggles — one section per category with rows ── */}
          {categorySections.map((section) => (
            <SettingsSection key={section.key} title={t(`prefs.groups.${section.key}`, { defaultValue: section.label })} noCard>
              {section.items.map((item, idx) => (
                <SettingsRow
                  key={item.key}
                  icon={item.icon}
                  title={t(`prefs.category.${item.key}.label`, { defaultValue: item.label })}
                  subtitle={t(`prefs.category.${item.key}.subtitle`, { defaultValue: item.subtitle })}
                  toggleValue={!!toggles[item.key]}
                  onToggle={() => void toggleCategory(item.key)}
                  disabled={!masterOn}
                  syncing={syncingKeys.has(item.key)}
                  isFirst={idx === 0}
                  isLast={idx === section.items.length - 1}
                />
              ))}
            </SettingsSection>
          ))}

          {/* ── Quiet Hours ── */}
          <SettingsSection title={t('prefs.quietHours')} noCard>
            <SettingsRow
              icon="moon-outline"
              title={t('prefs.doNotDisturb')}
              toggleValue={quietHours.enabled}
              onToggle={() => { haptic.selection(); void applyQuietHours({ enabled: !quietHours.enabled }); }}
              isFirst
              isLast={!quietHours.enabled}
            />
            {quietHours.enabled ? (
              <View style={styles.quietHoursRow}>
                <AnimatedPressable
                  scaleValue={0.98}
                  hapticFeedback="light"
                  style={styles.quietTimePicker}
                  onPress={() => setEditingQuietTime(editingQuietTime === 'start' ? null : 'start')}
                  accessibilityRole="button"
                  accessibilityLabel={t('prefs.quietStartA11y', { time: formatHour(quietHours.startHour) })}
                >
                  <Text style={styles.quietTimeLabel}>{t('prefs.from')}</Text>
                  <Text style={styles.quietTimeValue}>{formatHour(quietHours.startHour)}</Text>
                  <AppIcon name="chevron-down" size="xs" color="textMuted" decorative />
                </AnimatedPressable>
                <AppIcon name="arrow-forward" size="sm" color="textMuted" decorative />
                <AnimatedPressable
                  scaleValue={0.98}
                  hapticFeedback="light"
                  style={[styles.quietTimePicker, { backgroundColor: colors.surfaceAlt }]}
                  onPress={() => setEditingQuietTime(editingQuietTime === 'end' ? null : 'end')}
                  accessibilityRole="button"
                  accessibilityLabel={t('prefs.quietEndA11y', { time: formatHour(quietHours.endHour) })}
                >
                  <Text style={[styles.quietTimeLabel, { color: colors.textMuted }]}>{t('prefs.to')}</Text>
                  <Text style={[styles.quietTimeValue, { color: colors.textPrimary }]}>{formatHour(quietHours.endHour)}</Text>
                  <AppIcon name="chevron-down" size="xs" color="textMuted" decorative />
                </AnimatedPressable>
              </View>
            ) : null}
            {quietHours.enabled ? (
              <SettingsInfoBanner
                icon="moon-outline"
                text={t('prefs.quietInfo', {
                  start: formatHour(quietHours.startHour),
                  end: formatHour(quietHours.endHour) })}
              />
            ) : null}
          </SettingsSection>

          {/* ── Notification preview — lock-screen policy, three choices ── */}
          <SettingsSection title={t('prefs.lockScreen')} noCard>
            <SettingsRow
              icon="eye-off-outline"
              title={t('prefs.preview')}
              subtitle={t(`prefs.previewOptions.${previewPolicy}`)}
              onPress={() => { haptic.selection(); setPreviewPickerOpen(true); }}
              isFirst
              isLast
            />
          </SettingsSection>
        </>
      )}

      {/* ── Diagnostics — quiet footer action, not a settings row ── */}
        <AnimatedPressable
          scaleValue={0.98}
          hapticFeedback="light"
          onPress={() => void handleTestNotification()}
          style={styles.testLink}
          accessibilityRole="button"
          accessibilityLabel={t('prefs.sendTestA11y')}
        >
          <Text style={[styles.testLinkText, { color: colors.textMuted }]}>
            {t('prefs.sendTest')}
          </Text>
        </AnimatedPressable>

    </FlagshipScreen>

      {/* BottomSheetPickers MUST be rendered OUTSIDE FlagshipScreen's
          ScrollView. When inside the ScrollView, absoluteFill fills the
          scrollable content container — not the screen viewport — so the
          sheet renders below the fold and is invisible to the user. */}
      {/* ── Quiet-hours pickers — bottom sheet, not a 24-cell wall ── */}
      <BottomSheetPicker
        visible={editingQuietTime !== null}
        onClose={() => setEditingQuietTime(null)}
        title={editingQuietTime === 'start' ? t('prefs.quietStart') : t('prefs.quietEnd')}
        options={HOUR_LABELS}
        selectedValue={formatHour(editingQuietTime === 'start' ? quietHours.startHour : quietHours.endHour)}
        onSelect={(label) => {
          const hour = HOUR_OPTIONS[HOUR_LABELS.indexOf(label)];
          if (hour === undefined) return;
          if (editingQuietTime === 'start') {
            void applyQuietHours({ startHour: hour });
          } else if (editingQuietTime === 'end') {
            void applyQuietHours({ endHour: hour });
          }
          setEditingQuietTime(null);
        }}
      />

      <BottomSheetPicker
        visible={previewPickerOpen}
        onClose={() => setPreviewPickerOpen(false)}
        title={t('prefs.preview')}
        options={PREVIEW_POLICY_ORDER.map((policy) => t(`prefs.previewOptions.${policy}`))}
        selectedValue={t(`prefs.previewOptions.${previewPolicy}`)}
        onSelect={(label) => {
          const policy = PREVIEW_POLICY_ORDER.find((p) => t(`prefs.previewOptions.${p}`) === label);
          if (policy) handlePreviewPolicyChange(policy);
        }}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    permissionBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    permissionBannerText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    permissionBannerAction: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    prefsLoading: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.sm,
      paddingVertical: Space.lg },
    prefsLoadingText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    prefsError: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.lg,
      alignItems: 'flex-start' },
    prefsErrorText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily },
    prefsRetry: {
      minHeight: Control.row,
      justifyContent: 'center',
      marginTop: Space.xs,
      paddingRight: Space.md },
    prefsRetryText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily },
    quietHoursRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      gap: Space.sm },
    quietTimePicker: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.md,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smPlus,
      minHeight: Space.xxl },
    quietTimeLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    quietTimeValue: {
      flex: 1,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary },
    testLink: {
      alignSelf: 'center',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: Control.row,
      paddingHorizontal: Space.md,
      marginTop: Space.lg },
    testLinkText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily } });
}
