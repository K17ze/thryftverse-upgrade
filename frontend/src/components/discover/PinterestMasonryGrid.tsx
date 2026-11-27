import React, { useCallback, useMemo } from 'react';
import { ListPrefetch } from '../../constants/listPrefetch';
import {
  View,
  StyleSheet,
  useWindowDimensions,
  Text,
  ImageStyle,
  ViewStyle,
  StyleProp,
  NativeSyntheticEvent,
  NativeScrollEvent } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import Reanimated from 'react-native-reanimated';
import type { Listing } from '../../domain';
import type {
  CollectionRailFeedUnit,
  DiscoveryFeedUnit,
  EditorialFeedUnit,
  ListingFeedUnit,
  LookFeedUnit,
  MoodboardFeedUnit,
  PosterFeedUnit,
  RecommendationBreakFeedUnit } from '../../contracts/discoveryFeedUnit';
import type { DiscoveryListingSummary } from '../../contracts/DiscoveryListingSummary';
import { mapListingToDiscoverySummary } from '../../contracts/DiscoveryListingSummary';
import { ProductDiscoveryTile } from '../ProductCard';
import { Space, Typography, Radius, GlyphShadow, HitSlop } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2, typographyV2Style } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useStore } from '../../store/useStore';
import { resolveServerListingMediaAspectRatio } from '../../utils/listingMediaGeometry';
import { recordMeasuredMediaRatio, useMeasuredMediaRatio } from '../../utils/measuredMediaRatio';
import { getListingCoverUri, findListingCoverMedia } from '../../utils/media';
import { resolveCachedImageSourceUri } from '../CachedImage';
import type { ListingMediaRecord } from '../../contracts/listingMedia';
import { preloadCriticalImages } from '../../utils/imagePreloader';
import { MasonrySkeleton } from '../skeletons/MasonrySkeleton';
import { AnimatedPressable } from '../AnimatedPressable';
import { DISCOVERY_GRID_GAP, DISCOVERY_GRID_PADDING } from '../../presentation/unifiedDiscoveryStyles';
import { PremiumSkeletonTile } from '../flagship/skeleton/PremiumSkeletonTile';
import { EmptyState } from '../EmptyState';
import { HorizontalRail } from '../HorizontalRail';
import { DiscoveryCollectionRailCard } from '../discovery/DiscoveryCollectionRailCard';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when the grid mounts outside the app shell (tests, previews).
import '../../i18n/i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ============================================================================
// ANIMATED FLASHLIST
// ============================================================================
// FlashList v2 is wrapped with Reanimated so the grid can receive an animated
// `onScroll` handler (worklet) for surfaces that drive a shared scroll value
// (e.g. DiscoverScene's RefreshIndicator). The wrap is transparent for
// callers that pass a plain onScroll or none at all — it is still one
// FlashList, one performance path. This matches the established pattern in
// HomeScreen / InboxScreen.
const AnimatedFlashList = Reanimated.createAnimatedComponent(FlashList) as unknown as React.ComponentClass<
  React.ComponentProps<typeof FlashList<Listing | DiscoveryFeedUnit>> & { ref?: React.Ref<any> }
>;

// ============================================================================
// FEED-UNIT TYPE GUARD
// ============================================================================
const FEED_UNIT_TYPES = new Set<string>([
  'listing',
  'look',
  'poster',
  'moodboard',
  'editorial',
  'collection_rail',
  'recommendation_break',
]);

function isFeedUnit(item: Listing | DiscoveryFeedUnit): item is DiscoveryFeedUnit {
  return typeof (item as DiscoveryFeedUnit).type === 'string' && FEED_UNIT_TYPES.has((item as DiscoveryFeedUnit).type);
}

function extractFeedUnitImageUri(item: Listing | DiscoveryFeedUnit): string | null {
  if (isFeedUnit(item)) {
    // 'listing' units never reach here — resolveTilePrefetchUri routes them
    // through resolveListingTileSourceUri so prefetch warms the sized
    // rendition the tile actually renders.
    switch (item.type) {
      case 'look':
        return (item as LookFeedUnit).coverImageUri || null;
      case 'poster':
        return (item as PosterFeedUnit).coverUri || null;
      case 'moodboard':
        return (item as MoodboardFeedUnit).coverUri || null;
      case 'editorial':
        return (item as EditorialFeedUnit).mediaUri || null;
      case 'collection_rail':
        return (item as CollectionRailFeedUnit).collections[0]?.coverImage || null;
      default:
        return null;
    }
  }
  return item.images?.[0] ?? null;
}

/**
 * Resolve the exact delivery URI a tile will request for this item, so the
 * viewability prefetch warms the same disk-cache key the render uses.
 *
 * Listing tiles render through CachedImage with `downscaleWidth` and the
 * media contract's `derivatives[]` ladder — the rendered source is a sized
 * rendition (or CDN-param URL), so prefetching the raw `uri` heats a cache
 * key nothing reads. Non-listing units (looks, posters, moodboards) render
 * their URI verbatim via ExpoImage, so the raw URI is already correct.
 */
function resolveTilePrefetchUri(
  item: Listing | DiscoveryFeedUnit,
  colWidth: number,
  numColumns: number,
  gap: number,
): string | null {
  if (!isFeedUnit(item)) {
    // Legacy Listing path — single-column tile at column width.
    return resolveListingTileSourceUri(item, colWidth);
  }
  if (item.type !== 'listing') {
    return extractFeedUnitImageUri(item);
  }
  const u = item as ListingFeedUnit;
  // Hero (full-width) units request the same wider target the renderer
  // passes as `downscaleWidth` below.
  const isHero = (u.span ?? 1) >= numColumns;
  const downscaleWidth = isHero ? colWidth * numColumns + gap : colWidth;
  return resolveListingTileSourceUri(u.listing, downscaleWidth);
}

/** Mirror of ProductDiscoveryTile's media resolution: cover image plus the
 *  media contract record supplying its derivative ladder. */
function resolveListingTileSourceUri(
  listing: { images?: string[]; media?: ListingMediaRecord[] },
  downscaleWidth: number,
): string | null {
  const primaryImage = getListingCoverUri(listing.images ?? [], '', listing.media ?? []);
  if (!primaryImage) return null;
  const primaryMedia = findListingCoverMedia(listing.media, primaryImage);
  return resolveCachedImageSourceUri(primaryImage, {
    downscaleWidth,
    mediaKind: primaryMedia?.kind,
    derivatives: primaryMedia?.derivatives,
  });
}

interface Props {
  /**
   * The feed data. Accepts either:
   *  - `DiscoveryFeedUnit[]` (heterogeneous path): the renderer switches on
   *    `unit.type` and honours `unit.span`. This is the Discover tab's
   *    authored-feed path.
   *  - `Listing[]` (legacy path): unchanged single-column listing tiles.
   *    Used by Browse / CategoryDetail / VisualSearch.
   * The grid detects which path to use from the first item's shape.
   */
  items: (Listing | DiscoveryFeedUnit)[];
  /** Legacy navigation callback (Listing[] path). */
  onPressItem?: (item: Listing, initialMediaUri?: string) => void;
  /**
   * Heterogeneous-path navigation callback for listing units. Receives the
   * production `DiscoveryListingSummary` carried by the `ListingFeedUnit`.
   */
  onItemPress?: (listing: DiscoveryListingSummary, initialMediaUri?: string) => void;
  /**
   * Save-toggle callback for listing tiles. When provided, each listing tile
   * renders a bookmark button over the media (Pinterest/Depop quick-save
   * pattern). The parent owns the saved state and passes it back via
   * `isItemSaved`.
   */
  onItemSaveToggle?: (listing: DiscoveryListingSummary) => void;
  /**
   * Long-press on a listing tile's bookmark button — the "file to board"
   * tier. The parent opens the collection picker for this listing while
   * tap stays the instant quick-save toggle.
   */
  onItemSaveLongPress?: (listing: DiscoveryListingSummary) => void;
  /** Long-press on a listing tile — opens the feed-control sheet
   *  ("Not interested" / "Show less like this"). No visual chrome; the
   *  gesture affordance lives on the tile. */
  onListingLongPress?: (listing: DiscoveryListingSummary) => void;
  /** Returns whether a listing is currently saved. Drives the bookmark glyph. */
  isItemSaved?: (listingId: string) => boolean;
  onLookPress?: (lookId: string) => void;
  onPosterPress?: (storyId: string) => void;
  /** Fired when a moodboard tile is tapped. */
  onMoodboardPress?: (moodboardId: string) => void;
  /** Fired when a curated-collection card inside a `collection_rail` unit
   *  is tapped. */
  onCollectionPress?: (collectionId: string) => void;
  /** Retries a failed feed module from inside a unit (e.g. a stale
   *  collections rail). Wires to the surface's refresh. */
  onModuleRetry?: () => void;
  /** Kept for interface compatibility; the discovery tile has no seller row. */
  onPressSeller?: (item: Listing) => void;
  onMessageSeller?: (item: Listing) => void;
  /** Pagination — invoked when the user nears the end of the feed. */
  onEndReached?: () => void;
  /** Initial load (no items yet) → masonry skeleton. */
  isLoading?: boolean;
  /** Loading more pages (items present) → small footer indicator. */
  isLoadingMore?: boolean;
  /** When false and not loading more, show end-of-list state. */
  hasMore?: boolean;
  /** The last page could not be read. The loaded rows and the cursor are
   *  untouched, so passive paging is held and the footer offers the retry. */
  pageError?: boolean;
  onRetryPage?: () => void;
  numColumns?: number;
  visualOnly?: boolean;
  gap?: number;
  horizontalPadding?: number;
  /**
   * Kept for interface compatibility. FlashList recycles items, so staggered
   * entrance animations are intentionally NOT rendered (they break recycling
   * and replay on every recycled cell). Silently ignored.
   */
  enableEntranceAnimation?: boolean;
  /**
   * TestID prefix for Maestro/automation. When provided, the first card
   * (index 0) receives `${prefix}-first` so Maestro flows can tapOn by
   * id instead of brittle coordinate taps (P0.6).
   */
  testIDPrefix?: string;
  /** Explicit testID for the first card (index 0). When provided, overrides
   *  the prefix-derived testID so Maestro flows can tapOn by an exact id. */
  firstItemTestID?: string;
  /** Pull-to-refresh control — passed through to FlashList. */
  refreshControl?: React.ReactElement<any>;
  /**
   * Optional scroll handler so a parent can drive a shared scroll value from
   * the FlashList's own scrolling — without wrapping the grid in a ScrollView
   * (which would break virtualization). A plain JS handler that sets a
   * Reanimated SharedValue's `.value` is the proven pattern with FlashList +
   * Reanimated 4.x (`useAnimatedScrollHandler` does not fire from FlashList
   * in 4.x).
   */
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  /** Optional ref forwarded to the FlashList (scrollToOffset / useScrollToTop). */
  scrollRef?: React.MutableRefObject<any>;
  /**
   * Optional header rendered by FlashList above the masonry grid. Scrolls
   * with the feed (it is NOT sticky-fixed) so it never overlaps content.
   * Used by DiscoverScene to mount the category pill bar.
   */
  listHeaderComponent?: React.ReactElement;
  /** Optional content after the normal loading/end marker, kept inside the scroll owner. */
  listFooterAccessory?: React.ReactElement;
  /** Surface-owned loading, error or empty state; keeps one scroll owner. */
  listEmptyComponent?: React.ReactElement;
  /** When true, prefetches image URIs for the ~10 items ahead of the
   *  current viewport into the disk cache as the user scrolls. */
  enableImagePrefetch?: boolean;
}

/**
 * PinterestMasonryGrid — production FlashList v2 masonry feed.
 *
 * Replaces the former manual two-array height-estimation layout. FlashList
 * v2 measures actual rendered item heights, so no `estimatedItemSize` is
 * required and no manual column balancing is needed. The FlashList owns its
 * own scrolling — it must NOT be wrapped in a ScrollView.
 *
 * Heterogeneous feed (DiscoveryFeedUnit[]):
 *  - The renderer switches on `unit.type` and honours `unit.span`, so the
 *    feed is an authored canvas (listings + full-width context breaks +
 *    hero listings + live Looks/Posters/Moodboards), not a uniform catalogue.
 *    This is the structural fix for the Discover tab: the feed-unit model
 *    itself changed, not just the tile styling.
 *  - Creator modules render only after the assembly layer validates live
 *    media. Server editorial remains fail-closed until its route is wired.
 *
 * Recycling safety:
 *  - `keyExtractor` returns a stable `${id}` key.
 *  - `renderItem` is memoized with `useCallback`.
 *  - `getItemType` returns `type:span` so recycled cells stay type-stable.
 *  - The tile uses `expo-image` with `recyclingKey={item.id}` so recycled
 *    cells never display stale media.
 *  - No per-item service subscriptions or network calls inside the tile.
 */
export function PinterestMasonryGrid({
  items,
  onPressItem,
  onItemPress,
  onItemSaveToggle,
  onItemSaveLongPress,
  onListingLongPress,
  isItemSaved,
  onLookPress,
  onPosterPress,
  onMoodboardPress,
  onCollectionPress,
  onModuleRetry,
  onEndReached,
  isLoading = false,
  isLoadingMore = false,
  hasMore = true,
  pageError = false,
  onRetryPage,
  numColumns = 2,
  // Pinterest gutter: 9pt between tiles — the packaged home-feed value
  // (`dimen/pin_grid_cell_margin` = 9dp default in base.apk). Tight enough
  // that the media reads as a continuous canvas; wide enough that tiles
  // stay separable at a glance.
  gap = DISCOVERY_GRID_GAP,
  // Pinterest/Depop edge margin: ~8pt from screen edge to tile visual edge
  // (container inset 3.5 + cell padding 4.5) — the media nearly touches
  // the screen edge. Packaged `pin_grid_cell_outer_margin` is 7dp; the 8pt
  // rail is its on-grid neighbour and stays the single source of truth so
  // consumers' rails land on the same line.
  horizontalPadding = DISCOVERY_GRID_PADDING,
  testIDPrefix,
  firstItemTestID,
  refreshControl,
  onScroll,
  scrollRef,
  listHeaderComponent,
  listFooterAccessory,
  listEmptyComponent,
  enableImagePrefetch = false }: Props) {
  const { width: windowWidth } = useWindowDimensions();
  const reducedMotionEnabled = useReducedMotion();
  const savedProducts = useStore((state) => state.savedProducts);
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('feed');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  // Column width for CDN downscaling. FlashList v2 masonry gives each column
  // (windowWidth - 2*horizontalPadding) / numColumns; subtract the inter-item
  // gutter so thumbnails request appropriately sized derivatives.
  const colWidth = Math.max(
    1,
    Math.floor((windowWidth - horizontalPadding * 2 - gap * (numColumns - 1)) / numColumns),
  );
  const footerTileWidth = colWidth;

  // Navigation handlers — kept distinct so the two paths stay type-safe.
  const handleListingPress = useCallback(
    (item: Listing, initialMediaUri?: string) => {
      onPressItem?.(item, initialMediaUri);
    },
    [onPressItem],
  );

  const handleUnitPress = useCallback(
    (listing: DiscoveryListingSummary, initialMediaUri?: string) => {
      onItemPress?.(listing, initialMediaUri);
    },
    [onItemPress],
  );

  const keyExtractor = useCallback(
    (item: Listing | DiscoveryFeedUnit) => item.id,
    [],
  );

  // getItemType — type+span so recycled cells are reused only among
  // structurally identical units (a full-width break never recycles into a
  // single-column tile's measured cell).
  const getItemType = useCallback(
    (item: Listing | DiscoveryFeedUnit): string => {
      if (isFeedUnit(item)) {
        return `${item.type}:${item.span ?? 1}`;
      }
      return 'listing:1';
    },
    [],
  );

  const lastPrefetchedIndexRef = React.useRef(-1);
  // The high-water mark belongs to one feed. A refresh or category change
  // replaces the head of `items` (or shrinks it) and returns the list to the
  // top; keeping the old mark suppressed prefetch until the user scrolled past
  // the previous feed's depth. Pagination appends and keeps the head, so it
  // keeps the mark.
  const prefetchFeedHeadRef = React.useRef<{ key: string | null; length: number }>({ key: null, length: 0 });
  const feedHeadKey = items.length > 0 ? items[0].id : null;
  const feedLength = items.length;
  React.useEffect(() => {
    const previous = prefetchFeedHeadRef.current;
    if (previous.key !== feedHeadKey || feedLength < previous.length) {
      lastPrefetchedIndexRef.current = -1;
    }
    prefetchFeedHeadRef.current = { key: feedHeadKey, length: feedLength };
  }, [feedHeadKey, feedLength]);
  const prefetchViewabilityConfig = React.useRef({ itemVisiblePercentThreshold: 50, minimumViewTime: 100 });
  const handlePrefetchViewableItemsChanged = React.useCallback(
    (info: { viewableItems: import('react-native').ViewToken[] }) => {
      const maxVisibleIndex = info.viewableItems.reduce((max, token) => {
        const idx = typeof token.index === 'number' ? token.index : -1;
        return idx > max ? idx : max;
      }, -1);
      if (maxVisibleIndex < 0 || maxVisibleIndex <= lastPrefetchedIndexRef.current) return;
      lastPrefetchedIndexRef.current = maxVisibleIndex;
      const ahead = items.slice(maxVisibleIndex + 1, maxVisibleIndex + 11);
      const uris: string[] = [];
      for (const item of ahead) {
        // Prefetch the exact URI the tile will request — listing tiles
        // render through CachedImage with `downscaleWidth` +
        // `media[].derivatives`, so the rendered source is a sized
        // rendition / CDN-param URL. Warming the raw URI would heat a
        // disk-cache key nothing reads.
        const uri = resolveTilePrefetchUri(item, colWidth, numColumns, gap);
        if (uri) uris.push(uri);
      }
      if (uris.length > 0) {
        void preloadCriticalImages(uris, { priority: 'normal', cachePolicy: 'disk' });
      }
    },
    [items, colWidth, numColumns, gap],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: Listing | DiscoveryFeedUnit; index: number }) => {
      if (isFeedUnit(item)) {
        return renderUnit(item, index, {
          numColumns,
          gap,
          colWidth,
          testIDPrefix,
          firstItemTestID,
          onListingPress: handleUnitPress,
          onListingSaveToggle: onItemSaveToggle,
          onListingSaveLongPress: onItemSaveLongPress,
          onListingLongPress,
          isListingSaved: isItemSaved,
          onLookPress,
          onPosterPress,
          onMoodboardPress,
          onCollectionPress,
          onModuleRetry,
          horizontalPadding,
          reducedMotion: reducedMotionEnabled });
      }
      // Legacy listing path — single-column tile with optional save button.
      return (
        <View style={{ paddingHorizontal: gap / 2, paddingBottom: gap, width: '100%' }}>
          <ProductDiscoveryTile
            item={item}
            onPress={(initialMediaUri) => handleListingPress(item, initialMediaUri)}
            onLongPress={onListingLongPress ? () => onListingLongPress(mapListingToDiscoverySummary(item)) : undefined}
            // Pass only server-truth geometry. When the row carries none,
            // undefined lets the tile's measured-geometry feedback resolve
            // the real ratio — `resolveListingMediaAspectRatio(item)` stays
            // the terminal 3:4 fallback inside the tile.
            aspectRatio={resolveServerListingMediaAspectRatio(item) ?? undefined}
            downscaleWidth={colWidth}
            testID={index === 0 ? (firstItemTestID ?? (testIDPrefix ? `${testIDPrefix}-first` : undefined)) : undefined}
            isSaved={isItemSaved?.(item.id)}
            onSaveToggle={onItemSaveToggle ? () => onItemSaveToggle(mapListingToDiscoverySummary(item)) : undefined}
            onSaveLongPress={onItemSaveLongPress ? () => onItemSaveLongPress(mapListingToDiscoverySummary(item)) : undefined}
          />
        </View>
      );
    },
    [gap, colWidth, testIDPrefix, firstItemTestID, handleListingPress, handleUnitPress, numColumns, onItemSaveToggle, onItemSaveLongPress, onListingLongPress, isItemSaved, onLookPress, onPosterPress, onMoodboardPress, onCollectionPress, onModuleRetry, horizontalPadding, reducedMotionEnabled],
  );

  // overrideItemLayout — span is decided here from the unit's declared span
  // (clamped to numColumns). Listings default to span 1; full-width units
  // (breaks, editorial, hero listings) declare span = numColumns upstream in
  // the feed-assembly layer, so the rhythm decision lives in one place.
  const overrideItemLayout = useCallback(
    (layout: { span?: number }, item: Listing | DiscoveryFeedUnit) => {
      if (isFeedUnit(item)) {
        const span = item.span ?? 1;
        layout.span = Math.max(1, Math.min(span, numColumns));
      } else {
        layout.span = 1;
      }
    },
    [numColumns],
  );

  const ListFooterComponent = useMemo(
    () =>
      <View>
      {isLoadingMore ? (
        <View style={styles.footer}>
          <View style={styles.footerSkeletonRow}>
            <PremiumSkeletonTile
              width={footerTileWidth}
              height={Math.round(footerTileWidth / 0.75)}
              borderRadius={Radius.xl}
            />
            <PremiumSkeletonTile
              width={footerTileWidth}
              height={Math.round(footerTileWidth / 1.0)}
              borderRadius={Radius.xl}
            />
          </View>
        </View>
      ) : pageError && items.length > 0 && onRetryPage ? (
        // The window is not over — this page could not be read. Same failure
        // grammar as a stale module row, so a broken read reads identically
        // wherever it lands in the wall.
        <AnimatedPressable
          onPress={onRetryPage}
          accessibilityRole="button"
          accessibilityLabel={t('grid.loadMoreRetryA11y')}
          hitSlop={HitSlop.around(32)}
          activeOpacity={0.85}
          style={[styles.railRetryRow, { marginHorizontal: gap / 2 }]}
        >
          <Text
            style={styles.railRetryText}
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {t('grid.loadMoreFailed')}
          </Text>
          <Text style={styles.railRetryAction} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('grid.loadMoreRetry')}
          </Text>
        </AnimatedPressable>
      ) : !hasMore && items.length > 0 ? (
        <View style={styles.endOfList}>
          <View style={styles.endOfListHairline} />
          <Text style={styles.endOfListText}>{t('grid.endOfList')}</Text>
        </View>
      ) : null}
      {listFooterAccessory}
      </View>,
    [isLoadingMore, pageError, onRetryPage, hasMore, items.length, footerTileWidth, gap, styles, t, listFooterAccessory],
  );

  // Keep the same scroll owner in every state: callers' category header,
  // refresh gesture and scroll ref must survive an empty response or reload.
  const emptyContent = items.length > 0 ? null : listEmptyComponent ?? (isLoading ? (
    <MasonrySkeleton
      numColumns={numColumns}
      availableWidth={windowWidth - 2 * Math.max(horizontalPadding - gap / 2, 0)}
      horizontalPadding={gap / 2}
      gap={gap}
    />
  ) : (
    <View style={styles.empty}>
      <EmptyState
        icon="search-outline"
        title={t('grid.emptyTitle')}
        subtitle={t('grid.emptySubtitle')}
        density="compact"
      />
    </View>
  ));

  // `reducedMotionEnabled` flows into the unit render context — non-listing
  // media (look/poster/moodboard covers) swap instantly instead of
  // crossfading when the OS or in-app reduced-motion preference is on.
  // Listing tiles get the same behavior inside CachedImage.
  return (
    <AnimatedFlashList
      ref={scrollRef}
      data={items}
      masonry
      numColumns={numColumns}
      renderItem={renderItem}
      // isItemSaved is a stable store function, so renderItem's identity
      // never changes on a save toggle — the saved set re-renders the
      // visible cells instead of leaving a stale bookmark until recycle.
      extraData={savedProducts}
      keyExtractor={keyExtractor}
      getItemType={getItemType}
      onEndReached={pageError ? undefined : onEndReached}
      onEndReachedThreshold={ListPrefetch.feed}
      overrideItemLayout={overrideItemLayout}
      onScroll={onScroll}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: Math.max(horizontalPadding - gap / 2, 0) }}
      ListHeaderComponent={listHeaderComponent}
      ListEmptyComponent={emptyContent}
      ListFooterComponent={items.length > 0 ? ListFooterComponent : null}
      refreshControl={refreshControl}
      viewabilityConfig={enableImagePrefetch ? prefetchViewabilityConfig.current : undefined}
      onViewableItemsChanged={enableImagePrefetch ? handlePrefetchViewableItemsChanged : undefined}
    />
  );
}

// ============================================================================
// DISCOVERY MEDIA — shared loading/error contract for non-listing units
// ============================================================================
// Listing tiles inherit their failure handling from CachedImage (a failed
// source resolves to the shared ImageEmptyGraphic — never a blank rect).
// Look, poster and moodboard covers render through expo-image directly, so
// this wrapper gives them the same behavioral contract:
//   - missing/empty source → muted fill + a small neutral glyph
//   - decode/network failure → the same quiet fallback. The failure is keyed
//     to the failed URI, so a recycled cell carrying a new source recovers
//     automatically (no stale "failed" state crosses recycled instances).
//   - reduced motion → the media swap is instant (`transition={0}`), matching
//     CachedImage's reduced-motion behavior for listing tiles.
// The tile frame, authored ratio and textual overlay stay with the caller,
// so a failed tile keeps the unit's shape and identity — restrained, not an
// error banner, and never a substitute stock image.
function DiscoveryMediaImage({
  uri,
  style,
  recyclingKey,
  reducedMotion,
  blurhash,
  lqip,
  focalPoint,
  onLoad }: {
  uri: string | null | undefined;
  style?: StyleProp<ImageStyle>;
  recyclingKey: string;
  reducedMotion: boolean;
  /** Decodable BlurHash LQIP — server-truth placeholder, omitted entirely
   *  when the source media has none (fail-closed, never fabricated). */
  blurhash?: string;
  /** 20px blurred-JPEG data-URI placeholder — used when no blurhash exists. */
  lqip?: string;
  /** Authored focal point → contentPosition (same mapping as CachedImage). */
  focalPoint?: { x: number; y: number };
  onLoad?: (event: { source?: { width?: number; height?: number } }) => void;
}) {
  const { colors } = useAppTheme();
  const [failedUri, setFailedUri] = React.useState<string | null>(null);
  const hasSource = typeof uri === 'string' && uri.trim().length > 0;
  const failed = !hasSource || failedUri === uri;
  const handleError = useCallback(() => {
    if (hasSource && uri) {
      setFailedUri(uri);
    }
  }, [hasSource, uri]);
  const contentPosition = focalPoint
    ? { top: `${Math.round(focalPoint.y * 100)}%`, left: `${Math.round(focalPoint.x * 100)}%` }
    : undefined;
  const placeholder = blurhash ? { blurhash } : lqip ? { uri: lqip } : undefined;
  if (failed) {
    return (
      <View
        testID="discovery-media-fallback"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[style as StyleProp<ViewStyle>, { alignItems: 'center', justifyContent: 'center' }]}
      >
        <AppIcon concept="image" size={IconSize.compact} color={colors.textMuted} accessible={false} />
      </View>
    );
  }
  return (
    <ExpoImage
      source={{ uri }}
      style={style}
      contentFit="cover"
      contentPosition={contentPosition}
      placeholder={placeholder}
      placeholderContentFit="cover"
      cachePolicy="memory-disk"
      recyclingKey={recyclingKey}
      transition={reducedMotion ? 0 : 160}
      onLoad={onLoad}
      onError={handleError}
    />
  );
}

// ============================================================================
// UNIT RENDERER — switches on DiscoveryFeedUnit.type
// ============================================================================

interface UnitRenderContext {
  numColumns: number;
  gap: number;
  colWidth: number;
  testIDPrefix?: string;
  firstItemTestID?: string;
  onListingPress: (listing: DiscoveryListingSummary, initialMediaUri?: string) => void;
  onListingSaveToggle?: (listing: DiscoveryListingSummary) => void;
  onListingSaveLongPress?: (listing: DiscoveryListingSummary) => void;
  onListingLongPress?: (listing: DiscoveryListingSummary) => void;
  isListingSaved?: (listingId: string) => boolean;
  onLookPress?: (lookId: string) => void;
  onPosterPress?: (storyId: string) => void;
  onMoodboardPress?: (moodboardId: string) => void;
  onCollectionPress?: (collectionId: string) => void;
  onModuleRetry?: () => void;
  /** Grid edge inset — full-width rails counter it to bleed to the screen
   *  edge while their first card lands on the same tile rail. */
  horizontalPadding: number;
  /** OS/in-app reduced-motion preference — media swaps render instantly. */
  reducedMotion: boolean;
}

function renderUnit(
  unit: DiscoveryFeedUnit,
  index: number,
  ctx: UnitRenderContext,
): React.ReactElement | null {
  switch (unit.type) {
    case 'listing': {
      const u = unit as ListingFeedUnit;
      const isHero = (u.span ?? 1) >= ctx.numColumns;
      return (
        <View
          style={{
            paddingHorizontal: ctx.gap / 2,
            paddingBottom: ctx.gap,
            width: '100%' }}
        >
          <ProductDiscoveryTile
            item={u.listing}
            onPress={(initialMediaUri) => ctx.onListingPress(u.listing, initialMediaUri)}
            onLongPress={ctx.onListingLongPress ? () => ctx.onListingLongPress!(u.listing) : undefined}
            // u.aspectRatio is the assembly-time reservation (server truth
            // or the 3:4 standard). Pass only the server-resolved value so
            // rows without geometry pick up the session-measured ratio
            // inside the tile instead of freezing on the fallback.
            aspectRatio={resolveServerListingMediaAspectRatio(u.listing) ?? undefined}
            // Hero (full-width) units request a wider derivative; single-
            // column units request the column width.
            downscaleWidth={isHero ? ctx.colWidth * ctx.numColumns + ctx.gap : ctx.colWidth}
            testID={index === 0 ? (ctx.firstItemTestID ?? (ctx.testIDPrefix ? `${ctx.testIDPrefix}-first` : undefined)) : undefined}
            isSaved={ctx.isListingSaved?.(u.listing.id)}
            onSaveToggle={ctx.onListingSaveToggle ? () => ctx.onListingSaveToggle!(u.listing) : undefined}
            onSaveLongPress={ctx.onListingSaveLongPress ? () => ctx.onListingSaveLongPress!(u.listing) : undefined}
          />
        </View>
      );
    }
    case 'recommendation_break': {
      const u = unit as RecommendationBreakFeedUnit;
      return <RecommendationBreakRow label={u.label} gap={ctx.gap} />;
    }
    case 'look': {
      const u = unit as LookFeedUnit;
      return (
        <View style={{ paddingHorizontal: ctx.gap / 2, paddingBottom: ctx.gap }}>
          <LookDiscoveryTile unit={u} onPress={ctx.onLookPress} reducedMotion={ctx.reducedMotion} />
        </View>
      );
    }
    case 'poster': {
      const u = unit as PosterFeedUnit;
      return (
        <View style={{ paddingHorizontal: ctx.gap / 2, paddingBottom: ctx.gap }}>
          <PosterDiscoveryTile unit={u} onPress={ctx.onPosterPress} reducedMotion={ctx.reducedMotion} />
        </View>
      );
    }
    case 'moodboard': {
      const u = unit as MoodboardFeedUnit;
      return (
        // Same vertical rhythm as every other unit — the grid gutter owns
        // inter-row spacing, not per-unit padding.
        <View style={{ paddingHorizontal: ctx.gap / 2, paddingBottom: ctx.gap }}>
          <MoodboardDiscoveryTile unit={u} onPress={ctx.onMoodboardPress} reducedMotion={ctx.reducedMotion} />
        </View>
      );
    }
    case 'collection_rail': {
      const u = unit as CollectionRailFeedUnit;
      return (
        <CollectionRailUnit
          unit={u}
          gap={ctx.gap}
          horizontalPadding={ctx.horizontalPadding}
          onCollectionPress={ctx.onCollectionPress}
          onModuleRetry={ctx.onModuleRetry}
        />
      );
    }
    case 'editorial':
      // Editorial remains fail-closed until a valid server-owned module and
      // destination are present. Looks, Posters and Moodboards have concrete
      // renderers above and are filtered at the assembly boundary.
      return null;
    default:
      return null;
  }
}

function LookDiscoveryTile({
  unit,
  onPress,
  reducedMotion }: {
  unit: LookFeedUnit;
  onPress?: (lookId: string) => void;
  reducedMotion: boolean;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('discovery');
  const creator = unit.look.creator.username ?? 'creator';
  const creatorVerified = unit.look.creator.verified === true;
  const a11yLabel = creatorVerified
    ? t('grid.lookA11yVerified', { title: unit.title, creator })
    : t('grid.lookA11y', { title: unit.title, creator });
  // Assembly reserves a flat 4:5 for look covers; the session-measured
  // ratio refines the frame to the cover's real decoded geometry on first
  // load, so creator media staggers under the same truth rules as listings.
  const measuredRatio = useMeasuredMediaRatio(unit.id);
  const ratio = measuredRatio ?? unit.aspectRatio;
  const handleCoverLoad = useCallback(
    (event: { source?: { width?: number; height?: number } }) => {
      recordMeasuredMediaRatio(unit.id, event?.source?.width, event?.source?.height);
    },
    [unit.id],
  );
  const tile = (
    // Media radius: 16pt — Pinterest's shipped LEGO media corner
    // (`dimen/corner_radius_gs_lego` = 16dp in base.apk), the same radius
    // ProductDiscoveryTile uses, so every media object in the stagger
    // shares one corner grammar.
    <View style={{ aspectRatio: ratio, borderRadius: Radius.xl, overflow: 'hidden', backgroundColor: colors.surfaceAlt }}>
        <DiscoveryMediaImage
          uri={unit.coverImageUri}
          style={StyleSheet.absoluteFill}
          recyclingKey={unit.id}
          reducedMotion={reducedMotion}
          blurhash={unit.blurhash}
          lqip={unit.lqip}
          focalPoint={unit.focalPoint}
          onLoad={handleCoverLoad}
        />
        <LinearGradient
          colors={['transparent', colors.mediaOverlayScrim]}
          locations={[0.48, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={{ position: 'absolute', left: Space.smMd, right: Space.smMd, bottom: Space.smMd }}>
          <Text style={{ color: colors.scrimTextPrimary, fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight }} numberOfLines={2}>
            {unit.title}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.xxs, marginTop: Space.xxs }}>
            <Text style={{ color: colors.scrimTextPrimary, fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.caption.size, lineHeight: TypographyV2.caption.lineHeight }} numberOfLines={1}>
              @{creator}
            </Text>
            {creatorVerified && (
              <AppIcon
                name="checkmark-circle"
                size={IconSize.xs}
                // Media-overlay foreground: the glyph sits on a dark scrim
                // over arbitrary photography, so it uses the always-light
                // on-media role — never `colors.brand` (near-black in the
                // light theme). The soft shadow is its controlled backing.
                color={colors.mediaOverlayText}
                glyphStyle={{ ...GlyphShadow.glyph, textShadowColor: colors.mediaOverlayScrim }}
                accessibilityLabel={t('grid.verifiedCreator')}
              />
            )}
          </View>
        </View>
        {unit.itemIds.length > 0 ? (
          <View style={{ position: 'absolute', top: Space.sm, right: Space.sm }}>
            <AppIcon
              concept="cart"
              size={IconSize.sm}
              color={colors.scrimTextPrimary}
              glyphStyle={{ ...GlyphShadow.glyph, textShadowColor: colors.mediaOverlayScrim }}
              accessible={false}
            />
          </View>
        ) : null}
    </View>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={a11yLabel}>
        {tile}
      </View>
    );
  }
  return (
    <AnimatedPressable
      onPress={() => onPress(unit.look.id)}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint={t('grid.openLook')}
      // Same press grammar as the listing tile beside it: gentle scale +
      // opacity spring and the light haptic — one feedback across the stagger.
      activeOpacity={0.9}
      scaleValue={0.98}
      hapticFeedback="light"
    >
      {tile}
    </AnimatedPressable>
  );
}

function PosterDiscoveryTile({
  unit,
  onPress,
  reducedMotion }: {
  unit: PosterFeedUnit;
  onPress?: (storyId: string) => void;
  reducedMotion: boolean;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('discovery');
  const creator = unit.story.creator.username ?? 'creator';
  const creatorVerified = unit.story.creator.isVerified === true;
  const a11yLabel = creatorVerified
    ? t('grid.posterA11yVerified', { creator })
    : t('grid.posterA11y', { creator });
  // Same measured-geometry feedback as look/listing covers: 9:16 is the
  // authored reservation; the decoded cover ratio refines it honestly.
  const measuredRatio = useMeasuredMediaRatio(unit.id);
  const ratio = measuredRatio ?? unit.aspectRatio;
  const handleCoverLoad = useCallback(
    (event: { source?: { width?: number; height?: number } }) => {
      recordMeasuredMediaRatio(unit.id, event?.source?.width, event?.source?.height);
    },
    [unit.id],
  );
  const tile = (
    <View style={{ aspectRatio: ratio, borderRadius: Radius.xl, overflow: 'hidden', backgroundColor: colors.surfaceAlt }}>
        <DiscoveryMediaImage
          uri={unit.coverUri}
          style={StyleSheet.absoluteFill}
          recyclingKey={unit.id}
          reducedMotion={reducedMotion}
          blurhash={unit.blurhash}
          lqip={unit.lqip}
          focalPoint={unit.focalPoint}
          onLoad={handleCoverLoad}
        />
        <LinearGradient
          colors={['transparent', colors.mediaOverlayScrim]}
          locations={[0.5, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <AppIcon name="play" size={IconSize.sm} color={colors.scrimTextPrimary} style={{ position: 'absolute', top: Space.sm, right: Space.sm }} accessible={false} />
        <View style={{ position: 'absolute', left: Space.smMd, right: Space.smMd, bottom: Space.smMd, flexDirection: 'row', alignItems: 'center', gap: Space.xxs }}>
          <Text
            style={{ color: colors.scrimTextPrimary, fontFamily: Typography.family.semibold, fontSize: TypographyV2.caption.size, lineHeight: TypographyV2.caption.lineHeight }}
            numberOfLines={1}
          >
            @{creator}
          </Text>
          {creatorVerified && (
            <AppIcon
              name="checkmark-circle"
              size={IconSize.xs}
              // Same media-overlay foreground as the look tile — always
              // light over the dark scrim; `colors.brand` is near-black in
              // the light theme and would disappear over photography.
              color={colors.mediaOverlayText}
              glyphStyle={{ ...GlyphShadow.glyph, textShadowColor: colors.mediaOverlayScrim }}
              accessibilityLabel={t('grid.verifiedCreator')}
            />
          )}
        </View>
    </View>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={a11yLabel}>
        {tile}
      </View>
    );
  }
  return (
    <AnimatedPressable
      onPress={() => onPress(unit.story.id)}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint={t('grid.openPoster')}
      activeOpacity={0.9}
      scaleValue={0.98}
      hapticFeedback="light"
    >
      {tile}
    </AnimatedPressable>
  );
}

function MoodboardDiscoveryTile({
  unit,
  onPress,
  reducedMotion }: {
  unit: MoodboardFeedUnit;
  onPress?: (moodboardId: string) => void;
  reducedMotion: boolean;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('discovery');
  const a11yLabel = t('grid.moodboardA11y', { title: unit.moodboard.title, curator: unit.moodboard.curator });
  // Collage cells carry per-source placeholder truth: the cover reads the
  // unit-level fields (resolved server-side against cover_image_url), item
  // cells read `MoodboardItem.blurhash`/`focalPoint`. Cells without media
  // provenance get none — no borrowed placeholders.
  const cells = [
    { uri: unit.coverUri, blurhash: unit.blurhash, lqip: unit.lqip, focalPoint: unit.focalPoint },
    ...unit.moodboard.items.map((item) => ({
      uri: item.imageUri,
      blurhash: item.blurhash ?? undefined,
      lqip: item.lqip ?? undefined,
      focalPoint: item.focalPoint ?? undefined,
    })),
  ]
    .filter((cell, index, all) => cell.uri.trim().length > 0 && all.findIndex((c) => c.uri === cell.uri) === index)
    .slice(0, 3);
  // No measured-geometry feedback here: the frame is an authored 16:10
  // full-width collage of up to three images — no single decoded asset
  // describes its shape, so the authored reservation stays the truth.
  const tile = (
    <View style={{ aspectRatio: unit.aspectRatio, borderRadius: Radius.xl, overflow: 'hidden', backgroundColor: colors.surfaceAlt, flexDirection: 'row', gap: Space.xxs }}>
        <DiscoveryMediaImage
          uri={cells[0]?.uri}
          style={{ flex: cells.length > 1 ? 1.35 : 1 }}
          recyclingKey={`${unit.id}:0`}
          reducedMotion={reducedMotion}
          blurhash={cells[0]?.blurhash}
          lqip={cells[0]?.lqip}
          focalPoint={cells[0]?.focalPoint}
        />
        {cells.length > 1 ? (
          <View style={{ flex: 0.9, gap: Space.xxs }}>
            {cells.slice(1).map((cell, index) => (
              <DiscoveryMediaImage
                key={cell.uri}
                uri={cell.uri}
                style={{ flex: 1 }}
                recyclingKey={`${unit.id}:${index + 1}`}
                reducedMotion={reducedMotion}
                blurhash={cell.blurhash}
                lqip={cell.lqip}
                focalPoint={cell.focalPoint}
              />
            ))}
          </View>
        ) : null}
        <LinearGradient
          colors={['transparent', colors.mediaOverlayScrim]}
          locations={[0.48, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={{ position: 'absolute', left: Space.md, right: Space.md, bottom: Space.smMd }}>
          <Text style={{ color: colors.scrimTextPrimary, fontFamily: TypographyV2.sectionTitle.fontFamily, fontSize: TypographyV2.sectionTitle.size, lineHeight: TypographyV2.sectionTitle.lineHeight }} numberOfLines={1}>
            {unit.moodboard.title}
          </Text>
          <Text style={{ color: colors.scrimTextSecondary, fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight }} numberOfLines={1}>
            {unit.moodboard.curator} · {unit.moodboard.items.length} pieces
          </Text>
        </View>
      </View>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={a11yLabel}>
        {tile}
      </View>
    );
  }
  return (
    <AnimatedPressable
      onPress={() => onPress(unit.moodboard.id)}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint={t('grid.openMoodboard')}
      activeOpacity={0.9}
      scaleValue={0.98}
      hapticFeedback="light"
    >
      {tile}
    </AnimatedPressable>
  );
}

// ============================================================================
// COLLECTION RAIL UNIT — curated collections woven into the stagger
// ============================================================================
// The rail is a feed unit, not a header module: it interrupts the masonry at
// an authored depth so the first viewport stays media-dominant (chips → hero
// → tiles). The scroll strip bleeds to the screen edge while its label and
// first card land on the tile rail — the same bleed grammar the hero uses.
// `refreshFailed` carries the module's staleness attribution (FRESH-10): a
// restrained inline retry under the cards, never silent absence.
function CollectionRailUnit({
  unit,
  gap,
  horizontalPadding,
  onCollectionPress,
  onModuleRetry }: {
  unit: CollectionRailFeedUnit;
  gap: number;
  horizontalPadding: number;
  onCollectionPress?: (collectionId: string) => void;
  onModuleRetry?: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('discovery');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  // Unit content sits inside the grid's container inset
  // (horizontalPadding − gap/2); the rail counters it so card media scrolls
  // edge-to-edge, then re-pads its content so the first card aligns to the
  // tile rail.
  const edgeBleed = Math.max(horizontalPadding - gap / 2, 0);
  const moduleLabel = t('feed.moduleCollections');
  return (
    <View style={{ paddingBottom: gap }}>
      <Text
        style={[styles.railUnitTitle, { paddingHorizontal: gap / 2 }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
      >
        {t('feed.curatedCollections')}
      </Text>
      <HorizontalRail
        style={{ marginHorizontal: -edgeBleed }}
        contentContainerStyle={{ paddingHorizontal: horizontalPadding }}
        showsHorizontalScrollIndicator={false}
        accessibilityLabel={t('feed.curatedCollections')}
      >
        {unit.collections.map((collection) => (
          <DiscoveryCollectionRailCard
            key={collection.id}
            collection={collection}
            onPress={() => onCollectionPress?.(collection.id)}
          />
        ))}
      </HorizontalRail>
      {unit.refreshFailed && onModuleRetry ? (
        <AnimatedPressable
          onPress={onModuleRetry}
          accessibilityRole="button"
          accessibilityLabel={t('feed.moduleFailedA11y', { label: moduleLabel })}
          // The retry strip draws 32pt (2×Space.sm padding + the meta line
          // height), so derive the 8pt remainder up to the 48pt target rather
          // than hand-writing it. The row spans the module full width with no
          // horizontal neighbour, so the all-sides derivation is safe and the
          // visible box stays compact (invisible hit area, no bigger box).
          hitSlop={HitSlop.around(32)}
          activeOpacity={0.85}
          style={[
            styles.railRetryRow,
            { marginHorizontal: gap / 2 },
          ]}
        >
          <Text
            style={styles.railRetryText}
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {t('feed.moduleFailed', { label: moduleLabel })}
          </Text>
          <Text style={styles.railRetryAction} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('common:buttons.retry')}
          </Text>
        </AnimatedPressable>
      ) : null}
    </View>
  );
}

// ============================================================================
// RECOMMENDATION BREAK — full-width quiet eyebrow, no media
// ============================================================================

/** Short decorative hairline before the eyebrow label (24pt). */
const BREAK_HAIRLINE_WIDTH = 24;

function RecommendationBreakRow({ label, gap }: { label: string; gap: number }) {
  const { colors } = useAppTheme();
  // TypographyV2 has no dedicated `eyebrow` role; `label` is the canonical
  // role (11/14/600, letterSpacing 0.5). We override the uppercase transform
  // to keep the break label in sentence case — per anti-AI design policy,
  // uppercase eyebrows above self-evident sections are label-everything disease.
  const eyebrowStyle = React.useMemo(
    () => ({
      ...typographyV2Style('label'),
      textTransform: 'none' as const,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary }),
    [colors.textSecondary],
  );
  return (
    <View
      style={{
        // Full-width units in FlashList masonry still receive the column
        // padding; counter it so the eyebrow aligns to the outer rail.
        paddingHorizontal: 0,
        paddingTop: Space.lg,
        paddingBottom: Space.xs,
        width: '100%' }}
      accessibilityRole="header"
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          marginLeft: gap / 2,
          gap: Space.xs }}
      >
        {/* Subtle decorative hairline before the text — a quiet visual
            marker that separates chapters without fabricated media. */}
        <View
          style={{
            width: BREAK_HAIRLINE_WIDTH,
            height: StyleSheet.hairlineWidth,
            backgroundColor: colors.borderSubtle }}
        />
        <Text style={eyebrowStyle} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  footer: {
    paddingVertical: Space.md,
    alignItems: 'center' },
  footerSkeletonRow: {
    flexDirection: 'row',
    gap: Space.sm,
    justifyContent: 'center' },
  endOfList: {
    alignItems: 'center',
    paddingVertical: Space.lg,
    gap: Space.sm },
  endOfListHairline: {
    width: Space.xlXxl,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle },
  endOfListText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // Collection-rail unit — the label rides the tile rail; the retry row
  // reuses the module-failure grammar (hairline edge, meta copy, text
  // action) so a stale refresh reads identically wherever it lands.
  railUnitTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    fontFamily: Typography.family.semibold,
    color: colors.textPrimary,
    marginBottom: Space.sm },
  railRetryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Space.xs,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border },
  railRetryText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  railRetryAction: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.semibold,
    color: colors.brand },
  empty: {
    flex: 1,
    paddingHorizontal: Space.md } });
}
