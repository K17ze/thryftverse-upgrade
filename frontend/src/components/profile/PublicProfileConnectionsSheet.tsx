import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  useWindowDimensions } from 'react-native';
import { FlashList } from '@shopify/flash-list';
// FlashList v2 measures actual item heights — no estimatedItemSize needed.
import { NativeSheet } from '../../platform/native';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { SegmentedControl } from './ProfileTabRail';
import { useFollowersInfinite, useFollowingInfinite, useFollowMutation } from '../../platform/server';
import { useStore } from '../../store/useStore';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { FollowListUser } from '../../services/profileApi';

type Segment = 'followers' | 'following';

interface PublicProfileConnectionsSheetProps {
  visible: boolean;
  onDismiss: () => void;
  userId: string | null | undefined;
  initialSegment: Segment;
  followerCount: number;
  followingCount: number;
  onOpenProfile: (userId: string) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

/**
 * Followers/following row — Depop `user_list_item_v2` grammar (decoded
 * layout): avatar + two-line identity + a trailing FollowButton. The
 * button reads the server-emitted `isFollowing` edge and toggles through
 * the shared follow mutation; the row keeps its own optimistic override
 * because the sheet's list query is keyed on the viewed profile, not the
 * row user — invalidation alone would leave the label stale.
 */
const ConnectionRow = React.memo(function ConnectionRow({
  item,
  isViewer,
  onOpenProfile,
  styles,
}: {
  item: FollowListUser;
  isViewer: boolean;
  onOpenProfile: (userId: string) => void;
  styles: ReturnType<typeof createStyles>;
}) {
  const { t } = useAppTranslation('profile');
  const name = item.displayName || item.username || 'Thryft user';
  const initials = getInitials(name);
  const followMutation = useFollowMutation(item.id);
  const [followingOverride, setFollowingOverride] = useState<boolean | null>(null);
  // Server refreshes (pagination, invalidation) replace the optimistic
  // override once the real edge lands; item.id covers FlashList cell
  // recycling, where the same row instance can receive a different user
  // with an identical isFollowing value.
  useEffect(() => { setFollowingOverride(null); }, [item.id, item.isFollowing]);
  const isFollowing = followingOverride ?? (item.isFollowing === true);
  const canToggle = !isViewer && item.isFollowing !== undefined;

  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      onPress={() => onOpenProfile(item.id)}
      accessibilityRole="button"
      accessibilityLabel={`Open ${name}'s profile`}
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
      {canToggle ? (
        <Pressable
          style={[styles.followBtn, isFollowing ? styles.followBtnFollowing : styles.followBtnIdle]}
          onPress={() => {
            const next = !isFollowing;
            setFollowingOverride(next);
            followMutation.mutate(next, { onError: () => setFollowingOverride(null) });
          }}
          disabled={followMutation.isPending}
          accessibilityRole="button"
          accessibilityLabel={isFollowing ? t('hero.unfollowSellerA11y') : t('hero.followSellerA11y')}
          accessibilityState={{ selected: isFollowing, busy: followMutation.isPending }}
          hitSlop={{ top: 6, bottom: 6 }}
        >
          {followMutation.isPending ? (
            <ActivityIndicator size="small" />
          ) : (
            <Text style={[styles.followBtnText, isFollowing ? styles.followBtnTextFollowing : styles.followBtnTextIdle]}>
              {isFollowing ? t('hero.following') : t('hero.follow')}
            </Text>
          )}
        </Pressable>
      ) : null}
    </Pressable>
  );
});

export function PublicProfileConnectionsSheet({
  visible,
  onDismiss,
  userId,
  initialSegment,
  followerCount,
  followingCount,
  onOpenProfile }: PublicProfileConnectionsSheetProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width: screenWidth } = useWindowDimensions();
  const currentUserId = useStore((s) => s.currentUser?.id);
  const [segment, setSegment] = useState<Segment>(initialSegment);

  useEffect(() => {
    if (visible) setSegment(initialSegment);
  }, [visible, initialSegment]);

  const followersQuery = useFollowersInfinite(segment === 'followers' ? userId : null);
  const followingQuery = useFollowingInfinite(segment === 'following' ? userId : null);
  const activeQuery = segment === 'followers' ? followersQuery : followingQuery;

  const items: FollowListUser[] = useMemo(() => {
    const pages = activeQuery.data?.pages ?? [];
    const acc: FollowListUser[] = [];
    for (const page of pages) {
      for (const it of page.items) acc.push(it);
    }
    return acc;
  }, [activeQuery.data]);

  const isLoading = activeQuery.isLoading && items.length === 0;
  const hasError = Boolean(activeQuery.error) && items.length === 0;
  const hasNextPage = Boolean(activeQuery.hasNextPage);
  const isFetchingNextPage = activeQuery.isFetchingNextPage;

  const handleLoadMore = () => {
    if (hasNextPage && !isFetchingNextPage) activeQuery.fetchNextPage();
  };

  const handleOpenProfile = (id: string) => {
    // Dismiss before navigation without visible flicker
    onDismiss();
    onOpenProfile(id);
  };

  const renderItem = ({ item }: { item: FollowListUser }) => (
    <ConnectionRow
      item={item}
      isViewer={item.id === currentUserId}
      onOpenProfile={handleOpenProfile}
      styles={styles}
    />
  );

  // FlashList does not support ItemSeparatorComponent — render the divider
  // as part of each item so recycling stays correct.
  const renderItemWithDivider = ({ item }: { item: FollowListUser }) => (
    <View>
      {renderItem({ item })}
      <View style={styles.rowDivider} />
    </View>
  );

  const renderSkeletonRow = ({ index }: { index: number }) => (
    <View style={styles.skeletonRow} key={`skel-${index}`}>
      <View style={styles.skeletonAvatar} />
      <View style={styles.skeletonIdentity}>
        <View style={styles.skeletonName} />
        <View style={styles.skeletonHandle} />
      </View>
    </View>
  );

  return (
    <NativeSheet
      visible={visible}
      onDismiss={onDismiss}
      snapPoints={[{ fraction: 0.75 }]}
    >
      <View style={styles.container}>
        {/* One title — "Connections" */}
        <Text style={styles.title}>Connections</Text>

        {/* Animated segment indicator — same system as the main profile */}
        <SegmentedControl
          segments={[
            { key: 'followers', label: `Followers ${followerCount}` },
            { key: 'following', label: `Following ${followingCount}` },
          ]}
          activeKey={segment}
          onChange={(k) => setSegment(k as Segment)}
        />

        {isLoading ? (
          <FlashList
            data={Array.from({ length: 8 })}
            keyExtractor={(_, i) => `skel-${i}`}
            renderItem={renderSkeletonRow}
            contentContainerStyle={{ paddingBottom: Space.xl }}
            showsVerticalScrollIndicator={false}
            key="skeleton-list"
          />
        ) : hasError ? (
          <Pressable
            style={({ pressed }) => [styles.stateWrap, pressed && { opacity: 0.6 }]}
            onPress={() => activeQuery.refetch()}
            accessibilityRole="button"
            accessibilityLabel="Retry loading connections"
          >
            <AppIcon name="cloud-offline-outline" size="hero" color="textMuted" decorative />
            <Text style={styles.stateTitle}>Couldn't load {segment === 'followers' ? 'followers' : 'following'}</Text>
            <Text style={styles.stateSub}>Tap to retry</Text>
          </Pressable>
        ) : items.length === 0 ? (
          <View style={styles.stateWrap}>
            <AppIcon
              name={segment === 'followers' ? 'people-outline' : 'person-add-outline'}
              size="hero"
              color="textMuted"
              decorative
            />
            <Text style={styles.stateTitle}>
              {segment === 'followers' ? 'No followers yet' : 'Not following anyone'}
            </Text>
            <Text style={styles.stateSub}>
              {segment === 'followers'
                ? 'When people follow this account, they will appear here.'
                : 'Accounts this user follows will appear here.'}
            </Text>
          </View>
        ) : (
          <FlashList
            data={items}
            keyExtractor={(item) => item.id}
            renderItem={renderItemWithDivider}
            onEndReached={handleLoadMore}
            onEndReachedThreshold={0.4}
            ListFooterComponent={
              isFetchingNextPage ? (
                <View style={styles.footerIndicator}>
                  <ActivityIndicator size="small" color={colors.textMuted} />
                </View>
              ) : <View style={{ height: Space.xl }} />
            }
            contentContainerStyle={{ paddingBottom: Space.xl, paddingTop: Space.sm }}
            showsVerticalScrollIndicator={false}
            key={`conn-${segment}`}
          />
        )}
      </View>
    </NativeSheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { paddingHorizontal: Space.md, paddingVertical: Space.sm, flex: 1 },
  title: { fontSize: TypographyV2.priceList.size, fontFamily: TypographyV2.priceList.fontFamily, color: colors.textPrimary, letterSpacing: -0.4, marginBottom: Space.sm },
  // Rows — no chevron, pressed feedback, divider rhythm
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.md, paddingVertical: Space.sm + 2, minHeight: Space.xxl + Space.xxl + Space.xs },
  rowPressed: { opacity: 0.6 },
  rowDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 56 },
  avatarWrap: {},
  avatar: { width: 44, height: 44, borderRadius: Radius.xxl },
  avatarFallback: { backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { fontSize: TypographyV2.bodyStrong.size, fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.textSecondary },
  identityCol: { flex: 1 },
  displayName: { fontSize: TypographyV2.bodyStrong.size, fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.textPrimary },
  handle: { fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, color: colors.textSecondary, marginTop: Space.xxs },
  // Trailing follow affordance — same filled→hairline state grammar as the
  // hero follow button, compacted to row height.
  followBtn: {
    minWidth: Space.xxl + Space.xxl,
    height: Space.xl,
    paddingHorizontal: Space.sm + 2,
    borderRadius: Radius.xxl,
    alignItems: 'center',
    justifyContent: 'center' },
  followBtnIdle: { backgroundColor: colors.brand },
  followBtnFollowing: {
    backgroundColor: colors.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  followBtnText: { fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.bodyStrong.fontFamily },
  followBtnTextIdle: { color: colors.textInverse },
  followBtnTextFollowing: { color: colors.textPrimary },
  // Skeleton rows
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: Space.md, paddingVertical: Space.sm + 2, minHeight: Space.xxl + Space.xxl + Space.xs },
  skeletonAvatar: { width: Space.xl + Space.smMd, height: Space.xl + Space.smMd, borderRadius: Radius.xxl, backgroundColor: colors.surfaceAlt },
  skeletonIdentity: { flex: 1, gap: Space.xs },
  skeletonName: { width: Space.xxl + Space.xxl + Space.xs + Space.xs, height: TypographyV2.body.size, borderRadius: Radius.sm, backgroundColor: colors.surfaceAlt },
  skeletonHandle: { width: Space.xxl + Space.xxl - Space.xs, height: TypographyV2.meta.size, borderRadius: Radius.sm, backgroundColor: colors.surfaceAlt },
  // States
  stateWrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: Space.xl * 2, gap: Space.sm, paddingHorizontal: Space.md },
  stateTitle: { fontSize: TypographyV2.bodyStrong.size, fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.textPrimary },
  stateSub: { fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, color: colors.textMuted, textAlign: 'center' },
  footerIndicator: { paddingVertical: Space.md, alignItems: 'center' } });
}
