import React, { useCallback, useMemo } from 'react';
import {
  View,
   } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ChromeGeometry, Space } from '../theme/designTokens';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { OfflineBanner } from '../components/OfflineBanner';
import {
  FlagshipScreen,
  FlagshipHeader,
  FlagshipState } from '../components/flagship';
import {
  GalleriaListHeader,
  GalleriaListFooter,
  GalleriaFeaturedAssetCard,
  MASONRY_GAP,
  MASONRY_COLUMN_COUNT,
  MASONRY_PADDING } from '../components/galleria';
import { useHaptic } from '../hooks/useHaptic';
import { useConnectivity } from '../hooks/useConnectivity';
import { useReducedMotion } from '../hooks/useReducedMotion';
import {
  useGalleriaContent,
  useGalleriaStyles } from '../hooks/galleria';
import type {
  GalleriaCollection,
  GalleriaEditorial,
  GalleriaFeaturedAsset } from '../services/galleriaApi';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useAppTranslation } from '../i18n/useAppTranslation';

type NavT = NativeStackNavigationProp<RootStackParamList>;

// ---------------------------------------------------------------------------
// Main screen — orchestrator only. Data/state lives in hooks/galleria/*,
// presentation in components/galleria/*. Masonry geometry (column count,
// gap, padding, aspect ratios) is owned by galleriaLayout and unchanged.
// ---------------------------------------------------------------------------
export default function GalleriaScreen() {
  const navigation = useNavigation<NavT>();
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();
  const styles = useGalleriaStyles();
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const { t } = useAppTranslation('galleria');

  const {
    collections,
    editorials,
    featuredAssets,
    loading,
    refreshing,
    error,
    loadAll,
    heroEditorial,
    remainingEditorials,
    featuredCollection,
    railCollections } = useGalleriaContent();

  const handleRefresh = useCallback(() => {
    haptic.selection();
    void loadAll(true);
  }, [haptic, loadAll]);

  // ── Navigation handlers ──
  const handleCollectionPress = useCallback(
    (collection: GalleriaCollection) => {
      haptic.selection();
      navigation.navigate('GalleriaCollectionDetail', { collectionId: collection.id });
    },
    [haptic, navigation],
  );

  const handleAssetPress = useCallback(
    (asset: GalleriaFeaturedAsset) => {
      haptic.selection();
      openProductDetail(navigation, {
        referenceKind: 'co_own',
        canonicalId: asset.id,
        sourceSurface: 'Galleria',
        sourceItemId: asset.id });
    },
    [haptic, navigation],
  );

  const handlePosterStudioPress = useCallback(() => {
    haptic.selection();
    navigation.navigate('CreatorStudio', { type: 'poster', openTemplates: true });
  }, [haptic, navigation]);

  // The desk is the member's own writing surface (web parity: /galleria/desk).
  // No role gate here — any member can draft; publishing eligibility is the
  // backend's call and its 403 is shown honestly inside the screen.
  const handleDeskPress = useCallback(() => {
    haptic.selection();
    navigation.navigate('GalleriaDesk');
  }, [haptic, navigation]);

  // Editorial teasers open the piece's own article screen by ID (S21-02) —
  // the destination renders the full body, not another teaser.
  const handleEditorialPress = useCallback(
    (editorial: GalleriaEditorial) => {
      haptic.selection();
      navigation.navigate('GalleriaEditorial', { editorialId: editorial.id });
    },
    [haptic, navigation],
  );

  // ── FlashList masonry callbacks ──
  const keyExtractor = useCallback(
    (item: GalleriaFeaturedAsset) => item.id,
    [],
  );

  const renderMasonryItem = useCallback(
    ({ item, index }: { item: GalleriaFeaturedAsset; index: number }) => (
      <View style={{ paddingHorizontal: MASONRY_GAP / 2, paddingBottom: MASONRY_GAP, width: '100%' }}>
        <GalleriaFeaturedAssetCard
          asset={item}
          onPress={() => handleAssetPress(item)}
          testID={index === 0 ? 'golden-coown-first-asset' : undefined}
        />
      </View>
    ),
    [handleAssetPress],
  );

  const overrideItemLayout = useCallback(
    (layout: { span?: number }) => {
      layout.span = 1;
    },
    [],
  );

  const listHeader = useMemo(
    () => (
      <GalleriaListHeader
        loading={loading}
        heroEditorial={heroEditorial}
        collections={collections}
        featuredCollection={featuredCollection}
        railCollections={railCollections}
        hasFeaturedAssets={featuredAssets.length > 0}
        reducedMotion={reducedMotion}
        onCollectionPress={handleCollectionPress}
        onEditorialPress={handleEditorialPress}
      />
    ),
    [
      loading,
      heroEditorial,
      editorials.length,
      collections,
      featuredCollection,
      railCollections,
      featuredAssets.length,
      reducedMotion,
      styles,
      handleCollectionPress,
      handleEditorialPress,
      t,
    ],
  );

  const listFooter = useMemo(
    () => (
      <GalleriaListFooter
        loading={loading}
        remainingEditorials={remainingEditorials}
        onPosterStudioPress={handlePosterStudioPress}
        onEditorialPress={handleEditorialPress}
        onDeskPress={handleDeskPress}
      />
    ),
    [
      loading,
      remainingEditorials,
      editorials.length,
      heroEditorial,
      styles,
      haptic,
      navigation,
      handlePosterStudioPress,
      handleEditorialPress,
      handleDeskPress,
      t,
    ],
  );

  // ── Error state ──
  if (error && !loading && collections.length === 0) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={
          <FlagshipHeader
            title={t('detail.title')}
            onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
            showBackButton={navigation.canGoBack()}
          />
        }
      >
        <View style={styles.stateContainer}>
          <FlagshipState
            variant="error"
            title={t('error.title')}
            subtitle={error}
            actionLabel={t('error.retry')}
            onAction={() => void loadAll(false)}
          />
        </View>
      </FlagshipScreen>
    );
  }

  // ── Empty state ──
  if (
    !loading &&
    collections.length === 0 &&
    editorials.length === 0 &&
    featuredAssets.length === 0
  ) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={
          <FlagshipHeader
            title={t('detail.title')}
            onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
            showBackButton={navigation.canGoBack()}
          />
        }
      >
        <View style={styles.stateContainer}>
          <FlagshipState
            variant="empty"
            actionIcon="image"
            title={t('empty.title')}
            subtitle={t('empty.subtitle')}
            actionLabel={t('empty.refresh')}
            onAction={() => void loadAll(false)}
          />
        </View>
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      testID="coown-screen"
      scrollEnabled={false}
      contentStyle={styles.screenContent}
      header={
        <FlagshipHeader
          title={t('detail.title')}
          onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
          showBackButton={navigation.canGoBack()}
        />
      }
    >
      {/* Offline banner */}
      {isOffline && <OfflineBanner message={t('offline.banner')} />}

      <FlashList
        data={loading ? [] : featuredAssets}
        masonry
        numColumns={MASONRY_COLUMN_COUNT}
        renderItem={renderMasonryItem}
        keyExtractor={keyExtractor}
        overrideItemLayout={overrideItemLayout}
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
        contentContainerStyle={{
          paddingHorizontal: Math.max(MASONRY_PADDING - MASONRY_GAP / 2, 0),
          paddingTop: Space.sm,
          // Masonry must end clear of the home-indicator band (root-screen
          // clearance, ChromeGeometry.screenBottomInset).
          paddingBottom: ChromeGeometry.screenBottomInset }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          // The pull gesture needs visible feedback while refreshing —
          // every other feed tints the spinner with the brand colour;
          // a transparent spinner reads as a dead screen.
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
          />
        }
      />
    </FlagshipScreen>
  );
}
