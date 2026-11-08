import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Typography, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { CachedImage } from '../components/CachedImage';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { EmptyState } from '../components/EmptyState';
import { SettingsListSkeleton } from '../components/skeletons/SettingsListSkeleton';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  unrestrictUser,
  getRestrictedUsers,
  type RestrictedUserEntry } from '../services/profileApi';

type Props = NativeStackScreenProps<RootStackParamList, 'RestrictedAccounts'>;

export default function RestrictedAccountsScreen({ navigation }: Props) {
  const { show } = useToast();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const restrictedIds = useStore((state) => state.restrictedUsers);
  const removeRestrictedUser = useStore((state) => state.removeRestrictedUser);
  const setRestrictedUsers = useStore((state) => state.setRestrictedUsers);
  const [serverEntries, setServerEntries] = useState<RestrictedUserEntry[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  // The server list is canonical: hydrate the store from it so this list and
  // the Chat-settings count both reflect the persisted truth, not a stale
  // local snapshot.
  const load = useCallback(async () => {
    setLoadingProfiles(true);
    setLoadFailed(false);
    try {
      const entries = await getRestrictedUsers();
      setServerEntries(entries);
      setRestrictedUsers(entries.map((e) => e.id));
    } catch {
      setLoadFailed(true);
    } finally {
      setLoadingProfiles(false);
    }
  }, [setRestrictedUsers]);

  // Refetch on focus so restricts/unrestricts made on another screen — or
  // another device — can't leave this list stale.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const handleUnrestrict = async (userId: string) => {
    if (pendingId) return;
    setPendingId(userId);
    try {
      await unrestrictUser(userId);
      removeRestrictedUser(userId);
      setServerEntries((prev) => prev.filter((e) => e.id !== userId));
      show(t('restricted.unrestricted'), 'success');
    } catch {
      show(t('restricted.unrestrictError'), 'error');
    } finally {
      setPendingId(null);
    }
  };

  const showSearch = restrictedIds.length > 0;

  const filteredIds = useMemo(() => {
    if (!query.trim()) return restrictedIds;
    const q = query.trim().toLowerCase();
    return restrictedIds.filter((userId) => {
      const entry = serverEntries.find((e) => e.id === userId);
      const name = (entry?.displayName || entry?.username || '').toLowerCase();
      const handle = (entry?.username || '').toLowerCase();
      return name.includes(q) || handle.includes(q) || userId.toLowerCase().includes(q);
    });
  }, [restrictedIds, serverEntries, query]);

  const renderRow = (userId: string, isLast: boolean) => {
    const entry = serverEntries.find((e) => e.id === userId);
    const displayName = entry?.displayName || entry?.username || t('restricted.unavailableName');
    return (
      <View
        key={userId}
        style={[
          styles.userRow,
          !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
        ]}
      >
        {entry?.avatarUrl ? (
          <CachedImage
            uri={entry.avatarUrl}
            style={styles.avatar}
            containerStyle={styles.avatar}
            contentFit="cover"
          />
        ) : (
          <View style={[styles.avatarFallback, { backgroundColor: colors.surfaceAlt }]}>
            <AppIcon name="profile" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
          </View>
        )}

        <View style={styles.userText}>
          <Text style={[styles.userName, { color: colors.textPrimary }]} numberOfLines={1}>
            {displayName}
          </Text>
          <Text style={[styles.userMeta, { color: colors.textMuted }]} numberOfLines={1}>
            {entry?.username ? `@${entry.username}` : t('restricted.profileUnavailable')}
          </Text>
        </View>

        <AnimatedPressable
          style={[styles.unblockTarget, { backgroundColor: colors.surfaceAlt }]}
          onPress={() => handleUnrestrict(userId)}
          scaleValue={0.97}
          hapticFeedback="light"
          disabled={pendingId !== null}
          accessibilityLabel={t('restricted.unrestrictA11y', { name: displayName })}
          accessibilityRole="button"
          accessibilityState={{
            busy: pendingId === userId,
            disabled: pendingId !== null }}
        >
          {pendingId === userId ? (
            <ActivityIndicator size="small" color={colors.textPrimary} />
          ) : (
            <Text style={[styles.unblockText, { color: colors.textPrimary }]}>
              {t('restricted.unrestrict')}
            </Text>
          )}
        </AnimatedPressable>
      </View>
    );
  };

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('restricted.title')}
          subtitle={
            restrictedIds.length > 0
              ? t('restricted.count', { count: restrictedIds.length })
              : t('restricted.subtitle')
          }
          onBack={() => navigation.goBack()}
        />
      }
    >
      {loadFailed && restrictedIds.length === 0 ? (
        <FlagshipState
          variant="error"
          title={t('restricted.loadError')}
          subtitle={t('restricted.loadErrorSubtitle')}
          actionLabel={t('common.retry')}
          onAction={load}
        />
      ) : restrictedIds.length === 0 ? (
        loadingProfiles ? (
          <SettingsListSkeleton count={3} />
        ) : (
          <EmptyState
            icon="lock-closed-outline"
            title={t('restricted.emptyTitle')}
            subtitle={t('restricted.emptySubtitle')}
          />
        )
      ) : (
        <>
          {showSearch && (
            <View style={styles.searchRow}>
              <AppIcon name="search" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
              <TextInput autoCorrect={false} autoCapitalize="none"
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder={t('restricted.searchPlaceholder')}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={t('restricted.searchPlaceholder')}
              />
              {query.length > 0 && (
                <AnimatedPressable
                  onPress={() => setQuery('')}
                  scaleValue={0.97}
                  hapticFeedback="light"
                  accessibilityLabel={t('restricted.clearSearch')}
                  accessibilityRole="button"
                  style={styles.clearBtn}
                >
                  <AppIcon name="close" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
                </AnimatedPressable>
              )}
            </View>
          )}

          {loadFailed ? (
            <AnimatedPressable
              onPress={load}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('restricted.retryRefreshA11y')}
              style={styles.refreshErrorRow}
            >
              <AppIcon name="warning" size={IconSize.sm} color="warningText" opticalCenter accessible={false} />
              <Text style={styles.refreshErrorText}>{t('restricted.refreshError')}</Text>
              <Text style={styles.refreshErrorAction}>{t('common.retry')}</Text>
            </AnimatedPressable>
          ) : null}

          {loadingProfiles && serverEntries.length === 0 ? (
            <SettingsListSkeleton count={Math.min(restrictedIds.length, 4)} />
          ) : filteredIds.length === 0 ? (
            <EmptyState
              icon="search"
              title={t('restricted.noMatches')}
              subtitle={t('restricted.noMatchesSubtitle')}
              density="compact"
            />
          ) : (
            <View style={[styles.list, { borderColor: colors.border }]}>
              {filteredIds.map((userId, index) =>
                renderRow(userId, index === filteredIds.length - 1)
              )}
            </View>
          )}
        </>
      )}
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      paddingHorizontal: Space.md,
      paddingVertical: Space.xsSm,
      marginBottom: Space.md },
    searchInput: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      minHeight: Control.chrome,
      paddingVertical: 0 },
    clearBtn: {
      width: Control.chromeCompact,
      height: Control.chromeCompact,
      alignItems: 'center',
      justifyContent: 'center' },
    refreshErrorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      minHeight: Control.row,
      paddingHorizontal: Space.md,
      marginBottom: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border },
    refreshErrorText: {
      flex: 1,
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.meta.size,
      color: colors.textSecondary },
    refreshErrorAction: {
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.meta.size,
      color: colors.textPrimary },
    list: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth },
    userRow: {
      minHeight: Control.row + Space.lg,
      marginLeft: Space.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd },
    avatar: {
      width: Space.xxl - 2,
      height: Space.xxl - 2,
      borderRadius: Radius.xxl },
    avatarFallback: {
      width: Space.xxl - 2,
      height: Space.xxl - 2,
      borderRadius: Radius.xxl,
      alignItems: 'center',
      justifyContent: 'center' },
    userText: {
      minWidth: 0,
      flex: 1 },
    userName: {
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.body.size },
    userMeta: {
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.meta.size,
      marginTop: Space.xxsXs },
    unblockTarget: {
      minWidth: 76,
      minHeight: Control.chrome,
      paddingHorizontal: Space.smMd,
      marginRight: Space.md,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center' },
    unblockText: {
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.meta.size } });
}
