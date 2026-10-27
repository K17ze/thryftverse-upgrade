/**
 * SyndicatePoolsScreen — the group-buy pools directory (web parity:
 * /co-own/pools). "Your pools" first (pools the viewer has committed to),
 * then every other pool sorted by how joinable it is: open, member-capped,
 * funded, executed, dissolved.
 *
 * Honesty posture: no /co-own/syndicates endpoints exist on the backend yet.
 * A 404 surfaces as SyndicatesUnavailableError from the service layer and the
 * screen renders the honest "Pools aren't available yet" state — the same
 * treatment the web PoolLiveNotice gives the whole pools surface — never a
 * fabricated list and never an error toast.
 */

import React from 'react';
import {
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import {
  listSyndicates,
  listCoOwnAssets,
  fetchCoOwnAssetById,
  SyndicatesUnavailableError,
  type MarketCoOwnAsset,
  type Syndicate,
} from '../services/marketApi';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useConnectivity } from '../hooks/useConnectivity';
import { Space, Stroke, LetterSpacing } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AppIcon } from '../components/common/AppIcon';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { FlagshipScreen, FlagshipHeader, SkeletonBlock } from '../components/flagship';
import { CoOwnStateCanvas, CoOwnOfflineBanner } from '../components/coown';
import { SyndicateRow } from '../components/coown/syndicate/SyndicateRow';
import { isMemberCapReached, memberByUserId, syndicatePhase } from '../components/coown/syndicate/syndicateDomain';
import { haptics } from '../utils/haptics';

type NavT = NativeStackNavigationProp<RootStackParamList>;

// Pools are rare today — one page of the catalogue covers the join in
// almost every case; leftovers resolve one-by-one below.
const CATALOGUE_LIMIT = 100;
const POOL_LIMIT = 50;

type PoolListRow =
  | { kind: 'section'; key: string; title: string }
  | { kind: 'pool'; key: string; syndicate: Syndicate; asset: MarketCoOwnAsset };

/** Joinability order — pools you can still act on first (web rank()). */
function joinabilityRank(s: Syndicate, asset: Pick<MarketCoOwnAsset, 'unitPriceGbp'>): number {
  switch (syndicatePhase(s, asset)) {
    case 'open':
      return isMemberCapReached(s) ? 1 : 0;
    case 'funded':
      return 2;
    case 'executed':
      return 3;
    default:
      return 4;
  }
}

function PoolsSkeleton() {
  return (
    <View style={styles.skeletonWrap} accessibilityLiveRegion="polite" accessibilityLabel="Loading pools">
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={styles.skeletonRow}>
          <SkeletonBlock width={56} height={56} radius={8} />
          <View style={styles.skeletonBody}>
            <SkeletonBlock width="55%" height={14} radius={4} />
            <SkeletonBlock width="80%" height={10} radius={4} />
            <SkeletonBlock width="65%" height={6} radius={3} />
          </View>
        </View>
      ))}
    </View>
  );
}

export default function SyndicatePoolsScreen() {
  const navigation = useNavigation<NavT>();
  const currentUser = useStore((state) => state.currentUser);
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const { isOffline } = useConnectivity();
  const viewerId = currentUser?.id ?? null;

  const [pools, setPools] = React.useState<Syndicate[]>([]);
  const [assetById, setAssetById] = React.useState<Map<string, MarketCoOwnAsset>>(new Map());
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [isUnavailable, setIsUnavailable] = React.useState(false);
  const [isError, setIsError] = React.useState(false);
  const mountedRef = React.useRef(true);
  const epochRef = React.useRef(0);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = React.useCallback(() => {
    const epoch = ++epochRef.current;
    setIsError(false);
    let cancelled = false;

    listSyndicates({ limit: POOL_LIMIT })
      .then(async (items) => {
        // Join each pool to its Co-Own target — the catalogue page covers
        // the common case; leftover assetIds resolve individually so a pool
        // is never silently dropped for paging reasons (web withAsset()).
        const map = new Map<string, MarketCoOwnAsset>();
        const catalogue = await listCoOwnAssets({ limit: CATALOGUE_LIMIT }).catch(() => [] as MarketCoOwnAsset[]);
        for (const asset of catalogue) map.set(asset.id, asset);
        const missing = [...new Set(items.map((s) => s.assetId).filter((id) => !map.has(id)))];
        await Promise.all(
          missing.map((id) =>
            fetchCoOwnAssetById(id)
              .then((asset) => { map.set(id, asset); })
              .catch(() => { /* pool rows without asset data are skipped below */ }),
          ),
        );
        if (cancelled || !mountedRef.current || epoch !== epochRef.current) return;
        setPools(items);
        setAssetById(map);
        setIsUnavailable(false);
      })
      .catch((error) => {
        if (cancelled || !mountedRef.current || epoch !== epochRef.current) return;
        if (error instanceof SyndicatesUnavailableError) {
          setIsUnavailable(true);
        } else {
          setIsError(true);
        }
      })
      .finally(() => {
        if (!cancelled && mountedRef.current && epoch === epochRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      });

    return () => { cancelled = true; };
  }, []);

  // Re-fetch on focus so a pool joined/created on a detail screen shows up.
  useFocusEffect(
    React.useCallback(() => {
      return load();
    }, [load]),
  );

  const formatGbp = React.useCallback(
    (valueGbp: number) => formatFromFiat(valueGbp, 'GBP', { displayMode: 'fiat', fiatFractionDigits: 2 }),
    [formatFromFiat],
  );

  const rows = React.useMemo<PoolListRow[]>(() => {
    const yours: { s: Syndicate; asset: MarketCoOwnAsset }[] = [];
    const discover: { s: Syndicate; asset: MarketCoOwnAsset }[] = [];
    for (const s of pools) {
      const asset = assetById.get(s.assetId);
      if (!asset) continue;
      (viewerId != null && memberByUserId(s, viewerId) ? yours : discover).push({ s, asset });
    }
    discover.sort((a, b) => {
      const ra = joinabilityRank(a.s, a.asset);
      const rb = joinabilityRank(b.s, b.asset);
      if (ra !== rb) return ra - rb;
      return b.s.createdAt.localeCompare(a.s.createdAt);
    });
    const out: PoolListRow[] = [];
    if (yours.length > 0) {
      out.push({ kind: 'section', key: 'yours', title: 'Your pools' });
      for (const { s, asset } of yours) {
        out.push({ kind: 'pool', key: `pool-${s.id}`, syndicate: s, asset });
      }
    }
    if (discover.length > 0) {
      out.push({ kind: 'section', key: 'discover', title: 'Open pools' });
      for (const { s, asset } of discover) {
        out.push({ kind: 'pool', key: `pool-${s.id}`, syndicate: s, asset });
      }
    }
    return out;
  }, [pools, assetById, viewerId]);

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('CoOwnHub');
  }, [navigation]);

  const handleStartPool = React.useCallback(() => {
    haptics.tap();
    navigation.navigate('CreateSyndicatePool');
  }, [navigation]);

  const handleRefresh = React.useCallback(() => {
    setIsRefreshing(true);
    load();
  }, [load]);

  const headerRightAction = React.useMemo(
    () => (
      <AnimatedPressable
        onPress={handleStartPool}
        accessibilityRole="button"
        accessibilityLabel="Start a pool"
        accessibilityHint="Create a group-buy pool for a Co-Own asset"
        hapticFeedback="light"
        style={styles.headerAction}
      >
        <AppIcon concept="add" size="standard" color="textPrimary" decorative />
      </AnimatedPressable>
    ),
    [handleStartPool],
  );

  const renderRow = React.useCallback(
    ({ item }: { item: PoolListRow }) => {
      if (item.kind === 'section') {
        return (
          <Text style={[styles.sectionTitle, { color: colors.textMuted }]} maxFontSizeMultiplier={1.25}>
            {item.title}
          </Text>
        );
      }
      return (
        <View style={[styles.poolRowWrap, { borderTopColor: colors.borderSubtle }]}>
          <SyndicateRow
            syndicate={item.syndicate}
            asset={item.asset}
            viewerId={viewerId}
            formatGbp={formatGbp}
            onPress={() => navigation.navigate('SyndicatePoolDetail', { syndicateId: item.syndicate.id })}
          />
        </View>
      );
    },
    [colors, formatGbp, navigation, viewerId],
  );

  const header = (
    <FlagshipHeader
      title="Pools"
      onBack={handleBack}
      rightAction={isUnavailable ? undefined : headerRightAction}
    />
  );

  // ── Honest states ──────────────────────────────────────────────────────
  // The pools surface renders a real state for every outcome — loading,
  // feature-unavailable (404), load failure, and the genuine empty book.

  if (isLoading) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false} contentStyle={styles.canvasContent}>
        <PoolsSkeleton />
      </FlagshipScreen>
    );
  }

  if (isUnavailable) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false} contentStyle={styles.canvasContent}>
        <View style={styles.canvasWrap}>
          <CoOwnStateCanvas
            variant="unavailable"
            title="Pools aren't available yet"
            subtitle="Group-buy pools ship once the backend connection lands."
            actionLabel="Back to Co-Own"
            onAction={() => navigation.navigate('CoOwnHub')}
          />
        </View>
      </FlagshipScreen>
    );
  }

  if (isError) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false} contentStyle={styles.canvasContent}>
        <View style={styles.canvasWrap}>
          <CoOwnStateCanvas
            variant="error"
            title="Pools unavailable"
            subtitle="We couldn't load the pools. Check your connection and try again."
            actionLabel="Retry"
            onAction={() => {
              setIsLoading(true);
              load();
            }}
          />
        </View>
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen header={header} scrollEnabled={false} contentStyle={styles.canvasContent}>
      <CoOwnOfflineBanner isOffline={isOffline} />
      {rows.length === 0 ? (
        <View style={styles.canvasWrap}>
          <CoOwnStateCanvas
            variant="empty"
            title="No pools yet"
            subtitle="Start a pool, pick an asset and invite members to co-fund the buy — or join one when pools open."
            actionLabel="Start a pool"
            onAction={handleStartPool}
          />
        </View>
      ) : (
        <FlashList
          data={rows}
          renderItem={renderRow}
          keyExtractor={(item) => item.key}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} tintColor={colors.textSecondary} />
          }
        />
      )}
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  canvasContent: {
    paddingHorizontal: 0,
    paddingTop: 0,
  },
  canvasWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  headerAction: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xxl,
  },
  sectionTitle: {
    paddingTop: Space.lg,
    paddingBottom: Space.xs,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: LetterSpacing.wide,
    textTransform: 'uppercase',
  },
  poolRowWrap: {
    borderTopWidth: Stroke.hairline,
  },
  skeletonWrap: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg,
    gap: Space.md,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
  },
  skeletonBody: {
    flex: 1,
    gap: Space.xs,
  },
});
