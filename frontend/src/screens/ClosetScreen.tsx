import React, { useState, useCallback } from 'react';
import {
  View,
  StatusBar,
  Pressable,
  Text,
   } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { SafeAreaView } from 'react-native-safe-area-context';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { RootStackParamList } from '../navigation/types';
import { openProductDetail } from '../platform/product/openProductDetail';
import { FlagshipHeader } from '../components/flagship';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { OfflineBanner } from '../components/OfflineBanner';
import { RefreshIndicator } from '../components/RefreshIndicator';
import { useHaptic } from '../hooks/useHaptic';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { Control, Space, DockConstants } from '../theme/designTokens';
import { Motion } from '../theme/motionTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  useClosetData,
  useClosetActions,
  useClosetScroll,
  type ClosetTabKey,
  type ClosetSortOption } from '../hooks/closet';
import { closetStyles, useClosetThemedStyles } from '../components/closet/closetStyles';
import { ClosetHeaderActions } from '../components/closet/ClosetHeaderActions';
import { ClosetTabBar } from '../components/closet/ClosetTabBar';
import { ClosetToolbar } from '../components/closet/ClosetToolbar';
import { ClosetSortMenu } from '../components/closet/ClosetSortMenu';
import { ClosetBrandFilterRow } from '../components/closet/ClosetBrandFilterRow';
import { ClosetPriceDropChip } from '../components/closet/ClosetPriceDropChip';
import { SavedEndingSoonChip } from '../components/saved/SavedEndingSoonChip';
import { ClosetIdentityStrip } from '../components/closet/ClosetIdentityStrip';
import { ClosetListingSection } from '../components/closet/ClosetListingSection';
import { ClosetCollectionsSection } from '../components/closet/ClosetCollectionsSection';
import { ClosetOutfitsSection } from '../components/closet/ClosetOutfitsSection';
import { ClosetSavedLooksSection } from '../components/closet/ClosetSavedLooksSection';
import { SaveToCollectionModal } from '../components/ui/SaveToCollectionModal';
import { useSaveToCollectionPicker } from '../hooks/useSaveToCollectionPicker';
import { useStore } from '../store/useStore';
import type { Listing } from '../domain';

type NavT = NativeStackNavigationProp<RootStackParamList>;

/**
 * Closet — orchestrator only. Data lifecycle and derived projections live
 * in useClosetData (hooks/closet), destructive-action sheets in
 * useClosetActions, scroll chrome in useClosetScroll, and every rendered
 * section in components/closet/*. Pure derivations live in domain/closet.
 */
export default function ClosetScreen() {
  const { colors, isDark } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const t = useClosetThemedStyles();
  const { t: translate } = useAppTranslation('closet');
  const navigation = useNavigation<NavT>();
  const haptic = useHaptic();
  // The saved-looks lane is account-backed — a guest has no look saves, so
  // the section does not render for them rather than claiming an empty list.
  const isAuthenticated = useStore((state) => state.isAuthenticated);

  const [activeTab, setActiveTab] = useState<ClosetTabKey>('SAVED');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<ClosetSortOption>('Default');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [showPriceDropsOnly, setShowPriceDropsOnly] = useState(false);
  const [endingSoonOnly, setEndingSoonOnly] = useState(false);
  const [activeBrand, setActiveBrand] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);

  const {
    listings,
    collections,
    outfits,
    savedItems,
    wishlistItems,
    savedLooks,
    isSyncing,
    lastError,
    refreshing,
    collectionsLoading,
    collectionsSyncError,
    savedListsError,
    savedListsLoaded,
    savedLooksLoading,
    savedLooksError,
    savedLooksLoaded,
    wishlistIntents,
    wishlistSyncing,
    wishlistSyncIncludesConflicts,
    filteredSaved,
    filteredWishlist,
    collectionBoards,
    archivedBoards,
    outfitCards,
    priceDropCount,
    savedEndingSoonCount,
    wishlistEndingSoonCount,
    closetStats,
    availableBrands,
    tabCount,
    searchPlaceholder,
    handleRefresh,
    syncWishlistChanges,
    dismissWishlistConflicts,
    removeSavedLook,
    reloadSavedLooks,
  } = useClosetData({ activeTab, searchQuery, sortBy, showPriceDropsOnly, endingSoonOnly, activeBrand });

  const { scrollY, scrollHandler, headerBgStyle } = useClosetScroll();
  const { confirmSheet, confirmDeleteOutfit, dismissConfirmSheet, handleShareCloset } =
    useClosetActions();
  const { savePickerItemId, savePickerPreview, handleSaveLongPress, closeSavePicker, teachLongPressHint } =
    useSaveToCollectionPicker();

  // Teach the hold-to-file gesture once — the Saved tab has no quick-save
  // tap to piggyback on, so the first populated view carries the hint.
  React.useEffect(() => {
    if (activeTab === 'SAVED' && filteredSaved.length > 0) {
      teachLongPressHint();
    }
  }, [activeTab, filteredSaved.length, teachLongPressHint]);

  // ── Navigation wiring ──
  const handleGoBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('MainTabs');
    }
  }, [navigation]);

  const handleBrowse = useCallback(() => {
    navigation.navigate('UnifiedDiscovery');
  }, [navigation]);

  // Stable tile press handlers. In a recycled grid an inline
  // `(item) => openProductDetail(...)` is a new prop identity on every
  // render, which re-renders every visible tile; the tile binds the item
  // itself so the handler can stay stable.
  const handleOpenSavedItem = useCallback(
    (item: Listing) => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, sourceSurface: 'ClosetSaved' }),
    [navigation],
  );
  const handleOpenWishlistItem = useCallback(
    (item: Listing) => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, sourceSurface: 'ClosetWishlist' }),
    [navigation],
  );

  const handleCreateCollection = useCallback(() => {
    haptic.medium();
    navigation.navigate('CreateCollection');
  }, [haptic, navigation]);

  // Stable rail handler — a saved look opens its detail, the same destination
  // every other look tile routes to.
  const handleOpenSavedLook = useCallback(
    (lookId: string) => {
      haptic.light();
      navigation.navigate('LookDetail', { lookId });
    },
    [haptic, navigation],
  );

  // Cross-surface propagation (§37.6): the rail must reflect a save or unsave
  // made while the screen sat behind a pushed look detail. Refocus refetches
  // the lane — the mount read already ran, so the first focus is skipped.
  const savedLooksFocusedOnceRef = React.useRef(false);
  useFocusEffect(
    React.useCallback(() => {
      if (!savedLooksFocusedOnceRef.current) {
        savedLooksFocusedOnceRef.current = true;
        return;
      }
      if (isAuthenticated) void reloadSavedLooks();
    }, [isAuthenticated, reloadSavedLooks])
  );

  const handleCreateOutfit = useCallback(() => {
    haptic.medium();
    navigation.navigate('OutfitBuilder');
  }, [haptic, navigation]);

  const handleTabChange = (tab: ClosetTabKey) => {
    haptic.light();
    setActiveTab(tab);
    // Segment filters are per-tab — a stale "ending soon" on a tab whose
    // items no longer carry live auctions would filter to a false empty.
    setEndingSoonOnly(false);
  };

  const isItemTab = activeTab === 'SAVED' || activeTab === 'WISHLIST';
  const endingSoonCount =
    activeTab === 'SAVED' ? savedEndingSoonCount : wishlistEndingSoonCount;
  // Saved-hydrate truthfulness: skeleton while the first fetch is in
  // flight; error empty state when it failed with nothing to show.
  const savedHydratePending =
    !savedListsLoaded && savedItems.length === 0 && wishlistItems.length === 0;

  const tabSwitchEnter = reducedMotion ? undefined : FadeIn.duration(Motion.transitions.tabSwitch.duration);

  const refreshControlNode = (
    <AppRefreshControl
      refreshing={refreshing}
      onRefresh={handleRefresh}
      tintColor="transparent"
      colors={['transparent']}
      progressBackgroundColor="transparent"
    />
  );

  /* Tab chrome — banners, tabs, search/sort toolbar, filter panels, signal
     chips and the identity strip. ONE copy, shared by every tab: the
     SAVED/WISHLIST grid takes it as its list header, COLLECTIONS/OUTFITS
     render it directly in the screen's scroll view. Either way the chrome
     scrolls inside the tab's single scroller rather than beside a second one. */
  const closetChrome = (
    <>
      {/* Offline banner */}
      <OfflineBanner onRetry={() => void handleRefresh()} />

      {/* Error banner — honest about WHICH slice failed and whether the
          grid is a stale copy. A failed saved-list hydrate with cached
          items is "couldn't refresh", not "unavailable". */}
      {(lastError || collectionsSyncError || savedListsError) && (
        <View style={{ paddingHorizontal: Space.md, marginBottom: Space.sm }}>
          <SyncRetryBanner
            message={
              savedListsError
                ? translate('errors.savedRefreshFailed')
                : collectionsSyncError
                  ? translate('errors.collectionsUnavailable')
                  : translate('errors.listingsUnavailable')
            }
            onRetry={() => void handleRefresh()}
            isRetrying={isSyncing || refreshing}
            telemetryContext="closet_sync"
          />
        </View>
      )}

      {/* Tabs — immediately after header, before any stats/filters */}
      <ClosetTabBar
        activeTab={activeTab}
        counts={{
          SAVED: savedItems.length,
          WISHLIST: wishlistItems.length,
          COLLECTIONS: collections.length,
          OUTFITS: outfits.length }}
        onTabChange={handleTabChange}
      />

      {activeTab === 'WISHLIST' && wishlistIntents.length > 0 ? (() => {
        const hasConflicts = wishlistIntents.some((intent) => intent.conflict);
        const applyConflicts = hasConflicts || (wishlistSyncing && wishlistSyncIncludesConflicts);
        return (
          <View style={{ paddingHorizontal: Space.md, marginTop: Space.xs }}>
            <SyncRetryBanner
              message={translate(applyConflicts ? 'wishlistSync.conflictMessage' : 'wishlistSync.pendingMessage')}
              onRetry={() => void syncWishlistChanges(applyConflicts)}
              isRetrying={wishlistSyncing}
              disabled={wishlistSyncing}
              retryLabel={translate(applyConflicts ? 'wishlistSync.apply' : 'wishlistSync.retry')}
              retryingLabel={translate(applyConflicts ? 'wishlistSync.applying' : 'wishlistSync.retrying')}
              telemetryContext="closet_wishlist_sync"
            />
            {applyConflicts ? (
              <Pressable
                onPress={() => { haptic.light(); dismissWishlistConflicts(); }}
                disabled={wishlistSyncing}
                accessibilityRole="button"
                accessibilityLabel={translate('wishlistSync.keepCurrent')}
                accessibilityHint={translate('wishlistSync.keepCurrentHint')}
                accessibilityState={{ disabled: wishlistSyncing }}
                style={{ alignSelf: 'flex-end', minHeight: Control.hit, justifyContent: 'center', paddingHorizontal: Space.sm }}
              >
                <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
                  {translate('wishlistSync.keepCurrent')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        );
      })() : null}

      {/* Compact search + sort/filter toolbar — single icons, not chip walls */}
      <ClosetToolbar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        placeholder={searchPlaceholder}
        showItemControls={isItemTab}
        sortBy={sortBy}
        onToggleSortMenu={() => setShowSortMenu((v) => !v)}
        showFilters={showFilters}
        onToggleFilters={() => { haptic.light(); setShowFilters((v) => !v); }}
        brandFilterActive={activeBrand != null}
      />

      {/* Sort options render through the shared sheet control, so changing the
          order never reflows the wardrobe grid below it. */}
      <ClosetSortMenu
        sortBy={sortBy}
        onSelect={(opt) => {
          haptic.light();
          setSortBy(opt);
        }}
        open={showSortMenu && isItemTab}
        onDismiss={() => setShowSortMenu(false)}
      />

      {/* Brand filter panel — only visible when filter icon is tapped */}
      {showFilters && isItemTab && availableBrands.length > 1 ? (
        <ClosetBrandFilterRow
          brands={availableBrands}
          activeBrand={activeBrand}
          onSelectBrand={(brand) => {
            haptic.light();
            setActiveBrand((prev) => (prev === brand ? null : brand));
          }}
        />
      ) : null}

      {/* Signal filter chips — one shared row. Price drops: Wishlist
          only (originalPrice > price is a real field). Ending soon: any
          item tab, but only while a live auctionEndsAt exists — the
          control disappears with the data rather than filtering to a
          false empty. */}
      {isItemTab &&
      ((activeTab === 'WISHLIST' && priceDropCount > 0) || endingSoonCount > 0) ? (
        <View style={closetStyles.filterChipRow}>
          {activeTab === 'WISHLIST' && priceDropCount > 0 ? (
            <ClosetPriceDropChip
              count={priceDropCount}
              active={showPriceDropsOnly}
              onToggle={() => {
                haptic.light();
                setShowPriceDropsOnly((v) => !v);
              }}
            />
          ) : null}
          {endingSoonCount > 0 ? (
            <SavedEndingSoonChip
              count={endingSoonCount}
              active={endingSoonOnly}
              onToggle={() => {
                haptic.light();
                setEndingSoonOnly((v) => !v);
              }}
            />
          ) : null}
        </View>
      ) : null}

      {/* Closet identity strip — flat canvas + hairline dividers, no card.
          This is the closet's headline (value, items, collections, savings),
          promoted to the first viewport so the surface reads as an identity
          moment, not a footer (AGENTS.md §4 — no card-on-card, hierarchy). */}
      {closetStats.totalItems > 0 ? (
        <ClosetIdentityStrip stats={closetStats} />
      ) : null}

      {/* Saved looks — the read-back of the look save, on the Saved tab only.
          It rides the chrome as the grid's list header, so it scrolls away
          with the tabs and the inventory below stays the tab's dominant
          content. Skeleton until the first read settles (the same
          hydrate-truthfulness gate the saved lists use), a quiet retry when
          the read failed, and an honest empty line when there are none. */}
      {isAuthenticated && activeTab === 'SAVED' ? (
        <ClosetSavedLooksSection
          looks={savedLooks}
          isLoading={savedLooksLoading || (!savedLooksLoaded && savedLooks.length === 0)}
          hasError={savedLooksError && savedLooks.length === 0}
          onRetry={() => void handleRefresh()}
          onPressLook={handleOpenSavedLook}
          onUnsaved={removeSavedLook}
        />
      ) : null}
    </>
  );

  return (
    <SafeAreaView style={[closetStyles.container, t.container]} edges={['top']}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />

      {/* Animated Header Border */}
      <Reanimated.View style={[closetStyles.headerBorder, t.headerBorder, headerBgStyle]} pointerEvents="none" />

      {/* Header — FlagshipHeader primitive (canonical header, 44pt back hit area) */}
      <FlagshipHeader
        title={translate('title')}
        onBack={handleGoBack}
        rightAction={
          <ClosetHeaderActions
            activeTab={activeTab}
            count={tabCount}
            onShare={handleShareCloset}
          />
        }
      />

      <RefreshIndicator scrollY={scrollY} isRefreshing={refreshing} topInset={20} />

      {isItemTab ? (
        /* SAVED / WISHLIST — the user's inventory, so the tab body IS a
           virtualized grid: it owns this tab's scroll and recycles tiles,
           instead of mounting every saved media tile inside the screen's
           ScrollView (AGENTS.md §16). The chrome above becomes the grid's
           list header, so the tab still has exactly one scroller and the
           chrome scrolls away with the tiles exactly as it did before. */
        <Reanimated.View key={activeTab} entering={tabSwitchEnter} style={{ flex: 1 }}>
          {activeTab === 'SAVED' ? (
            <ClosetListingSection
              variant="saved"
              showSkeleton={(isSyncing && listings.length === 0) || savedHydratePending}
              syncFailed={savedListsError && savedItems.length === 0}
              onRetry={() => void handleRefresh()}
              items={filteredSaved}
              onPressItem={handleOpenSavedItem}
              onItemLongPress={handleSaveLongPress}
              onBrowse={handleBrowse}
              listHeader={closetChrome}
              scrollHandler={scrollHandler}
              refreshControl={refreshControlNode}
              bottomClearance={DockConstants.singleActionHeight}
            />
          ) : (
            <ClosetListingSection
              variant="wishlist"
              showSkeleton={(isSyncing && listings.length === 0) || savedHydratePending}
              syncFailed={savedListsError && wishlistItems.length === 0}
              onRetry={() => void handleRefresh()}
              items={filteredWishlist}
              onPressItem={handleOpenWishlistItem}
              onBrowse={handleBrowse}
              listHeader={closetChrome}
              scrollHandler={scrollHandler}
              refreshControl={refreshControlNode}
              bottomClearance={DockConstants.singleActionHeight}
            />
          )}
        </Reanimated.View>
      ) : (
        /* COLLECTIONS / OUTFITS — composed boards and outfit cards, not a
           media inventory. These tabs stay in the screen's scroll view, with
           the same chrome and the same single scroller. */
        <Reanimated.ScrollView
          contentContainerStyle={closetStyles.scrollContent}
          showsVerticalScrollIndicator={false}
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          refreshControl={refreshControlNode}
        >
          {closetChrome}

          {activeTab === 'COLLECTIONS' && (
            <Reanimated.View key="COLLECTIONS" entering={tabSwitchEnter}>
              <ClosetCollectionsSection
                showSkeleton={collectionsLoading && collections.length === 0}
                showSyncError={collectionsSyncError && collections.length === 0}
                boards={collectionBoards}
                archivedBoards={archivedBoards}
                onRetry={() => void handleRefresh()}
                onCreateCollection={handleCreateCollection}
                onPressBoard={(id) => navigation.navigate('CollectionDetail', { collectionId: id })}
              />
            </Reanimated.View>
          )}
          {activeTab === 'OUTFITS' && (
            <Reanimated.View key="OUTFITS" entering={tabSwitchEnter}>
              <ClosetOutfitsSection
                outfits={outfitCards}
                hasAnyOutfits={outfits.length > 0}
                searchQuery={searchQuery}
                onCreateOutfit={handleCreateOutfit}
                onPressOutfit={() => navigation.navigate('OutfitBuilder')}
                onLongPressOutfit={confirmDeleteOutfit}
              />
            </Reanimated.View>
          )}

          <View style={{ height: DockConstants.singleActionHeight }} />
        </Reanimated.ScrollView>
      )}

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={dismissConfirmSheet}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? 'Confirm'}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={confirmSheet.onConfirm}
      />

      {/* Save-to-collection picker — hold a saved tile to file it. */}
      <SaveToCollectionModal
        visible={savePickerItemId !== null}
        itemId={savePickerItemId ?? ''}
        itemPreview={savePickerPreview}
        onClose={closeSavePicker}
      />
    </SafeAreaView>
  );
}
