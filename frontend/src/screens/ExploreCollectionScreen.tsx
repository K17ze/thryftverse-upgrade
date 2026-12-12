import React, { useMemo, useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
   } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useBackendData } from '../context/BackendDataContext';
import { useStore } from '../store/useStore';
import { PinterestMasonryGrid } from '../components/discover/PinterestMasonryGrid';
import { FeedLayout, Space, Radius } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useHaptic } from '../hooks/useHaptic';
import { useSaveToCollectionPicker } from '../hooks/useSaveToCollectionPicker';
import { SaveToCollectionModal } from '../components/ui/SaveToCollectionModal';
import { EmptyState } from '../components/EmptyState';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { fetchFilteredListings } from '../services/listingsApi';
import { mapListingToDiscoverySummary } from '../contracts/DiscoveryListingSummary';
import type { Listing } from '../domain';
import { ProductAnalytics } from '../platform/product/productAnalytics';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useAppTranslation } from '../i18n/useAppTranslation';

type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'ExploreCollection'>;

export default function ExploreCollectionScreen() {
  const route = useRoute<RouteT>();
  const navigation = useNavigation<NavT>();
  const { t } = useAppTranslation('exploreCollection');
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  const { width: SCREEN_W } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors, SCREEN_W), [colors, SCREEN_W]);
  const gridColumns = FeedLayout.columnsFor(SCREEN_W);
  const { listings, isSyncing, refreshListings } = useBackendData();
  const savedProducts = useStore((state) => state.savedProducts);
  const { handleQuickSave, handleSaveLongPress, savePickerItemId, savePickerPreview, closeSavePicker } = useSaveToCollectionPicker();

  const { title, subtitle, source } = route.params ?? {};

  // Backend-paged sources (category/brand) own a cursor; derived sources
  // (price_drop, newest, closet_affinity) stay client-side filters over the
  // shared listings context.
  const backendFilter =
    source.type === 'category' && source.categoryId && source.categoryId !== 'all'
      ? { category: source.categoryId }
      : source.type === 'brand' && source.brand
        ? { brand: source.brand }
        : null;
  const isBackendSource = backendFilter !== null;

  const [backendListings, setBackendListings] = useState<Listing[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMorePages, setHasMorePages] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [pageError, setPageError] = useState(false);
  // Long-press on a tile bookmark opens the save-to-collection picker
  // (the "file to board" tier; tap stays instant quick-save).

  /** Load one page of the backend source. `nextCursor` undefined = first
   *  page (replaces state); a cursor appends with id-dedup. Failures are
   *  honest: the first page leaves the screen in its error state, a later
   *  page holds the loaded rows and offers the grid's footer retry. */
  const loadPage = useCallback(async (nextCursor?: string) => {
    if (!backendFilter) return;
    const isFirstPage = nextCursor === undefined;
    if (isFirstPage) setIsFetching(true); else setIsLoadingMore(true);
    setPageError(false);
    try {
      const result = await fetchFilteredListings({
        ...backendFilter,
        sort: 'newest',
        limit: COLLECTION_PAGE_LIMIT,
        ...(nextCursor ? { cursor: nextCursor } : {}),
      });
      setBackendListings((prev) => {
        if (!prev || isFirstPage) return result.listings;
        const seen = new Set(prev.map((l) => l.id));
        return [...prev, ...result.listings.filter((l) => !seen.has(l.id))];
      });
      setCursor(result.nextCursor ?? null);
      setHasMorePages(Boolean(result.nextCursor));
    } catch {
      setPageError(true);
    } finally {
      setIsFetching(false);
      setIsLoadingMore(false);
    }
  }, [backendFilter]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    setBackendListings(null);
    setCursor(null);
    setHasMorePages(false);
    setPageError(false);
    if (backendFilter) void loadPage();
  }, [source.type, source.type === 'category' ? source.categoryId : undefined, source.type === 'brand' ? source.brand : undefined]);

  const handleEndReached = useCallback(() => {
    if (!isBackendSource || !hasMorePages || isLoadingMore || isFetching) return;
    if (cursor) void loadPage(cursor);
  }, [isBackendSource, hasMorePages, isLoadingMore, isFetching, cursor, loadPage]);

  const filteredListings = useMemo(() => {
    // A backend source shows ONLY its own server-filtered pages. The old
    // silent fallback to the global cached list showed the wrong content
    // with no attribution when the query failed — a failure now surfaces
    // as the screen's error state instead (§11).
    if (isBackendSource) {
      return backendListings ?? [];
    }
    let result = [...listings];
    switch (source.type) {
      case 'price_drop':
        result = result.filter((l) => l.originalPrice && l.originalPrice > l.price);
        break;
      case 'newest':
        result.sort((a, b) => {
          const da = a.createdAt ? Date.parse(a.createdAt) : 0;
          const db = b.createdAt ? Date.parse(b.createdAt) : 0;
          return db - da;
        });
        break;
      case 'closet_affinity':
        if (savedProducts.length > 0) {
          const savedSet = new Set(savedProducts);
          result = result.filter((l) => savedSet.has(l.id));
        }
        break;
      case 'auction':
        // Auction filter not supported by current Listing model; show all
        break;
    }
    return result;
  }, [backendListings, listings, source, savedProducts]);

  const [isRefreshing, setIsRefreshing] = useState(false);
  // Refresh re-reads BOTH feeds the screen can show: the backend source's
  // first page (previously pull-to-refresh never re-fetched it at all) and
  // the shared listings context the derived sources filter.
  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await refreshListings();
      if (backendFilter) await loadPage();
    } finally {
      setIsRefreshing(false);
    }
  }, [refreshListings, backendFilter, loadPage]);

  const handleItemPress = useCallback(
    (item: Listing, initialMediaUri?: string) => {
      haptic.light();
      ProductAnalytics.itemView(item.id);
      openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, initialMediaUri, sourceSurface: 'ExploreCollection' });
    },
    [haptic, navigation],
  );

  const handleSaveToggle = useCallback(
    (listing: ReturnType<typeof mapListingToDiscoverySummary>) => {
      void handleQuickSave(listing);
    },
    [handleQuickSave],
  );


  const isItemSaved = useCallback(
    (listingId: string) => savedProducts.includes(listingId),
    [savedProducts],
  );

  // Quiet meta line — the header owns the title, so the content header only
  // carries what the title can't: optional context + the honest count. One
  // line, meta scale, aligned to the tile gutter via the bleed margin.
  const listHeader = useMemo(
    () => (
      <View style={styles.headerInfo}>
        <Text style={styles.headerMeta} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {subtitle ? `${subtitle} · ` : ''}
          {t('items', { count: filteredListings.length })}
        </Text>
      </View>
    ),
    [subtitle, filteredListings.length, styles, t],
  );

  // The skeleton waits for THE SOURCE THIS SCREEN OWNS, not for unrelated
  // global sync: a backend-paged source's first page is `isFetching`, while a
  // derived source's rows come from the shared listings context (`isSyncing`).
  // Gating on the global flag meant a failed first page rendered the skeleton
  // — instead of its error + retry — for as long as an unrelated home refresh
  // happened to be in flight.
  const isOwnSourceLoading = isBackendSource ? isFetching : isSyncing || isFetching;

  if (isOwnSourceLoading && filteredListings.length === 0) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
        header={<FlagshipHeader title={title} onBack={() => navigation.goBack()} />}
      >
        {/* Loading frame mirrors the grid's masonry rhythm — varied tile
            heights, one text line, same gutter, and the SAME column count
            the grid will render (columnsFor ladder) — so there is no
            loading→final geometry shift (AGENTS.md §14). */}
        <View style={styles.loadingWrap}>
          <View style={styles.loadingGrid}>
            {Array.from({ length: gridColumns }, (_, col) => (
              <View key={col} style={styles.loadingColumn}>
                {SKELETON_HEIGHTS.filter((_, i) => i % gridColumns === col).map((height, i) => (
                  <View key={i} style={styles.loadingCard}>
                    <SkeletonLoader width="100%" height={height} borderRadius={Radius.xl} />
                    <SkeletonLoader width="60%" height={12} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
                  </View>
                ))}
              </View>
            ))}
          </View>
        </View>
      </FlagshipScreen>
    );
  }

  if (filteredListings.length === 0) {
    // A failed first page says so and offers the retry — never the
    // "nothing here yet" copy for content the server never got to send.
    const showLoadError = isBackendSource && pageError;
    return (
      <FlagshipScreen
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
        header={<FlagshipHeader title={title} onBack={() => navigation.goBack()} />}
      >
        <EmptyState
          icon={showLoadError ? 'cloud-offline-outline' : 'albums-outline'}
          title={showLoadError ? t('error.title') : t('empty.title')}
          subtitle={showLoadError ? t('error.subtitle') : t('empty.subtitle')}
          ctaLabel={showLoadError ? t('error.retry') : t('empty.browseAll')}
          onCtaPress={showLoadError
            ? () => { void loadPage(); }
            : () => navigation.navigate('Browse', { categoryId: 'all', title: t('empty.browseAll') })}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      header={<FlagshipHeader title={title} onBack={() => navigation.goBack()} />}
    >
      <PinterestMasonryGrid
        items={filteredListings}
        onPressItem={handleItemPress}
        onItemSaveToggle={handleSaveToggle}
        onItemSaveLongPress={handleSaveLongPress}
        isItemSaved={isItemSaved}
        gap={GRID_GAP}
        horizontalPadding={GRID_EDGE}
        listHeaderComponent={listHeader}
        // Pagination + honest paging states the grid already owns: the
        // collection is a real cursor feed, not a 100-item cap.
        onEndReached={handleEndReached}
        isLoadingMore={isLoadingMore}
        hasMore={isBackendSource ? hasMorePages : false}
        pageError={pageError}
        onRetryPage={() => { void loadPage(cursor ?? undefined); }}
        numColumns={FeedLayout.columnsFor(SCREEN_W)}
        enableImagePrefetch
        refreshControl={
          <AppRefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={colors.brand}
          />
        }
      />
      <SaveToCollectionModal
        visible={savePickerItemId !== null}
        itemId={savePickerItemId ?? ''}
        itemPreview={savePickerPreview}
        onClose={closeSavePicker}
      />
    </FlagshipScreen>
  );
}

// Pinterest grid grammar, taken from the published grid owner: one 8pt cell gutter and
// a 16pt page edge. The grid's container inset derives from the same pair
// (edge − gap/2), so the loading frame and the meta line land on the same geometry as
// the tiles.
/** One page of a backend-paged collection — the grid's passive paging
 *  walks the rest via `nextCursor`. */
const COLLECTION_PAGE_LIMIT = 50;
const GRID_GAP = FeedLayout.gridGap;
const GRID_EDGE = FeedLayout.gridEdgeMargin;
const GRID_INSET = Math.max(GRID_EDGE - GRID_GAP / 2, 0);

// Varied tile heights — the loading frame mirrors the masonry rhythm rather
// than a uniform catalogue grid (AGENTS.md §14).
const SKELETON_HEIGHTS = [196, 236, 172, 216, 184, 228];

function createStyles(colors: ThemeColors, screenWidth: number) {
  return StyleSheet.create({
    headerInfo: {
      // Bleed out of the grid's content inset, then re-apply the tile
      // rail as padding so the meta line aligns with the tile edge.
      marginHorizontal: -GRID_INSET,
      paddingHorizontal: GRID_EDGE,
      paddingTop: Space.xs,
      paddingBottom: Space.sm },
    headerMeta: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted },
    loadingWrap: {
      flex: 1,
      paddingHorizontal: Space.md,
      paddingTop: Space.md },
    loadingGrid: {
      flexDirection: 'row',
      gap: GRID_GAP },
    loadingColumn: {
      /* Same edge, gap and column ladder the grid itself uses — the
         skeleton must stand in for the tiles it becomes, count included. */
      width: FeedLayout.tileWidth(screenWidth, FeedLayout.columnsFor(screenWidth)) },
    loadingCard: {
      marginBottom: Space.sm } });
}
