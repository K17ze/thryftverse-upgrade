import React, { useCallback, useMemo } from 'react';
import {
  View,
  StyleSheet,
  useWindowDimensions,
  Text,
  Pressable,
  ImageStyle,
  ViewStyle,
  StyleProp,
  NativeSyntheticEvent,
  NativeScrollEvent } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Reanimated from 'react-native-reanimated';
import type { Listing } from '../../domain';
import type {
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
import { Space, Typography, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { typographyV2Style } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { resolveServerListingMediaAspectRatio } from '../../utils/listingMediaGeometry';
import { recordMeasuredMediaRatio, useMeasuredMediaRatio } from '../../utils/measuredMediaRatio';
import { getListingCoverUri } from '../../utils/media';
import { resolveCachedImageSourceUri } from '../CachedImage';
import type { ListingMediaRecord } from '../../contracts/listingMedia';
import { preloadCriticalImages } from '../../utils/imagePreloader';
import { MasonrySkeleton } from '../skeletons/MasonrySkeleton';
import { DISCOVERY_GRID_PADDING } from '../discovery/unifiedDiscoveryStyles';
import { PremiumSkeletonTile } from './PremiumSkeletonTile';
import { EmptyState } from '../EmptyState';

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
  const primaryImage = getListingCoverUri(listing.images ?? [], '');
  if (!primaryImage) return null;
  const primaryMedia = (listing.media ?? []).find(
    (m) => m.kind === 'image' && (m.uri === primaryImage || m.url === primaryImage),
  ) ?? (listing.media ?? []).find((m) => m.kind === 'image') ?? null;
  return resolveCachedImageSourceUri(primaryImage, {
    downscaleWidth,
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
  onPressItem?: (item: Listing) => void;
  /**
   * Heterogeneous-path navigation callback for listing units. Receives the
   * production `DiscoveryListingSummary` carried by the `ListingFeedUnit`.
   */
  onItemPress?: (listing: DiscoveryListingSummary) => void;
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
  onEndReached,
  isLoading = false,
  isLoadingMore = false,
  hasMore = true,
  numColumns = 2,
  // Pinterest/Depop gutter: ~6pt between columns. Tight enough that the
  // media reads as a continuous canvas; wide enough that tiles stay
  // separable at a glance.
  gap = Space.xs + 2,
  // Pinterest/Depop edge margin: ~8pt from screen edge to tile visual edge
  // (container inset 5 + cell padding 3) — the media nearly touches the
  // screen edge. DISCOVERY_GRID_PADDING is the single source of truth so
  // consumers' rails land on the same line.
  horizontalPadding = DISCOVERY_GRID_PADDING,
  testIDPrefix,
  firstItemTestID,
  refreshControl,
  onScroll,
  scrollRef,
  listHeaderComponent,
  enableImagePrefetch = false }: Props) {
  const { width: windowWidth } = useWindowDimensions();
  const reducedMotionEnabled = useReducedMotion();
  const { colors } = useAppTheme();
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
    (item: Listing) => {
      onPressItem?.(item);
    },
    [onPressItem],
  );

  const handleUnitPress = useCallback(
    (listing: DiscoveryListingSummary) => {
      onItemPress?.(listing);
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
          reducedMotion: reducedMotionEnabled });
      }
      // Legacy listing path — single-column tile with optional save button.
      return (
        <View style={{ paddingHorizontal: gap / 2, paddingBottom: gap, width: '100%' }}>
          <ProductDiscoveryTile
            item={item}
            onPress={() => handleListingPress(item)}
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
    [gap, colWidth, testIDPrefix, firstItemTestID, handleListingPress, handleUnitPress, numColumns, onItemSaveToggle, onItemSaveLongPress, onListingLongPress, isItemSaved, onLookPress, onPosterPress, onMoodboardPress, reducedMotionEnabled],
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
      isLoadingMore ? (
        <View style={styles.footer}>
          <View style={styles.footerSkeletonRow}>
            <PremiumSkeletonTile
              width={footerTileWidth}
              height={Math.round(footerTileWidth / 0.75)}
              borderRadius={Radius.lg}
            />
            <PremiumSkeletonTile
              width={footerTileWidth}
              height={Math.round(footerTileWidth / 1.0)}
              borderRadius={Radius.lg}
            />
          </View>
        </View>
      ) : !hasMore && items.length > 0 ? (
        <View style={styles.endOfList}>
          <View style={styles.endOfListHairline} />
          <Text style={styles.endOfListText}>You've reached the end</Text>
        </View>
      ) : null,
    [isLoadingMore, hasMore, items.length, footerTileWidth],
  );

  // Keep the same scroll owner in every state: callers' category header,
  // refresh gesture and scroll ref must survive an empty response or reload.
  const emptyContent = items.length > 0 ? null : isLoading ? (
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
        title="Nothing here yet"
        subtitle="Check back soon for new finds."
        density="compact"
      />
    </View>
  );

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
      keyExtractor={keyExtractor}
      getItemType={getItemType}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.5}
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
  onLoad }: {
  uri: string | null | undefined;
  style?: StyleProp<ImageStyle>;
  recyclingKey: string;
  reducedMotion: boolean;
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
  if (failed) {
    return (
      <View
        testID="discovery-media-fallback"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[style as StyleProp<ViewStyle>, { alignItems: 'center', justifyContent: 'center' }]}
      >
        <Ionicons name="image-outline" size={18} color={colors.textMuted} />
      </View>
    );
  }
  return (
    <ExpoImage
      source={{ uri }}
      style={style}
      contentFit="cover"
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
  onListingPress: (listing: DiscoveryListingSummary) => void;
  onListingSaveToggle?: (listing: DiscoveryListingSummary) => void;
  onListingSaveLongPress?: (listing: DiscoveryListingSummary) => void;
  onListingLongPress?: (listing: DiscoveryListingSummary) => void;
  isListingSaved?: (listingId: string) => boolean;
  onLookPress?: (lookId: string) => void;
  onPosterPress?: (storyId: string) => void;
  onMoodboardPress?: (moodboardId: string) => void;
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
            onPress={() => ctx.onListingPress(u.listing)}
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
  const creator = unit.look.creator.username ?? 'creator';
  const creatorVerified = unit.look.creator.verified === true;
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
    <View style={{ aspectRatio: ratio, borderRadius: Radius.lg, overflow: 'hidden', backgroundColor: colors.surfaceAlt }}>
        <DiscoveryMediaImage
          uri={unit.coverImageUri}
          style={StyleSheet.absoluteFill}
          recyclingKey={unit.id}
          reducedMotion={reducedMotion}
          onLoad={handleCoverLoad}
        />
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.6)']}
          locations={[0.48, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={{ position: 'absolute', left: Space.smMd, right: Space.smMd, bottom: Space.smMd }}>
          <Text style={{ color: colors.scrimTextPrimary, fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight }} numberOfLines={2}>
            {unit.title}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.xxs, marginTop: 2 }}>
            <Text style={{ color: colors.scrimTextPrimary, fontFamily: TypographyV2.body.fontFamily, fontSize: TypographyV2.caption.size, lineHeight: 16 }} numberOfLines={1}>
              @{creator}
            </Text>
            {creatorVerified && (
              <Ionicons
                name="checkmark-circle"
                size={14}
                // Media-overlay foreground: the glyph sits on a dark scrim
                // over arbitrary photography, so it uses the always-light
                // on-media role — never `colors.brand` (near-black in the
                // light theme). The soft shadow is its controlled backing.
                color={colors.mediaOverlayText}
                style={{ textShadowColor: colors.mediaOverlayScrim, textShadowRadius: 3, textShadowOffset: { width: 0, height: 0 } }}
                accessibilityLabel="Verified creator"
              />
            )}
          </View>
        </View>
        {unit.itemIds.length > 0 ? (
          <View style={{ position: 'absolute', top: Space.sm, right: Space.sm }}>
            <Ionicons
              name="bag-handle-outline"
              size={15}
              color={colors.scrimTextPrimary}
              style={{ textShadowColor: colors.mediaOverlayScrim, textShadowRadius: 3, textShadowOffset: { width: 0, height: 0 } }}
            />
          </View>
        ) : null}
    </View>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={`${unit.title}, look by ${creator}${creatorVerified ? ', verified creator' : ''}`}>
        {tile}
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => onPress(unit.look.id)}
      accessibilityRole="button"
      accessibilityLabel={`${unit.title}, look by ${creator}${creatorVerified ? ', verified creator' : ''}`}
      accessibilityHint="Opens the look"
      style={({ pressed }) => ({ opacity: pressed ? 0.86 : 1 })}
    >
      {tile}
    </Pressable>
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
  const creator = unit.story.creator.username ?? 'creator';
  const creatorVerified = unit.story.creator.isVerified === true;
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
    <View style={{ aspectRatio: ratio, borderRadius: Radius.lg, overflow: 'hidden', backgroundColor: colors.surfaceAlt }}>
        <DiscoveryMediaImage
          uri={unit.coverUri}
          style={StyleSheet.absoluteFill}
          recyclingKey={unit.id}
          reducedMotion={reducedMotion}
          onLoad={handleCoverLoad}
        />
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.6)']}
          locations={[0.5, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <Ionicons name="play" size={16} color={colors.scrimTextPrimary} style={{ position: 'absolute', top: Space.sm, right: Space.sm }} />
        <View style={{ position: 'absolute', left: Space.smMd, right: Space.smMd, bottom: Space.smMd, flexDirection: 'row', alignItems: 'center', gap: Space.xxs }}>
          <Text
            style={{ color: colors.scrimTextPrimary, fontFamily: Typography.family.semibold, fontSize: TypographyV2.caption.size, lineHeight: 16 }}
            numberOfLines={1}
          >
            @{creator}
          </Text>
          {creatorVerified && (
            <Ionicons
              name="checkmark-circle"
              size={14}
              // Same media-overlay foreground as the look tile — always
              // light over the dark scrim; `colors.brand` is near-black in
              // the light theme and would disappear over photography.
              color={colors.mediaOverlayText}
              style={{ textShadowColor: colors.mediaOverlayScrim, textShadowRadius: 3, textShadowOffset: { width: 0, height: 0 } }}
              accessibilityLabel="Verified creator"
            />
          )}
        </View>
    </View>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={`Poster by ${creator}${creatorVerified ? ', verified creator' : ''}`}>
        {tile}
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => onPress(unit.story.id)}
      accessibilityRole="button"
      accessibilityLabel={`Poster by ${creator}${creatorVerified ? ', verified creator' : ''}`}
      accessibilityHint="Opens the poster"
      style={({ pressed }) => ({ opacity: pressed ? 0.86 : 1 })}
    >
      {tile}
    </Pressable>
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
  const imageUris = [unit.coverUri, ...unit.moodboard.items.map((item) => item.imageUri)]
    .filter((uri, index, all) => uri.trim().length > 0 && all.indexOf(uri) === index)
    .slice(0, 3);
  // No measured-geometry feedback here: the frame is an authored 16:10
  // full-width collage of up to three images — no single decoded asset
  // describes its shape, so the authored reservation stays the truth.
  const tile = (
    <View style={{ aspectRatio: unit.aspectRatio, borderRadius: Radius.lg, overflow: 'hidden', backgroundColor: colors.surfaceAlt, flexDirection: 'row', gap: 2 }}>
        <DiscoveryMediaImage
          uri={imageUris[0]}
          style={{ flex: imageUris.length > 1 ? 1.35 : 1 }}
          recyclingKey={`${unit.id}:0`}
          reducedMotion={reducedMotion}
        />
        {imageUris.length > 1 ? (
          <View style={{ flex: 0.9, gap: 2 }}>
            {imageUris.slice(1).map((uri, index) => (
              <DiscoveryMediaImage
                key={uri}
                uri={uri}
                style={{ flex: 1 }}
                recyclingKey={`${unit.id}:${index + 1}`}
                reducedMotion={reducedMotion}
              />
            ))}
          </View>
        ) : null}
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.62)']}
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
      <View accessible accessibilityRole="image" accessibilityLabel={`${unit.moodboard.title}, moodboard by ${unit.moodboard.curator}`}>
        {tile}
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => onPress(unit.moodboard.id)}
      accessibilityRole="button"
      accessibilityLabel={`${unit.moodboard.title}, moodboard by ${unit.moodboard.curator}`}
      accessibilityHint="Opens the moodboard"
      style={({ pressed }) => ({ opacity: pressed ? 0.88 : 1 })}
    >
      {tile}
    </Pressable>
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
      letterSpacing: 0.2,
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
    width: 40,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle },
  endOfListText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing },
  empty: {
    flex: 1,
    paddingHorizontal: Space.md } });
}
