/**
 * DistributionHistoryScreen — view distribution history across positions.
 *
 * Spec 10 §7.1: distributions are first-class timeline entries. This screen
 * aggregates distribution events from the user's positions via the backend
 * /co-own/distributions endpoint. Per AGENTS.md §11, the backend is
 * authoritative — this screen shows real data with proper loading/error/empty
 * states.
 */
import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { Control, Radius, Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { haptics } from '../utils/haptics';
import {
  CoOwnStateCanvas } from '../components/coown';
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

  const formatPerUnit = React.useCallback(
    (minor: number) => `${formatFromFiat(minor / 100, 'GBP', { displayMode: 'fiat', fiatFractionDigits: 2 })}/unit`,
    [formatFromFiat]
  );

  const [distributions, setDistributions] = React.useState<CoOwnDistribution[]>([]);
  const [distributionAggregates, setDistributionAggregates] = React.useState<CoOwnDistributionAggregate[]>([]);
  const [distributionScope, setDistributionScope] = React.useState<'user' | 'asset_aggregates'>('user');
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [assetTitles, setAssetTitles] = React.useState<Record<string, string>>({});

  // U50: Pagination — backend supports cursor-based pagination; track
  // nextCursor so the user can load beyond the first 100 rows.
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);

  // DRIP enrollment state
  const { show: showToast } = useToast();
  // U55: Per-asset enrollment state with unknown/pending/error tracking.
  const [dripStates, setDripStates] = React.useState<Record<string, DripAssetState>>({});
  // U55: Section-level fetch error — distinct from per-asset toggle errors.
  const [dripFetchError, setDripFetchError] = React.useState<string | null>(null);

  const loadDistributions = React.useCallback(async () => {
    try {
      setError(null);
      const [result, dripResult] = await Promise.all([
        fetchCoOwnDistributions({ assetId: filterAssetId, limit: 100 }),
        fetchDripEnrollments().catch((err): [] => {
          // U55: Preserve the fetch error instead of silently treating
          // failure as "no enrollments" (which is indistinguishable from
          // explicitly-not-enrolled).
          setDripFetchError(err instanceof Error ? err.message : t('distributions.errors.dripLoad'));
          return [];
        }),
      ]);
      setDistributions(result.items);
      setDistributionAggregates(result.aggregates);
      setDistributionScope(result.scope);
      setNextCursor(result.nextCursor);

      // U55: Build per-asset state. Assets from a successful fetch are
      // 'loaded' (enrolled or off). When the fetch failed, all assets
      // derived from distributions are marked 'unknown'.
      const dripMap: Record<string, DripAssetState> = {};
      const dripFailed = dripResult.length === 0 && dripFetchError !== null;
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
      if (dripResult.length > 0) {
        setDripFetchError(null);
      }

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
      setError(err instanceof Error ? err.message : t('distributions.errors.load'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filterAssetId, dripFetchError, t]);

  React.useEffect(() => {
    void loadDistributions();
  }, [loadDistributions]);

  // U55: Cross-screen consistency — reload DRIP enrollments when the
  // screen regains focus so changes made elsewhere (e.g. AssetDetail)
  // are reflected without a manual pull-to-refresh.
  useFocusEffect(
    React.useCallback(() => {
      // Only refetch DRIP state on focus if we already have data (avoid
      // double-fetch on initial mount — loadDistributions handles that).
      if (!loading) {
        void loadDistributions();
      }
    }, [loadDistributions, loading])
  );

  // U50: Load more distributions via cursor pagination.
  const handleLoadMore = React.useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const result = await fetchCoOwnDistributions({ assetId: filterAssetId, limit: 100, cursor: nextCursor });
      setDistributions((prev) => [...prev, ...result.items]);
      setNextCursor(result.nextCursor);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('distributions.errors.loadMore'), 'error');
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore, filterAssetId, showToast, t]);

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) { navigation.goBack(); return; }
    navigation.navigate('CoOwnHub');
  }, [navigation]);

  const handleRefresh = React.useCallback(() => {
    haptics.tap();
    setRefreshing(true);
    void loadDistributions();
  }, [loadDistributions]);

  // U55: Section-level retry for DRIP enrollment fetch failures.
  const handleRetryDrip = React.useCallback(() => {
    haptics.tap();
    setDripFetchError(null);
    void loadDistributions();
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

  // U50: Settled-only aggregate for the headline total. Pending and
  // reversed distributions are shown separately so the user can see
  // what is confirmed versus in-flight or reversed. Reinvested and
  // retained_cash distributions are settled-equivalent (the cash was
  // received) and counted in the total.
  const settledDistributions = distributions.filter(
    (d) => d.status === 'settled' || d.status === 'reinvested' || d.status === 'retained_cash',
  );
  const pendingDistributions = distributions.filter((d) => d.status === 'pending');
  const reversedDistributions = distributions.filter((d) => d.status === 'reversed');
  const totalReceived = settledDistributions.reduce((sum, d) => sum + d.amountGbpMinor, 0);
  const pendingTotal = pendingDistributions.reduce((sum, d) => sum + d.amountGbpMinor, 0);
  const reversedTotal = reversedDistributions.reduce((sum, d) => sum + d.amountGbpMinor, 0);

  // Upcoming — the forward-looking slice of the same fetched list. This
  // section replaces the asset-detail "Distribution calendar" disclosure:
  // one canonical timeline lives here, not two duplicate rows upstream.
  const upcomingEntries = React.useMemo(
    () => distributions
      .filter((d) => d.status === 'scheduled')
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
        <ScrollView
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
          {/* Total — typographic hero on canvas. The number is the
              object; no card, no icon, no badge chrome. */}
          <View style={styles.section}>
            <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>{t('distributions.summary.totalReceived')}</Text>
            <Text style={[styles.summaryValue, { color: colors.successText }]}>
              {formatDistributionAmount(totalReceived)}
            </Text>
            <Text style={[styles.summaryCount, { color: colors.textSecondary }]}>
              {t('distributions.summary.settledCount', { count: settledDistributions.length })}
            </Text>
            {/* U50: Pending and reversed shown separately from the settled total */}
            {pendingDistributions.length > 0 || reversedDistributions.length > 0 ? (
              <View style={styles.summaryBreakdown}>
                {pendingDistributions.length > 0 && (
                  <View style={[styles.breakdownRow, { borderTopColor: colors.borderSubtle }]}>
                    <Text style={[styles.breakdownLabel, { color: colors.textMuted }]}>{t('distributions.summary.pending')}</Text>
                    <Text style={[styles.breakdownValue, { color: colors.warningText }]}>
                      {formatDistributionAmount(pendingTotal)}
                    </Text>
                  </View>
                )}
                {reversedDistributions.length > 0 && (
                  <View style={[styles.breakdownRow, { borderTopColor: colors.borderSubtle }]}>
                    <Text style={[styles.breakdownLabel, { color: colors.textMuted }]}>{t('distributions.summary.reversed')}</Text>
                    <Text style={[styles.breakdownValue, { color: colors.dangerText }]}>
                      {formatDistributionAmount(reversedTotal)}
                    </Text>
                  </View>
                )}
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
                per-asset toggle errors. Preserves "unknown" vs "off". */}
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
            ) : Object.keys(dripStates).length > 0 ? (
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
                      <Switch
                        value={state.enrolled}
                        onValueChange={(v) => void handleToggleDrip(assetId, v)}
                        disabled={state.pending}
                        trackColor={{ false: colors.surfaceAlt, true: colors.brand }}
                        thumbColor={colors.surfaceElevated}
                        accessibilityRole="switch"
                        accessibilityLabel={t('distributions.a11y.dripFor', { asset: assetTitles[assetId] ?? t('distributions.fallbacks.assetLower') })}
                      />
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
            ) : (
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

          {/* History — one-line ledger rows that expand in place for
              reference, dates and the proceeds waterfall. */}
          <View style={[styles.section, styles.sectionSeparated, { borderTopColor: colors.borderSubtle }]}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>
              {t('distributions.sections.history')}
            </Text>
            {distributions.map((dist, index) => {
              // U50: Status-specific amount colours — settled (success),
              // pending (warning), reversed (danger), reinvested (brand),
              // reinvest_failed (danger), retained_cash (muted).
              const amountColor = dist.status === 'settled' ? colors.successText
                : dist.status === 'reversed' ? colors.dangerText
                : dist.status === 'reinvested' ? colors.brand
                : dist.status === 'reinvest_failed' ? colors.dangerText
                : dist.status === 'retained_cash' ? colors.textSecondary
                : colors.warningText;
              const typeLabel = dist.distributionType === 'revenue_share' ? t('distributions.types.revenueShare')
                : dist.distributionType === 'dividend' ? t('distributions.types.dividend')
                : dist.distributionType.charAt(0).toUpperCase() + dist.distributionType.slice(1).replace(/_/g, ' ');
              const expanded = expandedIds.has(dist.id);
              const amountLabel = `${dist.status === 'reversed' ? '−' : dist.status === 'reinvested' || dist.status === 'retained_cash' ? '' : '+'}${formatDistributionAmount(dist.amountGbpMinor)}`;
              return (
                <View key={dist.id} style={index > 0 ? [styles.rowSeparated, { borderTopColor: colors.borderSubtle }] : undefined}>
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
                  <View style={styles.detailRow}>
                    <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{t('distributions.details.status')}</Text>
                    <Text style={[styles.detailValue, { color: amountColor }]}>
                      {dist.status === 'reinvested' ? t('distributions.statuses.reinvested')
                        : dist.status === 'reinvest_failed' ? t('distributions.statuses.reinvestFailed')
                        : dist.status === 'retained_cash' ? t('distributions.statuses.retainedCash')
                        : dist.status.charAt(0).toUpperCase() + dist.status.slice(1)}
                    </Text>
                  </View>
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
                        {formatPerUnit(dist.perUnitGbpMinor)}
                      </Text>
                    </View>
                    <View style={styles.detailRow}>
                      <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{t('distributions.details.unitsAtRecord')}</Text>
                      <Text style={[styles.detailValue, { color: colors.textPrimary }]}>{dist.unitsAtRecord}</Text>
                    </View>
                    <View style={[styles.detailRow, styles.waterfallNet, { borderTopColor: colors.borderSubtle }]}>
                      <Text style={[styles.detailLabel, { color: colors.textPrimary }]}>
                        {dist.status === 'pending' ? t('distributions.details.projected')
                          : dist.status === 'reversed' ? t('distributions.details.paidReversed')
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
            })}
          </View>

          {/* U50: Load more — cursor pagination beyond the first 100 rows */}
          {nextCursor && (
            <Pressable
              style={({ pressed }) => [styles.loadMoreBtn, { borderColor: colors.border }, pressed && { opacity: 0.7 }]}
              onPress={handleLoadMore}
              disabled={loadingMore}
              accessibilityRole="button"
              accessibilityLabel={t('distributions.a11y.loadMore')}
            >
              {loadingMore ? (
                <ActivityIndicator size="small" color={colors.brand} />
              ) : (
                <Text style={[styles.loadMoreText, { color: colors.brand }]}>{t('distributions.actions.loadMore')}</Text>
              )}
            </Pressable>
          )}
        </ScrollView>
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
    lineHeight: TypographyV2.meta.lineHeight },
  // U50: Load more button
  loadMoreBtn: {
    paddingVertical: Space.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg },
  loadMoreText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing } });
}
