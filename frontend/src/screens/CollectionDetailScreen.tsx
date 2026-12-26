import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  StatusBar,
  useWindowDimensions,
  ScrollView } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, {
  useSharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  interpolate,
  Extrapolation } from 'react-native-reanimated';
import { useNavigation, useRoute } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import type { ThemeColors } from '../theme/ThemeContext';
import type { Listing } from '../domain';
import { RootStackParamList } from '../navigation/types';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useStore } from '../store/useStore';
import { useBackendData } from '../context/BackendDataContext';
import { EmptyState } from '../components/EmptyState';
import { useCollectionMembers } from '../hooks/useCollectionMembers';
import { RefreshIndicator } from '../components/RefreshIndicator';
import { ClosetMediaGrid } from '../components/closet/ClosetMediaGrid';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { CachedImage } from '../components/CachedImage';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { SharedTransitionView } from '../components/SharedTransitionView';
import { OfflineBanner } from '../components/OfflineBanner';
import { useConnectivity } from '../hooks/useConnectivity';
import { BoardEmptyGraphic } from '../components/profile/BoardEmptyGraphic';
import { ShareSheet } from '../components/ShareSheet';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { Space, Radius, DockConstants, Stroke, Control, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { IconSize } from '../theme/iconTokens';
const COVER_H = 220;

/**
 * Relative-time formatter for "last updated" metadata.
 * Returns compact strings: "now", "3d", "2w", "1mo", "1y".
 */
function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  const years = Math.floor(days / 365);
  return `${years}y`;
}
type NavT = NativeStackNavigationProp<RootStackParamList>;

export default function CollectionDetailScreen() {
  const navigation = useNavigation<NavT>();
  const route = useRoute<any>();
  const haptic = useHaptic();
  const { show } = useToast();
  const { formatFromFiat } = useFormattedPrice();
  const { t } = useAppTranslation('collection');
  const { colors, isDark } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const { width: SCREEN_W } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors, SCREEN_W), [colors, SCREEN_W]);
  const [refreshing, setRefreshing] = useState(false);
  const [shareVisible, setShareVisible] = useState(false);
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
    variant: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', confirmLabel: 'Confirm', cancelLabel: 'Cancel', onConfirm: () => {}, variant: 'default' });
  const scrollY = useSharedValue(0);

  const collectionId = route.params?.collectionId;

  const collections = useStore((state) => state.collections);
  // Migration 434 — an archived board is still a board: the archive grid
  // navigates here, so the lookup resolves the archived list too.
  const archivedCollections = useStore((state) => state.archivedCollections);
  const deleteCollectionOnApi = useStore((state) => state.deleteCollectionOnApi);
  const { listings, refreshListings } = useBackendData();
  const { isOffline } = useConnectivity();

  const collection = useMemo(
    () => collections.find((c) => c.id === collectionId)
      ?? archivedCollections.find((c) => c.id === collectionId),
    [collections, archivedCollections, collectionId]
  );

  const members = useCollectionMembers(collection?.itemIds??[], listings);
  const collectionItems = members.items;

  const coverImages = useMemo(() => {
    if (!collection?.itemIds?.length) return [];
    return collection.itemIds
      .slice(0, 4)
      .map((id) => collectionItems.find((l) => l.id === id))
      .filter((l): l is NonNullable<typeof l> => !!l)
      .map((l) => l.images?.[0])
      .filter((uri): uri is string => !!uri);
  }, [collection, collectionItems]);

  const coverImage = coverImages[0] ?? null;

  const loadCollectionsFromApi = useStore((state) => state.loadCollectionsFromApi);

  const handleRefresh = async () => {
    setRefreshing(true);
    // itemIds live on the collections list — refreshing only the feed left
    // the board's membership stale for the whole session.
    try { await Promise.all([refreshListings(), loadCollectionsFromApi(), members.refresh()]); }
    finally { setRefreshing(false); }
  };

  const handleGoBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('Closet');
    }
  }, [navigation]);

  // Stable tile press handler: in a recycled grid an inline arrow is a new
  // prop identity on every render, which re-renders every visible tile.
  const handleOpenCollectionItem = useCallback(
    (item: Listing) => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, sourceSurface: 'CollectionDetail' }),
    [navigation],
  );

  const handleDelete = useCallback(async () => {
    haptic.heavy();
    setConfirmSheet({
      visible: true,
      title: t('deleteConfirmTitle'),
      message: t('deleteConfirmBody', { name: collection?.name ?? '' }),
      confirmLabel: t('common:buttons.delete'),
      cancelLabel: t('common:buttons.cancel'),
      variant: 'danger',
      onConfirm: async () => {
        if (collectionId) {
          try {
            await deleteCollectionOnApi(collectionId);
            show(t('toastDeleted'), 'info');
            handleGoBack();
          } catch {
            show(t('deleteFailed'), 'error');
          }
        }
      } });
  }, [collection, collectionId, deleteCollectionOnApi, haptic, show, t, handleGoBack]);

  const handleShare = useCallback(() => {
    haptic.light();
    // Private collections have no public read route — sharing would emit a
    // link that 403s for the recipient. Say so instead of leaking a dead URL.
    if (collection?.isPrivate) {
      show(t('detail.privateNotShareable'), 'info');
      return;
    }
    setShareVisible(true);
  }, [haptic, collection?.isPrivate, show, t]);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    } });

  const headerBgStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [0, COVER_H - 60],
      [0, 1],
      Extrapolation.CLAMP
    ) }));

  if (!collection) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <EmptyState
          icon="alert-circle-outline"
          title={t('notFoundTitle')}
          subtitle={t('notFoundBody')}
          ctaLabel={t('common:accessibility.goBack')}
          onCtaPress={handleGoBack}
        />
      </SafeAreaView>
    );
  }

  // Server membership count — resolved items under-count when a member
  // listing isn't in the resident feed pages.
  const count = collection.itemIds?.length ?? collectionItems.length;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />

      {/* Floating Header with scroll fade */}
      <Reanimated.View style={[styles.floatingHeader, headerBgStyle]}>
        <View style={styles.headerInner}>
          <AnimatedPressable style={styles.backBtn} onPress={handleGoBack} activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('common:accessibility.goBack')}
          >
            <AppIcon concept="back" variant="filled" size="standard" color="textPrimary" decorative />
          </AnimatedPressable>
          <Text style={styles.floatingTitle} numberOfLines={1}>{collection.name}</Text>
          <View style={{ width: 40 }} />
        </View>
      </Reanimated.View>

      {/* Top-left back button (always visible over cover) — transparent
          44pt hit target; glyph legibility from the text-shadow scrim.
          No circular chrome per AGENTS.md §4 (separate hit area from visible shape). */}
      <View style={styles.absoluteBack} pointerEvents="box-none">
        <AnimatedPressable style={styles.backBtnOverlay} onPress={handleGoBack} activeOpacity={0.85}
          hitSlop={HitSlop.around(IconSize.standard)}
          accessibilityRole="button"
          accessibilityLabel={t('common:accessibility.goBack')}
        >
          <AppIcon concept="back" variant="filled" size="standard" color="scrimTextPrimary" style={styles.backBtnGlyph} decorative />
        </AnimatedPressable>
      </View>

      <RefreshIndicator scrollY={scrollY} isRefreshing={refreshing} topInset={20} />

      {/* The collection's items ARE the scroll. The board header, the manage
          row and the offline notice become the grid's list header so this
          screen has one scroller and the tiles behind it are virtualized —
          a board of several hundred saved items no longer mounts several
          hundred media views before the first one scrolls off screen
          (AGENTS.md §16). */}
      <ClosetMediaGrid
        items={collectionItems}
        onPressItem={handleOpenCollectionItem}
        scrollHandler={scrollHandler}
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="transparent"
            colors={['transparent']}
            progressBackgroundColor="transparent"
          />
        }
        bottomClearance={Space.xxl * 2 + Space.xl}
        listEmpty={count === 0 ? (
          <EmptyState
            graphic={<BoardEmptyGraphic icon="folder-open-outline" size={140} />}
            title={t('detail.emptyTitle')}
            subtitle={t('detail.emptyBody')}
            ctaLabel={t('detail.emptyCta')}
            onCtaPress={() => navigation.navigate('Browse', { categoryId: 'all', title: 'Browse' })}
          />
        ) : null}
        listFooter={(
          <>
            {(members.loading || members.unavailableIds.length > 0) && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common:buttons.retry')}
                onPress={() => void members.refresh()}
              >
                <Text style={styles.partialNotice}>
                  {members.loading ? t('detail.loadingItems') : t('unavailableItems', { count: members.unavailableIds.length })}
                </Text>
              </Pressable>
            )}
            {/* More like this */}
            <MoreLikeThisRow collectionItems={collectionItems} listings={listings} navigation={navigation} formatFromFiat={formatFromFiat} />

            <View style={{ height: DockConstants.singleActionHeight }} />
          </>
        )}
        listHeader={<>
        {/* Cover Image Hero — 2x2 mosaic from first 2-4 items */}
        {coverImages.length > 0 && (
          <View style={styles.coverWrap}>
            {coverImages.length === 1 ? (
              <CachedImage uri={coverImages[0]} style={styles.coverImage} contentFit="cover" accessible={false} />
            ) : (
              <View style={styles.coverMosaic}>
                {coverImages.map((uri, i) => (
                  <CachedImage
                    key={uri + i}
                    uri={uri}
                    style={styles.coverMosaicTile}
                    contentFit="cover"
                    accessible={false}
                  />
                ))}
                {/* Fill empty slots with dark tiles */}
                {Array.from({ length: 4 - coverImages.length }).map((_, i) => (
                  <View key={`empty-${i}`} style={[styles.coverMosaicTile, { backgroundColor: colors.surfaceAlt }]} />
                ))}
              </View>
            )}
            <LinearGradient
              colors={['rgba(0,0,0,0.1)', 'rgba(0,0,0,0.55)']}
              style={styles.coverGradient}
            />
            <View style={styles.coverInfo}>
              <View style={styles.coverTitleRow}>
                <Text style={styles.coverTitle} numberOfLines={1}>{collection.name}</Text>
                {collection.isPrivate && (
                  <View style={styles.privacyBadge}>
                    <AppIcon concept="lock" variant="filled" size="micro" color="scrimTextPrimary" decorative />
                    <Text style={styles.privacyText}>{t('privateBadge')}</Text>
                  </View>
                )}
              </View>
              {collection.description ? (
                <Text style={styles.coverDesc} numberOfLines={2}>{collection.description}</Text>
              ) : null}
              <View style={styles.coverMetaRow}>
                <Text style={styles.coverMeta}>{t('count', { count })}</Text>
                {collection.updatedAt ? (
                  <>
                    <Text style={styles.coverMetaDot}>·</Text>
                    <Text style={styles.coverMetaUpdated}>{t('detail.updatedAt', { time: formatRelativeTime(collection.updatedAt) })}</Text>
                  </>
                ) : null}
              </View>
            </View>
            {/* Actions overlay */}
            <View style={styles.coverActions} pointerEvents="box-none">
              <View style={{ width: 40 }} />
              <View style={styles.actionRow}>
                {!collection.isPrivate && (
                <AnimatedPressable
                  style={styles.actionBtnOverlay}
                  onPress={handleShare}
                  activeOpacity={0.85}
                  hitSlop={HitSlop.around(Space.xl + 4)}
                  accessibilityLabel={t('detail.shareA11y')}
                  accessibilityRole="button"
                >
                  <AppIcon concept="share" size="compact" color="scrimTextPrimary" decorative />
                </AnimatedPressable>
                )}
                <AnimatedPressable
                  style={styles.actionBtnOverlay}
                  onPress={() => { haptic.light(); navigation.navigate('EditCollection', { collectionId }); }}
                  activeOpacity={0.85}
                  hitSlop={HitSlop.around(Space.xl + 4)}
                  accessibilityLabel={t('detail.editA11y')}
                  accessibilityRole="button"
                >
                  <AppIcon concept="settings" size="compact" color="scrimTextPrimary" decorative />
                </AnimatedPressable>
              </View>
            </View>
          </View>
        )}

        {/* Fallback header when no cover */}
        {!coverImage && (
          <View style={styles.noCoverHeader}>
            <View style={{ flex: 1 }}>
              <View style={styles.coverTitleRow}>
                <Text style={styles.noCoverTitle}>{collection.name}</Text>
                {collection.isPrivate && (
                  <View style={styles.privacyBadgeOutline}>
                    <AppIcon concept="lock" variant="filled" size="micro" color="textMuted" decorative />
                    <Text style={styles.privacyTextOutline}>{t('privateBadge')}</Text>
                  </View>
                )}
              </View>
              {collection.description ? (
                <Text style={styles.noCoverDesc} numberOfLines={2}>{collection.description}</Text>
              ) : null}
              <View style={styles.noCoverMetaRow}>
                <Text style={styles.noCoverMeta}>{t('count', { count })}</Text>
                {collection.updatedAt ? (
                  <>
                    <Text style={styles.noCoverMetaDot}>·</Text>
                    <Text style={styles.noCoverMetaUpdated}>{t('detail.updatedAt', { time: formatRelativeTime(collection.updatedAt) })}</Text>
                  </>
                ) : null}
              </View>
            </View>
            <View style={styles.actionRow}>
              {!collection.isPrivate && (
              <AnimatedPressable
                style={styles.actionBtnTransparent}
                onPress={handleShare}
                activeOpacity={0.85}
                hitSlop={HitSlop.around(Space.xl + Space.xs + 4)}
                accessibilityLabel={t('detail.shareA11y')}
                accessibilityRole="button"
              >
                <AppIcon concept="share" size="md" color="textPrimary" decorative />
              </AnimatedPressable>
              )}
              <AnimatedPressable
                style={styles.actionBtnTransparent}
                onPress={() => { haptic.light(); navigation.navigate('EditCollection', { collectionId }); }}
                activeOpacity={0.85}
                hitSlop={HitSlop.around(Space.xl + Space.xs + 4)}
                accessibilityLabel={t('detail.editA11y')}
                accessibilityRole="button"
              >
                <AppIcon concept="settings" size="md" color="textPrimary" decorative />
              </AnimatedPressable>
            </View>
          </View>
        )}

        {/* Manage items row */}
        {count > 0 && (
          <AnimatedPressable
            style={styles.manageRow}
            onPress={() => navigation.navigate('ManageCollectionItems', { collectionId })}
            activeOpacity={0.85}
            hapticFeedback="light"
            hitSlop={{ top: 6, bottom: 6, left: 0, right: 0 }}
            accessibilityLabel={t('detail.manageA11y')}
            accessibilityRole="button"
          >
            <AppIcon name="list-outline" size="compact" color="textSecondary" decorative />
            <Text style={styles.manageRowText}>{t('manageItems')}</Text>
            <AppIcon concept="chevron-right" size="compact" color="textMuted" decorative />
          </AnimatedPressable>
        )}

        {/* Offline banner — cached items are still visible but cannot refresh */}
        {isOffline && count > 0 ? (
          <OfflineBanner onRetry={() => void handleRefresh()} />
        ) : null}

        {/* Separate the board header from the first row of tiles — the 16pt
            gap the mosaic used to carry as its own top margin. */}
        {count > 0 ? <View style={{ height: Space.md }} /> : null}
        </>}
      />

      {/* Share sheet */}
      <ShareSheet
        visible={shareVisible}
        onDismiss={() => setShareVisible(false)}
        url={`https://thryftverse.com/collection/${collectionId}`}
        title={collection.name}
        imageUri={coverImage ?? undefined}
      />

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((s) => ({ ...s, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel}
        cancelLabel={confirmSheet.cancelLabel}
        onConfirm={() => { confirmSheet.onConfirm(); setConfirmSheet((s) => ({ ...s, visible: false })); }}
        variant={confirmSheet.variant}
      />

    </SafeAreaView>
  );
}

// ============================================================================
// More Like This Row
// ============================================================================
function MoreLikeThisRow({
  collectionItems,
  listings,
  navigation,
  formatFromFiat }: {
  collectionItems: Listing[];
  listings: Listing[];
  navigation: NavT;
  formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat'];
}) {
  const { colors } = useAppTheme();
  // The heading and the tiles are the same module the product detail already
  // speaks for, so the rail borrows the listing namespace's copy and its tile
  // label grammar rather than inventing a second vocabulary for the same thing.
  const { t } = useAppTranslation('listing');
  const { width: SCREEN_W } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors, SCREEN_W), [colors, SCREEN_W]);
  const similarItems = React.useMemo(() => {
    if (collectionItems.length === 0) return [];
    const brands = new Set(collectionItems.map((i) => i.brand?.toLowerCase()));
    const cats = new Set(collectionItems.map((i) => i.category?.toLowerCase()));
    return listings
      .filter((l) => !collectionItems.some((c) => c.id === l.id))
      .filter((l) => brands.has(l.brand?.toLowerCase()) || cats.has(l.category?.toLowerCase()))
      .slice(0, 10);
  }, [collectionItems, listings]);

  if (similarItems.length === 0) return null;

  return (
    <View style={{ marginTop: Space.xl, paddingBottom: Space.sm }}>
      <Text style={styles.moreTitle}>{t('detail.similar.moreLikeThis')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Space.xsSm, paddingHorizontal: Space.md, paddingRight: Space.lg }}>
        {similarItems.map((item) => {
          const price = formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' });
          return (
          <AnimatedPressable
            key={item.id}
            style={styles.moreCard}
            onPress={() => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, sourceSurface: 'CollectionMoreLikeThis' })}
            activeOpacity={0.9}
            accessibilityRole="button"
            accessibilityLabel={t('detail.similar.viewItemA11y', {
              title: `${item.title}${price ? `, ${price}` : ''}${item.brand ? `, ${item.brand}` : ''}`,
            })}
          >
            <SharedTransitionView
              style={styles.moreMediaWrap}
              sharedTransitionTag={"image-"+item.id+"-0"}
            >
              <CachedImage
                uri={item.images?.[0] ?? ''}
                style={styles.moreImg}
                containerStyle={{ width: '100%', height: '100%', borderRadius: Radius.lg }}
                contentFit="cover"
              />
            </SharedTransitionView>
            <Text style={styles.morePrice}>{price}</Text>
          </AnimatedPressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors, screenWidth: number) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background },
  floatingHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 50,
    backgroundColor: colors.background,
    borderBottomWidth: Stroke.standard,
    borderBottomColor: colors.border },
  headerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    paddingTop: Control.hit,
    paddingBottom: Space.sm,
    gap: Space.sm },
  floatingTitle: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    textAlign: 'center' },
  absoluteBack: {
    position: 'absolute',
    top: Control.hit,
    left: Space.md,
    zIndex: 60 },
  backBtn: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  backBtnOverlay: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  backBtnGlyph: {
    textShadowColor: colors.overlay,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4 },
  coverWrap: {
    width: screenWidth,
    height: COVER_H,
    position: 'relative',
    marginBottom: Space.md },
  coverImage: {
    width: '100%',
    height: '100%' },
  coverMosaic: {
    width: '100%',
    height: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap' },
  coverMosaicTile: {
    width: '50%',
    height: '50%' },
  coverGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '65%' },
  coverInfo: {
    position: 'absolute',
    bottom: Space.md,
    left: Space.md,
    right: Space.md },
  coverTitle: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    color: colors.scrimTextPrimary,
    textShadowColor: colors.overlay,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4 },
  coverMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.scrimTextSecondary,
    marginTop: Space.xs },
  coverMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
    marginTop: Space.xs },
  coverMetaDot: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.scrimTextSecondary },
  // Partial-data row inside the grid footer: some saved members could not be
  // resolved, and the row re-issues that load. It is a control, so it takes the
  // same 48pt row box every other tappable row in the app declares.
  partialNotice: {
    minHeight: Control.row,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  coverMetaUpdated: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.scrimTextSecondary },
  coverActions: {
    position: 'absolute',
    top: Control.hit,
    left: Space.md,
    right: Space.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center' },
  actionRow: {
    flexDirection: 'row',
    gap: Space.xs },
  actionBtnOverlay: {
    width: Space.xl + 4,
    height: Space.xl + 4,
    borderRadius: Radius.md,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center' },
  noCoverHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.md },
  noCoverTitle: {
    fontSize: TypographyV2.screenTitle.size - 2,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    color: colors.textPrimary },
  noCoverMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginTop: Space.xxs },
  noCoverMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
    marginTop: Space.xxs },
  noCoverMetaDot: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  noCoverMetaUpdated: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  coverTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  coverDesc: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.scrimTextSecondary,
    marginTop: Space.xxs },
  noCoverDesc: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    marginTop: Space.xxs },
  privacyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
    paddingHorizontal: Space.xsSm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay },
  privacyText: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.scrimTextPrimary },
  privacyBadgeOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
    paddingHorizontal: Space.xsSm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  privacyTextOutline: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  actionBtn: {
    width: Space.xl + Space.xs + 4,
    height: Space.xl + Space.xs + 4,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center' },
  actionBtnTransparent: {
    width: Space.xl + Space.xs + 4,
    height: Space.xl + Space.xs + 4,
    alignItems: 'center',
    justifyContent: 'center' },
  manageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginHorizontal: Space.md,
    marginTop: Space.lg,
    marginBottom: Space.xs,
    paddingVertical: Space.smMd,
    paddingHorizontal: Space.md,
    borderRadius: Radius.lg,
    backgroundColor: 'transparent',
    borderWidth: Stroke.hairline,
    borderColor: colors.border },
  manageRowText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  listContent: {
    paddingBottom: Space.xxl * 2 + Space.xl },
  moreTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    marginBottom: Space.smMd,
    paddingHorizontal: Space.md },
  moreCard: {
    width: Space.xxl * 2 + Control.hit },
  moreMediaWrap: {
    width: Space.xxl * 2 + Control.hit,
    height: Space.xxl * 3 + Control.chrome,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    marginBottom: Space.sm },
  moreImg: {
    width: '100%',
    height: '100%' },
  morePrice: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
});
}
