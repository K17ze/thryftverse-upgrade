import React from 'react';
import { ListPrefetch } from '../constants/listPrefetch';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { RouteProp, useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import {
  listCoOwnAssetsPage,
  fetchCoOwnWatchlistPage,
  type MarketCoOwnAsset,
} from '../services/marketApi';
import { fetchCoOwnPortfolioProjection, type CoOwnPositionVM } from '../services/coOwnPortfolio';
import { useToast } from '../context/ToastContext';
import { useBackendData } from '../context/BackendDataContext';
import { Radius, Space, Typography, Stroke, Control, LetterSpacing } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { haptics } from '../utils/haptics';
import { getCategoryFocalPoint } from '../utils/media';
import { CoOwnMarketControls, type CoOwnSortOption } from '../components/coown/CoOwnMarketControls';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { ModalBottomSheet } from '../components/ModalBottomSheet';
import {
  CoOwnCompactPositionCard,
  CoOwnHubSkeleton,
  CoOwnInstrumentCard,
  CoOwnLedgerSummary,
  CoOwnMarketHighlightsCarousel,
  CoOwnOfflineBanner,
  CoOwnSegmentTabs,
  CoOwnSupportCTA,
  CoOwnStateCanvas,
  type CoOwnAssetStatus,
  type CoOwnHubSegment,
  type CoOwnMarketHighlight,
} from '../components/coown';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { SyndicatePoolsPanel } from '../components/coown/syndicate/SyndicatePoolsPanel';
import { useConnectivity } from '../hooks/useConnectivity';
import { formatCoOwnGbp, formatRatePercent, percentNumberToRatio } from '../utils/currency';

type NavT = NativeStackNavigationProp<RootStackParamList>;
type SortOption = CoOwnSortOption;
const API_SORT = { newest: 'newest', price: 'price_asc', price_desc: 'price_desc', activity: 'volume', movers: 'movers' } as const;
// Canonical segment union lives in CoOwnSegmentTabs — single source of truth.
type HubSegment = CoOwnHubSegment;

interface HubAsset {
  id: string;
  listingId: string;
  issuerId: string;
  issuerUsername?: string;
  title: string;
  image: string;
  category: string;
  totalUnits: number;
  availableUnits: number;
  unitPriceGBP: number;
  unitPriceStable: number;
  bestBidGBP?: number | null;
  bidDepthUnits?: number;
  bestAskGBP?: number | null;
  askDepthUnits?: number;
  volume24hGbp?: number | null;
  lastExecutionPriceGBP?: number | null;
  lastExecutionAt?: string | null;
  /** Backend-reported 24h price move (%). Null when the market has no
   *  settled 24h movement — tiles show nothing rather than a fabricated
   *  "0.0%" badge. */
  dayMovePct24h: number | null;
  /** Backend-active buyout offer on this asset. Positions carrying one
   *  surface an attention flag and lead the positions rail — a holder
   *  with a live buyout needs to review it. */
  hasActiveBuyout: boolean;
  settlementMode: 'ONEZE';
  issuerJurisdiction?: string;
  holders: number;
  yourUnits: number;
  avgEntryPriceGBP?: number;
  realizedProfitGBP?: number;
  isOpen: boolean;
  /** Canonical backend lifecycle. Keep these fields intact instead of
   * inferring market state from allocation or old activity. */
  offeringStatus?: 'offering' | 'allocated' | 'failed' | 'closed';
  marketStatus?: 'pre_market' | 'trading' | 'paused' | 'closed';
  createdAt: string;
}

type HubRow =
  | { kind: 'highlights'; key: 'highlights' }
  | { kind: 'positions'; key: 'positions' }
  | { kind: 'instrumentsHeader'; key: 'instruments-header' }
  | { kind: 'instrumentRow'; key: string; assets: HubAsset[] }
  | { kind: 'instrumentsEmpty'; key: 'instruments-empty' };

// Catalogue page size for both the first load and each onEndReached page.
const CATALOGUE_PAGE_SIZE = 60;
// Watchlist page size — the endpoint mirrors the catalogue's paging
// contract, so the watchlist segment infinite-scrolls the same way.
const WATCHLIST_PAGE_SIZE = 50;

/** Map legacy route param values (defined in RootStackParamList, which we
 * cannot edit) to the new discovery segments. */
function normalizeInitialSegment(value: 'active' | 'new_issues' | 'watchlist' | undefined): HubSegment {
  if (value === 'watchlist') return 'watchlist';
  // 'active' and 'new_issues' both map to the offerings discovery segment.
  return 'offerings';
}

/** Whether an asset has secondary-market activity — used to classify it
 * as "Trading" and to choose tile content. Fails closed: only true when
 * the API actually reports orders or settled trades. */
function hasMarketActivity(asset: HubAsset): boolean {
  return (
    asset.bestBidGBP != null ||
    asset.bestAskGBP != null ||
    (asset.volume24hGbp ?? 0) > 0 ||
    asset.lastExecutionPriceGBP != null
  );
}

/** Lifecycle status — drives the status-dot colour on tiles.
 * 'open' (active/green) is used for both Offering and Trading so the
 * dot reads as "live". 'closed' (muted) marks tradeable-but-quiet
 * assets. 'paused' (warning) marks ended/failed offerings. */
function getStatus(asset: HubAsset): CoOwnAssetStatus {
  if (asset.offeringStatus === 'failed' || asset.marketStatus === 'paused') return 'paused';
  if (asset.marketStatus === 'closed' || asset.offeringStatus === 'closed') return 'closed';
  if (asset.offeringStatus === 'offering' || asset.marketStatus === 'trading' || asset.marketStatus === 'pre_market') return 'open';
  // Offering — initial offering still accepting funds.
  if (asset.isOpen && asset.availableUnits > 0) return 'open';
  // Fully allocated — secondary market territory.
  if (asset.availableUnits === 0) {
    return hasMarketActivity(asset) ? 'open' : 'closed';
  }
  // isOpen but no units left to fund AND no market activity, or closed.
  return asset.isOpen ? 'closed' : 'paused';
}

function getStatusLabel(asset: HubAsset, t: (key: string) => string): string {
  if (asset.offeringStatus === 'offering') return t('hub.status.offering');
  if (asset.marketStatus === 'paused') return t('hub.status.tradingPaused');
  if (asset.marketStatus === 'trading') return t('hub.status.trading');
  if (asset.offeringStatus === 'allocated' && asset.marketStatus === 'pre_market') return t('hub.status.allocated');
  if (asset.marketStatus === 'closed' || asset.offeringStatus === 'closed') return t('hub.status.closed');
  if (asset.isOpen && asset.availableUnits > 0) return t('hub.status.offering');
  if (asset.availableUnits === 0) {
    return hasMarketActivity(asset) ? t('hub.status.trading') : t('hub.status.availableToTrade');
  }
  return asset.isOpen ? t('hub.status.availableToTrade') : t('hub.status.fundingEnded');
}

function isOfferingAsset(asset: HubAsset): boolean {
  return asset.offeringStatus
    ? asset.offeringStatus === 'offering'
    : asset.isOpen && asset.availableUnits > 0;
}

function isTradingAsset(asset: HubAsset): boolean {
  return asset.marketStatus
    ? asset.marketStatus === 'trading'
    : !isOfferingAsset(asset) && hasMarketActivity(asset);
}

function displayedUnitPrice(asset: HubAsset): number {
  return asset.lastExecutionPriceGBP != null && asset.lastExecutionPriceGBP > 0
    ? asset.lastExecutionPriceGBP : asset.unitPriceGBP;
}

export default function CoOwnHubScreen() {
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteProp<RootStackParamList, 'CoOwnHub'>>();
  const currentUser = useStore((state) => state.currentUser);
  const coOwnWatchlist = useStore((state) => state.coOwnWatchlist);
  const coOwnWatchStatus = useStore((state) => state.coOwnWatchStatus);
  const toggleCoOwnWatch = useStore((state) => state.toggleCoOwnWatch);
  const { show } = useToast();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const { width: screenWidth } = useWindowDimensions();
  const { listings } = useBackendData();
  const { isOffline } = useConnectivity();
  const actingUserId = currentUser?.id ?? null;

  const [query, setQuery] = React.useState('');
  const [departmentMenuOpen, setDepartmentMenuOpen] = React.useState(false);
  const [sortBy, setSortBy] = React.useState<SortOption>('newest');
  const [activeSegment, setActiveSegment] = React.useState<HubSegment>(normalizeInitialSegment(route.params?.initialSegment));
  const [remoteAssets, setRemoteAssets] = React.useState<HubAsset[]>([]);
  // U03: Watched assets fetched separately via fetchCoOwnWatchlistPage so they
  // remain discoverable outside the loaded catalogue pages.
  const [watchedAssets, setWatchedAssets] = React.useState<HubAsset[]>([]);
  const [positionSnapshot, setPositionSnapshot] = React.useState<{ ownerId: string | null; items: CoOwnPositionVM[] }>({ ownerId: null, items: [] });
  const [isSyncing, setIsSyncing] = React.useState(true);
  const [isError, setIsError] = React.useState(false);
  const [holdingsError, setHoldingsError] = React.useState(false);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  const [loadMoreError, setLoadMoreError] = React.useState(false);

  // U07: Preserve scroll position through detail navigation.
  const flashListRef = React.useRef<FlashListRef<HubRow>>(null);
  const scrollOffsetRef = React.useRef(0);
  const hasLoadedRef = React.useRef(false);
  // Catalogue pagination — refs because they drive fetch logic, not render.
  const nextCursorRef = React.useRef<string | null>(null);
  // The cursor whose page already failed, per lane. Passive scrolling must not
  // re-read a page that already failed; only the footer's explicit retry may.
  // Both are cleared whenever a window is replaced (refresh, criteria change).
  const failedCatalogueCursorRef = React.useRef<string | null>(null);
  const failedWatchCursorRef = React.useRef<string | null>(null);
  const loadingMoreRef = React.useRef(false);
  // Watchlist pagination — the watchlist endpoint pages the same way, and
  // in the watchlist segment it IS the displayed catalogue.
  const watchNextCursorRef = React.useRef<string | null>(null);
  const watchLoadingMoreRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  // Read-through refs for values that feed fetch logic. If these lived in
  // loadData's deps, every appended page / keystroke would change its
  // identity, re-fire useFocusEffect, and truncate the catalogue back to
  // page 1.
  const queryRef = React.useRef(query);
  const sortRef = React.useRef(sortBy);
  const segmentRef = React.useRef(activeSegment);
  segmentRef.current = activeSegment;
  sortRef.current = sortBy;
  React.useEffect(() => { queryRef.current = query; }, [query]);
  // Incremented on every fresh load so a page response that was in flight
  // during a refresh cannot write a stale cursor over the reset state.
  const catalogueEpochRef = React.useRef(0);
  const accountLoadEpochRef = React.useRef(0);
  // Watchlist epoch — same stale-guard semantics as accountLoadEpochRef:
  // bumped on every loadData start (and on criteria changes while the
  // watchlist segment is live) so a page response that was in flight during
  // a refresh cannot write a stale cursor or page-1 set over reset state.
  const watchEpochRef = React.useRef(0);
  React.useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  const listingsById = React.useMemo(() => new Map(listings.map(listing => [listing.id, listing])), [listings]);
  const mapAssetItem = React.useCallback((item: MarketCoOwnAsset): HubAsset => {
    const linkedListing = item.listingId
      ? listingsById.get(item.listingId)
      : undefined;
    return {
      id: item.id,
      listingId: item.listingId,
      issuerId: item.issuerId,
      issuerUsername: item.issuer?.username,
      title: item.title,
      image: item.imageUrl || linkedListing?.images?.[0] || '',
      category: item.category || linkedListing?.category || linkedListing?.subcategory || t('hub.fallbackCategory'),
      totalUnits: item.totalUnits,
      availableUnits: item.availableUnits,
      unitPriceGBP: item.unitPriceGbp,
      unitPriceStable: item.unitPriceStable,
      bestBidGBP: item.bestBidGbp ?? null,
      bidDepthUnits: item.bidDepthUnits ?? 0,
      bestAskGBP: item.bestAskGbp ?? null,
      askDepthUnits: item.askDepthUnits ?? 0,
      volume24hGbp: item.volume24hGbp ?? null,
      lastExecutionPriceGBP: item.marketSnapshot?.lastExecutionPriceGbp ?? item.lastTradePriceGbp ?? null,
      lastExecutionAt: item.marketSnapshot?.lastExecutionAt ?? null,
      dayMovePct24h: item.marketMovePct24h ?? item.marketSnapshot?.marketMovePct24h ?? null,
      hasActiveBuyout: item.activeBuyoutOffer != null,
      settlementMode: item.settlementMode as HubAsset['settlementMode'],
      issuerJurisdiction: item.issuerJurisdiction ?? undefined,
      holders: item.holders,
      yourUnits: 0,
      isOpen: item.isOpen,
      offeringStatus: item.offeringStatus,
      marketStatus: item.marketStatus,
      createdAt: item.createdAt,
    };
  }, [listingsById]);

  const loadData = React.useCallback((opts?: { catalogueOnly?: boolean }) => {
    // Public browsing: always fetch the marketplace catalogue so
    // unauthenticated users can explore offerings and trading activity.
    // Holdings (portfolio) are only fetched when the user is signed in —
    // auth is requested at the point of saving, funding, or trading, not
    // at the point of discovery.
    let cancelled = false;
    const epoch = ++catalogueEpochRef.current;
    // Bump the watchlist epoch on every fresh load — a page-1 or page-N
    // watchlist response still in flight belongs to the previous data set.
    const watchEpoch = ++watchEpochRef.current;
    const accountEpoch = opts?.catalogueOnly ? accountLoadEpochRef.current : ++accountLoadEpochRef.current;
    nextCursorRef.current = null;
    watchNextCursorRef.current = null;
    failedCatalogueCursorRef.current = null;
    failedWatchCursorRef.current = null;
    // U07: Don't flash the loading skeleton when we already have data
    // (e.g., returning from AssetDetail). Only show it on first load.
    setIsSyncing(true);
    setIsError(false);
    if (!opts?.catalogueOnly) setHoldingsError(false);

    const holdingsPromise = opts?.catalogueOnly ? Promise.resolve(null) : actingUserId
      ? fetchCoOwnPortfolioProjection(actingUserId)
          .then((result) => ({ items: result.positions, failed: Boolean(result.partial) }))
          .catch(() => ({ items: null, failed: true }))
      : Promise.resolve({ items: [] as CoOwnPositionVM[], failed: false });

    // U03: Fetch watched assets separately so they remain discoverable
    // outside the loaded catalogue pages. Only when authenticated. The
    // watchlist doubles as the displayed catalogue in the watchlist
    // segment, so criteria reloads (catalogueOnly) still refetch it there
    // and pass the live search/sort; in other segments it stays on the
    // endpoint's default 'watched' ordering as merge data.
    const inWatchlistSegment = segmentRef.current === 'watchlist';
    const watchlistRequested = !!actingUserId && (!opts?.catalogueOnly || inWatchlistSegment);
    const watchedPromise = !watchlistRequested
      ? Promise.resolve(null)
      : fetchCoOwnWatchlistPage({
          limit: WATCHLIST_PAGE_SIZE,
          search: inWatchlistSegment ? queryRef.current.trim() || undefined : undefined,
          sort: inWatchlistSegment ? API_SORT[sortRef.current] : undefined,
        })
          .then((page) => ({ items: page.items, nextCursor: page.nextCursor, failed: false }))
          .catch(() => ({ items: [] as MarketCoOwnAsset[], nextCursor: null as string | null, failed: true }));

    // Personal data is independent of the catalogue query and its failures.
    Promise.all([holdingsPromise, watchedPromise]).then(([holdingResult, watchedResult]) => {
      if (cancelled || !mountedRef.current || accountEpoch !== accountLoadEpochRef.current) return;
      if (holdingResult) {
        if (holdingResult.items) {
          const items = holdingResult.items;
          setPositionSnapshot(previous => ({ ownerId: actingUserId, items: holdingResult.failed
            ? [...new Map([...(previous.ownerId === actingUserId ? previous.items : []), ...items].map(item => [item.assetId, item])).values()]
            : items }));
        }
        setHoldingsError(holdingResult.failed);
      }
      // Guard on the watchlist epoch too: a page-1 response from before the
      // latest refresh must not write its cursor or items over reset state.
      if (watchedResult && watchEpoch === watchEpochRef.current) {
        watchNextCursorRef.current = watchedResult.nextCursor;
        setWatchedAssets(watchedResult.items.map(mapAssetItem));
      }
    });

    listCoOwnAssetsPage({ limit: CATALOGUE_PAGE_SIZE, search: queryRef.current.trim() || undefined, sort: API_SORT[sortRef.current],
      segment: segmentRef.current === 'watchlist' || segmentRef.current === 'pools' ? undefined : segmentRef.current })
      .then(page => {
        if (cancelled || !mountedRef.current || epoch !== catalogueEpochRef.current) return;
        nextCursorRef.current = page.nextCursor;
        setLoadMoreError(false);
        setRemoteAssets(page.items.map(mapAssetItem));
        hasLoadedRef.current = true;
      })
      .catch(() => {
        if (cancelled || !mountedRef.current || epoch !== catalogueEpochRef.current) return;
        // The toast belongs to the LOAD channel only: with the catalogue
        // already on screen a failed refresh is a refresh failure — the
        // retained results stay and the inline band carries it. A background
        // refetch must not alarm over markets the reader can still see.
        if (!hasLoadedRef.current) {
          show(t('hub.toast.loadFailed'), 'error');
        }
        setIsError(true);
      })
      .finally(() => {
        if (!cancelled && mountedRef.current && epoch === catalogueEpochRef.current) {
          setIsSyncing(false);
          setIsRefreshing(false);
        }
      });

    return () => { cancelled = true; };
  }, [actingUserId, mapAssetItem, show]);

  // Infinite scroll — fetch the next catalogue page. Guarded by refs so
  // repeated onEndReached calls cannot fire concurrent requests. On failure
  // the cursor is preserved so the footer retry resumes in place, and the
  // failed cursor is remembered so scrolling past the end of the list does
  // not keep re-reading the page that just failed.
  const requestMorePage = React.useCallback((explicitRetry: boolean) => {
    // In the watchlist segment the watchlist endpoint is the displayed
    // catalogue — infinite scroll pages it, not the public tape.
    if (segmentRef.current === 'watchlist') {
      const cursor = watchNextCursorRef.current;
      if (!cursor || watchLoadingMoreRef.current) return;
      if (!explicitRetry && failedWatchCursorRef.current === cursor) return;
      const epoch = watchEpochRef.current;
      watchLoadingMoreRef.current = true;
      setIsLoadingMore(true);
      setLoadMoreError(false);
      fetchCoOwnWatchlistPage({
        limit: WATCHLIST_PAGE_SIZE,
        cursor,
        search: queryRef.current.trim() || undefined,
        sort: API_SORT[sortRef.current],
      })
        .then((page) => {
          // Discard if the watchlist was refreshed while this page was in
          // flight — its cursor no longer belongs to the current data set.
          if (!mountedRef.current || epoch !== watchEpochRef.current) return;
          watchNextCursorRef.current = page.nextCursor;
          failedWatchCursorRef.current = null;
          setWatchedAssets((prev) => {
            const seen = new Set(prev.map((asset) => asset.id));
            const fresh = page.items.map(mapAssetItem).filter((asset) => !seen.has(asset.id));
            return fresh.length > 0 ? [...prev, ...fresh] : prev;
          });
        })
        .catch(() => {
          if (!mountedRef.current || epoch !== watchEpochRef.current) return;
          failedWatchCursorRef.current = cursor;
          setLoadMoreError(true);
        })
        .finally(() => {
          watchLoadingMoreRef.current = false;
          if (mountedRef.current) setIsLoadingMore(false);
        });
      return;
    }
    const cursor = nextCursorRef.current;
    if (!cursor || loadingMoreRef.current) return;
    if (!explicitRetry && failedCatalogueCursorRef.current === cursor) return;
    const epoch = catalogueEpochRef.current;
    loadingMoreRef.current = true;
    setIsLoadingMore(true);
    setLoadMoreError(false);
    listCoOwnAssetsPage({
      limit: CATALOGUE_PAGE_SIZE,
      cursor,
      search: queryRef.current.trim() || undefined,
      sort: API_SORT[sortRef.current],
      // Watchlist returned above; pools render their own surface — this
      // branch only ever pages offerings or trading.
      segment: segmentRef.current === 'pools' ? undefined : segmentRef.current,
    })
      .then((page) => {
        // Discard if the catalogue was refreshed while this page was in
        // flight — its cursor no longer belongs to the current data set.
        if (!mountedRef.current || epoch !== catalogueEpochRef.current) return;
        nextCursorRef.current = page.nextCursor;
        failedCatalogueCursorRef.current = null;
        setRemoteAssets((prev) => {
          const seen = new Set(prev.map((asset) => asset.id));
          const fresh = page.items.map(mapAssetItem).filter((asset) => !seen.has(asset.id));
          return fresh.length > 0 ? [...prev, ...fresh] : prev;
        });
      })
      .catch(() => {
        if (!mountedRef.current || epoch !== catalogueEpochRef.current) return;
        failedCatalogueCursorRef.current = cursor;
        setLoadMoreError(true);
      })
      .finally(() => {
        loadingMoreRef.current = false;
        if (mountedRef.current) setIsLoadingMore(false);
      });
  }, [mapAssetItem]);

  /** Passive continuation from `onEndReached`. */
  const handleLoadMore = React.useCallback(
    () => requestMorePage(false),
    [requestMorePage]
  );

  /** The footer's deliberate retry of the page that failed. */
  const retryLoadMore = React.useCallback(
    () => requestMorePage(true),
    [requestMorePage]
  );

  // U07: Re-fetch on initial focus only. On subsequent focuses (returning
  // from AssetDetail), do a silent refresh that preserves scroll position
  // and avoids the loading skeleton flash. The query, sort, and segment
  // state survive navigation since they live in component state.
  useFocusEffect(
    React.useCallback(() => {
      const isInitial = !hasLoadedRef.current;
      const cleanup = loadData();
      // U07: Restore scroll position after data loads on return from detail.
      if (!isInitial) {
        requestAnimationFrame(() => {
          flashListRef.current?.scrollToOffset({
            offset: scrollOffsetRef.current,
            animated: false,
          });
        });
      }
      return cleanup;
    }, [loadData])
  );

  const searchLoaderRef = React.useRef(loadData);
  searchLoaderRef.current = loadData;
  const previousCatalogueCriteriaRef = React.useRef({ query, sortBy, activeSegment });
  React.useEffect(() => {
    const previous = previousCatalogueCriteriaRef.current;
    previousCatalogueCriteriaRef.current = { query, sortBy, activeSegment };
    // Focus owns the initial request. Every subsequent criteria change must
    // replace it, even while that first response is still pending.
    if (previous.query === query && previous.sortBy === sortBy && previous.activeSegment === activeSegment) return;
    // Invalidate the previous query immediately, including its page cursor.
    catalogueEpochRef.current += 1;
    nextCursorRef.current = null;
    failedCatalogueCursorRef.current = null;
    if (activeSegment === 'watchlist') {
      // The watchlist is the displayed catalogue here — its pages answer to
      // the same criteria, so its epoch and cursor die with them too.
      watchEpochRef.current += 1;
      watchNextCursorRef.current = null;
      failedWatchCursorRef.current = null;
    }
    // Rows from different criteria cannot represent this result set. Keep
    // personal holdings/watchlist intact, but retire the previous catalogue.
    setRemoteAssets([]);
    // The retired rows were the last-good data for the previous criteria —
    // this question's first read is the load channel (toast + full error),
    // never a refresh failure over the previous criteria's results.
    hasLoadedRef.current = false;
    setIsError(false);
    setLoadMoreError(false);
    setIsSyncing(true);
    flashListRef.current?.scrollToOffset({ offset: 0, animated: false });
    let cancelRequest: (() => void) | undefined;
    const timer = setTimeout(() => {
      cancelRequest = searchLoaderRef.current({ catalogueOnly: true });
    }, 300);
    return () => { clearTimeout(timer); cancelRequest?.(); };
  }, [query, sortBy, activeSegment]);

  React.useEffect(() => {
    if (route.params?.initialSegment) {
      setActiveSegment(normalizeInitialSegment(route.params.initialSegment));
    }
  }, [route.params?.initialSegment]);

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('MainTabs');
  }, [navigation]);

  const handleRefresh = React.useCallback(() => {
    setIsRefreshing(true);
    loadData();
  }, [loadData]);

  const marketAssets = React.useMemo(() => {
    const catalogueIds = new Set(remoteAssets.map(asset => asset.id));
    return [...remoteAssets, ...watchedAssets.filter(asset => !catalogueIds.has(asset.id))];
  }, [remoteAssets, watchedAssets]);

  // Account positions come from the same bounded projection as Portfolio and web.
  // Public catalogue paging and filtering cannot remove an owned asset.
  const yourPositions = positionSnapshot.ownerId === actingUserId
    ? positionSnapshot.items.filter(position => position.unitsOwned > 0) : [];

  // One portfolio value drawn from the same bounded projection as the rows.
  // Unpriced positions are excluded and named, never rendered as a zero;
  // a failed holdings fetch is surfaced once by `holdingsError`, not here;
  // the change is shown only when every position reports a real P&L.
  const portfolioValue = React.useMemo(() => {
    const priced = yourPositions.filter(position =>
      position.currentValueGbp != null && Number.isFinite(position.currentValueGbp));
    const changes = yourPositions.map(position => position.unrealizedPnlGbp);
    const changeAvailable = yourPositions.length > 0
      && changes.every(change => change != null && Number.isFinite(change));
    return {
      pricedCount: priced.length,
      unpricedCount: yourPositions.length - priced.length,
      totalGbp: priced.reduce((sum, position) => sum + (position.currentValueGbp ?? 0), 0),
      changeGbp: changeAvailable ? changes.reduce<number>((sum, change) => sum + (change ?? 0), 0) : null,
    };
  }, [yourPositions]);

  // Activity breakdown for the same positions the rows render. `status` is the
  // projection's single status source (open / paused / closed) — this counts it,
  // it never re-derives it, so a row and its count can never disagree.
  const positionLedger = React.useMemo(() => {
    let openCount = 0;
    let pausedCount = 0;
    let closedCount = 0;
    for (const position of yourPositions) {
      if (position.status === 'open') openCount += 1;
      else if (position.status === 'paused') pausedCount += 1;
      else if (position.status === 'closed') closedCount += 1;
    }
    return { openCount, pausedCount, closedCount };
  }, [yourPositions]);

  const headerRightAction = (
    <>
      <View style={styles.headerActions}>
        <AnimatedPressable style={styles.headerAction} onPress={() => navigation.navigate('Portfolio')}
          accessibilityRole="button" accessibilityLabel={t('hub.a11y.portfolio')}>
          <AppIcon name="pie-chart-outline" size="md" color="textPrimary" decorative />
        </AnimatedPressable>
        <AnimatedPressable style={styles.headerAction} onPress={() => setDepartmentMenuOpen(true)}
          accessibilityRole="button" accessibilityLabel={t('hub.a11y.menu')} accessibilityState={{ expanded: departmentMenuOpen }}>
          <AppIcon concept="more" size="standard" color="textPrimary" decorative />
        </AnimatedPressable>
      </View>
      <ModalBottomSheet visible={departmentMenuOpen} onDismiss={() => setDepartmentMenuOpen(false)} snapPoint={0.75}>
        <View style={styles.departmentMenu}>
          <View style={styles.departmentMenuHeader}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('hub.title')}</Text>
            <AnimatedPressable onPress={() => setDepartmentMenuOpen(false)} style={styles.headerAction}
              accessibilityRole="button" accessibilityLabel={t('hub.a11y.closeMenu')}>
              <AppIcon concept="close" size="standard" color="textPrimary" decorative />
            </AnimatedPressable>
          </View>
          {([
            [t('hub.menu.orders'), () => navigation.navigate('CoOwnOrderHistory')],
            [t('hub.menu.income'), () => navigation.navigate('DistributionHistory')],
            [t('hub.menu.recurring'), () => navigation.navigate('CoOwnRecurring')],
            [t('hub.menu.statements'), () => navigation.navigate('CoOwnStatements')],
            [t('hub.menu.issuances'), () => navigation.navigate('CoOwnIssuances')],
            [t('hub.menu.priceAlerts'), () => navigation.navigate('CoOwnPriceAlerts')],
            [t('hub.menu.guide'), () => navigation.navigate('CoOwnOnboarding')],
            [t('hub.menu.issueAsset'), () => navigation.navigate('CreateCoOwn')],
          ] as const).map(([label, onPress]) => (
            <AnimatedPressable key={label} onPress={() => { setDepartmentMenuOpen(false); onPress(); }}
              style={[styles.departmentDestination, { borderBottomColor: colors.borderSubtle }]}
              accessibilityRole="button" accessibilityLabel={label}>
              <Text style={[styles.departmentDestinationText, { color: colors.textPrimary }]}>{label}</Text>
              <AppIcon concept="chevron-right" size="sm" color="textMuted" decorative />
            </AnimatedPressable>
          ))}
        </View>
      </ModalBottomSheet>
    </>
  );

  const filteredAssets = React.useMemo(() => {
    const normalized = query.trim().toLowerCase();
    // Segment filter — Offerings, Trading, or Watchlist
    const segmentFiltered = marketAssets.filter((asset) => {
      if (activeSegment === 'offerings') return isOfferingAsset(asset);
      if (activeSegment === 'trading') return isTradingAsset(asset);
      return coOwnWatchlist.includes(asset.id);
    });
    // Search filter
    const searched = normalized
      ? segmentFiltered.filter((asset) =>
          asset.title.toLowerCase().includes(normalized) ||
          asset.category.toLowerCase().includes(normalized) ||
          (asset.issuerUsername ?? '').toLowerCase().includes(normalized) ||
          (asset.issuerJurisdiction ?? '').toLowerCase().includes(normalized)
        )
      : segmentFiltered;
    // Sort — factual options only (no fabricated ROI).
    return [...searched].sort((a, b) => {
      if (sortBy === 'newest') {
        const aDate = new Date(a.createdAt).getTime();
        const bDate = new Date(b.createdAt).getTime();
        return bDate - aDate;
      }
      if (sortBy === 'price') {
        return a.unitPriceGBP - b.unitPriceGBP;
      }
      if (sortBy === 'price_desc') return b.unitPriceGBP - a.unitPriceGBP;
      if (sortBy === 'activity') {
        // Rank by 24h volume (GBP), then by recency of last settled trade.
        const aVol = a.volume24hGbp ?? 0;
        const bVol = b.volume24hGbp ?? 0;
        if (aVol !== bVol) return bVol - aVol;
        const aLast = a.lastExecutionAt ? new Date(a.lastExecutionAt).getTime() : 0;
        const bLast = b.lastExecutionAt ? new Date(b.lastExecutionAt).getTime() : 0;
        return bLast - aLast;
      }
      if (sortBy === 'movers') {
        // Biggest absolute 24h move first. Assets with no reported move
        // (null — no settled 24h movement) sort last; they are not 0.0%.
        const aMove = a.dayMovePct24h == null ? -1 : Math.abs(a.dayMovePct24h);
        const bMove = b.dayMovePct24h == null ? -1 : Math.abs(b.dayMovePct24h);
        return bMove - aMove;
      }
      return 0;
    });
  }, [activeSegment, coOwnWatchlist, marketAssets, query, sortBy]);

  const formatGbp = React.useCallback(
    (valueGbp: number) => formatCoOwnGbp(valueGbp),
    []
  );

  // eBay watching-row grammar: the price and its day move are one glance.
  const formatMove = React.useCallback(
    (pct: number) => formatRatePercent(percentNumberToRatio(pct), 1, { signed: true }),
    []
  );
  const moveDirection = React.useCallback(
    (pct: number): 'up' | 'down' | 'flat' => (pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat'),
    []
  );

  const highlightAssets = React.useMemo(() => {
    // Discovery carousel surfaces active offerings first — the primary
    // discovery intent. Falls back to the full catalogue when no
    // offerings are live so the carousel is never empty.
    const open = marketAssets.filter(isOfferingAsset);
    const source = open.length > 0 ? open : marketAssets;
    return [...source]
      .sort((a, b) => {
        const aAllocation = a.totalUnits > 0 ? (a.totalUnits - a.availableUnits) / a.totalUnits : 0;
        const bAllocation = b.totalUnits > 0 ? (b.totalUnits - b.availableUnits) / b.totalUnits : 0;
        return bAllocation - aAllocation || (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      })
      .slice(0, 12);
  }, [marketAssets]);

  const highlights = React.useMemo<CoOwnMarketHighlight[]>(() => highlightAssets.map((asset) => {
    const allocatedPct = asset.totalUnits > 0
      ? ((asset.totalUnits - asset.availableUnits) / asset.totalUnits) * 100
      : 0;
    const inOffering = isOfferingAsset(asset);
    return {
      id: asset.id,
      imageUri: asset.image,
      title: asset.title,
      categoryLabel: asset.category,
      unitPriceLabel: formatGbp(displayedUnitPrice(asset)),
      localReferenceLabel: t('hub.tile.perUnit'),
      // Offering tiles show funding progress; trading tiles show depth.
      availabilityLabel: inOffering
        ? t('hub.tile.funded', { funded: asset.totalUnits - asset.availableUnits, total: asset.totalUnits })
        : t('hub.tile.unitsAvailable', { avail: asset.availableUnits, total: asset.totalUnits }),
      liquidityLabel: inOffering
        ? t('hub.tile.pctFunded', { pct: Math.round(allocatedPct) })
        : asset.bestBidGBP != null && asset.bestAskGBP != null
          ? t('hub.tile.bidAsk', { bid: formatGbp(asset.bestBidGBP), ask: formatGbp(asset.bestAskGBP) })
          : asset.bestAskGBP != null
            ? t('hub.tile.askOnly', { ask: formatGbp(asset.bestAskGBP) })
            : t('hub.tile.noLiveOrders'),
      allocatedPct,
      statusLabel: getStatusLabel(asset, t),
      status: getStatus(asset),
      dayMoveLabel: asset.dayMovePct24h != null ? formatMove(asset.dayMovePct24h) : undefined,
      dayMoveDirection: asset.dayMovePct24h != null ? moveDirection(asset.dayMovePct24h) : undefined,
      focalPoint: getCategoryFocalPoint(asset.category),
    };
  }), [formatGbp, formatMove, moveDirection, highlightAssets, t]);

  const columns = screenWidth >= 768 ? 3 : screenWidth < 350 ? 1 : 2;
  const instrumentRows = React.useMemo(() => {
    const rows: HubAsset[][] = [];
    for (let index = 0; index < filteredAssets.length; index += columns) {
      rows.push(filteredAssets.slice(index, index + columns));
    }
    return rows;
  }, [columns, filteredAssets]);

  const hubRows = React.useMemo<HubRow[]>(() => {
    const hasPositions = yourPositions.length > 0;
    const rows: HubRow[] = [];

    // Holders: positions first (personal portfolio), then the grid.
    // Non-holders: market highlights first (education/discovery), then grid.
    // Per doc 42: "Do not always put generic highlights before existing holdings."
    // The segment tabs are no longer a row — CoOwnSegmentTabs is fixed under
    // the header so the market switch is always visible at the top.
    if (!query.trim() && activeSegment === 'offerings' && (hasPositions || Boolean(actingUserId) && holdingsError)) {
      rows.push({ kind: 'positions', key: 'positions' });
    } else if (!query.trim() && activeSegment === 'offerings') {
      rows.push({ kind: 'highlights', key: 'highlights' });
    }

    rows.push({ kind: 'instrumentsHeader', key: 'instruments-header' });

    if (instrumentRows.length === 0) {
      rows.push({ kind: 'instrumentsEmpty', key: 'instruments-empty' });
    } else {
      instrumentRows.forEach((assets, index) => {
        // Key by row position, not content — embedding asset ids meant every
        // infinite-scroll append changed all keys and remounted every row.
        rows.push({ kind: 'instrumentRow', key: `instruments-${index}`, assets });
      });
    }
    return rows;
  }, [instrumentRows, yourPositions.length, query, activeSegment, actingUserId, holdingsError]);

  const handleHighlightPress = React.useCallback((item: CoOwnMarketHighlight) => {
    navigation.navigate('AssetDetail', { assetId: item.id });
  }, [navigation]);

  const renderPosition = React.useCallback(({ item }: { item: CoOwnPositionVM }) => {
    const costBasisGbp = item.unitsOwned * item.avgEntryPriceGbp;
    const pnl = item.unrealizedPnlGbp;
    const gainLossPct = pnl != null && costBasisGbp > 0 ? pnl / costBasisGbp * 100 : null;
    // Catalogue owns up/down/unchanged; 'flat' was a raw-key leak at zero P&L.
    const gainDirection = (gainLossPct ?? 0) > 0 ? 'up' : (gainLossPct ?? 0) < 0 ? 'down' : 'unchanged';
    const hasMark = item.currentValueGbp != null && Number.isFinite(item.currentValueGbp);
    return (
      <CoOwnCompactPositionCard
        imageUri={item.imageUrl}
        title={item.title}
        categoryLabel={item.mark?.source === 'last' ? t('hub.labels.lastSettled') : t('hub.labels.referenceValuation')}
        unitPriceLabel={item.unitPriceGbp != null ? formatGbp(item.unitPriceGbp) : t('hub.labels.unpriced')}
        localReferenceLabel={item.unitPriceGbp != null ? t('hub.tile.perUnit') : ''}
        unitsOwned={item.unitsOwned}
        ownershipPct={item.totalUnits > 0 ? item.ownershipPct : null}
        positionValueLabel={hasMark ? formatGbp(item.currentValueGbp!) : t('hub.labels.valuationUnavailable')}
        gainLossLabel={pnl != null ? `${pnl > 0 ? '+' : pnl < 0 ? '−' : ''}${formatGbp(Math.abs(pnl))}` : undefined}
        gainLossPct={gainLossPct}
        valueState={hasMark ? 'available' : 'unknown'}
        valueStateLabel={hasMark ? undefined : t('hub.labels.valuationUnavailable')}
        directionWord={gainLossPct != null ? t(`chart.summary.direction.${gainDirection}`) : undefined}
        onPress={() => navigation.navigate('AssetDetail', { assetId: item.assetId })}
      />
    );
  }, [formatGbp, navigation, t]);

  const renderRow = React.useCallback(({ item }: { item: HubRow }) => {
    if (item.kind === 'highlights') {
      return (
        <View style={styles.highlightsSection}>
          <CoOwnMarketHighlightsCarousel items={highlights} onPressItem={handleHighlightPress} />
        </View>
      );
    }

    if (item.kind === 'positions') {
      return (
        <View style={styles.majorSection}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionHeadingGroup}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.2}>{t('hub.positions.title')}</Text>
            </View>
            <AnimatedPressable
              onPress={() => navigation.navigate('Portfolio')}
              style={styles.sectionAction}
              scaleValue={0.97}
              activeOpacity={0.72}
              accessibilityRole="button"
              accessibilityLabel={t('hub.positions.seeAllA11y', { count: yourPositions.length })}
            >
              <Text style={[styles.sectionActionText, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.25}>All {yourPositions.length}</Text>
              <AppIcon concept="chevron-right" size="xs" color="textMuted" decorative />
            </AnimatedPressable>
          </View>
          {holdingsError ? (
            <View style={[styles.inlineState, { borderBottomColor: colors.border }]}>
              <View style={styles.inlineStateBody}>
                <Text style={[styles.inlineStateTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.25}>{t('hub.positions.unavailable')}</Text>
                <Text style={[styles.inlineStateText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('hub.positions.unavailableBody')}</Text>
              </View>
              <AnimatedPressable
                onPress={() => loadData()}
                style={[styles.inlineRetry, { borderColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel={t('hub.positions.retryA11y')}
              >
                <Text style={[styles.inlineRetryText, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.2}>{t('hub.positions.retry')}</Text>
              </AnimatedPressable>
            </View>
          ) : null}
          {yourPositions.length > 0 ? (
            <View style={styles.portfolioBlock}>
              {/* One dominant value, one evidenced delta. Both come from the
                  same projection as the rows; an unpriced portfolio reads as
                  a dash with a reason, never a fabricated zero. */}
              <View
                style={styles.valueHero}
                accessibilityRole="summary"
                accessibilityLabel={`${t('create.review.totalValue')}: ${portfolioValue.pricedCount > 0 ? formatGbp(portfolioValue.totalGbp) : t('hub.labels.valuationUnavailable')}${portfolioValue.changeGbp != null ? `, ${formatGbp(Math.abs(portfolioValue.changeGbp))} ${portfolioValue.changeGbp > 0 ? t('chart.summary.direction.up') : portfolioValue.changeGbp < 0 ? t('chart.summary.direction.down') : t('chart.summary.direction.unchanged')}` : `, ${t('chart.summary.changeUnavailable')}`}${portfolioValue.unpricedCount > 0 ? `, ${portfolioValue.unpricedCount} ${t('hub.labels.unpriced')}` : ''}`}
              >
                <Text style={[styles.valueLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('create.review.totalValue')}
                </Text>
                <Text style={[styles.valueAmount, { color: colors.textPrimary }]}>
                  {portfolioValue.pricedCount > 0 ? formatGbp(portfolioValue.totalGbp) : '—'}
                </Text>
                <View style={styles.valueMetaRow}>
                  {portfolioValue.changeGbp != null ? (
                    <Text style={[styles.valueChange, { color: portfolioValue.changeGbp > 0 ? colors.coownUp : portfolioValue.changeGbp < 0 ? colors.coownDown : colors.textSecondary }]}>
                      {`${portfolioValue.changeGbp > 0 ? '+' : portfolioValue.changeGbp < 0 ? '−' : ''}${formatGbp(Math.abs(portfolioValue.changeGbp))} · ${portfolioValue.changeGbp > 0 ? t('chart.summary.direction.up') : portfolioValue.changeGbp < 0 ? t('chart.summary.direction.down') : t('chart.summary.direction.unchanged')}`}
                    </Text>
                  ) : (
                    <Text style={[styles.valueChangeUnavailable, { color: colors.textSecondary }]}>
                      {t('chart.summary.changeUnavailable')}
                    </Text>
                  )}
                  {portfolioValue.unpricedCount > 0 ? (
                    <Text style={[styles.valueNote, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                      {`${portfolioValue.unpricedCount} ${t('hub.labels.unpriced')} · ${t('hub.labels.valuationUnavailable')}`}
                    </Text>
                  ) : null}
                </View>
              </View>
              {/* What the value above rests on, and how many positions are in
                  each state. Counts come from the same projection as the rows;
                  an unpriced position is named as a reason, never shown as zero. */}
              <CoOwnLedgerSummary
                openCount={positionLedger.openCount}
                pausedCount={positionLedger.pausedCount}
                closedCount={positionLedger.closedCount}
                unpricedCount={portfolioValue.unpricedCount}
              />
              {/* Support and dispute entry point. Both actions go to real
                  screens — HelpSupport and the resolution centre — so the row is
                  a working capability, not a label. A co-own dispute belongs where
                  the positions are, not behind a profile menu. */}
              <CoOwnSupportCTA
                compact
                onContactSupport={() => navigation.navigate('HelpSupport')}
                onRaiseDispute={() => navigation.navigate('ResolutionCentre')}
              />
              {/* Flat comparable rows. Five fit the first viewport; the
                  section's single "All N" action is the only primary action
                  and leads to the full Portfolio surface. */}
              <View accessibilityLabel={t('hub.positions.listA11y')}>
                {yourPositions.slice(0, 5).map(position => renderPosition({ item: position }))}
              </View>
            </View>
          ) : null}
        </View>
      );
    }

    if (item.kind === 'instrumentsHeader') {
      return (
        <View style={styles.instrumentsHeader}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t(`hub.sections.${activeSegment}`)}</Text>
            <Text style={[styles.resultCount, { color: colors.textMuted }]} accessibilityLiveRegion="polite">{filteredAssets.length} {filteredAssets.length === 1 ? 'market' : 'markets'}</Text>
          </View>
        </View>
      );
    }

    if (item.kind === 'instrumentRow') {
      return (
        <View style={styles.instrumentRow}>
          {item.assets.map((asset) => {
            const inOffering = isOfferingAsset(asset);
            const allocatedPct = asset.totalUnits > 0
              ? Math.round(((asset.totalUnits - asset.availableUnits) / asset.totalUnits) * 100)
              : 0;
            // U02: One lifecycle/liquidity fact per card — offering tiles
            // surface funding progress; trading tiles surface last trade or
            // best bid/ask. Less urgent metadata lives on the detail screen.
            const liquidityLabel = inOffering
              ? t('hub.tile.pctFunded', { pct: allocatedPct })
              : asset.lastExecutionPriceGBP != null
                ? t('hub.labels.lastSettled')
                : asset.bestBidGBP != null && asset.bestAskGBP != null
                  ? t('hub.tile.bidAsk', { bid: formatGbp(asset.bestBidGBP), ask: formatGbp(asset.bestAskGBP) })
                  : asset.bestAskGBP != null
                    ? t('hub.tile.askOnly', { ask: formatGbp(asset.bestAskGBP) })
                    : t('hub.tile.noTradesYet');
            return (
              <CoOwnInstrumentCard
                key={asset.id}
                imageUri={asset.image}
                title={asset.title}
                categoryLabel={asset.category}
                unitPriceLabel={formatGbp(displayedUnitPrice(asset))}
                dayMoveLabel={asset.dayMovePct24h != null ? formatMove(asset.dayMovePct24h) : undefined}
                dayMoveDirection={asset.dayMovePct24h != null ? moveDirection(asset.dayMovePct24h) : undefined}
                liquidityLabel={liquidityLabel}
                allocatedPct={inOffering ? allocatedPct : undefined}
                statusLabel={getStatusLabel(asset, t)}
                status={getStatus(asset)}
                isWatched={coOwnWatchlist.includes(asset.id)}
                watchStatus={coOwnWatchStatus[asset.id]}
                focalPoint={getCategoryFocalPoint(asset.category)}
                onPress={() => navigation.navigate('AssetDetail', { assetId: asset.id })}
                onToggleWatch={() => toggleCoOwnWatch(asset.id)}
              />
            );
          })}
          {item.assets.length < columns
            ? Array.from({ length: columns - item.assets.length }).map((_, index) => <View key={`spacer-${index}`} style={styles.instrumentSpacer} />)
            : null}
        </View>
      );
    }

    if (item.kind === 'instrumentsEmpty') {
      if (isSyncing) return <View style={styles.listFooter} accessibilityRole="progressbar" accessibilityLabel={t('hub.a11y.updatingMarkets')}><ActivityIndicator color={colors.textSecondary} /></View>;
      // U07: Separate "no results" (search returned empty), "no watched
      // items" (watchlist empty), and "no items in segment" (no search).
      const hasQuery = query.trim().length > 0;
      let title: string;
      let subtitle: string;
      let graphicVariant: 'search' | 'box' = 'search';

      if (hasQuery) {
        // No results from active search — distinct from an empty segment.
        title = activeSegment === 'watchlist'
          ? t('hub.empty.noMatchWatchlist')
          : t('hub.empty.noMatchMarkets');
        subtitle = t('hub.empty.searchHint');
        graphicVariant = 'search';
      } else if (activeSegment === 'watchlist') {
        // Watchlist is empty — no items watched at all.
        title = t('hub.empty.watchlistTitle');
        subtitle = t('hub.empty.watchlistBody');
        graphicVariant = 'box';
      } else if (activeSegment === 'trading') {
        title = t('hub.empty.noTradingTitle');
        subtitle = t('hub.empty.noTradingBody');
      } else {
        title = t('hub.empty.noOfferingsTitle');
        subtitle = t('hub.empty.noOfferingsBody');
      }
      return (
        <View style={styles.instrumentsEmptyWrap}>
          <CoOwnStateCanvas
            variant="empty"
            title={title}
            subtitle={subtitle}
            emptyGraphicVariant={graphicVariant}
          />
        </View>
      );
    }

    return null;
  }, [
    activeSegment,
    coOwnWatchlist,
    coOwnWatchStatus,
    colors,
    columns,
    filteredAssets.length,
    formatGbp,
    formatMove,
    moveDirection,
    handleHighlightPress,
    highlights,
    holdingsError,
    isSyncing,
    loadData,
    navigation,
    query,
    renderPosition,
    toggleCoOwnWatch,
    yourPositions,
  ]);

  // Fixed segment selector — always at the top, directly under the header.
  // Pools have their own list/detail surface and no catalogue search, so the
  // market controls hide while that segment is active.
  const segmentTabs = (
    <>
    {activeSegment !== 'pools' ? (
      <CoOwnMarketControls query={query} onQueryChange={setQuery} sort={sortBy} onSortChange={value => {
        setSortBy(value);
        flashListRef.current?.scrollToOffset({ offset: 0, animated: false });
      }}
        placeholder={activeSegment === 'watchlist' ? t('hub.search.watchlist') : t('hub.search.coOwn')} />
    ) : null}
    <CoOwnSegmentTabs
      activeSegment={activeSegment}
      onSelect={value => { setActiveSegment(value); flashListRef.current?.scrollToOffset({ offset: 0, animated: false }); }}
    />
    </>
  );

  const listFooter = isLoadingMore ? (
    <View
      style={styles.listFooter}
      accessibilityRole="progressbar"
      accessibilityLabel={t('hub.a11y.loadingMore')}
      accessibilityHint={t('hub.a11y.loadingMoreHint')}
    >
      <ActivityIndicator size="small" color={colors.textSecondary} />
    </View>
  ) : loadMoreError ? (
    <AnimatedPressable
      onPress={retryLoadMore}
      style={styles.listFooter}
      accessibilityRole="button"
      accessibilityLabel={t('hub.a11y.retryLoadingMore')}
      accessibilityHint={t('hub.a11y.retryLoadingMoreHint')}
    >
      <Text style={[styles.listFooterText, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.25}>
        {t('hub.pagination.loadMoreFailed')}
      </Text>
    </AnimatedPressable>
  ) : null;

  // Pools segment — group-buy pools live on their own endpoints and don't
  // depend on the asset catalogue paging/sync state, so this branch sits
  // ahead of every catalogue-gated return below.
  if (activeSegment === 'pools') {
    return (
      <FlagshipScreen
        header={<FlagshipHeader title={t('hub.title')} onBack={handleBack} rightAction={headerRightAction} />}
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        {segmentTabs}
        <SyndicatePoolsPanel
          userId={actingUserId}
          onOpenAsset={(assetId) => navigation.navigate('AssetDetail', { assetId })}
          onVerifyIdentity={() => navigation.navigate('Verification')}
        />
      </FlagshipScreen>
    );
  }

  if (isSyncing && remoteAssets.length === 0) {
    return (
      <FlagshipScreen
        header={<FlagshipHeader title={t('hub.title')} onBack={handleBack} rightAction={headerRightAction} />}
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        {segmentTabs}
        <CoOwnHubSkeleton />
      </FlagshipScreen>
    );
  }

  // Error state: hide the canvas only when the watchlist segment has no
  // items — watched assets are fetched independently of the catalogue, so
  // a catalogue failure must not bury them.
  if (isError && remoteAssets.length === 0 && !(activeSegment === 'watchlist' && watchedAssets.length > 0)) {
    return (
      <FlagshipScreen
        header={<FlagshipHeader title={t('hub.title')} onBack={handleBack} rightAction={headerRightAction} />}
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        {segmentTabs}
        <CoOwnStateCanvas variant="error" title={t('hub.error.cantLoad')}
          subtitle={t('hub.error.cantLoadBody')}
          actionLabel="Try again" onAction={() => loadData({ catalogueOnly: true })} />
      </FlagshipScreen>
    );
  }

  if (activeSegment === 'offerings' && !query.trim() && remoteAssets.length === 0) {
    return (
      <FlagshipScreen
        header={<FlagshipHeader title={t('hub.title')} onBack={handleBack} rightAction={headerRightAction} />}
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        {segmentTabs}
        <CoOwnStateCanvas
          variant="empty"
          title={t('hub.empty.noItemsTitle')}
          subtitle={t('hub.empty.noItemsBody')}
          actionLabel={t('hub.empty.issueAction')}
          onAction={() => {
            navigation.navigate('CreateCoOwn');
          }}
          secondaryActionLabel={t('hub.empty.learnAction')}
          onSecondaryAction={() => navigation.navigate('CoOwnOnboarding')}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('hub.title')} onBack={handleBack} rightAction={headerRightAction} />}
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      {segmentTabs}
      <CoOwnOfflineBanner isOffline={isOffline} />
      {isError && !isSyncing && activeSegment !== 'watchlist' && (
        <View style={styles.refreshFailure}>
          <Text accessibilityRole="alert" style={[styles.refreshFailureText, { color: colors.textSecondary }]}>
            {t('hub.error.refreshFailed')}
          </Text>
          <AnimatedPressable accessibilityRole="button" accessibilityLabel={t('hub.a11y.retryRefreshing')}
            onPress={() => loadData({ catalogueOnly: true })} style={styles.refreshRetry}>
            <Text style={{ color: colors.textPrimary, fontFamily: TypographyV2.bodyStrong.fontFamily }}>{t('hub.positions.retry')}</Text>
          </AnimatedPressable>
        </View>
      )}
      <FlashList
        ref={flashListRef}
        data={hubRows}
        renderItem={renderRow}
        keyExtractor={(item) => item.key}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        onScroll={(e) => {
          scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={ListPrefetch.roster}
        ListFooterComponent={listFooter}
        refreshControl={
          <AppRefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textSecondary}
          />
        }
        keyboardShouldPersistTaps="handled"
      />
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  departmentMenu: { paddingHorizontal: Space.md, paddingBottom: Space.lg },
  departmentMenuHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Space.sm },
  departmentDestination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: Control.row, paddingVertical: Space.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  departmentDestinationText: { fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily },
  refreshFailure: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Space.md, gap: Space.smMd },
  refreshFailureText: { flex: 1, fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily },
  refreshRetry: { minHeight: Control.hit, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  listContent: {
    paddingBottom: Space.xxl,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
  },
  headerAction: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 17,
    height: 17,
    borderRadius: Radius.lg,
    paddingHorizontal: Space.xs,
    borderWidth: Stroke.standard,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerBadgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.bold,
  },
  highlightsSection: {
    paddingTop: Space.sm,
    paddingBottom: Space.md,
  },
  majorSection: {
    paddingTop: Space.lg,
    paddingBottom: Space.lg,
  },
  sectionHeader: {
    paddingHorizontal: Space.md,
    marginBottom: Space.md,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: Space.md,
  },
  sectionHeadingGroup: {
    flex: 1,
    minWidth: 0,
    gap: Space.xxs,
  },
  sectionTitle: {
    fontSize: TypographyV2.screenTitle.size,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    letterSpacing: LetterSpacing.tight,
  },
  sectionAction: {
    minHeight: Control.row,
    paddingLeft: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: Space.xxs,
  },
  sectionActionText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  portfolioBlock: {
    paddingBottom: Space.sm,
  },
  valueHero: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.md,
    gap: Space.xxs,
  },
  valueLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
  },
  // The dominant number reflows at 200% text scaling; it is never shrunk
  // with adjustsFontSizeToFit or clipped with numberOfLines.
  valueAmount: {
    fontSize: TypographyV2.hero.size,
    lineHeight: TypographyV2.hero.lineHeight,
    fontFamily: TypographyV2.hero.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  valueMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: Space.sm,
  },
  valueChange: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  valueChangeUnavailable: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
  valueNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  inlineState: {
    minHeight: Space.xxl + Space.xxl + Space.lg,
    marginHorizontal: Space.md,
    paddingVertical: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  inlineStateIcon: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineStateBody: {
    flex: 1,
    minWidth: 0,
    gap: Space.xxs,
  },
  inlineStateTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  inlineStateText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  inlineRetry: {
    minWidth: Space.xxl + Space.xl + Space.xs,
    minHeight: Control.row,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineRetryText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
  instrumentsHeader: {
    paddingTop: Space.sm,
    paddingBottom: Space.md,
  },
  resultCount: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    paddingBottom: Space.xs,
  },
  instrumentRow: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.md,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
  },
  instrumentSpacer: {
    flex: 1,
  },
  instrumentsEmptyWrap: {
    minHeight: Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xl - 4,
    paddingHorizontal: Space.md,
  },
  listFooter: {
    minHeight: Control.row,
    paddingVertical: Space.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listFooterText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
});
