import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
  ImageStyle } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { ListPrefetch } from '../constants/listPrefetch';
import { AppRefreshControl } from '../components/AppRefreshControl';
import Reanimated, {
  useSharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  interpolate,
  Extrapolation } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { AppIcon } from '../components/common/AppIcon';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import { useAppTheme } from '../theme/ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { ChromeGeometry, Control, IconGrammar, Radius, Space, Stroke, ZIndex } from '../theme/designTokens'
import { TypographyV2 } from '../theme/typography.v2';
import { RootStackParamList } from '../navigation/types';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { CachedImage } from '../components/CachedImage';
import { EmptyState } from '../components/EmptyState';
import {
  ListPaginationFooter,
  type ListPaginationFooterState } from '../components/ListPaginationFooter';
import { OfflineBanner } from '../components/OfflineBanner';
import {
  GalleriaFeaturedMasonrySkeleton,
  MASONRY_COLUMN_COUNT,
  MASONRY_GAP,
  MASONRY_PADDING,
  getMasonryColumnWidth } from '../components/galleria';
import { useGalleriaStyles } from '../hooks/galleria';
import { useHaptic } from '../hooks/useHaptic';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useConnectivity } from '../hooks/useConnectivity';
import {
  fetchCollectionDetail,
  type GalleriaCollection,
  type GalleriaCollectionPage,
  type GalleriaFeaturedAsset } from '../services/galleriaApi';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'GalleriaCollectionDetail'>;

// ── Wall geometry ──
// Column count, gutters and padding come from the feature's own layout module
// (`components/galleria`), which the Galleria wall and the featured-asset card
// already share. This screen used to keep private copies of all of it; the two
// walls of one feature must not drift apart.
//
// On web: plain FlashList (Reanimated 4.x crashes with createAnimatedComponent
// on web — issue #9266). LIST_RENDERING_POLICY.md §2.5 web fallback.
const AnimatedFlashList: any = Platform.OS === 'web'
  ? FlashList
  : Reanimated.createAnimatedComponent(FlashList) as unknown as React.ComponentClass<
      React.ComponentProps<typeof FlashList<GalleriaFeaturedAsset>> & { ref?: React.Ref<any> }
    >;

// ---------------------------------------------------------------------------
// Collection item card — masonry tile
// ---------------------------------------------------------------------------
/**
 * One tile of the collection wall.
 *
 * Geometry and price formatting arrive from the wall rather than being resolved
 * per tile: a recycled list must not call `useWindowDimensions()` and redo the
 * column maths for every visible cell (the same reason `HomeDiscoveryCard`
 * takes `tileWidth` and `formatPrice` as props).
 *
 * This tile is deliberately not `GalleriaFeaturedAssetCard`. That card names
 * the collection each asset belongs to because on the Galleria wall the assets
 * come from different collections. Here every asset belongs to the one
 * collection already printed as the page title, and the API returns `collection:
 * ''` for detail rows — rendering it would put an empty label row above every
 * title.
 */
const CollectionItemCard = React.memo(function CollectionItemCard({
  asset,
  tileWidth,
  formatPrice,
  onPress }: {
  asset: GalleriaFeaturedAsset;
  tileWidth: number;
  formatPrice: (value: number) => string;
  onPress: () => void;
}) {
  const styles = useGalleriaStyles();
  const { t } = useAppTranslation('galleria');
  const imageHeight = Math.round(tileWidth * asset.aspectRatio);

  return (
    <AnimatedPressable
      style={styles.assetCard}
      onPress={onPress}
      activeOpacity={0.92}
      scaleValue={0.98}
      accessibilityRole="button"
      accessibilityLabel={t('accessibility.asset', { title: asset.title, value: formatPrice(asset.valuation) })}
      accessibilityHint={t('collectionDetail.openItemHint')}
    >
      <View style={[styles.assetImageWrap, { height: imageHeight }]}>
        <CachedImage
          uri={asset.image}
          style={styles.assetImage}
          contentFit="cover"
          priority="normal"
        />
      </View>
      <View style={styles.assetMeta}>
        <Text style={styles.assetTitle} numberOfLines={2}>
          {asset.title}
        </Text>
        <Text style={styles.assetValuation} numberOfLines={1}>
          {formatPrice(asset.valuation)}
        </Text>
      </View>
    </AnimatedPressable>
  );
});

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------
export default function GalleriaCollectionDetailScreen({ route }: Props) {
  const navigation = useNavigation<Props['navigation']>();
  const { t } = useAppTranslation('galleria');
  const { colors, isDark } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const haptic = useHaptic();
  const { formatFromFiat } = useFormattedPrice();
  const { isOffline } = useConnectivity();
  const insets = useSafeAreaInsets();
  const { width: SCREEN_W } = useWindowDimensions();
  const HERO_HEIGHT = Math.round(SCREEN_W * 0.62);
  const TILE_WIDTH = getMasonryColumnWidth(SCREEN_W);
  const styles = useStyles();

  const collectionId = route.params?.collectionId;

  const [collection, setCollection] = useState<GalleriaCollection | null>(null);
  // The wall holds pages, not the whole collection. `items` is what has been
  // fetched; `page` is the server's own statement about the collection.
  const [items, setItems] = useState<GalleriaFeaturedAsset[]>([]);
  const [page, setPage] = useState<GalleriaCollectionPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const scrollY = useSharedValue(0);

  // ── Data loading ──
  const loadCollection = useCallback(
    async (isRefresh: boolean) => {
      if (!collectionId) return;
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      setLoadMoreError(null);
      // A fresh read starts a new window; the offset that failed before is no
      // longer the offset being asked for.
      failedOffsetRef.current = null;
      try {
        const result = await fetchCollectionDetail(collectionId, 0);
        setCollection(result?.collection ?? null);
        setItems(result?.items ?? []);
        setPage(result?.page ?? null);
      } catch (e) {
        setError(t('collectionDetail.loadError'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [collectionId, t],
  );

  useEffect(() => {
    void loadCollection(false);
  }, [loadCollection]);

  const handleRefresh = useCallback(() => {
    haptic.selection();
    void loadCollection(true);
  }, [haptic, loadCollection]);

  const handleGoBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('MainTabs', { screen: 'Home' });
    }
  }, [navigation]);

  const handleItemPress = useCallback(
    (asset: GalleriaFeaturedAsset) => {
      haptic.selection();
      openProductDetail(navigation, {
        referenceKind: 'co_own',
        canonicalId: asset.id,
        sourceSurface: 'GalleriaCollectionDetail',
        sourceItemId: asset.id });
    },
    [haptic, navigation],
  );

  // ── Parallax scroll handlers ──
  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    } });

  // Hero parallax — image translates slower than scroll for depth
  const heroImageStyle = useAnimatedStyle(() => {
    const translateY = interpolate(
      scrollY.value,
      [-HERO_HEIGHT, 0, HERO_HEIGHT],
      [HERO_HEIGHT * 0.5, 0, -HERO_HEIGHT * 0.3],
      Extrapolation.CLAMP,
    );
    const scale = interpolate(
      scrollY.value,
      [-HERO_HEIGHT, 0],
      [1.3, 1],
      Extrapolation.CLAMP,
    );
    return {
      transform: [{ translateY }, { scale }] };
  });

  // Header background fade-in as hero scrolls under
  const headerBgStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [0, HERO_HEIGHT - 80],
      [0, 1],
      Extrapolation.CLAMP,
    ) }));

  // Hero content fade-out as it scrolls away
  const heroContentStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [0, HERO_HEIGHT * 0.5],
      [1, 0],
      Extrapolation.CLAMP,
    ) }));

  // What the collection *is* comes from the server's count, not from how many
  // rows happen to be in memory. Under pagination `items.length` is a page.
  const totalPieces = page?.total ?? items.length;

  // Two paths on purpose, the same split the orders ledger uses: scrolling asks
  // for the next window and is refused when that window already failed, so a
  // dead endpoint is not re-hit on every flick. The footer's retry is the
  // deliberate ask and re-issues the held offset.
  const requestingRef = useRef(false);
  const failedOffsetRef = useRef<number | null>(null);

  const requestPage = useCallback(
    async (offset: number, explicitRetry: boolean) => {
      if (!collectionId || offset <= 0 || requestingRef.current) return;
      if (!explicitRetry && failedOffsetRef.current === offset) return;
      requestingRef.current = true;
      setLoadingMore(true);
      if (explicitRetry) setLoadMoreError(null);
      try {
        const next = await fetchCollectionDetail(collectionId, offset);
        if (!next) {
          // The collection went away mid-read. Keep what the reader is looking
          // at and say the wall is complete rather than inventing more.
          setPage((current) => (current ? { ...current, nextOffset: null } : current));
          return;
        }
        failedOffsetRef.current = null;
        setItems((current) => [...current, ...next.items]);
        setPage(next.page);
      } catch {
        failedOffsetRef.current = offset;
        setLoadMoreError(t('feed:grid.loadMoreFailed'));
      } finally {
        requestingRef.current = false;
        setLoadingMore(false);
      }
    },
    [collectionId, t],
  );

  const handleLoadMore = useCallback(() => {
    const nextOffset = page?.nextOffset;
    if (nextOffset == null) return;
    void requestPage(nextOffset, false);
  }, [page, requestPage]);

  const retryMore = useCallback(() => {
    const nextOffset = page?.nextOffset;
    if (nextOffset == null) return;
    void requestPage(nextOffset, true);
  }, [page, requestPage]);

  // ── Wall composition ──
  // The hero, the count line and the loading skeleton travel as the list's
  // header so the wall below them is one virtualized masonry instead of every
  // tile in the collection being mounted at once. The grid split below (content
  // inset + per-cell half-gutter) is the same one the Galleria wall uses, which
  // lands each tile on exactly `getMasonryColumnWidth`.
  const gridInset = Math.max(MASONRY_PADDING - MASONRY_GAP / 2, 0);

  const renderItem = useCallback(
    ({ item: asset }: { item: GalleriaFeaturedAsset }) => (
      <View style={styles.wallCell}>
        <CollectionItemCard
          asset={asset}
          tileWidth={TILE_WIDTH}
          formatPrice={formatFromFiat}
          onPress={() => handleItemPress(asset)}
        />
      </View>
    ),
    [styles, TILE_WIDTH, formatFromFiat, handleItemPress],
  );

  const listHeader = useMemo(
    () => (
      // The header spans the full width the hero was authored for; the negative
      // margin cancels the grid inset for this one row so the cover image stays
      // edge-to-edge while the tiles below it keep their rails.
      <View style={{ marginHorizontal: -gridInset }}>
        {collection ? (
          <View style={styles.heroWrap}>
            <Reanimated.View style={heroImageStyle}>
              <CachedImage
                uri={collection.coverImage}
                style={styles.heroImage}
                contentFit="cover"
                priority="high"
                // sharedTransitionTag enables a smooth shared-element transition
                // from the collection rail card on the Galleria screen.
                // Note: CachedImage wraps expo-image which supports the tag via
                // Reanimated's shared transition API on native-stack.
              />
            </Reanimated.View>
            <LinearGradient
              colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.7)']}
              style={styles.heroGradient}
            />
            <Reanimated.View style={[styles.heroContent, heroContentStyle]} pointerEvents="none">
              <Text style={styles.heroTheme}>{collection.theme}</Text>
              <Text style={styles.heroTitle} numberOfLines={2}>
                {collection.title}
              </Text>
              <Text style={styles.heroSubtitle} numberOfLines={2}>
                {collection.subtitle}
              </Text>
              <View style={styles.heroCuratorRow}>
                <CachedImage
                  uri={collection.curatorAvatar}
                  style={styles.heroCuratorAvatar}
                  contentFit="cover"
                />
                <Text style={styles.heroCuratorName} numberOfLines={1}>
                  Curated by {collection.curator}
                </Text>
              </View>
            </Reanimated.View>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.itemsSection}>
            {/* Two meta rows: this wall's tiles carry a title and a valuation,
                not a collection label — the collection is the page title. */}
            <GalleriaFeaturedMasonrySkeleton metaRows={2} />
          </View>
        ) : null}

        {!loading && collection && items.length === 0 ? (
          <View style={styles.itemsSection}>
            <EmptyState
              density="compact"
              icon="albums-outline"
              title={t('collectionDetail.emptyTitle')}
              subtitle={t('collectionDetail.emptySubtitle')}
              ctaLabel={t('common:buttons.refresh')}
              onCtaPress={() => void loadCollection(true)}
            />
          </View>
        ) : null}

        {!loading && items.length > 0 ? (
          <View style={styles.itemsSection}>
            <Text style={styles.itemsSectionEyebrow}>
              {t('collectionDetail.itemCount', { count: totalPieces })}
            </Text>
          </View>
        ) : null}
      </View>
    ),
    [
      gridInset,
      collection,
      loading,
      items.length,
      totalPieces,
      styles,
      heroImageStyle,
      heroContentStyle,
      loadCollection,
      t,
    ],
  );

  // The wall's last row is the app-wide pagination footer, so "loading" and
  // "couldn't load more, try again" look and behave exactly as they do on the
  // orders ledger, the wallet ledger and the inbox. Only the words are local.
  //
  // No `end` row: this wall prints its true total above the first tile, so a
  // "you've reached the end" line would restate what the reader already knows.
  const listFooterState = (
    loadingMore ? 'loading'
      : loadMoreError ? 'error'
        : null
  ) as ListPaginationFooterState | null;

  const listFooter = useMemo(() => {
    if (listFooterState === null) return null;
    return (
      <ListPaginationFooter
        state={listFooterState}
        labels={{
          loading: t('feed:grid.loadingMore'),
          failed: t('feed:grid.loadMoreFailed'),
          retry: t('feed:grid.loadMoreRetry'),
        }}
        onRetry={retryMore}
      />
    );
  }, [listFooterState, retryMore, t]);

  // ── Error state ──
  if (error && !loading && !collection) {
    return (
      <View style={styles.stateContainer}>
        <ExpoStatusBar style={isDark ? 'light' : 'dark'} />
        <View style={styles.backBtnAbsolute}>
          <AnimatedPressable
            style={styles.backBtnDark}
            onPress={handleGoBack}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('common:accessibility.goBack')}
            accessibilityHint={t('collectionDetail.backHint')}
          >
            <AppIcon name="arrow-back" size={IconGrammar.standard} color={colors.textPrimary} accessible={false} />
          </AnimatedPressable>
        </View>
        <EmptyState
          icon="cloud-offline-outline"
          title={t('collectionDetail.unavailableTitle')}
          subtitle={error}
          ctaLabel={t('common:buttons.retry')}
          onCtaPress={() => void loadCollection(false)}
        />
      </View>
    );
  }

  // ── Not found state ──
  if (!loading && !collection) {
    return (
      <View style={styles.stateContainer}>
        <ExpoStatusBar style={isDark ? 'light' : 'dark'} />
        <View style={styles.backBtnAbsolute}>
          <AnimatedPressable
            style={styles.backBtnDark}
            onPress={handleGoBack}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('common:accessibility.goBack')}
            accessibilityHint={t('collectionDetail.backHint')}
          >
            <AppIcon name="arrow-back" size={IconGrammar.standard} color={colors.textPrimary} accessible={false} />
          </AnimatedPressable>
        </View>
        <EmptyState
          icon="alert-circle-outline"
          title={t('collectionDetail.notFoundTitle')}
          subtitle={t('collectionDetail.notFoundSubtitle')}
          ctaLabel={t('collectionDetail.backCta')}
          onCtaPress={handleGoBack}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ExpoStatusBar style={isDark ? 'light' : 'dark'} />

      {/* Floating header with scroll fade */}
      <Reanimated.View style={[styles.floatingHeader, headerBgStyle]}>
        <View style={[styles.headerInner, { paddingTop: insets.top }]}>
          <AnimatedPressable
            style={styles.backBtn}
            onPress={handleGoBack}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('common:accessibility.goBack')}
            accessibilityHint={t('collectionDetail.backHint')}
          >
            <AppIcon name="arrow-back" size={IconGrammar.standard} color={colors.textPrimary} accessible={false} />
          </AnimatedPressable>
          <Text style={styles.floatingTitle} numberOfLines={1}>
            {collection?.title ?? ''}
          </Text>
          <View style={{ width: Control.hit }} />
        </View>
      </Reanimated.View>

      {/* Top-left back button (always visible over hero) */}
      <View style={styles.absoluteBack} pointerEvents="box-none">
        <AnimatedPressable
          style={styles.backBtnOverlay}
          onPress={handleGoBack}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('common:accessibility.goBack')}
          accessibilityHint={t('collectionDetail.backHint')}
        >
          <AppIcon name="arrow-back" size={IconGrammar.standard} color={colors.textInverse} accessible={false} />
        </AnimatedPressable>
      </View>

      {/* Offline banner */}
      {isOffline && (
        <OfflineBanner message={t('collectionDetail.offlineBanner')} />
      )}

      {/* One virtualized masonry: the hero, the count line and the skeleton
          travel as the list header, and the tiles below them are recycled
          instead of every item in the collection being mounted at once. */}
      <AnimatedFlashList
        data={items}
        masonry
        numColumns={MASONRY_COLUMN_COUNT}
        keyExtractor={(asset: GalleriaFeaturedAsset) => asset.id}
        renderItem={renderItem}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={ListPrefetch.feed}
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          // Content inset + per-cell half-gutter is the split FeedLayout's
          // grid grammar encodes; together they land each tile on exactly
          // `getMasonryColumnWidth`, the same width the card computes.
          paddingHorizontal: gridInset,
          // Masonry must end clear of the home-indicator band, the same
          // root-screen clearance every other wall reserves.
          paddingBottom: ChromeGeometry.screenBottomInset }}
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="transparent"
            colors={['transparent']}
            progressBackgroundColor="transparent"
          />
        }
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
function useStyles() {
  const { colors } = useAppTheme();
  const { width: SCREEN_W } = useWindowDimensions();
  const HERO_HEIGHT = Math.round(SCREEN_W * 0.62);
  return React.useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: colors.background },
        stateContainer: {
          flex: 1,
          backgroundColor: colors.background,
          justifyContent: 'center',
          alignItems: 'center',
          paddingHorizontal: Space.lg },
        // ── Floating header ──
        floatingHeader: {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: ZIndex.elevated,
          backgroundColor: colors.background,
          borderBottomWidth: Stroke.hairline,
          borderBottomColor: colors.border },
        headerInner: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: Space.sm,
          paddingBottom: Space.sm,
          minHeight: Space.xxl + Space.xs },
        floatingTitle: {
          flex: 1,
          fontSize: TypographyV2.sectionTitle.size,
          fontFamily: TypographyV2.sectionTitle.fontFamily,
          color: colors.textPrimary,
          letterSpacing: TypographyV2.sectionTitle.letterSpacing,
          textAlign: 'center',
          marginHorizontal: Space.xs },
        // ── Back buttons ──
        absoluteBack: {
          position: 'absolute',
          top: 0,
          left: 0,
          zIndex: 20,
          paddingTop: 0 },
        backBtnAbsolute: {
          position: 'absolute',
          top: 0,
          left: 0,
          zIndex: 20 },
        backBtn: {
          width: Control.hit,
          height: Control.hit,
          alignItems: 'center',
          justifyContent: 'center' },
        backBtnDark: {
          width: Control.hit,
          height: Control.hit,
          alignItems: 'center',
          justifyContent: 'center' },
        backBtnOverlay: {
          width: Control.hit,
          height: Control.hit,
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: 0 },
        // ── Parallax hero ──
        heroWrap: {
          width: SCREEN_W,
          height: HERO_HEIGHT,
          overflow: 'hidden',
          backgroundColor: colors.surfaceAlt },
        heroImage: {
          width: SCREEN_W,
          height: HERO_HEIGHT } as ImageStyle,
        heroGradient: {
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: '70%' },
        heroContent: {
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          padding: Space.md,
          gap: Space.xs },
        heroTheme: {
          fontSize: TypographyV2.meta.size,
          fontFamily: TypographyV2.meta.fontFamily,
          color: colors.textInverse,
          opacity: 0.85,
          letterSpacing: TypographyV2.label.letterSpacing },
        heroTitle: {
          fontSize: TypographyV2.screenTitle.size,
          lineHeight: TypographyV2.screenTitle.lineHeight,
          fontFamily: TypographyV2.screenTitle.fontFamily,
          color: colors.textInverse,
          letterSpacing: TypographyV2.screenTitle.letterSpacing },
        heroSubtitle: {
          fontSize: TypographyV2.body.size,
          lineHeight: TypographyV2.body.lineHeight,
          fontFamily: TypographyV2.body.fontFamily,
          color: colors.textInverse,
          opacity: 0.85 },
        heroCuratorRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.xs,
          marginTop: Space.xs },
        heroCuratorAvatar: {
          width: Control.icon,
          height: Control.icon,
          borderRadius: Radius.full } as ImageStyle,
        heroCuratorName: {
          flex: 1,
          fontSize: TypographyV2.meta.size,
          fontFamily: TypographyV2.meta.fontFamily,
          color: colors.textInverse,
          opacity: 0.9 },
        // ── Items section ──
        itemsSection: {
          paddingTop: Space.lg },
        itemsSectionEyebrow: {
          paddingHorizontal: Space.md,
          paddingBottom: Space.sm,
          fontSize: TypographyV2.meta.size,
          fontFamily: TypographyV2.meta.fontFamily,
          color: colors.textMuted,
          letterSpacing: TypographyV2.label.letterSpacing },
        // ── Wall cell ──
        // Half a gutter on each side of the cell: the content inset plus this
        // pad completes to the collection's rail margin, and neighbours end up
        // one `MASONRY_GAP` apart. The same split every other wall in the app
        // uses, and the reason the card needs no width of its own.
        wallCell: {
          paddingHorizontal: MASONRY_GAP / 2,
          paddingBottom: MASONRY_GAP } }),
    [colors, SCREEN_W, HERO_HEIGHT],
  );
}
