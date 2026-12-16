import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { Space, Radius } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { CachedImage } from '../components/CachedImage';
import { Sparkline } from '../components/charts/Sparkline';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { listCoOwnAssetsPage } from '../services/marketApi';
import { parseApiError } from '../lib/apiClient';
import { useToast } from '../context/ToastContext';
import {
  CoOwnLeaderboardSkeleton,
  CoOwnStateCanvas,
  CoOwnOfflineBanner,
} from '../components/coown';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { useConnectivity } from '../hooks/useConnectivity';
import { formatCoOwnGbp } from '../utils/currency';
import { readerLocale } from '../utils/readerLocale';
import { collectCoOwnScreenerPages } from '../../../packages/domain/coownScreener';

type NavT = NativeStackNavigationProp<RootStackParamList>;

interface LeaderboardAsset {
  id: string;
  title: string;
  image: string;
  totalUnits: number;
  availableUnits: number;
  unitPriceGBP: number;
  holders: number;
  isOpen: boolean;
  createdAt: string;
  updatedAt: string;
  marketMovePct24h: number | null;
  volume24hGbp: number | null;
}

export default function AssetLeaderboardScreen() {
  const navigation = useNavigation<NavT>();
  const { colors } = useAppTheme();
  const { formatFromFiat, currencyCode } = useFormattedPrice();
  const { show } = useToast();
  const { isOffline } = useConnectivity();

  const [assets, setAssets] = React.useState<LeaderboardAsset[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  // Error-channel split (useWalletData's refreshError pattern, 4cb4ad5b).
  // `isError` is the LOAD channel: the board read has never succeeded for the
  // current period, so nothing is on screen and the full-screen canvas is the
  // honest surface. `refreshError` is the REFRESH channel: the board is on
  // screen and a later read failed — it stays, and the failure rides the
  // inline SyncRetryBanner instead of swapping a populated market for "the
  // market is gone" over one network blip.
  const [isError, setIsError] = React.useState(false);
  const [refreshError, setRefreshError] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  // Whether the board read has ever succeeded for the current period. An
  // empty market is a legitimate result, so the state cannot answer this —
  // the ledger lives here. Reset on every initial (non-refresh) load: a period
  // switch asks a new question, and its failed first read is a load failure,
  // never a refresh failure over the previous period's board.
  const hasLoadedRef = React.useRef(false);
  const [period, setPeriod] = React.useState<'24h' | '7d' | '30d'>('24h');
  const [sortKey, setSortKey] = React.useState<'name' | 'price' | 'move' | 'volume' | 'holders' | 'allocated'>('volume');
  const [periodMoves, setPeriodMoves] = React.useState<Record<string, number | null>>({});
  const [periodSeries, setPeriodSeries] = React.useState<Record<string, number[]>>({});

  const loadLeaderboard = React.useCallback((mode: 'initial' | 'refresh' = 'initial') => {
    let cancelled = false;
    if (mode === 'refresh') {
      setRefreshing(true);
    } else {
      setIsLoading(true);
      hasLoadedRef.current = false;
    }
    setIsError(false);
    // A new attempt supersedes the previous failure: the inline notice
    // describes the last attempt, and this one is in flight.
    setRefreshError(null);

    (async () => {
      const interval = period === '24h' ? '1h' : period === '7d' ? '4h' : '1d';
      return collectCoOwnScreenerPages(
        ({limit,cursor,priceInterval})=>listCoOwnAssetsPage({limit,cursor,priceInterval}),
        {interval,limit:200},
      );
    })()
      .then(({assets:items,windowMetrics}) => {
        if (cancelled) return;
        // The read succeeded: this board is now last-good data, so a later
        // failed refetch is a refresh failure over it, not a load failure.
        hasLoadedRef.current = true;
        const metricById = new Map(windowMetrics.items.map((row) => [row.assetId, row.candles]));
        const moves: Record<string, number | null> = {};
        const series: Record<string, number[]> = {};
        for (const asset of items) {
          const candles = metricById.get(asset.id) ?? [];
          moves[asset.id] = candles.length >= 2 && candles[0]!.openGbpMinor > 0
            ? (candles[candles.length - 1]!.closeGbpMinor / candles[0]!.openGbpMinor - 1) * 100
            : period === '24h' ? asset.marketMovePct24h : null;
          series[asset.id] = candles.map((candle) => candle.closeGbpMinor);
        }
        setPeriodMoves(moves);
        setPeriodSeries(series);
        setAssets(items.map((item) => ({
          id: item.id,
          title: item.title,
          image: item.imageUrl ?? '',
          totalUnits: item.totalUnits,
          availableUnits: item.availableUnits,
          unitPriceGBP: item.unitPriceGbp,
          holders: item.holders,
          isOpen: item.isOpen,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          marketMovePct24h: item.marketMovePct24h,
          volume24hGbp: item.volume24hGbp,
        })));
      })
      .catch((err) => {
        if (cancelled) return;
        const parsed = parseApiError(err, 'Unable to load leaderboard');
        // With the board on screen a failed refresh is a REFRESH failure: the
        // retained rows stay and the failure rides the inline notice. The
        // toast and the full-screen canvas are reserved for the load channel —
        // a read that never succeeded, so nothing is on screen to keep.
        if (hasLoadedRef.current) {
          setIsError(false);
          setRefreshError(parsed.message);
          return;
        }
        show(parsed.message, 'error');
        setIsError(true);
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
          setRefreshing(false);
        }
      });

    return () => { cancelled = true; };
  }, [show, period]);

  React.useEffect(() => {
    const cleanup = loadLeaderboard();
    return cleanup;
  }, [loadLeaderboard]);

  const handleRefresh = React.useCallback(() => {
    loadLeaderboard('refresh');
  }, [loadLeaderboard]);

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) { navigation.goBack(); return; }
    navigation.navigate('CoOwnHub');
  }, [navigation]);

  // ── Rankings (no speculative price-move metrics) ──
  // Top by allocation: most allocated = most popular by real ownership
  const mostAvailable = React.useMemo(
    () => [...assets]
      .filter((asset) => asset.isOpen && asset.availableUnits > 0)
      .sort((a, b) => b.availableUnits - a.availableUnits)
      .slice(0, 5),
    [assets]
  );

  const topAllocated = React.useMemo(
    () => [...assets]
      .map((asset) => ({
        ...asset,
        allocatedPct: asset.totalUnits > 0
          ? (asset.totalUnits - asset.availableUnits) / asset.totalUnits
          : 0,
      }))
      .sort((a, b) => b.allocatedPct - a.allocatedPct)
      .slice(0, 5),
    [assets]
  );

  const newestListings = React.useMemo(
    () => [...assets]
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
      .slice(0, 5),
    [assets]
  );

  const rankedAssets = React.useMemo(() => {
    const value = (asset: LeaderboardAsset): number | string | null => {
      if (sortKey === 'name') return asset.title.toLocaleLowerCase();
      if (sortKey === 'price') return asset.unitPriceGBP;
      if (sortKey === 'move') return periodMoves[asset.id] ?? null;
      if (sortKey === 'volume') return asset.volume24hGbp;
      if (sortKey === 'holders') return asset.holders;
      return asset.totalUnits > 0 ? (asset.totalUnits - asset.availableUnits) / asset.totalUnits : 0;
    };
    return [...assets].sort((a, b) => {
      const av = value(a); const bv = value(b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return typeof av === 'string' && typeof bv === 'string' ? av.localeCompare(bv) : Number(bv) - Number(av);
    });
  }, [assets, periodMoves, sortKey]);


  const renderList = (
    title: string,
    data: Array<LeaderboardAsset & { allocatedPct?: number }>,
    metric: (asset: LeaderboardAsset & { allocatedPct?: number }) => { primary: string; secondary: string },
    sectionIndex: number
  ) => data.length > 0 ? (
    <View style={[styles.section, sectionIndex > 0 && styles.sectionSeparated, sectionIndex > 0 && { borderTopColor: colors.border }]}>
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.25}>{title}</Text>

      {data.map((asset, idx) => {
        const metricValue = metric(asset);
        return (
          <AnimatedPressable
            key={`${title}_${asset.id}`}
            style={[styles.row, { borderColor: colors.border }, idx === data.length - 1 && styles.lastRow]}
            onPress={() => navigation.navigate('AssetDetail', { assetId: asset.id })}
            scaleValue={0.985}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={`${title}, rank ${idx + 1}, ${asset.title}, ${metricValue.primary}, ${metricValue.secondary}`}
          >
            <Text style={[styles.rank, { color: colors.textMuted }]} maxFontSizeMultiplier={1.2}>{idx + 1}</Text>
            <CachedImage
              uri={asset.image}
              style={styles.thumb}
              containerStyle={styles.thumbContainer}
              contentFit="cover"
              emptyLabel={asset.title}
              emptyIcon="image-outline"
            />
            <View style={styles.rowBody}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]} numberOfLines={1} maxFontSizeMultiplier={1.25}>{asset.title}</Text>
              <View style={styles.priceRow}>
                {/* The stored price is GBP (unit_price_gbp) — it used to be
                    written with the 1ZE suffix on a sterling number. The
                    converted line is the reader's display currency and is
                    shown only when it differs from the stored one, so a GBP
                    reader does not see the same figure twice. */}
                <Text style={[styles.rowPrice, { color: colors.textSecondary }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{formatCoOwnGbp(asset.unitPriceGBP)}</Text>
                {currencyCode !== 'GBP' ? (
                  <Text style={[styles.rowSub, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{formatFromFiat(asset.unitPriceGBP, 'GBP', { displayMode: 'fiat' })}</Text>
                ) : null}
              </View>
            </View>
            <View style={styles.metricGroup}>
              <Text style={[styles.metric, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.2}>{metricValue.primary}</Text>
              {(periodSeries[asset.id]?.length ?? 0) > 1 ? <Sparkline values={periodSeries[asset.id]!} width={68} height={24} color={(periodSeries[asset.id]!.at(-1) ?? 0) >= periodSeries[asset.id]![0]! ? colors.successText : colors.dangerText} /> : null}
            </View>
          </AnimatedPressable>
        );
      })}
    </View>
  ) : null;

  if (isLoading) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title="Market overview"
            onBack={handleBack}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        <CoOwnLeaderboardSkeleton />
      </FlagshipScreen>
    );
  }

  // Load channel only: loadLeaderboard sets isError when the board read has
  // never succeeded for this period, so nothing is on screen and the
  // full-screen canvas is the honest surface. A failed refresh keeps the
  // board below and rides the inline notice instead.
  if (isError) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title="Market overview"
            onBack={handleBack}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        <CoOwnStateCanvas
          variant="error"
          actionLabel="Try again"
          onAction={() => loadLeaderboard()}
        />
      </FlagshipScreen>
    );
  }

  if (assets.length === 0) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title="Market overview"
            onBack={handleBack}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        <CoOwnStateCanvas
          variant="empty"
          title="No market overview yet"
          subtitle="Supply and issue rankings appear after real instruments are issued."
          actionLabel="Browse items"
          onAction={() => navigation.navigate('CoOwnHub')}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title="Market overview"
          subtitle="Issued supply and recency"
          onBack={handleBack}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      {/* ── Status band — one notice at a time ──
          A failed refresh never replaces the populated board: the retained
          rows stay and the inline notice names the failure (loadLeaderboard's
          refreshError channel — the useWalletData split). While the notice
          stands it owns this band, so the passive offline banner is not
          stacked beneath it. */}
      {refreshError !== null ? (
        <SyncRetryBanner
          message={refreshError}
          onRetry={() => void loadLeaderboard('refresh')}
          telemetryContext="coown_leaderboard_sync"
          containerStyle={styles.refreshNotice}
        />
      ) : (
        <CoOwnOfflineBanner isOffline={isOffline} />
      )}

      <View style={{ paddingHorizontal: Space.md, paddingTop: Space.md, gap: Space.sm }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Space.xs }}>
          {(['24h', '7d', '30d'] as const).map((value) => <AnimatedPressable key={value} onPress={() => setPeriod(value)} style={[styles.periodChip, { borderColor: period === value ? colors.textPrimary : colors.border, backgroundColor: period === value ? colors.surfaceAlt : 'transparent' }]} accessibilityRole="button" accessibilityState={{ selected: period === value }}><Text style={{ color: colors.textPrimary }}>{value}</Text></AnimatedPressable>)}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Space.xs }}>
          {([
            ['name', 'Name'], ['price', 'Price'], ['move', 'Move'], ['volume', '24h volume'], ['holders', 'Holders'], ['allocated', 'Allocation'],
          ] as const).map(([key, label]) => <AnimatedPressable key={key} onPress={() => setSortKey(key)} style={[styles.periodChip, { borderColor: sortKey === key ? colors.brand : colors.border }]} accessibilityRole="button" accessibilityState={{ selected: sortKey === key }}><Text style={{ color: colors.textSecondary }}>{label}</Text></AnimatedPressable>)}
        </ScrollView>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textSecondary}
          />
        }
      >
        {renderList(
          'Most allocated',
          topAllocated,
          (asset) => ({ primary: `${Math.round((asset.allocatedPct ?? 0) * 100)}%`, secondary: 'units allocated' }),
          0
        )}
        {renderList(
          'Available supply',
          mostAvailable,
          (asset) => ({ primary: `${asset.availableUnits}/${asset.totalUnits}`, secondary: 'units available' }),
          1
        )}
        {renderList(
          'New issues',
          newestListings,
          (asset) => ({
            primary: asset.createdAt
              ? new Date(asset.createdAt).toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short' })
              : '—',
            secondary: 'issue date',
          }),
          2
        )}
        {renderList(
          'All markets',
          rankedAssets,
          (asset) => {
            if (sortKey === 'name') return { primary: asset.title, secondary: 'market' };
            if (sortKey === 'price') return { primary: formatFromFiat(asset.unitPriceGBP, 'GBP', { displayMode: 'fiat' }), secondary: 'unit price' };
            if (sortKey === 'move') {
              const move = periodMoves[asset.id];
              return { primary: move == null ? '—' : `${move >= 0 ? '+' : ''}${move.toFixed(2)}%`, secondary: period };
            }
            if (sortKey === 'volume') return { primary: asset.volume24hGbp == null ? '—' : formatFromFiat(asset.volume24hGbp, 'GBP', { displayMode: 'fiat' }), secondary: '24h volume' };
            if (sortKey === 'holders') return { primary: String(asset.holders), secondary: 'holders' };
            const allocation = asset.totalUnits > 0 ? Math.round(((asset.totalUnits - asset.availableUnits) / asset.totalUnits) * 100) : 0;
            return { primary: `${allocation}%`, secondary: `${asset.totalUnits - asset.availableUnits}/${asset.totalUnits} allocated` };
          },
          3,
        )}
        <View style={{ height: Space.xxl }} />
      </ScrollView>
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
  },
  // Inline refresh notice (WalletScreen's status-band geometry): inset to the
  // content's horizontal padding so it aligns with the period chips below.
  refreshNotice: {
    marginHorizontal: Space.md,
    marginTop: Space.sm,
  },
  periodChip: { paddingHorizontal: Space.sm, paddingVertical: Space.xs, borderWidth: StyleSheet.hairlineWidth, borderRadius: Radius.full },
  section: {
    paddingVertical: Space.lg,
  },
  sectionSeparated: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sectionTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    marginBottom: Space.sm,
  },
  row: {
    minHeight: Space.xxl + Space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  lastRow: {
    borderBottomWidth: 0,
  },
  rank: {
    width: Space.mdLg,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  thumbContainer: {
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  thumb: {
    width: Space.xxl + Space.xs,
    height: Space.xxl + Space.xs,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: Space.xxs,
  },
  rowTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs,
    minWidth: 0,
  },
  rowPrice: {
    flexShrink: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  rowSub: {
    flexShrink: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  metricGroup: {
    maxWidth: 112,
    minWidth: 76,
    alignItems: 'flex-end',
    gap: Space.xs / 4,
  },
  metric: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
    maxWidth: '100%',
  },
  metricLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'right',
  },
});
