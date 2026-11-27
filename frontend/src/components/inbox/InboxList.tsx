import React from 'react';
import { Platform, View, Text, StyleSheet } from 'react-native';
import { AppRefreshControl } from '../AppRefreshControl';
import { AppIcon } from '../common/AppIcon';
import { FlashList, type FlashListProps, type FlashListRef } from '@shopify/flash-list';
import Reanimated, { useSharedValue, useAnimatedScrollHandler } from 'react-native-reanimated';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../../theme/ThemeContext';
import { AvatarSize, ChromeGeometry, Control, FontFamily, HitSlop, RowGeometry, Space } from '../../theme/designTokens';
import { INBOX_AVATAR_SLOT_WIDTH } from '../chat/InboxConversationRow';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { AnimatedPressable } from '../AnimatedPressable';
import { SkeletonLoader } from '../SkeletonLoader';
import { RefreshIndicator } from '../RefreshIndicator';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ListPrefetch } from '../../constants/listPrefetch';
import type { Conversation } from '../../domain';
import { RootStackParamList } from '../../navigation/types';

type NavT = NativeStackNavigationProp<RootStackParamList>;

// On web: use plain FlashList (Reanimated 4.x crashes with createAnimatedComponent
// on web — issue #9266). LIST_RENDERING_POLICY.md §2.5 web fallback.
const AnimatedFlashList = (Platform.OS === 'web'
  ? FlashList
  : Reanimated.createAnimatedComponent(FlashList)) as unknown as React.ComponentClass<FlashListProps<Conversation>>;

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
  /** Reaching the end of the window asks for the page after the cursor the
   *  server returned. The hook decides whether such a page exists. */
  onEndReached: () => void;
  /** The end-of-window row: loading or failed. There is deliberately no "end
   *  of inbox" marker — a conversation list that announces its own bottom is
   *  decoration, and `hasMore: false` needs no announcement. */
  listFooter?: FlashListProps<Conversation>['ListFooterComponent'];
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
  onEndReached,
  listFooter,
}: InboxListProps) {
  const { colors } = useAppTheme();
  const navigation = useNavigation<NavT>();
  const reducedMotion = useReducedMotion();
  const { t: tr } = useAppTranslation('messaging');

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
            <View key={i}>
              <View style={styles.skeletonRow}>
                <View style={styles.skeletonAvatarSlot}>
                  <SkeletonLoader
                    width={AvatarSize.thread}
                    height={AvatarSize.thread}
                    borderRadius={RadiusRoleValue.pillAvatar}
                  />
                </View>
                <View style={styles.skeletonText}>
                  <View style={styles.skeletonTopLine}>
                    <SkeletonLoader width="45%" height={TypographyV2.meta.lineHeight} borderRadius={RadiusRoleValue.compactControl} />
                    <SkeletonLoader width={24} height={TypographyV2.meta.size} borderRadius={RadiusRoleValue.compactControl} />
                  </View>
                  <SkeletonLoader width="70%" height={TypographyV2.meta.lineHeight} borderRadius={RadiusRoleValue.compactControl} />
                </View>
              </View>
              <View style={[styles.skeletonSeparator, { backgroundColor: colors.border }]} />
            </View>
          ))}
        </View>
      ) : (
        <>
          {showRequestsBanner && (
            <AnimatedPressable
              onPress={() => navigation.navigate('MessageRequests')}
              hapticFeedback="light"
              hitSlop={HitSlop.around(Control.row)}
              accessibilityLabel={tr('requests.bannerA11y', { count: requestsCount })}
              accessibilityRole="button"
              style={[styles.requestsBannerTap, { borderBottomColor: colors.border }]}
            >
              <AppIcon concept="mail-unread" size="sm" color="textSecondary" decorative />
              <Text style={[styles.requestsBannerText, { color: colors.textPrimary }]}>{tr('requests.title')}</Text>
              <AppIcon concept="forward" size="sm" color="textMuted" decorative />
            </AnimatedPressable>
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
            onEndReached={onEndReached}
            // An ordered record list: the notifications and orders rails use
            // this rung, and a conversation list is the same kind of rail.
            onEndReachedThreshold={ListPrefetch.history}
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
            ListFooterComponent={listFooter}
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
    paddingTop: Space.xsSm,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    // Same geometry as the real conversation row (RowGeometry.withMedia, and the same Space.xs padding around
    // the same AvatarSize.thread block), so loading and final sit at the same height. Before this the pair
    // was 68 loading against a 64 final row — a visible shift on every cold inbox open.
    paddingVertical: Space.xs,
    minHeight: RowGeometry.withMedia,
  },
  skeletonAvatarSlot: {
    width: INBOX_AVATAR_SLOT_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonText: {
    flex: 1,
    gap: Space.xxs,
  },
  skeletonTopLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Space.sm,
  },
  skeletonSeparator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: Space.md + INBOX_AVATAR_SLOT_WIDTH + Space.sm,
    marginRight: Space.md,
  },
  requestsBannerTap: {
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  requestsBannerText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
});
