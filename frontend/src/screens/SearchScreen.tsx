import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  TextInput,
  Pressable,
  Keyboard } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useAppTheme } from '../theme/ThemeContext';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { openProfile } from '../navigation/openProfile';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useStore } from '../store/useStore';
import { createDmConversationOnApi } from '../services/chatApi';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { useBackendData } from '../context/BackendDataContext';
import { Space, Radius, Control, LetterSpacing, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { OfflineBanner } from '../components/OfflineBanner';
import { useHaptic } from '../hooks/useHaptic';
import { useSaveToCollectionPicker } from '../hooks/useSaveToCollectionPicker';
import { SaveToCollectionModal } from '../components/closet/SaveToCollectionModal';
import { DiscoveryModeNav, type DiscoveryMode } from '../components/discovery/DiscoveryModeNav';
import { DiscoverScene, PulseScene, LooksScene } from '../scenes/discovery';
import { AppSearchBar } from '../components/ui/AppSearchBar';
import { SearchAutocomplete } from '../components/search/SearchAutocomplete';
import { loadRecentSearchStrings, recordRecentSearch, clearRecentSearches } from '../services/searchHistory';
import { fetchTrendingSearches } from '../services/feedApi';
import type { DiscoveryListingSummary } from '../contracts/DiscoveryListingSummary';
import { useTaxonomy } from '../context/TaxonomyContext';
import { ScreenErrorBoundary } from '../components/ScreenErrorBoundary';

type NavT = NativeStackNavigationProp<RootStackParamList>;

type ExploreTab = DiscoveryMode;

// Main screen
export default function SearchScreen() {
  const navigation = useNavigation<NavT>();
  const { listings, isSyncing, lastError, refreshListings, loadMoreListings, isLoadingMore, hasMore } = useBackendData();
  const currentUser = useStore((state) => state.currentUser);
  // Context-scoped filters: Search owns the `search` bucket — filters
  // applied in Browse or Category surfaces never leak into search.
  const isFocused = useIsFocused();
  useEffect(() => {
    if (isFocused) useStore.getState().activateBrowseContext('search');
  }, [isFocused]);
  const browseFilters = useStore((state) => state.browseFilters);
  const isSavedProduct = useStore((state) => state.isSavedProduct);
  const upsertConversation = useStore((state) => state.upsertConversation);
  const haptic = useHaptic();
  const { categories } = useTaxonomy();

  // Two-tier save — tap = quick-save, long-press on a tile's bookmark
  // opens the save-to-collection picker (the "file to board" tier). The
  // hook also owns the one-shot "Add to a list" teaching toast.
  const { savePickerItemId, handleQuickSave, handleSaveLongPress, closeSavePicker } = useSaveToCollectionPicker();

  // Real trending searches — query-frequency data from the backend. Empty
  // means "no trend data"; taxonomy categories are shown under their own
  // honest label instead of being mislabelled as trending.
  const [trendingSearches, setTrendingSearches] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetchTrendingSearches(6)
      .then((result) => {
        if (!cancelled) setTrendingSearches(result.items.map((i) => i.query));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const popularCategories = useMemo(
    () =>
      categories
        .filter((cat) => cat.parentId === null)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .slice(0, 5)
        .map((cat) => cat.name),
    [categories],
  );

  const [refreshing, setRefreshing] = useState(false);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [activeTab, setActiveTab] = useState<ExploreTab>('discover');



  // Tabs that have been visited at least once. A scene mounts the first
  // time its tab is activated and stays mounted (hidden) afterwards so
  // its scroll position is preserved across tab switches.
  const [loadedTabs, setLoadedTabs] = useState<Set<ExploreTab>>(new Set(['discover']));

  // Inline search state — real TextInput with autocomplete dropdown.
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [searchRowBottom, setSearchRowBottom] = useState(0);
  const searchInputRef = useRef<TextInput>(null);

  // Active non-query filter count — drives the badge on the filter entry
  // point so the user can see filters are applied before opening the sheet.
  const activeFilterCount =
    browseFilters.brands.length +
    browseFilters.sizes.length +
    (browseFilters.condition !== 'Any' ? 1 : 0) +
    (browseFilters.priceMin != null || browseFilters.priceMax != null ? 1 : 0);

  // The autocomplete surface only mounts when it can render at least one
  // actionable row. A typed query always produces the "Search for X" row;
  // an empty query needs recent/trending/category content.
  const autocompleteHasContent =
    searchQuery.trim().length > 0 ||
    recentSearches.length > 0 ||
    trendingSearches.length > 0 ||
    popularCategories.length > 0;

  useEffect(() => {
    loadRecentSearchStrings(currentUser?.id)
      .then(setRecentSearches)
      .catch(() => undefined);
  }, [currentUser?.id]);

  const submitSearch = useCallback((query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    Keyboard.dismiss();
    setIsSearchFocused(false);
    // Persist to recent searches.
    recordRecentSearch(trimmed, currentUser?.id)
      .then((updated) => setRecentSearches(updated.map((e) => e.query)))
      .catch(() => undefined);
    navigation.navigate('UnifiedDiscovery', { initialQuery: trimmed });
  }, [navigation, currentUser?.id]);

  const handleRefresh = async () => {
    haptic.patterns.refresh();
    setRefreshing(true);
    await refreshListings();
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      setRefreshing(false);
    }, 400);
  };

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
    };
  }, []);

  const { colors, isDark } = useAppTheme();

  const styles = useMemo(() => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },

  // Search
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.smMd,
  },
  filterButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center' },
  filterBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 16,
    height: 18,
    borderRadius: Radius.full,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4 },
  filterBadgeText: {
    fontSize: TypographyV2.label.size,
    fontFamily: TypographyV2.label.fontFamily,
    color: colors.textInverse },
  autocompleteOverlay: {
    position: 'absolute',
    left: 0, right: 0, bottom: 0,
    backgroundColor: colors.background,
    zIndex: 10 },
  autocompleteDropdown: {
    flex: 1,
    paddingHorizontal: Space.md },

  syncRetryBanner: {
    marginHorizontal: Space.md,
    marginBottom: Space.smMd },

  // Scene container — each scene owns its own scroll surface.
  sceneHost: { flex: 1 } }), [colors]);

  const handleTabChange = (next: ExploreTab) => {
    setActiveTab(next);
    setLoadedTabs((prev) => {
      if (prev.has(next)) return prev;
      const updated = new Set(prev);
      updated.add(next);
      return updated;
    });
  };

  const discoverProps = {
    listings,
    isSyncing,
    lastError,
    isLoadingMore,
    hasMore,
    refreshing,
    onRefresh: () => void handleRefresh(),
    onLoadMore: () => void loadMoreListings(),
    // DiscoverScene now receives heterogeneous DiscoveryFeedUnit[]; listing
    // tiles carry the production DiscoveryListingSummary, so the navigation
    // callbacks are typed against that contract (it exposes id + sellerId,
    // which is all navigation needs here).
    onPressItem: (item: DiscoveryListingSummary) =>
      openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, sourceSurface: 'SearchScreen' }),
    onPressSeller: (item: DiscoveryListingSummary) => openProfile(navigation, item.sellerId, currentUser?.id),
    onMessageSeller: async (item: DiscoveryListingSummary) => {
      try {
        const conversation = await createDmConversationOnApi({
          recipientUserId: item.sellerId,
          itemId: item.id,
        });
        upsertConversation(conversation);
        navigation.navigate('Chat', {
          conversationId: conversation.id,
          partnerUserId: item.sellerId,
          itemId: item.id,
        });
      } catch {
        // Silent fail — user can retry from product detail
      }
    },
    onBrowseCategories: () => navigation.navigate('Browse', { categoryId: 'all', title: 'Browse' }),
    // Quick-save: bookmark button on each discovery tile (quick-save
    // pattern). The store owns the saved state; the tile reflects it.
    onToggleSave: handleQuickSave,
    // "File to board" tier — long-press the tile bookmark to choose a
    // collection. Collections are account-backed, so this is gated.
    onItemSaveLongPress: handleSaveLongPress,
    isSavedListing: (listingId: string) => isSavedProduct(listingId) };

  const renderScene = (tab: ExploreTab) => {
    // Each scene is isolated behind a per-scene error boundary so a render
    // crash in one tab (e.g. malformed media in a masonry cell) shows a
    // recoverable error state instead of blanking the whole Explore tab.
    switch (tab) {
      case 'discover':
        return (
          <ScreenErrorBoundary screenName="Explore.Discover">
            <DiscoverScene {...discoverProps} />
          </ScreenErrorBoundary>
        );
      case 'pulse':
        return (
          <ScreenErrorBoundary screenName="Explore.Pulse">
            <PulseScene />
          </ScreenErrorBoundary>
        );
      case 'looks':
        return (
          <ScreenErrorBoundary screenName="Explore.Looks">
            <LooksScene />
          </ScreenErrorBoundary>
        );
    }
  };

  return (
    <SafeAreaView testID="search-screen" style={styles.container} edges={['top']}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />

      {/* -- Search Bar (real inline input with autocomplete) -- */}
      <View
        style={styles.searchRow}
        onLayout={({ nativeEvent: { layout } }) => {
          setSearchRowBottom(layout.y + layout.height);
        }}
      >
        <AppSearchBar
          ref={searchInputRef}
          value={searchQuery}
          onChangeText={setSearchQuery}
          onClear={() => setSearchQuery('')}
          placeholder="Search items, brands and people"
          onCameraPress={() => navigation.navigate('VisualSearch')}
          inputProps={{
            // Search is this surface's primary intent — the keyboard is
            // ready on mount (Instagram/Depop search-tab behaviour).
            // autoFocus fires once on mount, not on re-focus, so returning
            // from a detail screen doesn't re-pop the keyboard.
            autoFocus: true,
            onFocus: () => setIsSearchFocused(true),
            onSubmitEditing: () => submitSearch(searchQuery),
            returnKeyType: 'search',
          }}
          containerStyle={{ flex: 1 }}
        />
        <Pressable
          onPress={() => navigation.navigate('Filter', { categoryId: 'search', title: 'Search' })}
          style={styles.filterButton}
          accessibilityRole="button"
          accessibilityLabel={activeFilterCount > 0 ? `Filters, ${activeFilterCount} active` : 'Filters'}
          accessibilityHint="Opens search filters"
          hitSlop={8}
        >
          <AppIcon name="options-outline" size={IconSize.md} color={activeFilterCount > 0 ? 'brand' : 'textPrimary'} accessible={false} />
          {activeFilterCount > 0 && (
            <View style={styles.filterBadge}>
              <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
            </View>
          )}
        </Pressable>
      </View>

      {/* Autocomplete overlay — covers scene content while the search is
          focused AND there is something to show. A typed query always has
          content (the "Search for X" submit row); an empty query needs at
          least one section. When nothing exists, the overlay is not mounted
          so the scene stays visible instead of blanking to a white surface. */}
      {isSearchFocused && autocompleteHasContent && searchRowBottom > 0 && (
        <View style={[styles.autocompleteOverlay, { top: searchRowBottom }]}>
          <View style={styles.autocompleteDropdown}>
            <SearchAutocomplete
              query={searchQuery}
              visible={isSearchFocused}
              trending={trendingSearches}
              categories={popularCategories}
              recent={recentSearches}
              userId={currentUser?.id}
              onSelect={(suggestion) => {
                const query: string = 'query' in suggestion && suggestion.query
                  ? String(suggestion.query)
                  : ('label' in suggestion ? String(suggestion.label) : '');
                submitSearch(query);
              }}
              onClearRecent={() => {
                clearRecentSearches(currentUser?.id)
                  .then(() => setRecentSearches([]))
                  .catch(() => undefined);
              }}
            />
          </View>
          <Pressable
            style={{ flex: 1 }}
            onPress={() => { setIsSearchFocused(false); searchInputRef.current?.blur(); Keyboard.dismiss(); }}
            accessibilityRole="button"
            accessibilityLabel="Dismiss search"
          />
        </View>
      )}

      {/* -- Offline banner (global concern, fixed at top) -- */}
      <OfflineBanner onRetry={() => void handleRefresh()} />

      {/* -- Sync Error Banner (global listings-sync concern) -- */}
      {lastError ? (
        <SyncRetryBanner
          message="Sync is unavailable. Showing cached items."
          onRetry={() => void handleRefresh()}
          isRetrying={isSyncing || refreshing}
          telemetryContext="explore_sync"
          containerStyle={styles.syncRetryBanner}
        />
      ) : null}

      {/* -- Discovery mode navigation (sticky) -- */}
      <DiscoveryModeNav
        activeMode={activeTab}
        onModeChange={handleTabChange}
        onRepeatTap={() => void handleRefresh()}
      />

      {/* -- Active scene — each tab owns its own scroll surface.
            Scenes stay mounted once visited so scroll position is
            preserved across tab switches; inactive scenes are hidden. -- */}
      <View style={styles.sceneHost}>
        {(['discover', 'pulse', 'looks'] as ExploreTab[]).map((tab) => {
          if (!loadedTabs.has(tab)) return null;
          const isActive = tab === activeTab;
          return (
            <View
              key={tab}
              style={[styles.sceneHost, { display: isActive ? 'flex' : 'none' }]}
              pointerEvents={isActive ? 'auto' : 'none'}
            >
              {renderScene(tab)}
            </View>
          );
        })}
      </View>

      {/* ── Save-to-collection picker — long-press a tile bookmark ── */}
      <SaveToCollectionModal
        visible={savePickerItemId !== null}
        itemId={savePickerItemId ?? ''}
        onClose={closeSavePicker}
      />
    </SafeAreaView>
  );
}
