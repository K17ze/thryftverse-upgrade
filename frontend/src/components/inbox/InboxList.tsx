import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppRefreshControl } from '../AppRefreshControl';
import { AppIcon } from '../common/AppIcon';
import { FlashList, type FlashListProps, type FlashListRef } from '@shopify/flash-list';
import Reanimated, { useSharedValue, useAnimatedScrollHandler } from 'react-native-reanimated';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../../theme/ThemeContext';
import { ChromeGeometry, Space, Control, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { AnimatedPressable } from '../AnimatedPressable';
import { SkeletonLoader } from '../SkeletonLoader';
import { RefreshIndicator } from '../RefreshIndicator';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { Conversation } from '../../domain';
import { RootStackParamList } from '../../navigation/types';

type NavT = NativeStackNavigationProp<RootStackParamList>;

const AnimatedFlashList = Reanimated.createAnimatedComponent(FlashList) as unknown as React.ComponentClass<FlashListProps<Conversation>>;

export interface InboxListProps {
  listRef: React.RefObject<FlashListRef<Conversation> | null>;
  data: Conversation[];
  renderItem: FlashListProps<Conversation>['renderItem'];
  refreshing: boolean;
  onRefresh: () => void;
  isLoading: boolean;
  showRequestsBanner: boolean;
  requestsCount: number;
  emptyComponent: FlashListProps<Conversation>['ListEmptyComponent'];
  // Friend-story rail — scrolls away with the conversation rows (same
  // pattern as the Home feed, where the rail is the list header).
  listHeader?: FlashListProps<Conversation>['ListHeaderComponent'];
}

export function InboxList({
  listRef,
  data,
  renderItem,
  refreshing,
  onRefresh,
  isLoading,
  showRequestsBanner,
  requestsCount,
  emptyComponent,
  listHeader,
}: InboxListProps) {
  const { colors } = useAppTheme();
  const navigation = useNavigation<NavT>();
  const reducedMotion = useReducedMotion();
  const { t: tr } = useAppTranslation('messaging');
  const t = useMemo(() => ({
    requestsAvatar: { backgroundColor: colors.brandSubtle },
    requestsBadge: { backgroundColor: colors.textPrimary },
    requestsBadgeText: { color: colors.textInverse },
    requestsBannerText: { color: colors.textPrimary },
    requestsBannerSub: { color: colors.textMuted },
  }), [colors]);

  const scrollY = useSharedValue(0);
  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      if (!reducedMotion) {
        scrollY.value = e.contentOffset.y;
      }
    },
  });

  return (
    <View style={{ flex: 1 }}>
      <RefreshIndicator scrollY={scrollY} isRefreshing={refreshing} topInset={20} />
      {isLoading && !data.length ? (
        <View style={styles.skeletonList}>
          {Array.from({ length: 6 }).map((_, i) => (
            <View key={i} style={styles.skeletonRow}>
              <SkeletonLoader width={40} height={40} borderRadius={RadiusRoleValue.pillAvatar} />
              <View style={styles.skeletonText}>
                <SkeletonLoader width="70%" height={16} borderRadius={RadiusRoleValue.compactControl} />
                <SkeletonLoader width="40%" height={14} borderRadius={RadiusRoleValue.compactControl} />
              </View>
            </View>
          ))}
        </View>
      ) : (
        <>
          {showRequestsBanner && (
            <View style={styles.requestsBanner}>
              <AnimatedPressable
                onPress={() => navigation.navigate('MessageRequests')}
                activeOpacity={0.85}
                scaleValue={0.98}
                hapticFeedback="light"
                accessibilityLabel={tr('requests.bannerA11y', { count: requestsCount })}
                accessibilityRole="button"
                style={styles.requestsBannerTap}
              >
                <View style={[styles.requestsAvatar, t.requestsAvatar]}>
                  <AppIcon name="mail-unread-outline" size={Control.iconCompact} color="brand" decorative />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.requestsBannerText, t.requestsBannerText]}>{tr('requests.title')}</Text>
                  <Text style={[styles.requestsBannerSub, t.requestsBannerSub]}>
                    {tr('requests.pendingCount', { count: requestsCount, plural: requestsCount === 1 ? '' : 's' })}
                  </Text>
                </View>
                <View style={[styles.requestsBadge, t.requestsBadge]}>
                  <Text style={[styles.requestsBadgeText, t.requestsBadgeText]}>{requestsCount}</Text>
                </View>
                <AppIcon name="chevron-forward" size="sm" color="textMuted" decorative />
              </AnimatedPressable>
            </View>
          )}
          <AnimatedFlashList
            ref={listRef as unknown as React.Ref<React.Component<FlashListProps<Conversation>>>}
            data={data}
            keyExtractor={(c: Conversation) => c.id}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            renderItem={renderItem}
            onScroll={scrollHandler}
            scrollEventThrottle={16}
            refreshControl={
              <AppRefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor="transparent"
                colors={['transparent']}
                progressBackgroundColor="transparent"
              />
            }
            ListEmptyComponent={emptyComponent}
            ListHeaderComponent={listHeader}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  listContent: {
    // Last-row clearance under the floating tab bar (56) plus the device
    // safe-area — the app-wide scroll-bottom contract (ChromeGeometry.
    // scrollBottomInset; the same inset nine screens and the shop grid
    // already honour). 48+24 covered the bar but not the safe-area.
    paddingBottom: ChromeGeometry.scrollBottomInset,
    flexGrow: 1,
    paddingTop: Space.xsSm,
  },
  skeletonList: {
    paddingHorizontal: Space.mdLg,
    paddingTop: Space.md,
    gap: Space.md,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 6,
  },
  skeletonText: {
    flex: 1,
    gap: Space.xsSm,
  },
  requestsBanner: {
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
  },
  requestsBannerTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md,
  },
  requestsAvatar: {
    width: Control.chrome,
    height: Control.chrome,
    borderRadius: RadiusRoleValue.pillAvatar,
    justifyContent: 'center',
    alignItems: 'center',
  },
  requestsBadge: {
    width: Space.lg,
    height: Space.lg,
    borderRadius: RadiusRoleValue.compactControl,
    justifyContent: 'center',
    alignItems: 'center',
  },
  requestsBadgeText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.bold,
  },
  requestsBannerText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  requestsBannerSub: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    marginTop: Space.xxs,
  },
});
