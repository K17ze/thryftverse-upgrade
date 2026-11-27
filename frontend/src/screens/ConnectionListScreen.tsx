import React, { useMemo, useState, useCallback } from 'react';
import { ListPrefetch } from '../constants/listPrefetch';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  TextInput } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { openProfile } from '../navigation/openProfile';
import { EmptyState } from '../components/EmptyState';
import { OfflineBanner } from '../components/OfflineBanner';
import { CachedImage } from '../components/CachedImage';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useConnectivity } from '../hooks/useConnectivity';
import { useStore } from '../store/useStore';
import {
  useFollowersInfinite,
  useFollowingInfinite,
  useFollowMutation } from '../platform/server';
import { haptics } from '../utils/haptics';
import type { FollowListUser } from '../services/profileApi';
import { ChromeGeometry, Radius, Space, Stroke, Control, HitSlop, AvatarSize } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { IconSize } from '../theme/iconTokens';

type NavT = NativeStackNavigationProp<RootStackParamList>;
type ConnectionListRouteProp = RouteProp<RootStackParamList, 'ConnectionList'>;

type ConnectionMode = 'followers' | 'following';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

export default function ConnectionListScreen() {
  const navigation = useNavigation<NavT>();
  const route = useRoute<ConnectionListRouteProp>();
  const { userId, mode } = route.params;
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { isOffline } = useConnectivity();
  const currentUser = useStore((state) => state.currentUser);
  const [searchQuery, setSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const isFollowers = mode === 'followers';
  const followersQuery = useFollowersInfinite(isFollowers ? userId : null);
  const followingQuery = useFollowingInfinite(isFollowers ? null : userId);
  const query = isFollowers ? followersQuery : followingQuery;

  const items: FollowListUser[] = useMemo(() => {
    const pages = query.data?.pages ?? [];
    const acc: FollowListUser[] = [];
    for (const page of pages) {
      for (const it of page.items) acc.push(it);
    }
    return acc;
  }, [query.data]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((u) => {
      const name = (u.displayName || '').toLowerCase();
      const handle = (u.username || '').toLowerCase();
      return name.includes(q) || handle.includes(q);
    });
  }, [items, searchQuery]);

  const isLoading = query.isLoading && items.length === 0;
  const hasError = Boolean(query.error) && items.length === 0;
  const hasNextPage = Boolean(query.hasNextPage);
  const isFetchingNextPage = query.isFetchingNextPage;

  const handleLoadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) query.fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, query]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await query.refetch();
    } finally {
      setIsRefreshing(false);
    }
  }, [query]);

  const handleOpenProfile = useCallback(
    (id: string) => {
      openProfile(navigation, id, currentUser?.id);
    },
    [navigation, currentUser?.id]
  );

  const renderItem = useCallback(
    ({ item }: { item: FollowListUser }) => {
      const name = item.displayName || item.username || t('connections.fallbackName');
      const initials = getInitials(name);
      const isSelf = item.id === currentUser?.id;

      return (
        <AnimatedPressable
          style={styles.row}
          onPress={() => handleOpenProfile(item.id)}
          accessibilityRole="button"
          accessibilityLabel={t('connections.openProfileA11y', { name })}
        >
          <View style={styles.avatarWrap}>
            {item.avatar ? (
              <CachedImage
                uri={item.avatar}
                style={styles.avatar}
                containerStyle={{ width: 44, height: 44, borderRadius: Radius.xxl }}
                contentFit="cover"
              />
            ) : (
              <View style={[styles.avatar, styles.avatarFallback]}>
                <Text style={styles.avatarInitials}>{initials}</Text>
              </View>
            )}
          </View>
          <View style={styles.identityCol}>
            <Text style={styles.displayName} numberOfLines={1}>{name}</Text>
            {item.username ? (
              <Text style={styles.handle} numberOfLines={1}>@{item.username}</Text>
            ) : null}
          </View>
          {!isSelf ? <FollowButton userId={item.id} serverIsFollowing={item.isFollowing} colors={colors} styles={styles} /> : null}
        </AnimatedPressable>
      );
    },
    [handleOpenProfile, currentUser?.id, colors, styles, t]
  );

  const renderSkeletonRow = useCallback(
    ({ index }: { index: number }) => (
      <View style={styles.skeletonRow} key={`skel-${index}`}>
        <View style={styles.skeletonAvatar} />
        <View style={styles.skeletonIdentity}>
          <View style={styles.skeletonName} />
          <View style={styles.skeletonHandle} />
        </View>
      </View>
    ),
    [styles]
  );

  const title = isFollowers ? t('connections.titleFollowers') : t('connections.titleFollowing');
  const titleLower = title.toLowerCase();
  const searchPlaceholder = isFollowers ? t('connections.searchFollowersPlaceholder') : t('connections.searchFollowingPlaceholder');

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={title}
          onBack={() => navigation.goBack()}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      {/* Search bar */}
      <View style={styles.searchRow}>
        <View style={styles.searchInputWrap}>
          <AppIcon concept="search" size="sm" color="textMuted" style={styles.searchIcon} decorative />
          <TextInput
            style={styles.searchInput}
            placeholder={searchPlaceholder}
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            accessibilityLabel={searchPlaceholder}
            returnKeyType="search"
            autoCorrect={false}
          />
          {searchQuery.length > 0 ? (
            <Pressable
              onPress={() => setSearchQuery('')}
              accessibilityRole="button"
              accessibilityLabel={t('connections.clearSearchA11y')}
              hitSlop={HitSlop.around(IconSize.sm)}
            >
              <AppIcon concept="close" variant="filled" size="sm" color="textMuted" decorative />
            </Pressable>
          ) : null}
        </View>
      </View>

      {isOffline ? (
        <OfflineBanner onRetry={() => void handleRefresh()} />
      ) : null}

      <FlashList
        data={filteredItems}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={ListPrefetch.roster}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        drawDistance={400}
        ItemSeparatorComponent={() => <View style={styles.rowDivider} />}
        refreshControl={
          <AppRefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
          />
        }
        ListEmptyComponent={
          isLoading ? (
            <View accessibilityLabel={t('connections.loadingA11y', { title: titleLower })}>
              {Array.from({ length: 8 }).map((_, i) => renderSkeletonRow({ index: i }))}
            </View>
          ) : hasError ? (
            <EmptyState
              density="compact"
              icon="cloud-offline-outline"
              title={t('connections.loadErrorTitle', { title: titleLower })}
              subtitle={t('connections.loadErrorSubtitle')}
              iconColor={colors.textMuted}
              ctaLabel={t('common:buttons.retry')}
              onCtaPress={() => void query.refetch()}
            />
          ) : searchQuery.length > 0 ? (
            <EmptyState
              density="compact"
              icon="search-outline"
              title={t('connections.noMatchesTitle')}
              subtitle={t('connections.noMatchesSubtitle', { title: titleLower, query: searchQuery })}
              iconColor={colors.textMuted}
            />
          ) : isFollowers ? (
            <EmptyState
              density="compact"
              icon="people-outline"
              title={t('connections.emptyFollowersTitle')}
              subtitle={t('connections.emptyFollowersSub')}
              iconColor={colors.textMuted}
            />
          ) : (
            <EmptyState
              density="compact"
              icon="person-add-outline"
              title={t('connections.emptyFollowingTitle')}
              subtitle={t('connections.emptyFollowingSub')}
              iconColor={colors.textMuted}
            />
          )
        }
        ListFooterComponent={
          isFetchingNextPage ? (
            <View style={styles.footerIndicator}>
              <ActivityIndicator size="small" color={colors.textMuted} />
            </View>
          ) : <View style={{ height: Space.xl }} />
        }
      />
    </FlagshipScreen>
  );
}

/** Compact follow/unfollow button for list rows. */
function FollowButton({
  userId,
  serverIsFollowing,
  colors,
  styles }: {
  userId: string;
  serverIsFollowing?: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  const followMutation = useFollowMutation(userId);
  const { t } = useAppTranslation('profile');
  const isFollowing = followMutation.variables ?? serverIsFollowing ?? false;

  const handlePress = useCallback(() => {
    haptics.tap();
    followMutation.mutate(!isFollowing);
  }, [followMutation, isFollowing]);

  return (
    <AnimatedPressable
      style={[
        styles.followBtn,
        isFollowing ? styles.followingBtn : styles.notFollowingBtn,
      ]}
      onPress={handlePress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={isFollowing ? t('common:buttons.unfollow') : t('common:buttons.follow')}
      disabled={followMutation.isPending}
    >
      {followMutation.isPending ? (
        <ActivityIndicator size="small" color={isFollowing ? colors.textPrimary : colors.background} />
      ) : (
        <Text style={[styles.followBtnText, isFollowing ? styles.followingBtnText : styles.notFollowingBtnText]}>
          {isFollowing ? t('connections.following') : t('common:buttons.follow')}
        </Text>
      )}
    </AnimatedPressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    searchRow: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    searchInputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs + 1,
      paddingHorizontal: Space.smPlus,
      height: Control.row - 2,
      borderRadius: Radius.lg,
      backgroundColor: colors.surfaceAlt,
      borderWidth: Stroke.hairline,
      borderColor: colors.border },
    searchIcon: {
      marginLeft: -Space.xxs },
    searchInput: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      paddingVertical: 0 },
    listContent: { paddingBottom: ChromeGeometry.screenBottomInset },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      paddingVertical: Space.smPlus,
      paddingHorizontal: Space.md,
      minHeight: Space.xxl + Space.xxl + Space.xs },
    rowPressed: { opacity: 0.6 },
    rowDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: Space.md + 44 + Space.md },
    avatarWrap: {},
    avatar: { width: AvatarSize.thread, height: AvatarSize.thread, borderRadius: Radius.xxl },
    avatarFallback: { backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
    avatarInitials: { fontSize: TypographyV2.bodyStrong.size, fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.textSecondary },
    identityCol: { flex: 1 },
    displayName: { fontSize: TypographyV2.bodyStrong.size, fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.textPrimary },
    handle: { fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, color: colors.textSecondary, marginTop: Space.xxs },
    followBtn: {
      minWidth: Control.hit + Space.sm,
      height: Control.row - 4,
      borderRadius: Radius.lg,
      paddingHorizontal: Space.smPlus,
      alignItems: 'center',
      justifyContent: 'center' },
    notFollowingBtn: {
      backgroundColor: colors.brand },
    followingBtn: {
      backgroundColor: colors.surfaceAlt,
      borderWidth: Stroke.standard,
      borderColor: colors.border },
    followBtnText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    notFollowingBtnText: {
      color: colors.background },
    followingBtnText: {
      color: colors.textSecondary },
    skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: Space.md, paddingVertical: Space.smPlus, paddingHorizontal: Space.md, minHeight: Space.xxl + Space.xxl + Space.xs },
    skeletonAvatar: { width: AvatarSize.thread, height: AvatarSize.thread, borderRadius: Radius.xxl, backgroundColor: colors.surfaceAlt },
    skeletonIdentity: { flex: 1, gap: Space.xs },
    skeletonName: { width: '40%', height: TypographyV2.body.size, borderRadius: Radius.sm, backgroundColor: colors.surfaceAlt },
    skeletonHandle: { width: '28%', height: TypographyV2.meta.size, borderRadius: Radius.sm, backgroundColor: colors.surfaceAlt },
    footerIndicator: { paddingVertical: Space.md, alignItems: 'center' } });
}
