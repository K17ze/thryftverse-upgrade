import React from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { ListPrefetch } from '../../constants/listPrefetch';
import Reanimated, {
  useAnimatedStyle,
  type SharedValue } from 'react-native-reanimated';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Control, GlyphShadow, FeedLayout } from '../../theme/designTokens';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { HomeDiscoveryCard } from '../discover/HomeDiscoveryCard';
import type { HomeDiscoveryItemVM } from '../../presentation/homeDiscoveryViewModel';
import { HomeLookBreak } from './HomeLookBreak';
import { isLookMarker, isSupportMarker, type FeedDataItem } from '../../presentation/homeFeedComposition';
export { isLookMarker, isSupportMarker } from '../../presentation/homeFeedComposition';
export type { FeedDataItem, LookFeedMarker } from '../../presentation/homeFeedComposition';

export function extractFeedImageUri(item: FeedDataItem): string | null {
  if (isSupportMarker(item)) return null;
  if (isLookMarker(item)) {
    return item.looks[0]?.mediaUri ?? null;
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
  onTileLongPress: (item: HomeDiscoveryItemVM) => void;
  /** In-cell hide affordance — opens the hide-reason sheet for this tile. */
  onHideTile: (item: HomeDiscoveryItemVM) => void;
  activePlaybackIndex: number;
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
  onTileLongPress,
  onHideTile,
  activePlaybackIndex }, ref) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('feed');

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
    (item: FeedDataItem) => (isLookMarker(item) ? 'looks' : isSupportMarker(item) ? 'support' : 'listing'),
    [],
  );

  // FlashList v2 performance: memoized renderItem prevents full re-render of
  // all visible items on every parent state change.
  const renderFeedItem = React.useCallback(
    ({ item, index }: { item: FeedDataItem; index: number }) => {
      if (isSupportMarker(item)) return <View style={{ width: windowWidth - gridInset * 2 }}>{supportingContent}</View>;
      if (isLookMarker(item)) {
        return <HomeLookBreak looks={item.looks} windowWidth={windowWidth} gridInset={gridInset} />;
      }
      // Featured tiles span both columns — pass the full row width so the
      // media and identity/price scale up for the editorial rhythm break.
      const tileWidth = item.featured
        ? Math.floor(windowWidth - gridEdgeMargin * 2)
        : gridTileWidth;
      return (
        <View style={styles.flashListItem}>
          <HomeDiscoveryCard
            item={item}
            tileWidth={tileWidth}
            formatPrice={formatPrice}
            onPress={onTilePress}
            onLongPress={onTileLongPress}
            shouldPlay={activePlaybackIndex === index}
          />
          {/* In-cell hide affordance — 44pt transparent target (the same
              idiom as the card's save glyph), 20pt glyph mirrored to the
              top-left corner so it never collides with it. Canonical
              press feedback; the parent owns the selection haptic. */}
          <AnimatedPressable
            style={styles.hideButton}
            onPress={() => onHideTile(item)}
            hapticFeedback="none"
            accessibilityRole="button"
            accessibilityLabel={t('hide.affordance')}
            accessibilityHint={t('hide.affordanceHint')}
          >
            <AppIcon
              decorative
              name="more"
              size="md"
              color="scrimTextPrimary"
              glyphStyle={styles.hideGlyph}
            />
          </AnimatedPressable>
        </View>
      );
    },
    [supportingContent, gridTileWidth, windowWidth, formatPrice, onTilePress, onTileLongPress, onHideTile, activePlaybackIndex, styles, t],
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
          // (VNT-038 full-span insert grammar).
          if (isLookMarker(item) || isSupportMarker(item)) {
            layout.span = feedColumns;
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

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  feedShell: {
    flex: 1 },
  flashListItem: {
    paddingHorizontal: Space.xs,
    paddingBottom: GRID_GAP },
  // Mirrors HomeDiscoveryCard.saveButton — transparent 44pt target, no
  // visible chrome; the glyph's legibility over media comes from the
  // shared GlyphShadow treatment.
  hideButton: {
    position: 'absolute',
    top: Space.xs,
    left: Space.xs,
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    zIndex: 5 },
  hideGlyph: {
    ...GlyphShadow.glyph,
    textShadowColor: colors.shadow },
});
