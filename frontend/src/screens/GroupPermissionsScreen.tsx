import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FlagshipHeader, FlagshipScreen, FlagshipState } from '../components/flagship';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { useConnectivity } from '../hooks/useConnectivity';
import { RootStackParamList } from '../navigation/types';
import {
  fetchGroupSettingsFromApi,
  updateGroupSettingsOnApi,
  type GroupPermissionScope,
  type GroupSettings,
  type GroupSettingsCapabilities,
} from '../services/chatApi';
import { Control, Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'GroupPermissions'>;
type EditablePermission = 'editGroupInfo' | 'sendMessages' | 'addMembers';

const PERMISSIONS: EditablePermission[] = ['editGroupInfo', 'sendMessages', 'addMembers'];

export default function GroupPermissionsScreen({ navigation, route }: Props) {
  const { conversationId } = route.params ?? {};
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('groups');
  const { show } = useToast();
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const requestSequence = useRef(0);
  // §37.5 fail-closed: settings start as null and render only from the
  // server row. No client-side fallback defaults that could contradict
  // actual group authority.
  const [settings, setSettings] = useState<GroupSettings | null>(null);
  const [capabilities, setCapabilities] = useState<GroupSettingsCapabilities | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [pendingKey, setPendingKey] = useState<EditablePermission | null>(null);
  const [expandedKey, setExpandedKey] = useState<EditablePermission | null>(null);

  const load = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setPendingKey(null);
    setExpandedKey(null);
    setState('loading');
    try {
      const snapshot = await fetchGroupSettingsFromApi(conversationId);
      if (sequence !== requestSequence.current) return;
      setSettings(snapshot.settings);
      setCapabilities(snapshot.capabilities);
      setState('ready');
    } catch {
      if (sequence !== requestSequence.current) return;
      setState('error');
    }
  }, [conversationId]);

  useEffect(() => {
    void load();
    return () => {
      requestSequence.current += 1;
    };
  }, [load]);

  const updatePermission = useCallback(async (
    key: EditablePermission,
    value: GroupPermissionScope,
  ) => {
    if (!settings || !capabilities?.canManage || pendingKey || isOffline || settings[key] === value) return;
    const sequence = ++requestSequence.current;
    haptic.selection();
    setPendingKey(key);
    setSettings((current) => current ? { ...current, [key]: value } : null);
    try {
      const confirmed = await updateGroupSettingsOnApi(conversationId, { [key]: value });
      if (sequence !== requestSequence.current) return;
      setSettings(confirmed);
      setExpandedKey(null);
      haptic.success();
    } catch {
      if (sequence !== requestSequence.current) return;
      // A PATCH can finish even when its response is lost. Reconcile with the
      // server before reverting so the UI never lies about group authority.
      try {
        const reconciled = await fetchGroupSettingsFromApi(conversationId);
        if (sequence !== requestSequence.current) return;
        setSettings(reconciled.settings);
        setCapabilities(reconciled.capabilities);
        if (reconciled.settings[key] === value) {
          show(t('permissions.updated'), 'success');
        } else {
          show(t('permissions.updateFailed'), 'error');
        }
      } catch {
        if (sequence !== requestSequence.current) return;
        setState('error');
        show(t('permissions.updateUnknown'), 'error');
      }
    } finally {
      if (sequence === requestSequence.current) setPendingKey(null);
    }
  }, [settings, capabilities?.canManage, conversationId, haptic, pendingKey, show, isOffline, t]);

  // Intro doubles as the read-only explainer: the reason changes are
  // unavailable sits directly above the first affected control, not below
  // the full list. Offline and authority-denied read differently — they
  // are different problems with different remedies.
  const introBlock = (
    <View style={styles.intro}>
      <Text style={styles.introCopy}>
        {t('permissions.intro')}
      </Text>
      {capabilities && !capabilities.canManage ? (
        <Text style={styles.introCopy}>
          {t('permissions.readOnlyNotice')}
        </Text>
      ) : null}
      {isOffline ? (
        <Text style={styles.introCopy}>
          {t('permissions.offlineNotice')}
        </Text>
      ) : null}
    </View>
  );

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('permissions.title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
    >
      {state === 'loading' ? (
        // Three skeleton rows matching the loaded geometry — hairline-
        // separated label rows with a trailing chevron slot, no card stack.
        <View
          style={styles.content}
          accessible
          accessibilityLabel={t('permissions.loadingA11y')}
        >
          {introBlock}
          <View style={styles.permissionList} testID="group-permissions-skeleton">
            {PERMISSIONS.map((permissionKey, index) => (
              <View
                key={permissionKey}
                style={[styles.permissionBlock, index > 0 && styles.permissionDivider]}
              >
                <View style={styles.permissionHeading}>
                  <View style={styles.permissionCopy}>
                    <SkeletonLoader
                      width="55%"
                      height={TypographyV2.bodyStrong.lineHeight}
                      borderRadius={Radius.sm}
                    />
                    <SkeletonLoader
                      width="32%"
                      height={TypographyV2.meta.lineHeight}
                      borderRadius={Radius.sm}
                      style={styles.skeletonMeta}
                    />
                  </View>
                  <SkeletonLoader width={20} height={20} borderRadius={Radius.full} />
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : state === 'error' ? (
        <FlagshipState
          variant={isOffline ? 'offline' : 'error'}
          title={t('permissions.loadFailed')}
          subtitle={
            isOffline
              ? t('permissions.loadFailedOfflineSub')
              : t('permissions.loadFailedSub')
          }
          actionLabel={t('common:buttons.retry')}
          onAction={() => void load()}
        />
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}
        >
          {introBlock}

          <View style={styles.permissionList}>
            {PERMISSIONS.map((permissionKey, index) => {
              const permissionTitle = t(`permissions.items.${permissionKey}.title`);
              const scopeLabel = settings?.[permissionKey] === 'everyone'
                ? t('permissions.scope.everyone')
                : t('permissions.scope.adminsOnly');
              return (
              <View
                key={permissionKey}
                style={[styles.permissionBlock, index > 0 && styles.permissionDivider]}
              >
                <Pressable
                  style={({ pressed }) => [styles.permissionHeading, pressed && styles.pressed]}
                  onPress={() => setExpandedKey(expandedKey === permissionKey ? null : permissionKey)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: expandedKey === permissionKey }}
                  accessibilityLabel={`${permissionTitle}, ${scopeLabel}`}
                >
                  <View style={styles.permissionCopy}>
                    <Text style={styles.permissionTitle}>{permissionTitle}</Text>
                    <Text style={styles.permissionDescription}>{scopeLabel}</Text>
                  </View>
                  {pendingKey === permissionKey ? (
                    <ActivityIndicator size="small" color={colors.textMuted} />
                  ) : (
                    <AppIcon
                      name={expandedKey === permissionKey ? 'chevronUp' : 'chevronDown'}
                      size="md"
                      color="textMuted"
                      accessible={false}
                    />
                  )}
                </Pressable>

                {expandedKey === permissionKey ? <>
                <Text style={styles.permissionDescription}>{t(`permissions.items.${permissionKey}.description`)}</Text>
                <View style={styles.scopeControl} accessibilityRole="radiogroup">
                  {(['everyone', 'admins'] as const).map((scope) => {
                    const selected = settings?.[permissionKey] === scope;
                    const disabled = !capabilities?.canManage || pendingKey !== null || isOffline;
                    const optionLabel = scope === 'everyone'
                      ? t('permissions.scope.everyone')
                      : t('permissions.scope.adminsOnly');
                    return (
                      <Pressable
                        key={scope}
                        onPress={() => void updatePermission(permissionKey, scope)}
                        disabled={disabled}
                        style={({ pressed }) => [
                          styles.scopeOption,
                          selected && styles.scopeOptionSelected,
                          pressed && !disabled && styles.pressed,
                        ]}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected, disabled }}
                        accessibilityLabel={`${permissionTitle}: ${optionLabel}`}
                      >
                        <Text style={[styles.scopeLabel, selected && styles.scopeLabelSelected]}>
                          {optionLabel}
                        </Text>
                        {selected ? <AppIcon name="check" size="md" color="textPrimary" accessible={false} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
                </> : null}
              </View>
              );
            })}
          </View>
        </ScrollView>
      )}
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    content: {
      paddingHorizontal: Space.lg,
      paddingTop: Space.md,
      paddingBottom: Space.xxl,
    },
    skeletonMeta: {
      marginTop: Space.xs,
    },
    intro: {
      paddingBottom: Space.xl,
    },
    introCopy: {
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textSecondary,
      marginTop: Space.sm,
      maxWidth: 520,
    },
    permissionList: {
      borderTopWidth: Stroke.hairline,
      borderBottomWidth: Stroke.hairline,
      borderColor: colors.borderSubtle,
    },
    permissionBlock: {
      paddingVertical: Space.lg,
    },
    permissionDivider: {
      borderTopWidth: Stroke.hairline,
      borderTopColor: colors.borderSubtle,
    },
    permissionHeading: {
      minHeight: Control.row,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.md,
    },
    permissionCopy: {
      flex: 1,
    },
    permissionTitle: {
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontSize: TypographyV2.bodyStrong.size,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textPrimary,
    },
    permissionDescription: {
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted,
      marginTop: Space.xs,
      maxWidth: 560,
    },
    scopeControl: {
      flexDirection: 'column',
      marginTop: Space.md,
    },
    scopeOption: {
      minHeight: Control.row,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.sm,
      paddingHorizontal: Space.sm,
    },
    scopeOptionSelected: {
      backgroundColor: colors.surfaceAlt,
    },
    scopeLabel: {
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontSize: TypographyV2.bodyStrong.size,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textMuted,
    },
    scopeLabelSelected: {
      color: colors.textPrimary,
    },
    pressed: {
      opacity: 0.68,
    },
  });
}
