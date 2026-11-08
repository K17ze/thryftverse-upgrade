import React from 'react';
import { ListPrefetch } from '../../constants/listPrefetch';
import {
  View,
  StyleSheet,
  ActivityIndicator,
  Pressable,
  Text,
  Platform,
  ScrollView,
} from 'react-native';
import { AppRefreshControl } from '../AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space, DockConstants, Control } from '../../theme/designTokens';
import type { ListingApiItem } from '../../services/listingsApi';
import type { LookApiItem } from '../../services/looksApi';
import type { SellerReviewItem } from '../../services/sellerReviewsApi';

// AnimatedFlashList crashes on web with Reanimated 4.x (issue #9266).
// Use plain FlashList on web; animated version on native for UI-thread perf.
const AnimatedFlashList: any = Platform.OS === 'web'
  ? FlashList
  : Reanimated.createAnimatedComponent(FlashList);

type ProfileListItem = ListingApiItem | LookApiItem | SellerReviewItem;

interface UserProfileListProps {
  listRef: React.MutableRefObject<any>;
  data: ProfileListItem[];
  renderItem: ({ item }: { item: ProfileListItem }) => React.ReactElement | null;
  header: React.ReactNode;
  emptyContent: React.ReactNode;
  numColumns: number;
  gridGap: number;
  /** Horizontal inset for grid rows — 0 for the edge-to-edge shop mosaic. */
  gridPaddingH?: number;
  cellWidth: number;
  currentDestination: string;
  reducedMotion: boolean;
  /** Animated worklet on native, plain JS handler on web (issue #9266). */
  scrollHandler: any;
  isRefreshing: boolean;
  isFetchingNextPage: boolean;
  nextPageError?: boolean;
  onRefresh: () => void;
  onLoadMore: () => void;
  onContentSizeChange: () => void;
}

/**
 * Bottom scroll inset for the shop mosaic.
 *
 * eBay's storefront river insets its list by 48dp (`ebayPadding6x`, decoded from
 * `userpresence_impl_river_content` in com.ebay.mobile 6.277.0.3) so the last row
 * clears the app's bottom chrome. Ours floats a tab bar over the content
 * (`ChromeGeometry.tabBar` = 56) and the device's bottom safe-area adds more, so the
 * same rule needs 120dp of clearance here. Named rather than inline because it is a
 * layout contract with the tab bar — not a taste value — and it must match the
 * skeleton's assumption when the list is loading.
 */
const SHOP_GRID_BOTTOM_INSET = 120;

/**
 * Content list — cover scrolls naturally as first header item.
 * On native: FlashList for virtualization + recycling.
 * On web: ScrollView + map because FlashList v2 crashes on web
 * ("Changing onViewableItemsChanged on the fly is not supported"
 * - FlashList v2 internally passes a new callback to FlatList).
 */
export function UserProfileList({
  listRef,
  data,
  renderItem,
  header,
  emptyContent,
  numColumns,
  gridGap,
  gridPaddingH = Space.md,
  cellWidth,
  currentDestination,
  reducedMotion,
  scrollHandler,
  isRefreshing,
  isFetchingNextPage,
  nextPageError,
  onRefresh,
  onLoadMore,
  onContentSizeChange,
}: UserProfileListProps) {
  const { colors } = useAppTheme();
  const MUTED = colors.textMuted;
  const { t } = useAppTranslation('profile');

  const listFooter = isFetchingNextPage ? (
    <View style={styles.loadMoreIndicator}><ActivityIndicator size="small" color={MUTED} /></View>
  ) : nextPageError ? (
    <Pressable onPress={onLoadMore} accessibilityRole="button" accessibilityLabel={t('shop.retryMore')} accessibilityHint={t('shop.retryMoreHint')}
      style={({ pressed }) => [styles.loadMoreIndicator, { minHeight: Control.hit, opacity: pressed ? 0.6 : 1 }]}>
      <Text style={{ color: colors.textPrimary }}>{t('shop.retryMore')}</Text>
    </Pressable>
  ) : <View style={{ height: DockConstants.singleActionHeight }} />;

  if (Platform.OS === 'web') {
    return (
      <ScrollView
        ref={(r: any) => { if (r && listRef.current !== r) listRef.current = r; }}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: SHOP_GRID_BOTTOM_INSET }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        onScroll={scrollHandler as any}
        scrollEventThrottle={16}
        refreshControl={<AppRefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={MUTED} colors={[MUTED]} />}
        onContentSizeChange={onContentSizeChange}
      >
        {header}
        {emptyContent && (
          <Reanimated.View
            key={currentDestination}
            entering={reducedMotion ? undefined : FadeIn.duration(200)}
          >
            {emptyContent}
          </Reanimated.View>
        )}
        {data.length > 0 && (
          numColumns > 1 ? (
            <View style={{ paddingHorizontal: gridPaddingH, flexDirection: 'row', flexWrap: 'wrap', columnGap: gridGap }}>
              {data.map((item, index) => {
                const rendered = renderItem({ item });
                return rendered ? <View key={(item as { id?: string }).id ?? `item-${index}`} style={{ width: cellWidth }}>{rendered}</View> : null;
              })}
            </View>
          ) : (
            <View>
              {data.map((item, index) => {
                const rendered = renderItem({ item });
                return rendered ? <View key={(item as { id?: string }).id ?? `item-${index}`}>{rendered}</View> : null;
              })}
            </View>
          )
        )}
        {listFooter}
      </ScrollView>
    );
  }

  return (
    <AnimatedFlashList
      ref={listRef}
      data={data}
      renderItem={renderItem}
      keyExtractor={(item: ProfileListItem, index: number) => (item as { id?: string }).id ?? `item-${index}`}
      ListHeaderComponent={header}
      ListEmptyComponent={emptyContent ? (
        <Reanimated.View
          key={currentDestination}
          entering={reducedMotion ? undefined : FadeIn.duration(200)}
        >
          {emptyContent}
        </Reanimated.View>
      ) : null}
      ListFooterComponent={listFooter}
      numColumns={numColumns}
      {...(numColumns > 1 ? { columnWrapperStyle: { paddingHorizontal: gridPaddingH, columnGap: gridGap } } : {})}
      contentContainerStyle={{ paddingBottom: SHOP_GRID_BOTTOM_INSET }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      onScroll={scrollHandler}
      scrollEventThrottle={16}
      onEndReached={onLoadMore}
      onEndReachedThreshold={ListPrefetch.feed}
      refreshControl={<AppRefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={MUTED} colors={[MUTED]} />}
      key={`list-${currentDestination}`}
      onContentSizeChange={onContentSizeChange}
    />
  );
}

const styles = StyleSheet.create({
  loadMoreIndicator: { paddingVertical: Space.md, alignItems: 'center' },
});
