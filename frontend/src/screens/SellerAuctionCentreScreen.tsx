import React, { useCallback, useMemo } from 'react';
import {
  View,
  StatusBar,
  StyleSheet,
  Text } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { RootStackParamList } from '../navigation/types';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useCurrencyContext } from '../context/CurrencyContext';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { resolveAuctionTiming } from '../hooks/useServerClock';
import { sellerAuctionBucket } from '../utils/sellerAuctionState';
import { haptics } from '../utils/haptics';
import { TypographyV2 } from '../theme/typography.v2';
import { AppButton } from '../components/ui/AppButton';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { OfflineBanner } from '../components/OfflineBanner';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { Space, HitSlop } from '../theme/designTokens';
import { ListPaginationFooter } from '../components/ListPaginationFooter';
import { ListPrefetch } from '../constants/listPrefetch';
import {
  SellerAuctionRow,
  SellerAuctionSummary,
  SellerAuctionTabRail,
  SellerAuctionEmptyState } from '../components/auction';
import {
  buildSellerTabs,
  type FlatListItem } from '../components/auction/sellerAuctionCentreViewModels';
import { createSellerAuctionCentreScreenStyles } from '../components/auction/sellerAuctionCentreScreenStyles';
import { ChromeGeometry } from '../theme/designTokens';
import {
  useSellerAuctionCentreData,
  useSellerAuctionTabScroll } from '../hooks/auction';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export default function SellerAuctionCentreScreen() {
  const navigation = useNavigation<NavT>();
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat, currencyCode } = useFormattedPrice();
  const { fxRates } = useCurrencyContext();
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createSellerAuctionCentreScreenStyles(colors), [colors]);
  const relistStyles = useMemo(() => createRelistStyles(colors), [colors]);
  const insets = useSafeAreaInsets();

  const {
    activeTab,
    setActiveTab,
    stats,
    flatData,
    secondClock,
    loading,
    refreshing,
    error,
    refreshFailed,
    cursor,
    loadingMore,
    pageError,
    fetchAuctions,
    handleRefresh,
    handleLoadMore,
    retryLoadMore } = useSellerAuctionCentreData();

  const { listRef, tabScrollRef, tabLayoutsRef, handleTabPress } =
    useSellerAuctionTabScroll(activeTab, setActiveTab);

  const handleBack = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    // Canonical entry is the Seller Hub — a cold deep-link lands back there,
    // not on the buyer-facing auction market.
    else navigation.navigate('SellerHub');
  }, [navigation]);

  const navigateToDetail = useCallback((auctionId: string) => {
    navigation.navigate('AuctionDetail', { auctionId });
  }, [navigation]);

  const navigateToCreate = useCallback(() => {
    navigation.navigate('CreateAuction');
  }, [navigation]);

  // Relist — the unsold lifecycle's truthful next step (eBay Unsold →
  // Relist). The create flow reuses the same listing, pre-selected via
  // the listingId route param; a new auction run is the relist.
  const handleRelist = useCallback((listingId: string) => {
    haptics.tap();
    navigation.navigate('CreateAuction', { listingId });
  }, [navigation]);

  const tabs = useMemo(() => buildSellerTabs(stats), [stats]);

  // Empty / loading / error state — rendered for the 'empty' item in the
  // flattened FlashList data (see flatData). Defined before renderItem because
  // renderItem closes over it.
  const renderEmpty = useCallback(() => (
    <SellerAuctionEmptyState
      loading={loading}
      error={error}
      activeTab={activeTab}
      onRetry={() => void fetchAuctions(false)}
      onCreateAuction={navigateToCreate}
    />
  ), [loading, error, activeTab, fetchAuctions, navigateToCreate]);

  // Tab rail — rendered for the 'header' item in the flattened FlashList data.
  // Kept sticky via `stickyHeaderIndices={[0]}` on FlashList (the header is
  // always the first element of the flattened array).
  const renderSectionHeader = useCallback(() => (
    <SellerAuctionTabRail
      tabs={tabs}
      activeTab={activeTab}
      onTabPress={handleTabPress}
      tabScrollRef={tabScrollRef}
      tabLayoutsRef={tabLayoutsRef}
    />
  ), [tabs, activeTab, handleTabPress, tabScrollRef, tabLayoutsRef]);

  // Distinguishes header items from row items so FlashList can recycle cells
  // by type rather than treating every cell as interchangeable.
  const getItemType = useCallback((item: FlatListItem) => item.type, []);

  // Stable unique keys: headers are keyed by their section title, rows by their
  // underlying auction id (preserving the original SectionList keyExtractor).
  const keyExtractor = useCallback((item: FlatListItem) => {
    if (item.type === 'header') return `header-${item.sectionTitle}`;
    if (item.type === 'empty') return 'empty-state';
    return item.id;
  }, []);

  const renderItem: ListRenderItem<FlatListItem> = useCallback(({ item }) => {
    if (item.type === 'empty') {
      return renderEmpty();
    }
    if (item.type !== 'item') return null;
    const bucket = sellerAuctionBucket({
      effectiveState: resolveAuctionTiming(item, secondClock).effectiveState,
      bidCount: item.bidCount,
      winnerBidderId: item.winnerBidderId,
      terminalReason: item.terminalReason,
    });
    const row = (
      <SellerAuctionRow
        item={item}
        clockMs={secondClock}
        onPress={() => navigateToDetail(item.id)}
        formatFromFiat={formatFromFiat}
        fxRates={fxRates}
        currencyCode={currencyCode}
      />
    );
    if (bucket !== 'unsold') return row;
    return (
      <View>
        {row}
        <AnimatedPressable
          style={relistStyles.action}
          scaleValue={0.98}
          onPress={() => handleRelist(item.listingId)}
          accessibilityRole="button"
          accessibilityLabel={t('auction.sellerCentre.relistA11y')}
        >
          <AppIcon name="repeat-outline" size={IconSize.sm} color="brand" decorative />
          <Text style={relistStyles.actionText}>{t('auction.sellerCentre.relist')}</Text>
        </AnimatedPressable>
      </View>
    );
  }, [renderEmpty, secondClock, navigateToDetail, formatFromFiat, fxRates, currencyCode, relistStyles, handleRelist, t]);

  const renderSeparator = useCallback(
    ({ leadingItem, trailingItem }: { leadingItem: FlatListItem; trailingItem: FlatListItem }) => {
      if (leadingItem.type !== 'item' || trailingItem.type !== 'item') return null;
      return <View style={styles.rowSeparator} />;
    },
    [styles.rowSeparator],
  );

  // Summary — scrolls away as ListHeaderComponent
  const listHeader = useMemo(() => {
    if (stats.total === 0) return null;
    return (
      <SellerAuctionSummary
        stats={stats}
        formatFromFiat={formatFromFiat}
        fxRates={fxRates}
        currencyCode={currencyCode}
      />
    );
  }, [stats, formatFromFiat, fxRates, currencyCode]);

  // End-of-window row. Reaching the end of the list pages passively; this row
  // only ever speaks about the request — loading, or a page that failed and the
  // deliberate retry that re-reads it. The seller's auction ledger has no
  // honest "end" claim to make, so it makes none.
  const listFooter = useMemo(() => {
    if (!cursor || loading) return null;
    if (!loadingMore && !pageError) return null;
    return (
      <ListPaginationFooter
        state={pageError ? 'error' : 'loading'}
        labels={{
          loading: t('auction.sellerCentre.pagination.loadingMore'),
          failed: t('auction.sellerCentre.pagination.loadMoreFailed'),
          retry: t('auction.sellerCentre.pagination.retry'),
        }}
        onRetry={retryLoadMore}
      />
    );
  }, [cursor, loading, loadingMore, pageError, retryLoadMore, t]);

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.background}
      />

      {/* Header — native, deliberate, 44pt touch targets, no filled icon backgrounds */}
      <View style={[styles.header, { paddingTop: insets.top + Space.sm }]}>
        <View style={styles.headerRow}>
          <AnimatedPressable
            onPress={handleBack}
            hitSlop={HitSlop.around(IconSize.lg)}
            accessibilityRole="button"
            accessibilityLabel={t('common:accessibility.goBack')}
            style={styles.headerIconBtn}
          >
            <AppIcon name="chevron-back" size={IconSize.lg} color="textPrimary" decorative />
          </AnimatedPressable>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>{t('auction.sellerCentre.title')}</Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {stats.total > 0 ? t('auction.sellerCentre.countAuction', { count: stats.total }) : t('auction.sellerCentre.countFallback')}
            </Text>
          </View>
          <AnimatedPressable
            onPress={navigateToCreate}
            hitSlop={HitSlop.around(IconSize.lg)}
            accessibilityRole="button"
            accessibilityLabel={t('auction.sellerCentre.create')}
            style={styles.headerIconBtn}
          >
            <AppIcon name="add" size={IconSize.lg} color="textPrimary" decorative />
          </AnimatedPressable>
        </View>
      </View>

      {/* ── Status band — one notice at a time ──
          A failed refresh never replaces the seller's auctions: the retained
          list stays and the inline notice names the failure (the hook's
          refreshFailed channel — the useWalletData split). While the notice
          stands it owns this band, so the passive offline banner is not
          stacked beneath it. */}
      {refreshFailed ? (
        <View style={styles.refreshNotice}>
          <SyncRetryBanner
            message={t('auction.sellerCentre.refreshFailed')}
            onRetry={() => void fetchAuctions(true)}
            retryLabel={t('common:buttons.retry')}
            telemetryContext="seller_auction_centre_sync"
          />
        </View>
      ) : (
        <OfflineBanner onRetry={() => void fetchAuctions(false)} />
      )}

      {/* Single authoritative tab selector */}
      {renderSectionHeader()}

      {/* Authoritative virtualised list (FlashList) */}
      <FlashList
        ref={listRef}
        data={flatData}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        getItemType={getItemType}
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
        onEndReached={pageError ? undefined : () => void handleLoadMore()}
        onEndReachedThreshold={ListPrefetch.history}
        ItemSeparatorComponent={renderSeparator}
        contentContainerStyle={[
          styles.listContent,
          stats.total === 0 && !loading && !error && { paddingBottom: ChromeGeometry.scrollBottomInset + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}
        // FlashList v2 has no windowSize/maxToRenderPerBatch (FlatList props).
        // drawDistance (dp) is the native render-window control; ~2000dp
        // approximates the requested windowSize={7} (≈7 viewports of coverage).
        drawDistance={2000}
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
            progressBackgroundColor={colors.surfaceAlt}
          />
        }
      />

      {/* Floating create CTA — only when no auctions exist; safe-area aware, controlled elevation */}
      {stats.total === 0 && !loading && !error && (
        <View style={[styles.floatingCta, { bottom: Space.lg + insets.bottom }]}>
          <AppButton
            onPress={navigateToCreate}
            variant="primary"
            size="md"
            align="center"
            title={t('auction.sellerCentre.createFirst')}
            accessibilityLabel={t('auction.sellerCentre.createFirst')}
          />
        </View>
      )}
    </SafeAreaView>
  );
}

// ── Unsold-row relist affordance ──
// Kept local to the screen (the shared row/style modules are owned by
// another surface): a single quiet action row aligned with the row's
// metadata rhythm — icon + wordmark, no filled chrome.
function createRelistStyles(colors: ThemeColors) {
  return StyleSheet.create({
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: Space.xxs,
      paddingHorizontal: Space.md,
      paddingBottom: Space.sm,
      marginTop: -Space.xs },
    actionText: {
      fontSize: TypographyV2.captionElevated.size,
      lineHeight: TypographyV2.captionElevated.lineHeight,
      fontFamily: TypographyV2.captionElevated.fontFamily,
      letterSpacing: TypographyV2.captionElevated.letterSpacing,
      color: colors.brand } });
}
