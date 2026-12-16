import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../../../theme/ThemeContext';
import { RootStackParamList } from '../../../navigation/types';
import { useStore } from '../../../store/useStore';
import { fetchUserListingsFromApi, ListingApiItem } from '../../../services/listingsApi';
import {
  fetchSellerAnalytics,
  fetchTopPerformers,
  fetchNeedsAttention,
  fetchListingAnalytics,
  fetchDailyBreakdown,
  type SellerAnalytics,
  type TopPerformerListing,
  type NeedsAttentionListing,
  type ListingAnalyticsData,
  type DailyBreakdownPoint,
  type AnalyticsPeriod,
} from '../../../services/commerceApi';
import { useConnectivity } from '../../../hooks/useConnectivity';
import { haptics } from '../../../utils/haptics';
import { track } from '../../../analytics';
import { useFormattedPrice } from '../../../hooks/useFormattedPrice';
import { useA11yAudit } from '../../../hooks/useA11yAudit';
import { namespaceT } from '../../../i18n/i18n';

/**
 * The longest custom range the analytics window will compute. The picker's minimum date and the
 * validation message both read this value so they can never disagree about what a legal range is.
 */
export const MAX_RANGE_DAYS = 365;

type NavT = NativeStackNavigationProp<RootStackParamList>;
type SellerAnalyticsRoute = RouteProp<RootStackParamList, 'SellerAnalytics'>;

export type Period = AnalyticsPeriod;
export type MetricDimension = 'sales' | 'orders' | 'views' | 'conversion';
export type ChartViewMode = 'bar' | 'line';

/** Stable key for period equality — custom ranges are fresh object literals. */
function periodKey(period: Period): string {
  return typeof period === 'string' ? period : `${period.startDate}_${period.endDate}`;
}

/**
 * Custom date range validation result.
 * Returns null when valid, or an error message describing the problem.
 */
export function validateCustomRange(startDate: string, endDate: string): string | null {
  const t = namespaceT('analytics');
  const start = new Date(startDate + 'T00:00:00.000Z');
  const end = new Date(endDate + 'T00:00:00.000Z');
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return t('seller.range.invalidDates');
  }
  const today = new Date();
  today.setUTCHours(23, 59, 59, 999);
  if (start > today || end > today) {
    return t('seller.range.futureDates');
  }
  const diffDays = (end.getTime() - start.getTime()) / 86400000;
  if (diffDays < 0) {
    return t('seller.range.startAfterEnd');
  }
  if (diffDays > MAX_RANGE_DAYS) {
    return t('seller.range.tooLong', { maxDays: MAX_RANGE_DAYS });
  }
  return null;
}

import { createAnalyticsStyles as createStyles } from './analyticsStyles';
import { useAnalyticsInsights } from './useAnalyticsInsights';

export function useSellerAnalytics() {
  const a11yRef = useRef<any>(null);
  useA11yAudit(a11yRef, 'SellerAnalyticsScreen');
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NavT>();
  const route = useRoute<SellerAnalyticsRoute>();
  const currentUser = useStore((s) => s.currentUser);
  const { isOffline } = useConnectivity();
  const { formatFromFiat, currencyCode } = useFormattedPrice();

  // ── Listing context ──
  const routeListingId = route.params?.listingId;
  const [selectedListingId, setSelectedListingId] = useState<string | null>(routeListingId ?? null);

  const [listings, setListings] = useState<ListingApiItem[]>([]);
  const [analytics, setAnalytics] = useState<SellerAnalytics | null>(null);
  const [topPerformersData, setTopPerformersData] = useState<TopPerformerListing[]>([]);
  const [needsAttentionData, setNeedsAttentionData] = useState<NeedsAttentionListing[]>([]);
  const [listingAnalytics, setListingAnalytics] = useState<ListingAnalyticsData | null>(null);
  const [dailyBreakdown, setDailyBreakdown] = useState<DailyBreakdownPoint[]>([]);

  const [period, setPeriod] = useState<Period>('30d');
  const [activeDimension, setActiveDimension] = useState<MetricDimension>('sales');
  const [chartViewMode, setChartViewMode] = useState<ChartViewMode>('bar');

  const [isLoading, setIsLoading] = useState(true);
  const [isListingLoading, setIsListingLoading] = useState(false);
  const [listingError, setListingError] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Error-channel split (useWalletData's refreshError pattern, 4cb4ad5b).
  // `isError` is the LOAD channel: the listings read has never succeeded, so
  // nothing is on screen and the full error state is the honest surface.
  // `refreshFailed` is the REFRESH channel: the figures are on screen and a
  // later read failed — they stay, and the inline notice carries the failure
  // instead of a silent stale screen or a swapped-out dashboard.
  const [isError, setIsError] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  // Whether a read has ever succeeded for the current scope. An empty shelf
  // is a legitimate result, so the state cannot answer this — the ledger
  // lives here. Reset on every full (effect-driven) load: a period switch or
  // a new identity asks a new question, and its failed first read is a load
  // failure, never a refresh failure over the previous selection's figures.
  const hasLoadedRef = useRef(false);
  const [partialError, setPartialError] = useState(false);
  // The period that produced the currently rendered data. While a refetch
  // for a new period is in flight (or failed), dataPeriodKey lags `period`
  // — the difference means the UI is showing stale-period numbers.
  const [dataPeriodKey, setDataPeriodKey] = useState<string | null>(null);
  // Request sequencing: rapid period switches race — the LAST request to
  // resolve wins, even when it belongs to an older selection. A monotonic
  // seq guard drops superseded responses.
  const generalSeq = useRef(0);
  const listingSeq = useRef(0);

  useEffect(() => {
    if (route.params?.listingId && route.params.listingId !== selectedListingId) {
      setSelectedListingId(route.params.listingId);
    }
  }, [route.params?.listingId, selectedListingId]);

  const loadGeneralAnalytics = useCallback(async () => {
    if (!currentUser?.id) return;
    const seq = ++generalSeq.current;
    try {
      // Track which sources failed so we can distinguish a genuine empty
      // result from a fetch failure — a .catch(() => []) on every source
      // makes "failed" look identical to "no data".
      let hadPartialFailure = false;
      const [listingsRes, analyticsData, topData, attentionData, dailyData] = await Promise.all([
        fetchUserListingsFromApi(currentUser.id, { limit: 100 }),
        fetchSellerAnalytics(currentUser.id, period).catch(() => { hadPartialFailure = true; return null; }),
        fetchTopPerformers(currentUser.id, 10, period).catch(() => { hadPartialFailure = true; return []; }),
        fetchNeedsAttention(currentUser.id, 5, period).catch(() => { hadPartialFailure = true; return []; }),
        fetchDailyBreakdown(currentUser.id, period).catch(() => { hadPartialFailure = true; return []; }),
      ]);
      // A newer request superseded this one — drop the stale response so
      // an old period's numbers can never overwrite the newer selection.
      if (seq !== generalSeq.current) return;
      // The read succeeded: these figures are now last-good data, so a later
      // failed refetch is a refresh failure over them, not a load failure.
      hasLoadedRef.current = true;
      setRefreshFailed(false);
      // The listings endpoint returns every status; the analytics scope is
      // real inventory only — drafts and deleted rows have no market data.
      setListings(listingsRes.items.filter((l) => l.status !== 'draft' && l.status !== 'deleted'));
      if (analyticsData) {
        setAnalytics(analyticsData);
      } else {
        hadPartialFailure = true;
      }
      setTopPerformersData(topData);
      setNeedsAttentionData(attentionData);
      setDailyBreakdown(dailyData);
      setPartialError(hadPartialFailure);
      setIsError(false);
      // Only stamp the data period when the headline analytics resolved —
      // a partial failure keeps the prior data visibly stale rather than
      // presenting old-period numbers under the new period's label.
      if (!hadPartialFailure || analyticsData) {
        setDataPeriodKey(periodKey(period));
      }
    } catch {
      if (seq !== generalSeq.current) return;
      // Channel split: with the figures on screen a failed refetch is a
      // REFRESH failure — the retained data stays and the inline notice
      // carries it. The full error state is reserved for the load channel: a
      // read that never succeeded, so nothing is on screen to keep.
      if (hasLoadedRef.current) {
        setRefreshFailed(true);
      } else {
        setIsError(true);
      }
    }
  }, [currentUser?.id, period]);

  const loadListingAnalytics = useCallback(async (listingId: string) => {
    if (!currentUser?.id) return;
    const seq = ++listingSeq.current;
    setIsListingLoading(true);
    setListingError(false);
    try {
      const data = await fetchListingAnalytics(currentUser.id, listingId, period);
      if (seq !== listingSeq.current) return;
      setListingAnalytics(data);
    } catch {
      if (seq !== listingSeq.current) return;
      setListingAnalytics(null);
      setListingError(true);
    } finally {
      if (seq === listingSeq.current) {
        setIsListingLoading(false);
      }
    }
  }, [currentUser?.id, period]);

  const load = useCallback(async () => {
    await loadGeneralAnalytics();
    // Listing analytics are fetched by the selectedListingId effect below —
    // no duplicate call here.
  }, [loadGeneralAnalytics]);

  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    // A full load (mount, identity change, period switch) asks a new question:
    // reset the has-loaded ledger so a failed read here surfaces as the load
    // channel, never as a refresh failure over the previous selection's
    // figures. Pull-to-refresh calls load() directly and keeps the ledger.
    hasLoadedRef.current = false;
    setRefreshFailed(false);
    load().finally(() => {
      if (mounted) setIsLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [load]);

  useEffect(() => {
    if (selectedListingId) {
      void loadListingAnalytics(selectedListingId);
    } else {
      setListingAnalytics(null);
    }
  }, [selectedListingId, loadListingAnalytics]);

  useEffect(() => {
    track('seller_dashboard_viewed', { scopedListingId: selectedListingId ?? undefined });
  }, [selectedListingId]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await load();
    setIsRefreshing(false);
  };

  const insights = useAnalyticsInsights({ listings, selectedListingId, analytics, period, activeDimension, dailyBreakdown, topPerformersData, needsAttentionData, colors, formatFromFiat });
  const hasZeroListings = listings.length === 0 && !isLoading && !isError;

  const handleListingSelect = (id: string | null) => {
    haptics.selection();
    setSelectedListingId(id);
  };

  const handleDimensionChange = (dim: MetricDimension) => {
    haptics.selection();
    setActiveDimension(dim);
  };

  // True while the rendered numbers belong to a different period than the
  // selected one — refetch in flight or failed. The UI must label this
  // rather than present old-period data under the new period's label.
  const isStalePeriodData =
    dataPeriodKey !== null && dataPeriodKey !== periodKey(period);

  return { a11yRef, colors, styles, navigation, currentUser, isOffline, formatFromFiat, currencyCode, selectedListingId, listings, analytics, listingAnalytics, period, setPeriod, activeDimension, chartViewMode, setChartViewMode, isLoading, isListingLoading, listingError, isRefreshing, isError, refreshFailed, partialError, isStalePeriodData, loadListingAnalytics, load, onRefresh, hasZeroListings, handleListingSelect, handleDimensionChange, ...insights };
}
export type SellerAnalyticsModel = ReturnType<typeof useSellerAnalytics>;
