import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  Modal,
  Pressable,
  AppState,
  Platform,
  useWindowDimensions } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { AnimatedPressable } from '../components/AnimatedPressable';
import {
  useSharedValue,
  useAnimatedScrollHandler,
  interpolate,
  Extrapolation,
  withTiming } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';

// Typography simplified - using direct font names
import { fetchLooksFromApi } from '../services/looksApi';
import { useNavigation, useScrollToTop, useFocusEffect, useIsFocused } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore, useIsGuest } from '../store/useStore';
import { useTabScroll } from '../context/TabScrollContext';
// Phase 3: Removed AnimatedBadge (badge clutter reduced)
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useHaptic } from '../hooks/useHaptic';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useMotionConfig } from '../hooks/useMotionConfig';
import { useWindowGutter } from '../hooks/useBreakpoint';
import { Motion } from '../theme/motionTokens';
import { useBackendData } from '../context/BackendDataContext';
import { MediaPreview as CanonicalMediaPreview } from '../components/MediaPreview';
import { useViewabilityPlayback } from '../hooks/useViewabilityPlayback';
// Phase 3: Removed SyncStatusPill (status indicator clutter reduced)
import { useConnectivity } from '../hooks/useConnectivity';
import { toHomeDiscoveryItemVM, type HomeDiscoveryItemVM } from '../presentation/homeDiscoveryViewModel';
import { preloadCriticalImages } from '../utils/imagePreloader';
import { AppButton } from '../components/ui/AppButton';
import { ChromeGeometry, Space, Control, Radius, FontFamily, FeedLayout } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { appStorage } from '../storage/mmkv';
import { RadiusRoleValue } from '../theme/surfaceRadiusRules';
import { ProductAnalytics } from '../platform/product/productAnalytics';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useFollowingFeed } from '../hooks/useFollowingFeed';
import { useForYouFeed } from '../hooks/useForYouFeed';
import { useHomeFeedScrollRestoration } from '../hooks/useHomeFeedScrollRestoration';
import { useRecommendationImpressions } from '../hooks/useRecommendationImpressions';
import { reportRapidSkip } from '../platform/product/engagementSignals';
import { useFeatureFlag } from '../analytics';
import { useVisuallyComplete } from '../performance/visuallyComplete';
import { useDynamicAlgorithmSignals } from '../hooks/useDynamicAlgorithmSignals';
import { matchesSignal, type DynamicSignalChip } from '../services/algorithmicSignalsService';
import { HomeHeader } from '../components/home/HomeHeader';
import { PostingIndicator } from '../creator/publish/PostingIndicator';
import { HomeMasonryFeed, type FeedDataItem, type LookFeedMarker, extractFeedImageUri, isLookItem, isLookMarker, isSupportMarker } from '../components/home/HomeMasonryFeed';
import { resolveCachedImageSourceUri } from '../components/CachedImage';
import { HomeFeedFooter } from '../components/home/HomeFeedFooter';
import { composeHomeFeed, firstViewableHomeClip, mergeFeedByRecency, toHomeLookItemVM } from '../presentation/homeFeedComposition';
import { isEditorialIndex, toEditorialTile } from '../components/home/homeFeedEditorial';
import { HomeSupportingRails, NO_RECENT_ENTRIES, NO_EVERGREEN_CATEGORIES } from '../components/home/HomeSupportingRails';
import { HomeAuctionsRail } from '../components/home/HomeAuctionsRail';
import { fetchEvergreen, type EvergreenCategory } from '../services/evergreenApi';
import { useRecentlyViewedListings, useRecentlyViewedServerSync } from '../hooks/useRecentlyViewed';
import { HomeFeedHeader, type FeedMode } from '../components/home/HomeFeedHeader';
import { SecurityNudgeRow } from '../components/home/SecurityNudgeRow';
import { HomeResumeBanner } from '../components/home/HomeResumeBanner';
import { HomeGreetingHeader } from '../components/home/HomeGreetingHeader';
import { FeedHideReasonSheet } from '../components/home/FeedHideReasonSheet';
import { FeedHideToast } from '../components/home/FeedHideToast';
import { FeedOverlayPills } from '../components/home/FeedOverlayPills';
import { FeedSignalSheet } from '../components/home/FeedSignalSheet';
import { applyHiddenFilter, addHiddenId, removeHiddenId } from '../components/home/feedHideModel';
import {
  hideFeedItem,
  undoFeedHide,
  type FeedHideReason,
  type FeedHideTarget } from '../services/hideFeedbackApi';
import type { FeedbackActor, FeedbackAttribution } from '../services/recommendationFeedbackApi';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useCommandPaletteStore } from '../hooks/useCommandPalette';

// Lazy-load the monitoring module at call time to avoid circular import
// issues where the static binding may be undefined during initial module
// evaluation.
function safeMarkInteractive(attributes: Record<string, string | number | boolean | null | undefined> | undefined): void {
  try {
    // Use a dynamic require to bypass the static import binding which may
    // be undefined due to circular dependency resolution order.
    const mod = require('../platform/monitoring');
    if (mod && typeof mod.markInteractive === 'function') {
      mod.markInteractive(attributes);
    }
  } catch {
    // Observability must never crash the app.
  }
}

type NavT = NativeStackNavigationProp<RootStackParamList>;

// Posters rail was moved off Home (it renders at the top of the Inbox).
const NO_POSTER_STORIES: never[] = [];

/**
 * Background freshness fallback for the home feed. The feed's PRIMARY
 * freshness mechanism is focus-time refetch (useFocusEffect) plus realtime
 * listing events; this interval only covers the gap while the app sits in
 * the foreground with no events — it is leak-free (cleared on unmount) and
 * AppState-gated (never fires in background). Named so the interval is a
 * decision on the record, not an unnamed magic number.
 */
const HOME_SILENT_REFRESH_INTERVAL_MS = 55_000;

export default function HomeScreen() {
  const { colors, isDark } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NavT>();
  const isFocused = useIsFocused();
  // Home is nested HomeStack → BottomTabs → RootStack. Global overlays are
  // owned by RootStack and must not be dispatched into the tab-local stack.
  const rootNavigation = navigation
    .getParent()
    ?.getParent<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const notificationCount = useStore((state) => state.notificationCount);
  const cartCount = useStore((state) => state.cartItems.length);
  const isGuest = useIsGuest();
  const currentUser = useStore((state) => state.currentUser);
  const { formatFromFiat, currencyCode } = useFormattedPrice();
  const { t } = useAppTranslation('feed');
  // Second namespace for the one piece of palette chrome this screen owns:
  // the localized name of the long-press action on the search button.
  const { t: tp } = useAppTranslation('commandPalette');
  // The peek overlay is the Home surface's own quick-preview composition, so its
  // copy belongs to the Home namespace the screen's header and rails already read.
  const { t: th } = useAppTranslation('home');
  const openCommandPalette = useCommandPaletteStore((s) => s.open);
  const haptic = useHaptic();
  const reducedMotionEnabled = useReducedMotion();
  const { spring } = useMotionConfig();
  const { listings, isSyncing, lastError, refreshListings } = useBackendData();
  const followingFeed = useFollowingFeed();
  const forYouFeed = useForYouFeed();
  const { isOffline } = useConnectivity();
  // Visit-scoped readiness: 'mounted' fires on focus; completion is derived
  // only after the milestones reported below all land.
  const reportReady = useVisuallyComplete('Home');

  // Feature flags — additive enhancements gated by PostHog. Both default to
  // false (current behaviour) when PostHog is not configured.
  // - live_shopping_enabled: shows a Live shopping badge in the header.
  const liveShoppingEnabled = useFeatureFlag('live_shopping_enabled');

  const [refreshing, setRefreshing] = React.useState(false);
  const [peekItem, setPeekItem] = React.useState<HomeDiscoveryItemVM | null>(null);
  const [newListingIds, setNewListingIds] = React.useState<Set<string>>(() => new Set());
  // ── Feed hide flow (Pinterest parity, evidence doc 116 E10–E12) ──
  // Tile affordance → reason sheet → item removed from the resident feed
  // data + affirmation toast with Undo / "Tune your feed". `hiddenIds` is
  // the session-scoped hide ledger; deleting an id restores the tile at
  // its previous position because the underlying serve data is untouched.
  const [hideSheetItem, setHideSheetItem] = React.useState<HomeDiscoveryItemVM | null>(null);
  // Interest-filter sheet visibility. Owned by the screen (not the list
  // header) so the overlay survives the header scrolling out of the window.
  const [signalSheetOpen, setSignalSheetOpen] = React.useState(false);
  const [hiddenIds, setHiddenIds] = React.useState<Set<string>>(() => new Set());
  const [hideToast, setHideToast] = React.useState<{
    item: HomeDiscoveryItemVM;
    actor: FeedbackActor;
    guest: boolean;
  } | null>(null);
  // Persist feed mode across sessions via MMKV so the user's last-used
  // feed view (For you / Following) is restored on app launch.
  const [feedMode, setFeedModeState] = React.useState<FeedMode>(() => {
    try {
      const stored = appStorage.getString('home.feedMode');
      if (stored === 'foryou' || stored === 'following') {
        return stored;
      }
    } catch {}
    return 'foryou';
  });
  const setFeedMode = React.useCallback((mode: FeedMode) => {
    setFeedModeState(mode);
    try { appStorage.set('home.feedMode', mode); } catch {}
  }, []);
  const {
    signals: dynamicSignals,
    activeSignal: selectedSignalChip,
    selectSignal: handleSelectSignalChip,
    isPersonalized: hasPersonalizedSignals,
  } = useDynamicAlgorithmSignals({
    surface: 'home',
    // Chips derive from the slate this screen already fetched. Without this the
    // hook opened its own feed — a second serve per Home visit with its own random
    // session id, which double-counted every impression.
    recommendationItemsSource: React.useCallback(() => forYouFeed.items, [forYouFeed.items]),
  });

  const [isForeground, setIsForeground] = React.useState(() => AppState.currentState === 'active');
  const {
    activeKey: activePlaybackKey,
    viewabilityConfig: playbackViewabilityConfig,
    setCandidateKey: setPlaybackCandidate,
    reset: resetPlayback } = useViewabilityPlayback(
    isFocused && isForeground && !reducedMotionEnabled && !peekItem && !hideSheetItem,
  );

  const {
    onViewableItemsChanged: onImpressionViewableItemsChanged,
    reset: resetImpressions } = useRecommendationImpressions(
    React.useCallback(
      (entries) => void forYouFeed.confirmImpressions(entries),
      [forYouFeed.confirmImpressions],
    ),
    // A listing scrolled through without a second of attention is a real
    // negative signal the ranking contract consumes — attributed to the serve
    // that produced it. The verdict itself was measured by the visibility
    // machinery above; this only persists it.
    React.useCallback(
      (listingId, dwellMs) => void reportRapidSkip(
        listingId,
        { surface: 'home', resolveRequestId: forYouFeed.resolveServeRequestId },
        dwellMs,
      ),
      [forYouFeed.resolveServeRequestId],
    ),
  );

  React.useEffect(() => {
    resetImpressions();
  }, [forYouFeed.requestId, resetImpressions]);

  const scrollY = useSharedValue(0);
  const lastScrollY = useSharedValue(0);
  // Crossfade opacity for feed content on tab switch (120ms = Motion.duration.fast).
  const feedOpacity = useSharedValue(1);
  const { tabBarVisible } = useTabScroll();
  const scrollRef = React.useRef<any>(null);
  const knownListingIdsRef = React.useRef<Set<string>>(new Set());
  const seededKnownListingIdsRef = React.useRef(false);
  const refreshTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPrefetchedIndexRef = React.useRef(-1);

  const headerExpandedHeight = React.useMemo(() => FeedLayout.headerExpanded + insets.top, [insets.top]);
  const headerCollapsedHeight = React.useMemo(() => FeedLayout.headerCollapsed + insets.top, [insets.top]);

  // Spring-driven header height — settles towards the scroll-derived target
  // with physics instead of tracking it linearly. This gives the collapse a
  // natural, flagship feel (AGENTS.md §4 motion language) while still snapping
  // to the expanded/collapsed edges via the spring's damping.
  const headerHeightSV = useSharedValue(headerExpandedHeight);

  useScrollToTop(scrollRef);

  const animatedScrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollY.value = e.contentOffset.y;

      // Direct shared value assignment — continuous scroll motion should
      // use interpolation, not springs. Springs on continuously changing
      // values create lag and jank (AGENTS.md P1-UI-3).
      headerHeightSV.value = interpolate(
        e.contentOffset.y,
        [0, 120],
        [headerExpandedHeight, headerCollapsedHeight],
        Extrapolation.CLAMP,
      );

      if (e.contentOffset.y > lastScrollY.value + 5 && e.contentOffset.y > 80) {
        tabBarVisible.value = false;
      } else if (e.contentOffset.y < lastScrollY.value - 5 || e.contentOffset.y <= 0) {
        tabBarVisible.value = true;
      }

      lastScrollY.value = e.contentOffset.y;
    } });

  // Web fallback: plain JS scroll handler (Reanimated worklets not supported
  // on web with createAnimatedComponent). LIST_RENDERING_POLICY.md §2.5.
  const webScrollHandler = React.useCallback((e: { nativeEvent: { contentOffset: { y: number } } }) => {
    const offsetY = e.nativeEvent.contentOffset.y;
    scrollY.value = offsetY;

    const targetHeight = interpolate(
      offsetY,
      [0, 120],
      [headerExpandedHeight, headerCollapsedHeight],
      Extrapolation.CLAMP,
    );
    headerHeightSV.value = targetHeight;

    if (offsetY > lastScrollY.value + 5 && offsetY > 80) {
      tabBarVisible.value = false;
    } else if (offsetY < lastScrollY.value - 5 || offsetY <= 0) {
      tabBarVisible.value = true;
    }

    lastScrollY.value = offsetY;
  }, [scrollY, headerHeightSV, headerExpandedHeight, headerCollapsedHeight, lastScrollY, tabBarVisible]);

  const scrollHandler = Platform.OS === 'web' ? webScrollHandler : animatedScrollHandler;

  React.useEffect(() => {
    if (!seededKnownListingIdsRef.current) {
      if (listings.length === 0) {
        return;
      }

      knownListingIdsRef.current = new Set(listings.map((listing) => listing.id));
      seededKnownListingIdsRef.current = true;
      return;
    }

    const unseenListingIds = listings
      .map((listing) => listing.id)
      .filter((listingId) => !knownListingIdsRef.current.has(listingId));

    if (unseenListingIds.length === 0) {
      return;
    }

    setNewListingIds((previous) => {
      const merged = new Set(previous);
      unseenListingIds.forEach((id) => merged.add(id));
      return merged;
    });
  }, [listings]);

  React.useEffect(() => {
    let pollingTimer: ReturnType<typeof setInterval> | null = null;

    const runSilentRefresh = () => {
      if (refreshing) {
        return;
      }

      void refreshListings();
    };

    pollingTimer = setInterval(() => {
      if (AppState.currentState === 'active') {
        runSilentRefresh();
      }
    }, HOME_SILENT_REFRESH_INTERVAL_MS);

    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      setIsForeground(nextState === 'active');
      if (nextState === 'active') {
        runSilentRefresh();
      }
    });

    return () => {
      if (pollingTimer) {
        clearInterval(pollingTimer);
      }
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
      appStateSubscription.remove();
    };
  }, [refreshListings, refreshing]);

  const acknowledgeNewListings = React.useCallback(() => {
    setNewListingIds((previous) => {
      if (previous.size === 0) {
        return previous;
      }

      previous.forEach((id) => {
        knownListingIdsRef.current.add(id);
      });

      return new Set();
    });

    // FlashList exposes scrollToOffset rather than ScrollView's scrollTo.
    scrollRef.current?.scrollToOffset?.({ offset: 0, animated: true });
  }, [scrollRef]);

  /** Floor for the pull indicator: a cache-hit refresh should still read as
   *  a refresh rather than a flicker. Never a ceiling — see handleRefresh. */
  const REFRESH_MIN_INDICATOR_MS = 320;

  const handleRefresh = async () => {
    // Pull haptic owned by AppRefreshControl — fires once per gesture.
    setRefreshing(true);
    const startedAt = Date.now();
    try {
      // A pull refreshes three independent reads. `allSettled` is the honest
      // combinator here: one feed failing must not cancel the other two, and
      // the indicator must not clear while any of them is still in flight.
      // The previous implementation awaited only the listings sync and then
      // cleared the spinner on a 380ms timer, so on a slow connection the
      // control declared the feed fresh before the network had answered.
      await Promise.allSettled([
        refreshListings(),
        followingFeed.refresh(),
        forYouFeed.refresh(),
      ]);
      loadFeedLooks();
      acknowledgeNewListings();
    } finally {
      const remaining = Math.max(0, REFRESH_MIN_INDICATOR_MS - (Date.now() - startedAt));
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => {
        refreshTimerRef.current = null;
        setRefreshing(false);
      }, remaining);
    }
  };

  // Poster stories are intentionally absent from Home — the rail lives at
  // the top of the Inbox (messages surface), not in the product feed.
  const recentlyViewed = useRecentlyViewedListings();
  // Cross-device history seeds this rail once per signed-in session
  // (per-user guard; guests pay nothing for it, failures degrade to the
  // device-local rail).
  useRecentlyViewedServerSync(currentUser?.id);
  const hasRecentHistory = !isGuest && !recentlyViewed.isLoading && recentlyViewed.entries.length > 0;
  // The evergreen department aggregate (GET /feed/evergreen) — the home's
  // zero-intent entry block. Fetched once per mount like the feed looks;
  // a failure leaves the rail absent rather than surfacing an error (the
  // aggregate is enrichment, not core to the commerce feed). Its presence
  // opens the support marker even for an account with no history — the
  // rail earns its slot on its own.
  const [evergreenCategories, setEvergreenCategories] = React.useState<EvergreenCategory[]>(NO_EVERGREEN_CATEGORIES);
  React.useEffect(() => {
    let mounted = true;
    fetchEvergreen()
      .then((payload) => {
        if (mounted && payload && payload.categories.length > 0) {
          setEvergreenCategories(payload.categories);
        }
      })
      .catch(() => { /* silent fail — the evergreen block is optional enrichment */ });
    return () => { mounted = false; };
  }, []);
  const hasSupportingContent = hasRecentHistory || evergreenCategories.length > 0;
  // What this account may be shown: a guest has no history, and a list still
  // being read from storage is not yet a history. Which rails to draw, and in
  // what order, is the row's own decision — components/home/HomeSupportingRails.
  const recentEntriesToShow = React.useMemo(
    () => (isGuest || recentlyViewed.isLoading ? NO_RECENT_ENTRIES : recentlyViewed.entries),
    [isGuest, recentlyViewed.isLoading, recentlyViewed.entries],
  );
  const supportingContent = React.useMemo(
    () => (
      <>
        <HomeSupportingRails
          stories={NO_POSTER_STORIES}
          storiesLoading={false}
          recentEntries={recentEntriesToShow}
          onClearRecentEntries={recentlyViewed.clear}
          evergreenCategories={evergreenCategories}
        />
        {/* Live-market entry: the server's closing-soon auction projection,
            absent when the market has nothing to show (the rail gates itself). */}
        <HomeAuctionsRail />
      </>
    ),
    [recentEntriesToShow, recentlyViewed.clear, evergreenCategories],
  );
  // Looks fetched for the feed interruption rail. Optional enrichment — a
  // fetch failure silently leaves the feed without a Looks rail rather than
  // surfacing an error (looks are not core to the commerce feed).
  const [feedLooks, setFeedLooks] = React.useState<LookFeedMarker['looks']>([]);

  const loadFeedLooks = React.useCallback(() => {
    let mounted = true;
    // Fetch looks for feed interruption — published public looks only.
    fetchLooksFromApi({ status: 'published', sort: 'foryou', limit: 6 })
      .then((res) => {
        if (!mounted) return;
        const lookItems = res.items.map((l) => ({
          id: l.id,
          // Rail tiles are still images — video looks must use the poster,
          // not the m3u8 playback URL.
          mediaUri: l.mediaType === 'video' ? (l.posterUrl ?? l.mediaUrl) : l.mediaUrl,
          title: l.title,
          sellerUsername: l.creator.username ?? undefined,
          sellerAvatar: l.creator.avatar ?? undefined,
          taggedCount: l.tags?.length ?? 0,
          // Progressive first paint — the rail shows the blurhash frame
          // instead of blank grey while the cover decodes, and the crop
          // keeps its authored focal point (same treatment the discovery
          // grid ships).
          blurhash: l.blurhash ?? undefined,
          focalPoint: l.focalPoint ?? null }));
        setFeedLooks(lookItems);
      })
      .catch(() => { /* silent fail — looks are optional enrichment */ });
    return () => { mounted = false; };
  }, []);

  React.useEffect(() => {
    const cleanup = loadFeedLooks();
    return cleanup;
  }, [loadFeedLooks]);

  // Refetch looks on focus so newly published content appears in the feed
  // without requiring a manual pull-to-refresh. Poster stories refetch on
  // focus inside usePosterStories.
  useFocusEffect(
    React.useCallback(() => {
      loadFeedLooks();
    }, [loadFeedLooks]),
  );

  // Skeleton belongs only to the empty first-load state. A background sync
  // (55s poll, app-resume, pull-to-refresh) must never collapse an already
  // populated feed into skeleton — content stays visible while fresh data
  // loads underneath (F-home-skeleton).
  const showFeedLoadingSkeleton = isSyncing && !lastError && forYouFeed.listings.length === 0 && followingFeed.listings.length === 0;

  // Window-size page gutter (eBay EBAY-003): the feed's edge rail widens
  // with the window class — 16pt keyline on compact, 32/48 on medium/
  // expanded. The content-container inset is the edge minus the per-cell
  // pad (Space.xs), the same split gridContentInset/gridEdgeMargin encode
  // for the compact rail.
  const windowGutter = useWindowGutter();
  const feedGridInset = windowGutter - Space.xs;

  const gridTileWidth = React.useMemo(
    // Feed geometry (FeedLayout): tile width = (width − 2×edge rails −
    // (columns−1) gutters) / columns — the published formula (wave-34 item
    // 4). Columns come from the same ladder HomeMasonryFeed renders with;
    // the edge rail is the window gutter resolved above.
    () => FeedLayout.tileWidth(windowWidth, FeedLayout.columnsFor(windowWidth), windowGutter),
    [windowWidth, windowGutter],
  );
  // The loading skeleton reserves this same column count, so first paint and
  // loaded content share one geometry (wide windows previously jumped from a
  // hard-coded 2-column skeleton to 3-5 real columns).
  const gridColumns = React.useMemo(() => FeedLayout.columnsFor(windowWidth), [windowWidth]);

  const savedProducts = useStore((state) => state.savedProducts);

  // Followed seller IDs for context derivation (followed_seller badge on cards)
  const followedSellerIdsSet = React.useMemo(
    () => new Set(followingFeed.followingUsers.map((u) => u.id)),
    [followingFeed.followingUsers],
  );

  // Phase 5: Home discovery view models carry product identity (brand + title)
  // and price below media so the feed reads as visual commerce, not
  // a passive image board. Identity synthesis follows doc 46 precedence.
  //
  // Editorial rhythm (components/home/homeFeedEditorial — the single source
  // of truth shared with the masonry and the loading skeleton): index 0 opens
  // as the full-span hero, the dominant object above the fold; later featured
  // breaks follow the varied 6–10 block rhythm so the grid never reads as a
  // uniform card field. The hero is a composition decision over the serve's
  // own top unit — nothing is invented or reordered to fill the slot.

  // Within-page dedupe helper — serves can repeat an id across sources;
  // a duplicated listing must never render twice in the grid.
  const dedupeListings = React.useCallback(
    <T extends { id: string }>(items: T[]): T[] => {
      const seen = new Set<string>();
      return items.filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });
    },
    [],
  );

  // Following feed: transform following listings into discovery VMs. The
  // editorial rhythm is counted over the listing tiles alone — the hero and
  // featured cadence stay a product rhythm, applied here before the looks
  // lane interleaves below.
  const followingListingExploreData = React.useMemo<HomeDiscoveryItemVM[]>(() => {
    return dedupeListings(followingFeed.listings).map((listing) =>
      toHomeDiscoveryItemVM(listing, {
        isSaved: savedProducts.includes(listing.id),
        currency: currencyCode,
        followedSellerIds: followedSellerIdsSet,
        formatPostageAmount: (gbp) => formatFromFiat(gbp, 'GBP') }),
    ).map((vm, index) => (isEditorialIndex(index) ? toEditorialTile(vm) : vm));
  }, [followingFeed.listings, savedProducts, followedSellerIdsSet, dedupeListings, formatFromFiat]);

  // The Following tab is ONE feed over two sources — the union the backend's
  // /feed/following serves (feed.ts): listings from followed sellers and
  // looks from followed creators (GET /looks?sort=following), interleaved by
  // createdAt DESC. Recency decides, not lane: a followed creator's look
  // competes with a followed seller's listing on freshness, and the feed no
  // longer shows a creator's looks as nothing but their listings. The
  // editorial hero/featured rhythm is untouched (counted above, over the
  // listing tiles), so a look never claims the hero slot.
  const followingExploreData = React.useMemo<FeedDataItem[]>(() => {
    if (followingFeed.looks.length === 0) return followingListingExploreData;
    const createdAtByListingId = new Map(
      followingFeed.listings.map((listing) => [listing.id, listing.createdAt ?? null]),
    );
    return mergeFeedByRecency<FeedDataItem>(
      followingListingExploreData.map((vm) => ({ item: vm, at: createdAtByListingId.get(vm.routeId) ?? null })),
      followingFeed.looks.map((look) => ({ item: toHomeLookItemVM(look), at: look.createdAt ?? null })),
    );
  }, [followingListingExploreData, followingFeed.listings, followingFeed.looks]);

  // For You feed: transform personalised recommendations into discovery VMs
  const forYouExploreData = React.useMemo<HomeDiscoveryItemVM[]>(() => {
    return dedupeListings(forYouFeed.listings).map((listing) =>
      toHomeDiscoveryItemVM(listing, {
        isSaved: savedProducts.includes(listing.id),
        currency: currencyCode,
        followedSellerIds: followedSellerIdsSet,
        formatPostageAmount: (gbp) => formatFromFiat(gbp, 'GBP') }),
    ).map((vm, index) => (isEditorialIndex(index) ? toEditorialTile(vm) : vm));
  }, [forYouFeed.listings, savedProducts, followedSellerIdsSet, dedupeListings, formatFromFiat]);

  // For You mode uses personalised recommendations. When the feed is empty
  // or errored, we do NOT silently substitute general listings. The empty/
  // error state renders an honest message and the user can pull to refresh
  // or browse all via the Explore tab.
  const effectiveForYouData = forYouFeed.listings.length > 0 ? forYouExploreData : [];
  const forYouIsEmpty = feedMode === 'foryou' && !forYouFeed.isLoading && !forYouFeed.isRefreshing && forYouFeed.listings.length === 0;
  const forYouHasError = feedMode === 'foryou' && forYouFeed.error !== null && forYouFeed.listings.length === 0;
  const forYouIsDegraded = feedMode === 'foryou' && forYouFeed.serveMode === 'degraded_baseline' && forYouFeed.listings.length > 0;

  // Base feed data switches between Following and For You feeds. The
  // Following lane carries listing tiles and single-look tiles; For You stays
  // the listing serve.
  const baseFeedData = React.useMemo<FeedDataItem[]>(() => {
    if (feedMode === 'following') {
      return followingExploreData;
    }
    return effectiveForYouData;
  }, [feedMode, followingExploreData, effectiveForYouData]);

  // G2: Apply dynamic quick signal filtering to the base feed data.
  const activeFeedData = React.useMemo(() => {
    if (selectedSignalChip.filterKey === 'all') return baseFeedData;
    return baseFeedData.filter((item) => matchesSignal(item, selectedSignalChip));
  }, [baseFeedData, selectedSignalChip]);

  const handleSelectSignal = React.useCallback(
    (signal: DynamicSignalChip) => {
      haptic.selection();
      handleSelectSignalChip(signal);
    },
    [handleSelectSignalChip, haptic]
  );

  const showFollowingLoading = feedMode === 'following' && followingFeed.isLoading && !followingFeed.isRefreshing;
  const showFollowingRefreshing = feedMode === 'following' && followingFeed.isRefreshing;
  const showForYouLoading = feedMode === 'foryou' && forYouFeed.isLoading && !forYouFeed.isRefreshing && forYouFeed.listings.length === 0;

  // Readiness milestones: 'data-ready' once feed data has actually resolved
  // (listings arrived, an error surfaced, or the first sync that ran has
  // settled), 'interaction-ready' alongside it since the feed's controls are
  // usable once content or an honest terminal state is on screen. Neither
  // fires on mount alone — the loading flags start false, so we only treat
  // a sync as settled after one has actually begun.
  const feedSyncBeganRef = React.useRef(false);
  React.useEffect(() => {
    if (isSyncing || forYouFeed.isLoading || followingFeed.isLoading) {
      feedSyncBeganRef.current = true;
    }
    const feedResolved =
      listings.length > 0
      || forYouFeed.listings.length > 0
      || Boolean(lastError)
      || Boolean(forYouFeed.error)
      || Boolean(followingFeed.error);
    const syncSettled =
      feedSyncBeganRef.current && !isSyncing && !forYouFeed.isLoading && !followingFeed.isLoading;
    if (feedResolved || syncSettled) {
      reportReady('data-ready');
      reportReady('interaction-ready');
    }
  }, [
    isSyncing,
    lastError,
    listings.length,
    forYouFeed.isLoading,
    forYouFeed.listings.length,
    forYouFeed.error,
    followingFeed.isLoading,
    followingFeed.error,
    reportReady,
  ]);

  // Posters rail injected into the feed after 4 items (2 rows in 2-column
  // grid) so the first viewport shows header + tabs + media — nothing else.
  // Posters rail renders in the ListHeaderComponent (above the grid) so it
  // is visible in the first viewport — aligned with 2026
  // story-tray placement. The rail is a compact horizontal scroll that does
  // not displace the first media row significantly.
  // Looks rail injected as a full-span item further down the feed to create
  // an authored interruption (~6 rows of products) so the feed reads as
  // curated rhythm rather than a flat product list.
  const feedGridData = React.useMemo<FeedDataItem[]>(() => {
    if (showFeedLoadingSkeleton || showFollowingLoading || showForYouLoading) return [];
    if (activeFeedData.length === 0) return [];
    // The resolved ladder count travels with the composition: full-span
    // markers (support rail, looks break) are parity-checked against the
    // live column count so they never strand a half row beside the hero.
    return composeHomeFeed(applyHiddenFilter([...activeFeedData], hiddenIds), feedLooks, hasSupportingContent, gridColumns);
  }, [hasSupportingContent, activeFeedData, feedLooks, hiddenIds, showFeedLoadingSkeleton, showFollowingLoading, showForYouLoading, gridColumns]);

  const feedScroll = useHomeFeedScrollRestoration({
    feedMode,
    ownerId: currentUser?.id ?? 'guest',
    refinementKey: selectedSignalChip.filterKey,
    data: feedGridData,
    listRef: scrollRef,
  });
  const captureFeedPosition = feedScroll.captureCurrentPosition;
  const handleFeedModeChange = React.useCallback((mode: FeedMode) => {
    if (mode === feedMode) return;
    // Preserve the outgoing lane at the moment of intent, then restore the
    // other lane by its visible media anchor after the same list receives its
    // data. This avoids carrying one tab's deep offset into another feed.
    captureFeedPosition(scrollY.value);
    setFeedMode(mode);
  }, [feedMode, captureFeedPosition, scrollY, setFeedMode]);

  // An active signal chip that filters the loaded feed to zero is a filter
  // outcome, not an empty feed — the header names the chip and offers the
  // one-tap recovery instead of the generic "no drops" state.
  const allFeedSignal = React.useMemo(
    () => dynamicSignals.find((signal) => signal.filterKey === 'all'),
    [dynamicSignals],
  );
  const feedFilteredEmpty = React.useMemo(
    () => selectedSignalChip.filterKey !== 'all'
      && baseFeedData.length > 0
      && feedGridData.length === 0
      && !showFeedLoadingSkeleton
      && !showFollowingLoading
      && !showForYouLoading,
    [selectedSignalChip.filterKey, baseFeedData.length, feedGridData.length, showFeedLoadingSkeleton, showFollowingLoading, showForYouLoading],
  );
  const handleClearFeedFilter = React.useCallback(() => {
    if (allFeedSignal) handleSelectSignal(allFeedSignal);
  }, [allFeedSignal, handleSelectSignal]);

  // EAS Observe: record TTI once the home feed has real content rendered for
  // the first time. Only the first markInteractive() call across the whole app
  // records the metric, so this is safe to fire on every transition into a
  // populated feed.
  const feedFirstRenderRef = React.useRef(false);
  React.useEffect(() => {
    if (feedFirstRenderRef.current) {
      return;
    }
    if (feedGridData.length > 0) {
      feedFirstRenderRef.current = true;
      safeMarkInteractive({ surface: 'home_feed_first_render', feed_mode: feedMode });
    }
  }, [feedGridData.length, feedMode]);

  // Crossfade the feed content when the active tab changes. The opacity dips
  // to 0 then returns to 1 over Motion.duration.fast (120ms) so the content
  // swap reads as a smooth fade rather than an instant cut. Reduced-motion
  // users get an instant swap (duration 0).
  React.useEffect(() => {
    feedOpacity.value = 0;
    feedOpacity.value = withTiming(1, {
      duration: reducedMotionEnabled ? 0 : Motion.duration.fast });
    // Drop the old candidate when switching feeds or refinements.
    resetPlayback();
    lastPrefetchedIndexRef.current = -1;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedMode, selectedSignalChip.filterKey]);

  // FlashList reports changed indices. Recheck their identities when a
  // refresh, hide or rail insertion replaces what those indices point to.
  // Deferred one frame: recomputing synchronously in the effect races the
  // RecyclerView layout pass for the new data and throws index-out-of-bounds.
  React.useEffect(() => {
    if (!isFocused || !isForeground) return;
    const frame = requestAnimationFrame(() => {
      try {
        scrollRef.current?.recomputeViewableItems?.();
      } catch {
        // Best-effort viewability refresh: FlashList throws index-out-of-bounds
        // when layouts lag a data swap. The next scroll/data event recomputes
        // anyway — never let this take down the feed.
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [feedGridData, feedMode, selectedSignalChip.filterKey, isFocused, isForeground]);

  const closePeek = React.useCallback(() => {
    setPeekItem(null);
  }, []);

  const handleTilePress = React.useCallback((routeId: string | undefined, initialMediaUri?: string) => {
    if (!routeId) return;
    haptic.selection();
    ProductAnalytics.itemView(routeId);
    openProductDetail(navigation, { referenceKind: 'listing', canonicalId: routeId, initialMediaUri, sourceSurface: 'HomeScreen' });
  }, [navigation, haptic]);

  // The Following tab's union lane — a look tile opens its detail, the same
  // destination every other look surface routes to.
  const handleLookTilePress = React.useCallback((lookId: string) => {
    haptic.selection();
    navigation.navigate('LookDetail', { lookId });
  }, [navigation, haptic]);

  const handleTileLongPress = React.useCallback((item: HomeDiscoveryItemVM) => {
    haptic.medium(); // ELEVATED: Medium haptic for long press
    setPeekItem(item);
  }, [haptic]);

  // ── Feed hide flow ──────────────────────────────────────────────────
  // In-cell affordance opens the reason sheet; a reason removes the tile
  // from the resident feed data optimistically and fires the durable
  // hide write (best-effort — guests stay session-local by contract).
  const handleHideTile = React.useCallback((item: HomeDiscoveryItemVM) => {
    haptic.selection();
    setHideSheetItem(item);
  }, [haptic]);

  const handleHideReason = React.useCallback((reason: FeedHideReason) => {
    const item = hideSheetItem;
    if (!item) return;
    setHideSheetItem(null);
    haptic.medium();
    // The write must bind to the account at action time — an account
    // switch inside the undo window must never re-attribute the choice.
    const actor: FeedbackActor = { userId: currentUser?.id ?? null };
    setHiddenIds((prev) => addHiddenId(prev, item.id));
    setHideToast({ item, actor, guest: !actor.userId });
    const target: FeedHideTarget = {
      listingId: item.routeId,
      title: item.identity.primary,
      category: item.category,
    };
    // Real serve attribution when the tile came from the For You serve —
    // Following-mode tiles have no serve context and post unattributed.
    const served = feedMode === 'foryou'
      ? forYouFeed.items.find((vm) => vm.listing.id === item.routeId)
      : undefined;
    const attribution: FeedbackAttribution = {
      surface: 'home',
      requestId: served?.serveRequestId ?? (served ? forYouFeed.requestId : undefined),
      position: served?.position,
      model: served?.model,
      policyVersion: served ? forYouFeed.policyVersion : undefined,
    };
    void hideFeedItem(target, reason, attribution, actor);
  }, [hideSheetItem, haptic, currentUser, feedMode, forYouFeed.items, forYouFeed.requestId, forYouFeed.policyVersion]);

  const handleHideUndo = React.useCallback(() => {
    const toast = hideToast;
    if (!toast) return;
    setHideToast(null);
    haptic.selection();
    setHiddenIds((prev) => removeHiddenId(prev, toast.item.id));
    void undoFeedHide(
      { listingId: toast.item.routeId, title: toast.item.identity.primary },
      toast.actor,
    );
  }, [hideToast, haptic]);

  const handleHideToastDismiss = React.useCallback(() => {
    setHideToast(null);
  }, []);

  // "Tune your feed" — the persistent personalisation entry resolves to
  // the real tuner surface (YourAlgorithm lives on the root stack).
  const handleTuneFeed = React.useCallback(() => {
    haptic.selection();
    (rootNavigation ?? navigation).navigate('YourAlgorithm');
  }, [haptic, rootNavigation, navigation]);

  // ── Long-press "Search image" (O8 / Google Lens–Pinterest parity) ──
  // The peek preview carries a quiet secondary row that seeds the
  // visual-search surface with the tile's own photo. Same seed precedence
  // as the feed prefetch path — a video tile seeds its poster frame (the
  // backend cannot decode an m3u8 stream), an image tile its rendered URI.
  // VisualSearch lives on the RootStack, so dispatch through the root
  // navigator rather than the tab-local Home stack.
  const handlePeekSearchImage = React.useCallback(() => {
    const item = peekItem;
    if (!item) return;
    const seedUri = item.media.posterUri || item.media.uri;
    if (!seedUri) return;
    haptic.selection();
    closePeek();
    (rootNavigation ?? navigation).navigate('VisualSearch', { initialImageUri: seedUri });
  }, [peekItem, closePeek, haptic, rootNavigation, navigation]);

  // One pagination view for whichever tab is on screen. Both Home feeds are
  // now server-windowed: For You pages the ranked recommendation slate, the
  // Following tab pages the server-side join of the account's follows. The two
  // tabs are one surface, so the scroll affordance, the footer and the end
  // marker are decided the same way for both.
  // Two paths on purpose. `loadMore` is what scrolling asks for, and a hook
  // refuses it once the page at that position has already failed; `retryPage`
  // is what the footer's button asks for and always re-issues the cursor the
  // window is holding.
  const feedPagination = React.useMemo(() => (
    feedMode === 'following'
      ? {
        hasMore: followingFeed.hasMore,
        isPaginating: followingFeed.isLoadingMore,
        error: followingFeed.loadMoreError,
        loadMore: () => { void followingFeed.loadNextPage(); },
        retryPage: () => { void followingFeed.retryPage(); },
      }
      : {
        hasMore: forYouFeed.hasMore,
        isPaginating: forYouFeed.isPaginating,
        error: forYouFeed.paginationError,
        loadMore: () => { void forYouFeed.loadNextPage(); },
        retryPage: () => { void forYouFeed.retryPage(); },
      }
  ), [feedMode, followingFeed.hasMore, followingFeed.isLoadingMore, followingFeed.loadMoreError, followingFeed.loadNextPage, followingFeed.retryPage, forYouFeed.hasMore, forYouFeed.isPaginating, forYouFeed.paginationError, forYouFeed.loadNextPage, forYouFeed.retryPage]);

  // Continue the feed that is on screen as the user scrolls toward its end.
  // Each hook refuses to request a page once its cursor is exhausted, so
  // reaching the end never spins on the backend.
  const handleEndReached = React.useCallback(() => {
    if (!feedPagination.hasMore) return;
    feedPagination.loadMore();
  }, [feedPagination]);

  const handleViewableItemsChanged = React.useCallback((info: { changed: import('react-native').ViewToken[]; viewableItems: import('react-native').ViewToken[] }) => {
    if (!isFocused || !isForeground) return;
    setPlaybackCandidate(firstViewableHomeClip(info.viewableItems, feedGridData));
    if (feedMode === 'foryou') onImpressionViewableItemsChanged(info);
    const maxVisibleIndex = info.viewableItems.reduce((max, token) => {
      const idx = typeof token.index === 'number' ? token.index : -1;
      return idx > max ? idx : max;
    }, -1);
    if (maxVisibleIndex < 0 || maxVisibleIndex <= lastPrefetchedIndexRef.current) return;
    lastPrefetchedIndexRef.current = maxVisibleIndex;
    const ahead = feedGridData.slice(maxVisibleIndex + 1, maxVisibleIndex + 11);
    const uris: string[] = [];
    for (const item of ahead) {
      const uri = extractFeedImageUri(item);
      if (!uri) continue;
      if (isSupportMarker(item)) continue;
      if (isLookMarker(item)) {
        // Look units render their URI verbatim — no derivative ladder at this
        // layer — so the raw URI is already the cache key the render reads.
        uris.push(uri);
        continue;
      }
      if (isLookItem(item)) {
        // A look tile's cover is a still (the poster for video) resolved
        // through the CDN ladder at the tile width — looks carry no listing
        // derivative records, so no derivatives are passed.
        uris.push(resolveCachedImageSourceUri(uri, {
          downscaleWidth: Math.round(gridTileWidth),
        }));
        continue;
      }
      // Product tiles render through the derivative/CDN ladder at the grid
      // tile width (HomeDiscoveryCard → CanonicalMediaPreview), so warming
      // the raw URI heats a cache key nothing reads. Resolve the exact
      // delivery URI the renderer will request — the same rule the discovery
      // masonry grid already follows.
      uris.push(resolveCachedImageSourceUri(uri, {
        downscaleWidth: Math.round(gridTileWidth),
        mediaKind: item.media.kind,
        derivatives: item.media.derivatives,
      }));
    }
    if (uris.length > 0) {
      void preloadCriticalImages(uris, { priority: 'normal', cachePolicy: 'disk' });
    }
  }, [isFocused, isForeground, setPlaybackCandidate, onImpressionViewableItemsChanged, feedGridData, feedMode, gridTileWidth]);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />

      <HomeHeader
        scrollY={scrollY}
        headerHeightSV={headerHeightSV}
        isGuest={isGuest}
        notificationCount={notificationCount}
        cartCount={cartCount}
        liveShoppingEnabled={liveShoppingEnabled}
        onSearchLongPress={openCommandPalette}
        searchCommandsA11yLabel={tp('chrome.openLabel')}
      />

      {/* IG background-posting grammar: while a creator publish runs
          with the sheet dismissed, this slim row carries the real
          upload/attempt state — progress, phase label, retry on
          failure — pinned just under the collapsing header. */}
      <PostingIndicator topOffset={headerHeightSV} />

      <HomeMasonryFeed
        ref={scrollRef}
        feedOpacity={feedOpacity}
        data={feedGridData}
        contentContainerStyle={[styles.feedContent, { paddingHorizontal: feedGridInset, paddingTop: headerExpandedHeight }]}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        viewabilityConfig={playbackViewabilityConfig}
        onViewableItemsChanged={handleViewableItemsChanged}
        onEndReached={handleEndReached}
        // Both tabs are windowed feeds that continue as far as their source
        // honestly goes: `handleEndReached` asks for the next page only while
        // the server kept offering a cursor.
        ListHeaderComponent={
          // The header counter-insets the feed content pad so its chrome
          // (tabs, chips, banners, skeleton rail) keeps the 16pt keyline it
          // was authored on — the same edge the tiles now land on.
          <View style={{ marginHorizontal: -feedGridInset }}>
          {/* The post-signup security nudge — one quiet line above the feed
              header, yielding to the first media. Self-gating: renders
              nothing unless this account was freshly created, has no 2FA
              yet, and has not dismissed it. */}
          <SecurityNudgeRow />
          {/* Pinterest's time-of-day greeting header (REA: Pinterest_14.43.0.apk
              home_feed_greeting_header): one quiet line above the feed; the
              community subtitle only on the unfiltered For-you serve. */}
          <HomeGreetingHeader communitySubtitle={feedMode === 'foryou'} />
          {/* Pinterest's pick-up-where-you-left-off banner (REA: Pinterest_14.43.0.apk
              res/layout/home_feed_pick_up_where_you_left_off_banner_view.xml): the
              most recent recorded view, offered above the feed so a returning
              member resumes instead of re-scanning. Self-gating on real history. */}
          <HomeResumeBanner
            entry={hasRecentHistory ? recentEntriesToShow[0] ?? null : null}
            onPress={(entry) => navigation.navigate('ItemDetail', { itemId: entry.id })}
          />
          <HomeFeedHeader
            feedMode={feedMode}
            onFeedModeChange={handleFeedModeChange}
            // The tab badge is a total, and a windowed feed only knows its
            // total once the window closes. While a cursor remains, the honest
            // value is unknown and no number is drawn. The total counts the
            // tab's whole feed — the union of followed sellers' listings and
            // followed creators' looks.
            followingListingCount={
              followingFeed.hasMore || followingFeed.isLoadingMore || followingFeed.loadMoreError
                ? null
                : followingFeed.listings.length + followingFeed.looks.length
            }
            signals={dynamicSignals}
            selectedSignal={selectedSignalChip}
            onSelectSignal={handleSelectSignal}
            newListingCount={newListingIds.size}
            onAcknowledgeNewListings={acknowledgeNewListings}
            isOffline={isOffline}
            hasSyncError={Boolean(lastError)}
            isSyncing={isSyncing}
            isRefreshing={refreshing}
            forYouIsDegraded={forYouIsDegraded}
            onRetry={() => void handleRefresh()}
            showLoadingSkeleton={showFeedLoadingSkeleton}
            showFollowingLoading={showFollowingLoading}
            showForYouLoading={showForYouLoading}
            feedDataLength={feedGridData.length}
            feedFilteredEmpty={feedFilteredEmpty}
            onClearFilter={handleClearFeedFilter}
            followingError={followingFeed.error}
            followingHasNoSellers={followingFeed.membershipKnown && !followingFeed.hasFollowing}
            onFollowingRefresh={() => void followingFeed.refresh()}
            forYouError={forYouFeed.error}
            forYouRefreshError={forYouFeed.refreshError}
            forYouIsEmpty={forYouIsEmpty}
            forYouHasError={forYouHasError}
            onForYouRefresh={() => void forYouFeed.refresh()}
            onBrowse={() => navigation.navigate('Browse', { categoryId: 'all', title: 'Explore' })}
            onOpenSignalSheet={() => setSignalSheetOpen(true)}
            gridTileWidth={gridTileWidth}
            gridColumns={gridColumns}
          />
          </View>
        }
        supportingContent={supportingContent}
        ListFooterComponent={
          // The last row of either tab reflects its real state: a loading-more
          // affordance while a page is in flight, a truthful retry when a page
          // failed (what is already loaded stays put), and an end marker only
          // when the window honestly has nothing more to give.
          feedGridData.length === 0 ? null
            : feedPagination.isPaginating ? <HomeFeedFooter state="loading" onRetry={() => {}} />
              : feedPagination.error ? <HomeFeedFooter state="error" onRetry={feedPagination.retryPage} />
                : !feedPagination.hasMore ? <HomeFeedFooter state="end" onRetry={() => {}} />
                  : null
        }
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
            titleColor={colors.textMuted}
            progressBackgroundColor={colors.background}
          />
        }
        gridTileWidth={gridTileWidth}
        windowWidth={windowWidth}
        gridEdgeMargin={windowGutter}
        formatPrice={formatFromFiat}
        onTilePress={handleTilePress}
        onLookTilePress={handleLookTilePress}
        onTileLongPress={handleTileLongPress}
        onHideTile={handleHideTile}
        activePlaybackKey={activePlaybackKey}
      />

      {/* Deep-scroll refresh prompt. Nothing floats over the resting grid:
          the tune entry moved into the feed signal sheet, so the only
          overlay chrome is this pill and it inflates past 480pt of scroll. */}
      <FeedOverlayPills
        scrollY={scrollY}
        topOffset={headerCollapsedHeight + Space.sm}
        onRefresh={() => void handleRefresh()}
      />

      <FeedHideReasonSheet
        visible={Boolean(hideSheetItem)}
        itemTitle={hideSheetItem?.identity.primary}
        onSelectReason={handleHideReason}
        onClose={() => setHideSheetItem(null)}
      />

      {/* The interest filter is the tab rail's only extra entry. It lives at
          the screen root so the list header (which owns the trigger) can
          scroll out without unmounting the sheet mid-selection. */}
      <FeedSignalSheet
        visible={signalSheetOpen}
        signals={dynamicSignals}
        selectedSignal={selectedSignalChip}
        onSelectSignal={(signal) => {
          handleSelectSignal(signal);
          setSignalSheetOpen(false);
        }}
        onTuneFeed={() => {
          setSignalSheetOpen(false);
          handleTuneFeed();
        }}
        onClose={() => setSignalSheetOpen(false)}
      />

      <FeedHideToast
        visible={Boolean(hideToast)}
        message={hideToast?.guest ? t('hide.affirmationGuest') : t('hide.affirmation')}
        resetKey={hideToast?.item.id}
        onUndo={handleHideUndo}
        onTune={handleTuneFeed}
        onDismiss={handleHideToastDismiss}
        bottomOffset={insets.bottom + 84}
      />

      <Modal
        transparent
        visible={Boolean(peekItem)}
        animationType="fade"
        onRequestClose={closePeek}
      >
        <Pressable
          style={styles.peekBackdrop}
          onPress={closePeek}
          accessibilityRole="button"
          accessibilityLabel={th('peek.closeBackdropA11y')}
        >
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} />

          {peekItem ? (
            <Pressable
              style={styles.peekCard}
              onPress={(event) => event.stopPropagation()}
              accessibilityRole="none"
            >
              <View style={styles.peekMediaWrap}>
                <CanonicalMediaPreview
                  uri={peekItem.media.uri}
                  mediaKind={peekItem.media.kind}
                  posterUri={peekItem.media.posterUri ?? (peekItem.media.blurhash ? undefined : peekItem.media.lqip)}
                  blurhash={peekItem.media.blurhash}
                  focalPoint={peekItem.media.focalPoint}
                  style={styles.peekMedia}
                  shouldPlay
                  contentFit="cover"
                  showPlayBadge={false}
                />
              </View>

              <View style={styles.peekMeta}>
                <Text style={styles.peekTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{peekItem.identity.primary}</Text>

                <View style={styles.peekActionsRow}>
                  <AppButton
                    title={t('common:buttons.close')}
                    variant="secondary"
                    size="sm"
                    align="center"
                    style={styles.peekGhostBtn}
                    titleStyle={styles.peekGhostText}
                    onPress={closePeek}
                    accessibilityLabel={th('peek.closeA11y')}
                    accessibilityHint={th('peek.closeHint')}
                    accessibilityRole="button"
                  />

                  <AppButton
                    title={th('peek.viewListing')}
                    variant="primary"
                    size="sm"
                    align="center"
                    style={styles.peekPrimaryBtn}
                    titleStyle={styles.peekPrimaryText}
                    icon={<AppIcon name="arrow-forward" size="xs" color="background" decorative />}
                    iconContainerStyle={styles.peekPrimaryIconWrap}
                    onPress={() => {
                      if (peekItem.routeId) {
                        openProductDetail(navigation, { referenceKind: 'listing', canonicalId: peekItem.routeId, sourceSurface: 'HomeScreenPeek' });
                      }
                      closePeek();
                    }}
                    accessibilityLabel={th('peek.viewListingA11y')}
                    accessibilityHint={th('peek.viewListingHint')}
                    accessibilityRole="button"
                  />
                </View>

                {/* ── Search image — seeds VisualSearch with the tile's
                    own photo (same contract as the Discover feed-control
                    sheet and the camera surface). Rendered only when the
                    tile carries a still image or poster frame. ── */}
                {(peekItem.media.posterUri || peekItem.media.uri) ? (
                  // Canonical press feedback replaces the previously
                  // feedback-less raw Pressable (scale + opacity spring).
                  <AnimatedPressable
                    style={styles.peekSearchRow}
                    onPress={handlePeekSearchImage}
                    hapticFeedback="none"
                    accessibilityRole="button"
                    accessibilityLabel={th('peek.searchImageA11y', { title: peekItem.identity.primary })}
                    accessibilityHint={th('peek.searchImageHint')}
                  >
                    <AppIcon name="images" size="sm" color="textPrimary" decorative />
                    <Text style={styles.peekSearchText} numberOfLines={1} maxFontSizeMultiplier={1.8}>
                      {th('peek.searchImage')}
                    </Text>
                  </AnimatedPressable>
                ) : null}
              </View>
            </Pressable>
          ) : null}
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background },
  feedContent: {
    paddingHorizontal: FeedLayout.gridContentInset,
    paddingBottom: ChromeGeometry.scrollBottomInset },
  peekBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md },
  peekCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: RadiusRoleValue.elevatedPanel,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceAlt },
  peekMediaWrap: {
    width: '100%',
    height: 340,
    backgroundColor: colors.surfaceAlt },
  peekMedia: {
    width: '100%',
    height: '100%' },
  peekMeta: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.md },
  peekTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.bold,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  peekActionsRow: {
    marginTop: Space.md,
    flexDirection: 'row',
    gap: Space.smMd },
  // Quiet secondary affordance under the action row — icon + text row,
  // same idiom as the discovery feed-control sheet rows.
  peekSearchRow: {
    marginTop: Space.xs,
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.xxs },
  peekSearchText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.medium,
    color: colors.textPrimary },
  peekGhostBtn: {
    flex: 1,
    height: Control.row,
    borderRadius: RadiusRoleValue.pillAvatar,
    backgroundColor: 'transparent' },
  peekGhostText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    color: colors.textPrimary },
  // Primary CTA keeps the variant's brand fill — overriding backgroundColor
  // here would pair `colors.background` text with a transparent surface and
  // render the action invisible (F-peek-primary-cta).
  peekPrimaryBtn: {
    flex: 1,
    height: Control.row,
    borderRadius: RadiusRoleValue.pillAvatar },
  peekPrimaryIconWrap: {
    width: 16,
    height: 16,
    borderRadius: Radius.full,
    backgroundColor: 'transparent' },
  peekPrimaryText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.bold,
    color: colors.background } });
