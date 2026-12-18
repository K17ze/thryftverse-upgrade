/**
 * DistributionHistoryScreen — view distribution history across positions.
 *
 * Spec 10 §7.1: distributions are first-class timeline entries. This screen
 * aggregates distribution events from the user's positions via the backend
 * /co-own/distributions endpoint. Per AGENTS.md §11, the backend is
 * authoritative — this screen shows real data with proper loading/error/empty
 * states.
 *
 * No first-distribution celebration lives here by design (co-own research
 * item 6, evaluated 2026-12-18 — skipped, not missed): the money's arrival
 * happens off this surface (settlement runs server-side), so opening the
 * ledger is passive observation, not the moment an S3 success treatment
 * belongs to; a treatment gated on the settled count would need new
 * persisted "seen" state to stay one-time — without it, it re-fires on
 * every open while the ledger holds exactly one settled row; and a success
 * haptic on mount is the passive-transition haptic the motion grammar
 * prohibits. The austere ledger composition (hero number on canvas, no
 * chrome) has no home for a celebration surface either. The research
 * explicitly permits skipping.
 */
import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppSwitch } from '../components/primitives/AppSwitch';
import { FlashList } from '@shopify/flash-list';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { ListPaginationFooter, type ListPaginationFooterState } from '../components/ListPaginationFooter';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { Control, Radius, Space } from '../theme/designTokens';
import { ListPrefetch } from '../constants/listPrefetch';
import { TypographyV2 } from '../theme/typography.v2';
import { haptics } from '../utils/haptics';
import {
  normaliseDistributionStatus,
  isReinvestmentFailure,
  resolveDistributionCashEffect,
  resolveDistributionStatusLabelKey,
  resolveDistributionTypeLabelKey,
  summariseDistributionLedger,
  type DistributionCashEffect,
} from '../../../packages/domain/coownDistributionLedger';
import {
  CoOwnStateCanvas } from '../components/coown';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { CoOwnDistributionCalendar } from '../components/coown/CoOwnDistributionCalendar';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { CoOwnActivitySkeleton } from '../components/coown/CoOwnSkeletons';
import { fetchCoOwnDistributions, fetchDripEnrollments, updateDripEnrollment, fetchCoOwnAssetById, type CoOwnDistribution, type CoOwnDistributionAggregate } from '../services/marketApi';
import { useToast } from '../context/ToastContext';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { readerLocale } from '../utils/readerLocale';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when the component renders outside the app bootstrap (tests, sheets).
import '../i18n/i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';

type RouteT = RouteProp<RootStackParamList, 'DistributionHistory'>;
type NavT = NativeStackNavigationProp<RootStackParamList>;

/** U55: Per-asset DRIP enrollment state. Distinguishes fetch failure
 * ('unknown') from explicitly-not-enrolled ('off'), and tracks per-asset
 * pending and error states instead of a single scalar. */
interface DripAssetState {
  /** Whether the user is enrolled in DRIP for this asset. */
  enrolled: boolean;
  /** Whether the enrollment status is unknown (fetch failed). */
  unknown: boolean;
  /** Whether a toggle is in progress for this specific asset. */
  pending: boolean;
  /** Error message from the last toggle attempt, null when clean. */
  error: string | null;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function DistributionHistoryScreen() {
  useScreenCaptureProtection();
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const { colors } = useAppTheme();
  const filterAssetId = route.params?.assetId;
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const { t } = useAppTranslation('coOwn');
  const formatDistributionAmount = React.useCallback(
    (minor: number) => formatFromFiat(minor / 100, 'GBP', { displayMode: 'fiat', fiatFractionDigits: 2 }),
    [formatFromFiat],
  );

  const [distributions, setDistributions] = React.useState<CoOwnDistribution[]>([]);
  const [distributionAggregates, setDistributionAggregates] = React.useState<CoOwnDistributionAggregate[]>([]);
  const [distributionScope, setDistributionScope] = React.useState<'user' | 'asset_aggregates'>('user');
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  // Error-channel split (useWalletData's refreshError pattern, 4cb4ad5b).
  // `error` is the LOAD channel: this scope's distributions read has never
  // succeeded, so nothing is on screen and the full-screen canvas is the
  // honest surface. `refreshError` is the REFRESH channel: last-good
  // distributions are on screen and a later read (pull-to-refresh, focus
  // refetch, DRIP retry) failed — they stay, and the failure rides the inline
  // SyncRetryBanner instead of swapping a populated ledger for "your
  // distributions are gone" over one network blip.
  const [error, setError] = React.useState<string | null>(null);
  const [refreshError, setRefreshError] = React.useState<string | null>(null);
  // Whether this scope's distributions read has ever succeeded. The rows
  // cannot answer this — an empty ledger is a legitimate result — so the
  // ledger lives here. Reset on every non-silent load: a fresh scope's first
  // read is not "last-good data" for the previous scope's rows, so a failed
  // first read there is a load failure, never a refresh failure over someone
  // else's ledger.
  const hasLoadedRef = React.useRef(false);
  const [assetTitles, setAssetTitles] = React.useState<Record<string, string>>({});

  // U50: Pagination — backend supports cursor-based pagination; track
  // nextCursor so the user can load beyond the first 100 rows.
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [loadMoreError, setLoadMoreError] = React.useState<string | null>(null);

  // DRIP enrollment state
  const { show: showToast } = useToast();
  // U55: Per-asset enrollment state with unknown/pending/error tracking.
  const [dripStates, setDripStates] = React.useState<Record<string, DripAssetState>>({});
  // U55: Section-level fetch error — distinct from per-asset toggle errors.
  const [dripFetchError, setDripFetchError] = React.useState<string | null>(null);

  const loadDistributions = React.useCallback(async (silent = false) => {
    if (!silent) {
      // Non-silent = this scope's first read (mount / asset-scope change) or
      // an explicit retry from the error state. The rows in state belong to
      // the previous scope's read — the ledger resets so a failed read here
      // surfaces as the load channel, never as a refresh failure qualifying
      // another scope's ledger.
      hasLoadedRef.current = false;
    }
    try {
      setError(null);
      setLoadMoreError(null);
      // A new attempt supersedes the previous failure: the inline notice
      // describes the last attempt, and this one is in flight.
      setRefreshError(null);
      /* U55: Whether the enrollment fetch failed is a fact this call produces, and it is now held
       * locally. The old code read `dripFetchError` back out of React state — but `setDripFetchError`
       * has no effect on the value this closure already captured, so on the load where a failure
       * first happened (the normal case: mount) it read `null`, `dripFailed` came out false, and
       * every holding was drawn as explicitly not enrolled. That is the exact claim the 'unknown'
       * state was written to avoid. It also made the loader depend on that state to compute an
       * answer, so writing it rebuilt the loader and the effect fetched the whole screen a second
       * time. */
      let dripLoadError: string | null = null;
      const [result, dripResult] = await Promise.all([
        fetchCoOwnDistributions({ assetId: filterAssetId, limit: 100 }),
        fetchDripEnrollments().catch((err): [] => {
          // U55: Preserve the fetch error instead of silently treating
          // failure as "no enrollments" (which is indistinguishable from
          // explicitly-not-enrolled).
          dripLoadError = err instanceof Error ? err.message : t('distributions.errors.dripLoad');
          return [];
        }),
      ]);
      setDripFetchError(dripLoadError);
      // The read succeeded: these distributions are now last-good data, so a
      // later failed refetch is a refresh failure over them, not a load
      // failure.
      hasLoadedRef.current = true;
      setDistributions(result.items);
      setDistributionAggregates(result.aggregates);
      setDistributionScope(result.scope);
      setNextCursor(result.nextCursor);

      // U55: Build per-asset state. Assets from a successful fetch are
      // 'loaded' (enrolled or off). When the fetch failed, all assets
      // derived from distributions are marked 'unknown'.
      const dripMap: Record<string, DripAssetState> = {};
      const dripFailed = dripLoadError !== null;
      // Collect asset IDs from both distributions and enrollments
      const allAssetIds = new Set<string>();
      result.items.forEach((d) => allAssetIds.add(d.assetId));
      dripResult.forEach((e) => allAssetIds.add(e.assetId));
      allAssetIds.forEach((id) => {
        dripMap[id] = { enrolled: false, unknown: dripFailed, pending: false, error: null };
      });
      dripResult.forEach((e) => {
        dripMap[e.assetId] = { enrolled: e.enrolled, unknown: false, pending: false, error: null };
      });
      setDripStates(dripMap);

      // Fetch asset titles for all unique assetIds so we never expose raw IDs.
      const uniqueAssetIds = new Set<string>();
      result.items.forEach((d) => uniqueAssetIds.add(d.assetId));
      dripResult.forEach((e) => uniqueAssetIds.add(e.assetId));
      const titleEntries = await Promise.all(
        Array.from(uniqueAssetIds).map(async (id) => {
          try {
            const asset = await fetchCoOwnAssetById(id);
            return [id, asset.title] as const;
          } catch {
            return [id, ''] as const;
          }
        })
      );
      const titleMap: Record<string, string> = {};
      titleEntries.forEach(([id, title]) => { if (title) titleMap[id] = title; });
      setAssetTitles(titleMap);
    } catch (err) {
      const message = err instanceof Error ? err.message : t('distributions.errors.load');
      // With last-good distributions on screen a failed refetch is a REFRESH
      // failure: the retained ledger stays and the failure rides the inline
      // notice. The full-screen canvas is reserved for the load channel — a
      // read that never succeeded for this scope, so nothing is on screen to
      // keep.
      if (hasLoadedRef.current) {
        setRefreshError(message);
        return;
      }
      setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filterAssetId, t]);

  React.useEffect(() => {
    void loadDistributions();
  }, [loadDistributions]);

  // U55: Cross-screen consistency — reload DRIP enrollments when the
  // screen regains focus so changes made elsewhere (e.g. AssetDetail)
  // are reflected without a manual pull-to-refresh. Silent: the retained
  // ledger stays on screen, and a failed refetch rides the inline notice.
  useFocusEffect(
    React.useCallback(() => {
      // Only refetch DRIP state on focus if we already have data (avoid
      // double-fetch on initial mount — loadDistributions handles that).
      if (!loading) {
        void loadDistributions(true);
      }
    }, [loadDistributions, loading])
  );

  // U50: Load more distributions via cursor pagination. A failed page is kept as state, not only a
  // toast: the ledger below it is still true, and the reader needs to see that there is more behind
  // it that did not arrive, with a way to ask again.
  const handleLoadMore = React.useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const result = await fetchCoOwnDistributions({ assetId: filterAssetId, limit: 100, cursor: nextCursor });
      setDistributions((prev) => [...prev, ...result.items]);
      setNextCursor(result.nextCursor);
      setLoadMoreError(null);
    } catch (err) {
      setLoadMoreError(err instanceof Error ? err.message : t('distributions.errors.loadMore'));
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore, filterAssetId, t]);

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) { navigation.goBack(); return; }
    navigation.navigate('CoOwnHub');
  }, [navigation]);

  const handleRefresh = React.useCallback(() => {
    haptics.tap();
    setRefreshing(true);
    // Silent: the RefreshControl spinner is the loading affordance, and a
    // non-silent load would reset the ledger so a failed pull would swap the
    // populated ledger for the full error canvas (useWalletData's
    // handleRefresh).
    void loadDistributions(true);
  }, [loadDistributions]);

  // U55: Section-level retry for DRIP enrollment fetch failures. Silent: this
  // retries over the retained ledger, so a failure here is a refresh failure,
  // not a load failure over rows the reader can still see.
  const handleRetryDrip = React.useCallback(() => {
    haptics.tap();
    setDripFetchError(null);
    void loadDistributions(true);
  }, [loadDistributions]);

  const handleToggleDrip = React.useCallback(async (assetId: string, enrolled: boolean) => {
    // U55: Per-asset pending state instead of a single scalar.
    setDripStates((prev) => ({
      ...prev,
      [assetId]: { ...(prev[assetId] ?? { enrolled: false, unknown: false, pending: false, error: null }), pending: true, error: null },
    }));
    // Optimistic update
    setDripStates((prev) => ({
      ...prev,
      [assetId]: { ...(prev[assetId] ?? { enrolled: false, unknown: false, pending: false, error: null }), enrolled },
    }));
    try {
      await updateDripEnrollment(assetId, enrolled);
      haptics.success();
      showToast(enrolled ? t('distributions.toasts.dripEnabled') : t('distributions.toasts.dripDisabled'), 'success');
      setDripStates((prev) => ({
        ...prev,
        [assetId]: { ...(prev[assetId] ?? { enrolled: false, unknown: false, pending: false, error: null }), pending: false, error: null },
      }));
    } catch (err) {
      // Revert
      setDripStates((prev) => ({
        ...prev,
        [assetId]: {
          ...(prev[assetId] ?? { enrolled: false, unknown: false, pending: false, error: null }),
          enrolled: !enrolled,
          pending: false,
          error: err instanceof Error ? err.message : t('distributions.errors.dripUpdate'),
        },
      }));
      showToast(t('distributions.errors.dripUpdate'), 'error');
    }
  }, [showToast, t]);

  /* A scheduled distribution is a forecast: no cash, no record date passed, and it already has its
   * own home in the Upcoming section below. It was also rendered in the history ledger below, signed
   * "+£…", so one row was read as both a future schedule and a past payment, and its amount joined
   * no total. A row now appears in exactly one place, chosen by what it is. */
  const ledgerRows = React.useMemo(
    () => distributions.filter((d) => normaliseDistributionStatus(d.status) !== 'scheduled'),
    [distributions],
  );

  /* The money totals come from the same rule the tax document uses, not from a list of statuses
   * written next to the JSX that shows them. See packages/domain/coownDistributionLedger.js:
   * `reinvest_failed` is declared income whose reinvestment leg failed, and the backend says so in
   * the query that produces the annual statement — "they belong on the document … rather than
   * vanishing". This screen printed those rows in the list and counted them nowhere. */
  const ledger = React.useMemo(() => summariseDistributionLedger(ledgerRows), [ledgerRows]);

  // Upcoming — the forward-looking slice of the same fetched list. This
  // section replaces the asset-detail "Distribution calendar" disclosure:
  // one canonical timeline lives here, not two duplicate rows upstream.
  // The status is read through the canonical ledger vocabulary — the same
  // module the ledger rows above use — rather than a raw string comparison.
  const upcomingEntries = React.useMemo(
    () => distributions
      .filter((d) => normaliseDistributionStatus(d.status) === 'scheduled')
      .map((d) => ({
        id: d.id,
        date: d.projectedPayableDate ?? d.createdAt,
        perUnitGbp: d.perUnitGbpMinor != null ? d.perUnitGbpMinor / 100 : 0,
        totalPoolGbp: d.amountGbpMinor != null ? d.amountGbpMinor / 100 : 0,
        status: 'scheduled' as const,
        recordDate: d.recordDate ?? null,
        exDate: d.exDate ?? null,
        payableDate: d.projectedPayableDate ?? null,
      })),
    [distributions],
  );

  // Ledger rows collapse to one line each — detail (reference, dates,
  // proceeds waterfall) expands in place on tap.
  const [expandedIds, setExpandedIds] = React.useState<ReadonlySet<string>>(new Set());
  const toggleExpanded = React.useCallback((id: string) => {
    haptics.tap();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); } else { next.add(id); }
      return next;
    });
  }, []);

  const keyExtractor = React.useCallback((row: CoOwnDistribution) => row.id, []);

  /* One ledger row: collapsed to a single line, detail — reference, dates, the proceeds waterfall —
   * expands in place on tap. Its colour, its sign and the words that name it are read from the same
   * answers the totals above it are built from. A row and the total it belongs to cannot then
   * contradict each other, which is exactly what they used to do: a `pending` row and a
   * `reinvest_failed` row both carried a "+" while contributing nothing to any total. */
  const renderLedgerItem = React.useCallback(
    ({ item: dist, index }: { item: CoOwnDistribution; index: number }) => {
      const cashEffect = resolveDistributionCashEffect(dist.status);
      const failedLeg = isReinvestmentFailure(dist.status);
      const amountColor = failedLeg
        ? colors.dangerText
        : cashEffect === 'credited'
          ? colors.successText
          : cashEffect === 'converted'
            ? colors.brand
            : cashEffect === 'clawedBack'
              ? colors.dangerText
              : cashEffect === 'notYetPaid'
                ? colors.warningText
                : colors.textSecondary;

      /* A sign is a claim about the reader's balance: money arrived, or money was taken back. A
       * pending, converted or retained amount makes neither claim, so it carries no sign. */
      const sign = cashEffect === 'credited' ? '+' : cashEffect === 'clawedBack' ? '−' : '';
      const amountLabel = `${sign}${formatDistributionAmount(dist.amountGbpMinor)}`;

      const typeLabel = t(resolveDistributionTypeLabelKey(dist.distributionType));
      /* A status the product has no word for is not given one invented from the column value. The
       * amount still renders — it is real money — and no total counts it. */
      const statusKey = resolveDistributionStatusLabelKey(dist.status);

      const expanded = expandedIds.has(dist.id);
      const dividesRows = index + 1 < ledgerRows.length;

      return (
        <View style={dividesRows ? [styles.rowSeparated, { borderTopColor: colors.borderSubtle }] : undefined}>
          <Pressable
            onPress={() => toggleExpanded(dist.id)}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={`${typeLabel}, ${formatDate(dist.settledAt ?? dist.createdAt)}, ${amountLabel}`}
            style={({ pressed }) => [styles.distRow, pressed && { opacity: 0.6 }]}
          >
            <View style={styles.distHeaderText}>
              <Text style={[styles.distType, { color: colors.textPrimary }]} numberOfLines={1}>
                {typeLabel}
              </Text>
              <Text style={[styles.distDate, { color: colors.textMuted }]} numberOfLines={1}>
                {[formatDate(dist.settledAt ?? dist.createdAt), assetTitles[dist.assetId]].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Text style={[styles.amountText, { color: amountColor }]}>{amountLabel}</Text>
            <AppIcon concept={expanded ? 'chevron-up' : 'chevron-down'} size="sm" color="textMuted" decorative />
          </Pressable>
          {expanded ? (
            <View style={styles.distDetails}>
              {dist.reference && (
                <View style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{t('distributions.details.reference')}</Text>
                  <Text style={[styles.detailValue, { color: colors.textPrimary }]}>{dist.reference}</Text>
                </View>
              )}
              {statusKey ? (
                <View style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{t('distributions.details.status')}</Text>
                  <Text style={[styles.detailValue, { color: amountColor }]}>{t(statusKey)}</Text>
                </View>
              ) : null}
              {/* Record / ex / payable dates — rendered only when the
                  payload carries them; never fabricated. */}
              {dist.recordDate && (
                <View style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{t('distributions.details.recordDate')}</Text>
                  <Text style={[styles.detailValue, { color: colors.textPrimary }]}>{formatDate(dist.recordDate)}</Text>
                </View>
              )}
              {dist.exDate && (
                <View style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{t('distributions.details.exDate')}</Text>
                  <Text style={[styles.detailValue, { color: colors.textPrimary }]}>{formatDate(dist.exDate)}</Text>
                </View>
              )}
              {dist.projectedPayableDate && (
                <View style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{t('distributions.details.payable')}</Text>
                  <Text style={[styles.detailValue, { color: colors.textPrimary }]}>{formatDate(dist.projectedPayableDate)}</Text>
                </View>
              )}
              {/* Proceeds waterfall — honest partial waterfall built only
                  from fields the contract actually carries
                  (amountGbpMinor, perUnitGbpMinor, unitsAtRecord). The
                  payload has no separate cost/fee lines, so none are
                  invented — the note below says so. */}
              <View style={[styles.waterfall, { borderTopColor: colors.borderSubtle }]}>
                <Text style={[styles.waterfallTitle, { color: colors.textMuted }]}>{t('distributions.details.proceeds')}</Text>
                <View style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{t('distributions.details.gross')}</Text>
                  <Text style={[styles.detailValue, { color: colors.textPrimary }]}>
                    {formatDistributionAmount(dist.amountGbpMinor)}
                  </Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{t('distributions.details.perUnit')}</Text>
                  <Text style={[styles.detailValue, { color: colors.textPrimary }]}>
                    {dist.perUnitGbpMinor == null ? '—' : formatDistributionAmount(dist.perUnitGbpMinor)}
                  </Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{t('distributions.details.unitsAtRecord')}</Text>
                  <Text style={[styles.detailValue, { color: colors.textPrimary }]}>{dist.unitsAtRecord}</Text>
                </View>
                <View style={[styles.detailRow, styles.waterfallNet, { borderTopColor: colors.borderSubtle }]}>
                  <Text style={[styles.detailLabel, { color: colors.textPrimary }]}>
                    {cashEffect === 'notYetPaid'
                      ? t('distributions.details.projected')
                      : cashEffect === 'clawedBack'
                        ? t('distributions.details.paidReversed')
                        : t('distributions.details.youReceived')}
                  </Text>
                  <Text style={[styles.detailValue, { color: amountColor }]}>
                    {formatDistributionAmount(dist.amountGbpMinor)}
                  </Text>
                </View>
                <Text style={[styles.waterfallNote, { color: colors.textMuted }]}>
                  {t('distributions.details.noFeesNote')}
                </Text>
              </View>
            </View>
          ) : null}
        </View>
      );
    },
    [assetTitles, colors, expandedIds, formatDistributionAmount, ledgerRows.length, styles, t, toggleExpanded],
  );

  /* The end of a page. `loading` and `error` describe the request; `end` is a claim about the data,
   * and this server states it — a null cursor after loaded rows means the keyset is exhausted. A
   * failed page used to surface only as a toast, leaving the ledger looking complete with more rows
   * unseen behind it. */
  const listFooterState: ListPaginationFooterState | null = loadingMore
    ? 'loading'
    : loadMoreError
      ? 'error'
      : !nextCursor && ledgerRows.length > 0
        ? 'end'
        : null;

  const renderListFooter = React.useCallback(
    () => (
      listFooterState === null
        ? null
        : (
          <ListPaginationFooter
            state={listFooterState}
            labels={{
              loading: t('distributions.pagination.loading'),
              failed: t('distributions.pagination.failed'),
              retry: t('distributions.actions.retry'),
              end: t('distributions.pagination.end'),
            }}
            onRetry={() => { haptics.tap(); setLoadMoreError(null); void handleLoadMore(); }}
          />
        )
    ),
    [handleLoadMore, listFooterState, t],
  );

  /* The furniture that scrolls above the ledger: the total, the schedule, the reinvestment
   * controls, and the heading the rows belong to. It is a list header rather than siblings of
   * the list because a screen whose subject is a ledger should give the ledger the viewport once
   * the claims above it have been read. */
  const ledgerHeader = (
    <>
      {/* Total — typographic hero on canvas. The number is the
          object; no card, no icon, no badge chrome. */}
      <View style={styles.section}>
        <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>{t('distributions.summary.totalReceived')}</Text>
        <Text style={[styles.summaryValue, { color: colors.successText }]}>
          {formatDistributionAmount(ledger.income.totalGbpMinor)}
        </Text>
        <Text style={[styles.summaryCount, { color: colors.textSecondary }]}>
          {t('distributions.summary.settledCount', { count: ledger.income.count })}
        </Text>
        {/* U50: The rest of the ledger's money, each named as what it is. Owed-but-unpaid and
            taken-back sit outside the total. A failed reinvestment sits *inside* it and is still
            shown apart: it is declared income whose reinvestment leg failed, and the annual
            statement reports `totalReinvestFailedGbpMinor` beside the total for the same reason —
            a subset folded into a sum is a subset that no longer exists. */}
        {ledger.reinvestmentFailed.count > 0 || ledger.inFlight.count > 0 || ledger.reversal.count > 0 ? (
          <View style={styles.summaryBreakdown}>
            {ledger.reinvestmentFailed.count > 0 ? (
              <View style={[styles.breakdownRow, { borderTopColor: colors.borderSubtle }]}>
                <Text style={[styles.breakdownLabel, { color: colors.textMuted }]}>{t('distributions.statuses.reinvestFailed')}</Text>
                <Text style={[styles.breakdownValue, { color: colors.dangerText }]}>
                  {formatDistributionAmount(ledger.reinvestmentFailed.totalGbpMinor)}
                </Text>
              </View>
            ) : null}
            {ledger.inFlight.count > 0 ? (
              <View style={[styles.breakdownRow, { borderTopColor: colors.borderSubtle }]}>
                <Text style={[styles.breakdownLabel, { color: colors.textMuted }]}>{t('distributions.summary.pending')}</Text>
                <Text style={[styles.breakdownValue, { color: colors.warningText }]}>
                  {formatDistributionAmount(ledger.inFlight.totalGbpMinor)}
                </Text>
              </View>
            ) : null}
            {ledger.reversal.count > 0 ? (
              <View style={[styles.breakdownRow, { borderTopColor: colors.borderSubtle }]}>
                <Text style={[styles.breakdownLabel, { color: colors.textMuted }]}>{t('distributions.summary.reversed')}</Text>
                <Text style={[styles.breakdownValue, { color: colors.dangerText }]}>
                  {formatDistributionAmount(ledger.reversal.totalGbpMinor)}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      {/* Upcoming — scheduled distributions, the forward-looking half
          of the timeline. Replaces the asset-detail calendar
          disclosure: this screen is the single canonical schedule. */}
      {upcomingEntries.length > 0 ? (
        <View style={[styles.section, styles.sectionSeparated, { borderTopColor: colors.borderSubtle }]}>
          <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            {t('distributions.sections.upcoming')}
          </Text>
          <CoOwnDistributionCalendar entries={upcomingEntries} maxEntries={4} />
        </View>
      ) : null}

      {/* Dividend reinvestment — flat section: state rows with
          switches, hairline-separated. */}
      <View style={[styles.section, styles.sectionSeparated, { borderTopColor: colors.borderSubtle }]}>
        <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          {t('distributions.sections.drip')}
        </Text>
        <Text style={[styles.sectionBody, { color: colors.textSecondary }]}>
          {t('distributions.drip.description')}
        </Text>

        {/* U55: Section-level fetch error with retry — distinct from
            per-asset toggle errors. Preserves "unknown" vs "off".
            The failure and the holdings are not alternatives. The error is why the holdings'
            enrollment status cannot be stated, and the holdings are still real: hiding them behind
            the banner left the reader unable to tell which of their positions this concerns, and the
            "unknown" state could never render at all. */}
        {dripFetchError ? (
          <View style={styles.dripErrorWrap}>
            <Text style={[styles.dripErrorText, { color: colors.dangerText }]} numberOfLines={2}>
              {dripFetchError}
            </Text>
            <Pressable
              style={({ pressed }) => pressed && { opacity: 0.6 }}
              onPress={handleRetryDrip}
              accessibilityRole="button"
              accessibilityLabel={t('distributions.a11y.retryDrip')}
            >
              <Text style={[styles.dripRetryText, { color: colors.brand }]}>{t('distributions.actions.retry')}</Text>
            </Pressable>
          </View>
        ) : null}
        {Object.keys(dripStates).length > 0 ? (
          <View>
            {Object.entries(dripStates).map(([assetId, state], index) => (
              <View key={assetId} style={index > 0 ? [styles.rowSeparated, { borderTopColor: colors.borderSubtle }] : undefined}>
                <View style={styles.dripAssetRow}>
                  <Text style={[styles.dripAssetName, { color: colors.textPrimary }]} numberOfLines={1}>
                    {assetTitles[assetId] ?? t('distributions.fallbacks.asset')}
                  </Text>
                  {state.error ? (
                    <AppIcon concept="error" variant="filled" size="xs" color="dangerText" decorative />
                  ) : null}
                  {/* A switch states a position. When the enrollment status could not be read there
                      is no position to state, and drawing the toggle would report "off" as a fact
                      the app does not know. */}
                  {state.unknown ? null : (
                    <AppSwitch
                      value={state.enrolled}
                      onValueChange={(v) => void handleToggleDrip(assetId, v)}
                      disabled={state.pending}
                      accessibilityLabel={t('distributions.a11y.dripFor', { asset: assetTitles[assetId] ?? t('distributions.fallbacks.assetLower') })}
                    />
                  )}
                </View>
                {/* U55: Per-asset error message */}
                {state.error ? (
                  <Text style={[styles.dripAssetError, { color: colors.dangerText }]} numberOfLines={1}>
                    {state.error}
                  </Text>
                ) : null}
                {/* U55: Unknown state indicator */}
                {state.unknown && !state.error ? (
                  <Text style={[styles.dripAssetUnknown, { color: colors.textMuted }]}>
                    {t('distributions.drip.unknown')}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        ) : dripFetchError ? null : (
          <Text style={[styles.sectionBody, { color: colors.textMuted }]}>
            {t('distributions.drip.empty')}
          </Text>
        )}

        {/* U54: First enrollment path — eligible assets as plain
            disclosure rows into the asset detail enrollment flow. */}
        {Object.keys(dripStates).length === 0 && !dripFetchError && distributions.length > 0 && (
          <View>
            {Array.from(new Set(distributions.map((d) => d.assetId))).slice(0, 3).map((assetId, index) => (
              <Pressable
                key={assetId}
                style={({ pressed }) => [
                  styles.eligibleRow,
                  index > 0 && styles.rowSeparated,
                  { borderTopColor: colors.borderSubtle },
                  pressed && { opacity: 0.6 },
                ]}
                onPress={() => { haptics.tap(); navigation.navigate('AssetDetail', { assetId }); }}
                accessibilityRole="button"
                accessibilityLabel={t('distributions.a11y.viewToEnroll', { asset: assetTitles[assetId] ?? t('distributions.fallbacks.assetLower') })}
              >
                <Text style={[styles.eligibleName, { color: colors.textPrimary }]} numberOfLines={1}>
                  {assetTitles[assetId] ?? t('distributions.fallbacks.asset')}
                </Text>
                <AppIcon concept="chevron-right" size="sm" color="textMuted" decorative />
              </Pressable>
            ))}
            <Text style={[styles.eligibleNote, { color: colors.textMuted }]}>
              {t('distributions.drip.eligibleNote')}
            </Text>
          </View>
        )}
      </View>

      {ledgerRows.length > 0 ? (
        <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]} numberOfLines={1}>
          {t('distributions.sections.history')}
        </Text>
      ) : null}
    </>
  );

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('distributions.title')}
          subtitle={filterAssetId ? t('distributions.subtitle.position') : t('distributions.subtitle.all')}
          onBack={handleBack}
        />
      }
      scrollEnabled={false}
    >
      {/* ── Status band — the refresh notice ──
          A failed background refresh never replaces the populated ledger: the
          retained rows stay and the inline notice names the failure
          (loadDistributions' refreshError channel — the useWalletData split).
          The load channel keeps the full-screen canvas below, and the two are
          mutually exclusive by construction — each attempt clears both. */}
      {refreshError !== null ? (
        <SyncRetryBanner
          message={refreshError}
          onRetry={() => void loadDistributions(true)}
          retryLabel={t('distributions.actions.retry')}
          telemetryContext="distribution_history_sync"
          containerStyle={styles.refreshNotice}
        />
      ) : null}
      {loading ? (
        <View style={styles.loadingContainer}>
          <CoOwnActivitySkeleton />
        </View>
      ) : error ? (
        <CoOwnStateCanvas
          variant="error"
          title={t('distributions.error.title')}
          subtitle={error}
          actionLabel={t('distributions.actions.retry')}
          onAction={() => { haptics.tap(); setLoading(true); void loadDistributions(); }}
        />
      ) : distributions.length === 0 && distributionAggregates.length === 0 ? (
        <CoOwnStateCanvas
          variant="empty"
          title={t('distributions.empty.title')}
          subtitle={t('distributions.empty.subtitle')}
          actionLabel={t('distributions.empty.back')}
          onAction={() => { haptics.tap(); handleBack(); }}
        />
      ) : distributionScope === 'asset_aggregates' ? (
        <ScrollView contentContainerStyle={styles.content} refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.textSecondary} />}>
          <View style={styles.section}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('distributions.aggregate.title')}</Text>
            <Text style={[styles.sectionBody, { color: colors.textSecondary }]}>{t('distributions.aggregate.note')}</Text>
            {distributionAggregates.map((aggregate) => (
              <View key={aggregate.assetId} style={[styles.rowSeparated, { borderTopColor: colors.borderSubtle }]}>
                <Text style={[styles.dripAssetName, { color: colors.textPrimary }]}>{assetTitles[aggregate.assetId] ?? t('distributions.aggregate.fallbackTitle')}</Text>
                <Text style={[styles.breakdownValue, { color: colors.textSecondary }]}>{t('distributions.aggregate.distributed', { amount: formatDistributionAmount(aggregate.totalDistributedGbpMinor) })}</Text>
                <Text style={[styles.sectionBody, { color: colors.textMuted }]}>{t('distributions.aggregate.paymentsLine', { count: aggregate.distributionCount, date: formatDate(aggregate.latestDistributionAt) })}</Text>
              </View>
            ))}
          </View>
        </ScrollView>
      ) : (
        <FlashList
          data={ledgerRows}
          keyExtractor={keyExtractor}
          renderItem={renderLedgerItem}
          ListHeaderComponent={ledgerHeader}
          ListFooterComponent={renderListFooter}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={ListPrefetch.history}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <AppRefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={colors.textSecondary}
            />
          }
        />
      )}
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    gap: Space.sm,
    paddingBottom: Space.xxl },
  // The ledger is the scroll container: the same padding as the aggregate view, and no gap,
  // because a row carries its own spacing and its own hairline.
  listContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    paddingBottom: Space.xxl },
  // Inline refresh notice (SellerEarningsScreen's status-band geometry): the
  // list containers carry their own horizontal padding, so the band sitting
  // above them insets to match.
  refreshNotice: {
    marginHorizontal: Space.md,
    marginTop: Space.sm },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center' },
  // Flat sections — typography and hairlines carry the hierarchy.
  section: {
    gap: Space.xs },
  sectionSeparated: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Space.md,
    marginTop: Space.xs },
  sectionTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  sectionBody: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight },
  rowSeparated: {
    borderTopWidth: StyleSheet.hairlineWidth },
  summaryLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  summaryValue: {
    fontSize: TypographyV2.priceHero.size,
    fontFamily: TypographyV2.priceHero.fontFamily,
    fontVariant: ['tabular-nums'],
    letterSpacing: TypographyV2.priceHero.letterSpacing },
  summaryCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  distRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    minHeight: Control.row },
  distHeaderText: {
    flex: 1 },
  distType: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  distDate: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xxs,
    letterSpacing: TypographyV2.meta.letterSpacing },
  amountText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  distDetails: {
    paddingBottom: Space.sm,
    gap: Space.sm },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center' },
  detailLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  detailValue: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    letterSpacing: TypographyV2.meta.letterSpacing },
  // Proceeds waterfall — gross → per-unit → units → received
  waterfall: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Space.sm,
    gap: Space.sm },
  waterfallTitle: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase' },
  waterfallNet: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Space.sm },
  waterfallNote: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight },
  dripAssetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingVertical: Space.sm },
  dripAssetName: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    flex: 1 },
  // U50: Summary breakdown for pending/reversed
  summaryBreakdown: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Space.sm,
    marginTop: Space.xs,
    width: '100%',
    gap: Space.xs },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center' },
  breakdownLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  breakdownValue: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    letterSpacing: TypographyV2.meta.letterSpacing },
  // U55: DRIP section error + retry
  dripErrorWrap: {
    gap: Space.xs },
  dripErrorText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight },
  dripRetryText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // U55: Per-asset error/unknown indicators
  dripAssetError: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xxs },
  dripAssetUnknown: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xxs },
  // U54: Eligible holdings — plain disclosure rows
  eligibleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    minHeight: Control.row },
  eligibleName: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    flex: 1 },
  eligibleNote: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight } });
}
