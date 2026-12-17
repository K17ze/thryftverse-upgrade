import React from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { ListPrefetch } from '../../constants/listPrefetch';
import Reanimated, {
  useAnimatedStyle,
  type SharedValue } from 'react-native-reanimated';
import { Space, FeedLayout } from '../../theme/designTokens';
import { HomeDiscoveryCard } from '../discover/HomeDiscoveryCard';
import type { HomeDiscoveryItemVM } from '../../presentation/homeDiscoveryViewModel';
import { LookMasonryTile } from '../look/LookMasonryTile';
import { HomeLookBreak } from './HomeLookBreak';
import { homeFeedPlaybackKey, isLookItem, isLookMarker, isSupportMarker, type FeedDataItem } from '../../presentation/homeFeedComposition';
import { editorialRowWidth } from './homeFeedEditorial';
export { isLookMarker, isSupportMarker, isLookItem } from '../../presentation/homeFeedComposition';
export type { FeedDataItem, LookFeedMarker, LookFeedItemVM } from '../../presentation/homeFeedComposition';

export function extractFeedImageUri(item: FeedDataItem): string | null {
  if (isSupportMarker(item)) return null;
  if (isLookMarker(item)) {
    return item.looks[0]?.mediaUri ?? null;
  }
  if (isLookItem(item)) {
    // A look tile renders its poster for video — the m3u8 source is never
    // the prefetch key the renderer reads.
    return item.look.mediaType === 'video'
      ? (item.look.posterUrl ?? item.look.mediaUrl)
      : item.look.mediaUrl;
  }
  return item.media.posterUri || item.media.uri || null;
}

// Design.md Component B: 8pt gutters for dense media/discovery surfaces.
// FeedLayout.gridGap is the published authority; each cell pads half of it.
const GRID_GAP = FeedLayout.gridGap;

// On web: use plain FlashList (Reanimated 4.x crashes with createAnimatedComponent
// on web — issue #9266). LIST_RENDERING_POLICY.md §2.5 web fallback.
const AnimatedFlashList: any = Platform.OS === 'web'
  ? FlashList
  : Reanimated.createAnimatedComponent(FlashList) as unknown as React.ComponentClass<
      React.ComponentProps<typeof FlashList<FeedDataItem>> & { ref?: React.Ref<any> }
    >;

export interface HomeMasonryFeedProps {
  feedOpacity: SharedValue<number>;
  data: FeedDataItem[];
  contentContainerStyle: import('react-native').StyleProp<import('react-native').ViewStyle>;
  onScroll: any;
  scrollEventThrottle?: number;
  viewabilityConfig?: any;
  onViewableItemsChanged?: (info: { changed: import('react-native').ViewToken[]; viewableItems: import('react-native').ViewToken[] }) => void;
  onEndReached?: () => void;
  onEndReachedThreshold?: number;
  ListHeaderComponent?: React.ReactNode;
  ListFooterComponent?: React.ReactNode;
  supportingContent?: React.ReactNode;
  refreshControl?: React.ReactNode;
  gridTileWidth: number;
  windowWidth: number;
  /** Edge rail → tile visual edge (window gutter — eBay EBAY-003). Defaults
   *  to the compact 16pt keyline when omitted. */
  gridEdgeMargin?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  formatPrice: (...args: any[]) => string;
  onTilePress: (routeId: string | undefined, initialMediaUri?: string) => void;
  /** A single-look tile was pressed (the Following tab's union lane). */
  onLookTilePress?: (lookId: string) => void;
  onTileLongPress: (item: HomeDiscoveryItemVM) => void;
  /** Opens feed options for the selected listing. */
  onHideTile: (item: HomeDiscoveryItemVM) => void;
  activePlaybackKey: string | null;
}

export const HomeMasonryFeed = React.forwardRef<any, HomeMasonryFeedProps>(function HomeMasonryFeed({
  feedOpacity,
  data,
  contentContainerStyle,
  onScroll,
  scrollEventThrottle = 16,
  viewabilityConfig,
  onViewableItemsChanged,
  onEndReached,
  onEndReachedThreshold = ListPrefetch.feed,
  ListHeaderComponent,
  ListFooterComponent,
  supportingContent,
  refreshControl,
  gridTileWidth,
  windowWidth,
  gridEdgeMargin = FeedLayout.gridEdgeMargin,
  formatPrice,
  onTilePress,
  onLookTilePress,
  onTileLongPress,
  onHideTile,
  activePlaybackKey }, ref) {

  const feedOpacityStyle = useAnimatedStyle(() => ({
    opacity: feedOpacity.value }));

  // Columns from the published ladder against the live window (wave-34 item
  // 4, VNT-024/059): phones hold two columns; qualified wider windows widen
  // with the same rungs every grid surface uses. Spans below clamp to this
  // count, so a full-span break always spans the row it belongs to.
  const feedColumns = FeedLayout.columnsFor(windowWidth);
  // Content-container inset = edge rail minus the per-cell pad — the same
  // split FeedLayout.gridContentInset/gridEdgeMargin encode for compact.
  const gridInset = gridEdgeMargin - Space.xs;

  // FlashList v2 performance: getItemType for heterogeneous row recycling.
  const getItemType = React.useCallback(
    (item: FeedDataItem) => (isLookMarker(item) ? 'looks' : isSupportMarker(item) ? 'support' : isLookItem(item) ? 'look-item' : 'listing'),
    [],
  );

  // FlashList v2 performance: memoized renderItem prevents full re-render of
  // all visible items on every parent state change.
  const renderFeedItem = React.useCallback(
    ({ item }: { item: FeedDataItem }) => {
      if (isSupportMarker(item)) return <View style={{ width: windowWidth - gridInset * 2 }}>{supportingContent}</View>;
      if (isLookMarker(item)) {
        return <HomeLookBreak looks={item.looks} windowWidth={windowWidth} gridInset={gridInset} />;
      }
      // The Following tab's union lane — a followed creator's look as one
      // media tile in the grid, through the canonical look tile.
      if (isLookItem(item)) {
        return (
          <View style={styles.flashListItem}>
            <LookMasonryTile
              look={item.look}
              onPress={(lookId) => onLookTilePress?.(lookId)}
              tileWidth={gridTileWidth}
            />
          </View>
        );
      }
      // Editorial tiles span the full row — pass the row width resolved by
      // the shared formula (homeFeedEditorial) so the loading skeleton
      // reserves the dominant object's exact geometry and the two can never
      // drift apart by a rounding pixel.
      const tileWidth = item.featured
        ? editorialRowWidth(gridTileWidth, feedColumns)
        : gridTileWidth;
      return (
        <View style={styles.flashListItem}>
          <HomeDiscoveryCard
            item={item}
            tileWidth={tileWidth}
            formatPrice={formatPrice}
            onPress={onTilePress}
            onLongPress={onTileLongPress}
            onFeedOptions={onHideTile}
            shouldPlay={activePlaybackKey != null && homeFeedPlaybackKey(item) === activePlaybackKey}
          />
        </View>
      );
    },
    [supportingContent, gridTileWidth, windowWidth, gridInset, feedColumns, formatPrice, onTilePress, onLookTilePress, onTileLongPress, onHideTile, activePlaybackKey],
  );

  return (
    <Reanimated.View testID="home-feed-container" style={[styles.feedShell, feedOpacityStyle]}>
      <AnimatedFlashList
        ref={ref}
        data={data}
        masonry
        numColumns={feedColumns}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={contentContainerStyle}
        onScroll={onScroll}
        scrollEventThrottle={scrollEventThrottle}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        onEndReached={onEndReached}
        onEndReachedThreshold={onEndReachedThreshold}
        keyExtractor={(item: FeedDataItem) => item.id}
        getItemType={getItemType}
        renderItem={renderFeedItem}
        overrideItemLayout={(layout: { span?: number }, item: FeedDataItem) => {
          // Featured tiles and looks rails span the whole row they belong to
          // (VNT-038 full-span insert grammar). A single-look tile is a
          // regular one-cell unit like any product tile.
          if (isLookMarker(item) || isSupportMarker(item)) {
            layout.span = feedColumns;
          } else if (isLookItem(item)) {
            layout.span = 1;
          } else {
            layout.span = item.featured ? feedColumns : 1;
          }
        }}
        ListHeaderComponent={ListHeaderComponent}
        ListFooterComponent={ListFooterComponent}
        refreshControl={refreshControl}
      />
    </Reanimated.View>
  );
});

const styles = StyleSheet.create({
  feedShell: {
    flex: 1 },
  flashListItem: {
    paddingHorizontal: Space.xs,
    paddingBottom: GRID_GAP },
});
