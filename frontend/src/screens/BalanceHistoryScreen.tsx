/**
 * BalanceHistoryScreen — the unified commerce money ledger.
 *
 * One list for every money movement the user's ledger accounts hold: sale
 * proceeds, purchases, refunds, withdrawals and payouts, read from
 * GET /users/:userId/transactions over `ledger_entries`.
 *
 * Wave 102 moved this surface onto the wallet ledger family's grammar — the
 * things this screen used to author privately (an English-only label map, a
 * private Ionicons table, Control.row geometry, a plain non-virtualized
 * View) now read from the same sources the wallet lists read from:
 *   - rows: StatusIconChip + the family icon grammar, the compact density
 *     posture (theme/density.ts), formatDelta signed amounts, day bands via
 *     groupLedgerByDay, relative time, FlashList virtualization;
 *   - labels and states: the i18n catalogue in all thirteen locales (the
 *     ordersLedger group + the stateCopy wallet family + the shared
 *     wallet.history keys — one vocabulary across the money lists);
 *   - filters: type and year chips that filter SERVER-SIDE (the same
 *     predicate the rendered label uses), so a filtered view reads the
 *     filtered ledger — never a client-side slice of loaded pages;
 *   - export: the full-range leg (services/commerceLedgerExport) walks the
 *     server for the complete history of the selected range, past the loaded
 *     pages, with its coverage disclosed (filename range, meta line, and a
 *     coverage row in the file when the disclosed cap truncates).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { ListPrefetch } from '../constants/listPrefetch';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useStore } from '../store/useStore';
import { useConnectivity } from '../hooks/useConnectivity';
import {
  listUserTransactions,
  type CommerceLedgerCategory,
  type UserTransaction,
} from '../services/commerceApi';
import {
  COMMERCE_LEDGER_EXPORT_CAP,
  fetchCommerceLedgerExportRows,
  shareCommerceLedgerCsv,
} from '../services/commerceLedgerExport';
import {
  FlagshipScreen,
  FlagshipHeader,
  FlagshipState,
  SkeletonBlock,
  SkeletonTextLine,
} from '../components/flagship';
import { StatusIconChip } from '../components/common/StatusIconChip';
import { AppIcon } from '../components/common/AppIcon';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { ListPaginationFooter, type ListPaginationFooterState } from '../components/ListPaginationFooter';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { OfflineBanner } from '../components/OfflineBanner';
import { Space, Stroke, Radius, Typography, Control } from '../theme/designTokens';
import { DENSITY_CONFIGS } from '../theme/density';
import { MAX_FONT_SCALE, TypographyV2 } from '../theme/typography.v2';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { formatDelta } from '../utils/currency';
import { formatDateRange, formatRelativeTime } from '../utils/dateFormat';
import { haptics } from '../utils/haptics';
import { useToast } from '../context/ToastContext';
import { parseApiError } from '../lib/apiClient';
import { getCommerceLedgerKindMeta } from '../components/wallet/commerceLedgerViewModels';
import { groupLedgerByDay, UNDATED_LEDGER_GROUP } from '../components/wallet/ledgerViewModels';

const PAGE_SIZE = 50;

type Props = NativeStackScreenProps<RootStackParamList, 'BalanceHistory'>;

/** The type filter — 'all' plus the five named categories. 'other' is not a
 *  chip: it is the residual the classifier falls through to, and a chip for
 *  "everything else" would ask the reader to care about a bucket defined by
 *  what it is not. */
type TypeFilter = 'all' | Exclude<CommerceLedgerCategory, 'other'>;

const TYPE_FILTERS: Array<{ value: TypeFilter; labelKey: string }> = [
  { value: 'all', labelKey: 'wallet.history.filterAll' },
  { value: 'sale', labelKey: 'wallet.ordersLedger.kindSale' },
  { value: 'purchase', labelKey: 'wallet.ordersLedger.kindPurchase' },
  { value: 'refund', labelKey: 'wallet.ordersLedger.kindRefund' },
  { value: 'withdrawal', labelKey: 'wallet.ordersLedger.kindWithdrawal' },
  { value: 'payout', labelKey: 'wallet.ordersLedger.kindPayout' },
];

// Day-band flattening — the same shape WalletTransactionHistory feeds its
// FlashList: a header entry per day group, then its rows. The header is keyed
// by the day, not by the words the heading renders.
// The discriminator is `entryType`, not `type`: a UserTransaction carries
// its own `type` (the ledger's source_type), and a spread of it would
// overwrite a `type` discriminator.
type FlattenedListItem =
  | { entryType: 'header'; dayKey: string; sectionTitle: string }
  | { entryType: 'item' } & UserTransaction;

function flattenDayBands(
  sections: Array<{ key: string; title: string; items: UserTransaction[] }>,
): FlattenedListItem[] {
  const result: FlattenedListItem[] = [];
  for (const section of sections) {
    if (section.key !== UNDATED_LEDGER_GROUP) {
      result.push({ entryType: 'header', dayKey: section.key, sectionTitle: section.title });
    }
    for (const item of section.items) {
      result.push({ entryType: 'item', ...item });
    }
  }
  return result;
}

export default function BalanceHistoryScreen({ navigation }: Props) {
  useScreenCaptureProtection();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // The stateCopy hook keeps the name `t`: the wallet state family's keys
  // are bare here (`wallet.error`, `wallet.empty`), and the shared retry
  // button rides the always-loaded common namespace.
  const { t, i18n } = useAppTranslation('stateCopy');
  const { t: tc } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const currentUser = useStore((state) => state.currentUser);
  const { isOffline } = useConnectivity();
  const { show } = useToast();

  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  // 'all' or a `YYYY` the ledger's own span states — the year options come
  // from the server's span, never from a guess about this account's age.
  const [yearFilter, setYearFilter] = useState<string>('all');

  const [items, setItems] = useState<UserTransaction[]>([]);
  const [span, setSpan] = useState<{ oldest: string | null; newest: string | null }>({ oldest: null, newest: null });
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  // The error-channel split WalletTransactionHistory established: `isError`
  // is the LOAD channel (first read failed, nothing on screen);
  // `refreshFailed` is the REFRESH channel (last-good rows on screen, a
  // later read failed — the rows stay, the notice rides inline).
  const [isError, setIsError] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [pageError, setPageError] = useState(false);
  const requestEpoch = useRef(0);
  const pageInFlight = useRef(false);
  const [isExporting, setIsExporting] = useState(false);

  // The filters travel to the SERVER — a filtered screen reads the filtered
  // ledger, and `total` describes the same range the rows do.
  const filters = useMemo(() => {
    const next: { from?: string; to?: string; category?: CommerceLedgerCategory } = {};
    if (typeFilter !== 'all') next.category = typeFilter;
    if (yearFilter !== 'all') {
      next.from = `${yearFilter}-01-01`;
      next.to = `${Number(yearFilter) + 1}-01-01`;
    }
    return next;
  }, [typeFilter, yearFilter]);

  const fetchLedger = useCallback(async (showLoading: boolean) => {
    if (!currentUser?.id) {
      setIsLoading(false);
      return;
    }
    const epoch = ++requestEpoch.current;
    if (showLoading) {
      setIsLoading(true);
      // Non-silent = this scope's first read (mount / filter change) or an
      // explicit retry: the rows in state belong to the previous scope, so a
      // failed read here is a load failure, never a refresh failure over
      // someone else's history.
      hasLoadedRef.current = false;
    }
    setIsError(false);
    setPageError(false);
    setRefreshFailed(false);

    try {
      const page = await listUserTransactions(currentUser.id, PAGE_SIZE, 0, filters);
      if (epoch !== requestEpoch.current) return;
      hasLoadedRef.current = true;
      setItems(page.items);
      setSpan(page.span);
      setTotal(page.total);
      setOffset(page.items.length);
      setHasMore(page.items.length >= PAGE_SIZE);
    } catch {
      if (epoch !== requestEpoch.current) return;
      if (hasLoadedRef.current) {
        setIsError(false);
        setRefreshFailed(true);
      } else {
        setIsError(true);
      }
    } finally {
      if (epoch === requestEpoch.current) {
        setIsLoading(false);
        setRefreshing(false);
      }
    }
  }, [currentUser?.id, filters]);

  useEffect(() => {
    void fetchLedger(true);
    return () => { requestEpoch.current += 1; };
  }, [fetchLedger]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    void fetchLedger(false);
  }, [fetchLedger]);

  const loadMore = useCallback(async () => {
    if (!currentUser?.id || !hasMore || isLoadingMore || isLoading || refreshing || pageInFlight.current) return;
    const epoch = requestEpoch.current;
    pageInFlight.current = true;
    setIsLoadingMore(true);
    try {
      const page = await listUserTransactions(currentUser.id, PAGE_SIZE, offset, filters);
      if (epoch !== requestEpoch.current) return;
      // Dedupe by id — a page that landed while newer entries posted must
      // not repeat a row.
      setItems((previous) => {
        const seen = new Set(previous.map((item) => item.id));
        const fresh = page.items.filter((item) => !seen.has(item.id));
        return [...previous, ...fresh];
      });
      setTotal(page.total);
      setOffset((previous) => previous + page.items.length);
      // A page smaller than a full page is the ledger's end for this scope —
      // the same exhaustion grammar the screen used before the rewrite.
      setHasMore(page.items.length >= PAGE_SIZE);
    } catch {
      // Keep the loaded pages intact and surface the inline retry footer —
      // a failed page is not the end of someone's money history.
      if (epoch === requestEpoch.current) setPageError(true);
    } finally {
      pageInFlight.current = false;
      if (epoch === requestEpoch.current) setIsLoadingMore(false);
    }
  }, [currentUser?.id, filters, hasMore, offset, isLoadingMore, isLoading, refreshing]);

  // ── Net flow over the LOADED rows only — the hero must not read as a
  // lifetime aggregate while older pages (or a longer range) remain unread. ──
  const netFlow = useMemo(
    () => items.reduce(
      (sum, tx) => sum + (tx.direction === 'credit' ? Math.abs(tx.amount) : -Math.abs(tx.amount)),
      0,
    ),
    [items],
  );

  // The span the loaded rows cover — stated from comparison over the rows in
  // hand, the same derivation the wallet export's coverage line makes. It is
  // also the honest hero subtitle: what this view's numbers actually span.
  const loadedRangeLabel = useMemo(() => {
    if (items.length === 0) return '';
    let oldest = items[0].createdAt;
    let newest = items[0].createdAt;
    for (const item of items) {
      if (item.createdAt < oldest) oldest = item.createdAt;
      if (item.createdAt > newest) newest = item.createdAt;
    }
    return formatDateRange(oldest, newest);
  }, [items]);

  // Year options — the years the ledger's own span states, newest first. A
  // ledger inside one calendar year offers no year row at all: a filter that
  // can only ever mean one thing is chrome.
  const yearOptions = useMemo(() => {
    if (!span.oldest || !span.newest) return [];
    const newestYear = new Date(span.newest).getUTCFullYear();
    const oldestYear = new Date(span.oldest).getUTCFullYear();
    if (!Number.isFinite(newestYear) || !Number.isFinite(oldestYear) || newestYear === oldestYear) return [];
    const years: string[] = [];
    for (let year = newestYear; year >= oldestYear; year -= 1) years.push(String(year));
    return years;
  }, [span]);

  // ── Export — the full-range leg. The coverage line states the range this
  // action will export BEFORE the share sheet opens: the selected year, or
  // the ledger's whole span; and when the range's own count passes the
  // disclosed cap, that the file carries the most recent entries only. ──
  const exportRangeLabel = useMemo(() => {
    if (yearFilter !== 'all') return yearFilter;
    if (span.oldest && span.newest) return formatDateRange(span.oldest, span.newest);
    return '';
  }, [yearFilter, span]);

  const exportWillCap = total > COMMERCE_LEDGER_EXPORT_CAP;

  const handleExport = useCallback(async () => {
    if (isExporting || !currentUser?.id) return;
    setIsExporting(true);
    try {
      // Walk the SERVER for the range's complete history — past the loaded
      // pages — then hand the artifact to the share sheet. A cancelled share
      // is not a failure (failOnCancel: false).
      const result = await fetchCommerceLedgerExportRows(currentUser.id, filters);
      await shareCommerceLedgerCsv(result);
    } catch (cause) {
      show(parseApiError(cause, tc('wallet.history.exportError')).message, 'error');
    } finally {
      setIsExporting(false);
    }
  }, [isExporting, currentUser?.id, filters, show, tc]);

  const renderRow = useCallback(({ item }: { item: UserTransaction }) => {
    const kind = getCommerceLedgerKindMeta(item.type, item.lineType);
    const isCredit = item.direction === 'credit';
    // The row's own direction drives the accent (LedgerRow's grammar):
    // inflows wear success, outflows recede.
    const accent = isCredit ? colors.successText : colors.textSecondary;
    // The signed delta goes through the shared grammar — sign outside the
    // digits, true minus, zero unsigned. Amounts are GBP major units (the
    // endpoint's `amount_gbp`), so the formatter is always GBP here.
    const signed = isCredit ? Math.abs(item.amount) : -Math.abs(item.amount);
    const amountText = formatDelta(signed, (magnitude) => formatFromFiat(magnitude, 'GBP', { displayMode: 'fiat' }));
    const timeText = formatRelativeTime(item.createdAt);
    // The spoken grammar the wallet lists announce — direction in words,
    // never the glyph alone (Depop evidence, shared key).
    const directionWord = isCredit ? tc('wallet.direction.credit') : tc('wallet.direction.debit');
    const rowA11y = tc('wallet.history.rowA11y', {
      label: kind.label,
      direction: directionWord,
      amount: amountText,
      time: timeText,
    });

    return (
      <View style={styles.txRow} accessibilityRole="text" accessibilityLabel={rowA11y}>
        {/* Direction/category status disc — the shared status-chip grammar
            the skeleton below already silhouettes. */}
        <StatusIconChip icon={kind.icon} accentColor={accent} size="sm" />
        <View style={styles.txContent}>
          <Text style={styles.txLabel} numberOfLines={1} ellipsizeMode="tail">{kind.label}</Text>
          <Text style={styles.txTime}>{timeText}</Text>
        </View>
        <Text style={[styles.txAmount, { color: isCredit ? colors.successText : colors.textPrimary }]}>
          {amountText}
        </Text>
      </View>
    );
  }, [colors, tc, formatFromFiat]);

  const renderSectionHeader = useCallback(({ sectionTitle }: { sectionTitle: string }) => (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionHeaderText}>{sectionTitle}</Text>
    </View>
  ), [styles]);

  const renderItem: ListRenderItem<FlattenedListItem> = useCallback(({ item }) => {
    if (item.entryType === 'header') {
      return renderSectionHeader({ sectionTitle: item.sectionTitle });
    }
    return renderRow({ item });
  }, [renderSectionHeader, renderRow]);

  const keyExtractor = useCallback((item: FlattenedListItem): string => {
    if (item.entryType === 'header') return `header-${item.dayKey}`;
    return String(item.id);
  }, []);

  const getItemType = useCallback((item: FlattenedListItem) => item.entryType, []);

  // Day grouping walks the whole loaded range — derived once per rows change,
  // not per render (the memo the wallet list carries), and re-derived on a
  // language change because the band headings are display strings.
  const flattenedData = useMemo<FlattenedListItem[]>(
    () => flattenDayBands(groupLedgerByDay(items)),
    [items, i18n.language],
  );

  // What the footer may truthfully say: a page that could not be read is not
  // the end of someone's money history — only the ledger's own exhausted end
  // earns the "end" line.
  const paginationState: ListPaginationFooterState | null = pageError
    ? 'error'
    : isLoadingMore
      ? 'loading'
      : !hasMore && items.length > 0
        ? 'end'
        : null;

  const isFiltered = typeFilter !== 'all' || yearFilter !== 'all';

  const header = (
    <FlagshipHeader
      title={tc('wallet.ordersLedger.title')}
      subtitle={tc('wallet.ordersLedger.subtitle')}
      onBack={() => navigation.goBack()}
    />
  );

  if (isLoading) {
    return (
      <FlagshipScreen scrollEnabled={false} header={header}>
        {/* Same-slot skeleton: the export row's slot, then the day band and
            compact ledger rows the loaded list renders — data landing
            causes no reflow. */}
        <LedgerSkeleton />
      </FlagshipScreen>
    );
  }

  // Load channel only — a failed refresh over a populated ledger keeps the
  // list mounted below and rides the inline notice instead.
  if (isError) {
    // The headline is the app-wide wording for a failed load or a lost
    // connection, in the user's language (the stateCopy wallet family);
    // the retry action is the shared one.
    return (
      <FlagshipScreen scrollEnabled={false} header={header}>
        <FlagshipState
          variant={isOffline ? 'offline' : 'error'}
          subtitle={isOffline ? undefined : t('wallet.error')}
          actionLabel={t('common:buttons.retry')}
          onAction={() => void fetchLedger(true)}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen scrollEnabled={false} header={header}>
      {/* ── Type filter — the WalletHistoryScreen chip grammar (hairline
          selected, brand when selected), filtered server-side. ── */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterRow}
        contentContainerStyle={styles.filterRowContent}
        accessibilityRole="tablist"
      >
        {TYPE_FILTERS.map((filter) => {
          const selected = typeFilter === filter.value;
          return (
            <Pressable
              key={filter.value}
              style={({ pressed }) => [
                styles.filterChip,
                selected && { borderColor: colors.brand, backgroundColor: colors.brandSubtle },
                pressed && { opacity: 0.7 },
              ]}
              onPress={() => {
                if (selected) return;
                haptics.tap();
                setTypeFilter(filter.value);
              }}
              accessibilityRole="tab"
              accessibilityLabel={filter.value === 'all'
                ? tc('wallet.history.filterAllA11y')
                : tc(filter.labelKey)}
              accessibilityState={{ selected }}
            >
              <Text
                style={[
                  styles.filterChipText,
                  { color: selected ? colors.brand : colors.textSecondary },
                  selected && { fontFamily: Typography.family.semibold },
                ]}
                maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
              >
                {tc(filter.labelKey)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* ── Year filter — the ledger's own span states the options. Rendered
          only when the ledger spans more than one calendar year. ── */}
      {yearOptions.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterRow}
          contentContainerStyle={styles.filterRowContent}
          accessibilityRole="tablist"
        >
          <Pressable
            style={({ pressed }) => [
              styles.filterChip,
              yearFilter === 'all' && { borderColor: colors.brand, backgroundColor: colors.brandSubtle },
              pressed && { opacity: 0.7 },
            ]}
            onPress={() => {
              if (yearFilter === 'all') return;
              haptics.tap();
              setYearFilter('all');
            }}
            accessibilityRole="tab"
            accessibilityLabel={tc('wallet.ordersLedger.allYears')}
            accessibilityState={{ selected: yearFilter === 'all' }}
          >
            <Text
              style={[
                styles.filterChipText,
                { color: yearFilter === 'all' ? colors.brand : colors.textSecondary },
                yearFilter === 'all' && { fontFamily: Typography.family.semibold },
              ]}
              maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            >
              {tc('wallet.ordersLedger.allYears')}
            </Text>
          </Pressable>
          {yearOptions.map((year) => {
            const selected = yearFilter === year;
            return (
              <Pressable
                key={year}
                style={({ pressed }) => [
                  styles.filterChip,
                  selected && { borderColor: colors.brand, backgroundColor: colors.brandSubtle },
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => {
                  if (selected) return;
                  haptics.tap();
                  setYearFilter(year);
                }}
                accessibilityRole="tab"
                accessibilityLabel={year}
                accessibilityState={{ selected }}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    { color: selected ? colors.brand : colors.textSecondary },
                    selected && { fontFamily: Typography.family.semibold },
                  ]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
                >
                  {year}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {items.length === 0 ? (
        // Filtered-empty is its own honest state: the ledger holds entries,
        // this view's filters match none (the stateCopy family's sentence —
        // written for exactly this, in all thirteen locales).
        <FlagshipState
          variant="empty"
          icon="receipt-outline"
          subtitle={isFiltered ? t('wallet.emptyFiltered') : t('wallet.empty')}
        />
      ) : (
        <View style={styles.listWrap}>
          {/* ── Net flow hero — flat, no card. The number is the loaded
              pages' net; the subtitle says the span those rows cover, so a
              paginated view never reads as a lifetime total. ── */}
          <View style={styles.heroSection}>
            <Text style={[styles.heroLabel, { color: colors.textMuted }]}>
              {tc('wallet.ordersLedger.heroNet')}
            </Text>
            <Text
              style={[
                styles.heroValue,
                { color: netFlow >= 0 ? colors.successText : colors.dangerText },
              ]}
              accessibilityLabel={`${tc('wallet.ordersLedger.heroNet')} ${formatFromFiat(Math.abs(netFlow), 'GBP', { displayMode: 'fiat' })}`}
            >
              {formatDelta(netFlow, (magnitude) => formatFromFiat(magnitude, 'GBP', { displayMode: 'fiat' }))}
            </Text>
            {loadedRangeLabel ? (
              <Text style={[styles.heroSubtitle, { color: colors.textMuted }]}>
                {loadedRangeLabel}
              </Text>
            ) : null}
          </View>

          {/* ── Status band — one notice at a time (WalletTransactionHistory's
              grammar): a failed refresh keeps the retained rows and names the
              failure; offline rides the compact banner. ── */}
          {refreshFailed ? (
            <SyncRetryBanner
              message={isOffline ? t('wallet.offline') : tc('wallet.history.errorSubtitle')}
              onRetry={() => void fetchLedger(false)}
              retryLabel={tc('wallet.history.retry')}
              telemetryContext="commerce_ledger_sync"
              containerStyle={styles.refreshNotice}
            />
          ) : isOffline ? (
            <OfflineBanner compact />
          ) : null}

          {/* ── Export — the full-range leg, above the list it exports. The
              coverage line states the range BEFORE the sheet opens, and the
              cap when the range's own count passes it. ── */}
          <View style={styles.exportBlock}>
            <Pressable
              style={({ pressed }) => [
                styles.exportRow,
                (pressed || isExporting) && styles.exportPressed,
              ]}
              onPress={() => void handleExport()}
              disabled={isExporting}
              accessibilityRole="button"
              accessibilityLabel={tc('wallet.history.exportCsv')}
              accessibilityHint={tc('wallet.ordersLedger.exportHint')}
              accessibilityState={{ disabled: isExporting, busy: isExporting }}
            >
              <AppIcon concept="download" size="sm" color="brand" decorative />
              <Text style={[styles.exportRowText, { color: colors.brand }]}>
                {tc('wallet.history.exportCsv')}
              </Text>
            </Pressable>
            {exportRangeLabel ? (
              <Text style={[styles.exportMeta, { color: colors.textMuted }]}>
                {exportWillCap
                  ? tc('wallet.ordersLedger.exportCapped')
                  : tc('wallet.ordersLedger.exportCoverage', { range: exportRangeLabel })}
              </Text>
            ) : null}
          </View>

          <FlashList
            data={flattenedData}
            keyExtractor={keyExtractor}
            renderItem={renderItem}
            getItemType={getItemType}
            drawDistance={2000}
            overrideProps={{ initialDrawBatchSize: 6 }}
            refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.brand} />}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            onEndReached={() => { if (!pageError) void loadMore(); }}
            onEndReachedThreshold={ListPrefetch.feed}
            ListFooterComponent={paginationState ? (
              <ListPaginationFooter
                state={paginationState}
                labels={{
                  loading: tc('wallet.history.loadingMore'),
                  failed: tc('wallet.history.loadMoreFailed'),
                  retry: tc('wallet.history.retry'),
                  end: tc('wallet.history.end'),
                }}
                onRetry={() => { setPageError(false); void loadMore(); }}
              />
            ) : null}
          />
        </View>
      )}
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  // The money lists' density posture (wave 94): this ledger's rows wear the
  // same compact config the wallet lists read — 56pt rows, 8pt row padding,
  // hairline separators doing the separating, the posture's section gap
  // opening the day bands. One posture, one source.
  const compact = DENSITY_CONFIGS.compact;
  return StyleSheet.create({
    filterRow: {
      flexGrow: 0 },
    filterRowContent: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      gap: Space.xs },
    filterChip: {
      paddingVertical: Space.xsSm,
      paddingHorizontal: Space.md,
      borderRadius: Radius.full,
      borderWidth: Stroke.standard,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center' },
    filterChipText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing },
    listWrap: {
      flex: 1 },
    refreshNotice: {
      marginHorizontal: Space.md,
      marginTop: Space.sm },
    // ── Net flow hero — flat, no card ──
    heroSection: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.sm },
    heroLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.label.letterSpacing,
      textTransform: 'uppercase' },
    heroValue: {
      fontSize: TypographyV2.priceHero.size,
      lineHeight: TypographyV2.priceHero.lineHeight,
      fontFamily: TypographyV2.priceHero.fontFamily,
      letterSpacing: TypographyV2.priceHero.letterSpacing,
      fontVariant: ['tabular-nums'],
      marginTop: Space.xs },
    heroSubtitle: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      marginTop: Space.xxs },
    // ── Export row — the family's text-action grammar (the wallet ledger's
    // export action): transparent 44pt target, brand text, no containment. ──
    exportBlock: {
      paddingHorizontal: Space.md,
      paddingTop: Space.xs },
    exportRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      minHeight: Control.row,
      alignSelf: 'flex-start',
      paddingRight: Space.md },
    exportPressed: {
      opacity: 0.6 },
    exportRowText: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing },
    exportMeta: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      marginTop: Space.xxs },
    listContent: {
      paddingHorizontal: Space.md },
    txRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: compact.rowVerticalPadding,
      gap: Space.smPlus,
      minHeight: compact.rowHeight },
    txContent: {
      flex: 1,
      gap: Space.xxs },
    txLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textPrimary },
    txTime: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted },
    txAmount: {
      fontSize: TypographyV2.priceList.size,
      lineHeight: TypographyV2.priceList.lineHeight,
      fontFamily: TypographyV2.priceList.fontFamily,
      letterSpacing: TypographyV2.priceList.letterSpacing,
      fontVariant: ['tabular-nums'],
      textAlign: 'right' },
    sectionHeader: {
      paddingTop: compact.sectionGap,
      paddingBottom: Space.xsSm,
      backgroundColor: colors.background },
    sectionHeaderText: {
      fontSize: TypographyV2.label.size,
      lineHeight: TypographyV2.label.lineHeight,
      fontFamily: TypographyV2.label.fontFamily,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: TypographyV2.label.letterSpacing },
    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.borderSubtle,
      // Starts where the row's status disc ends — the same inset the wallet
      // ledger's separator carries (row padding + the 40pt disc).
      marginLeft: Space.md + Space.xlXxl },
  });
}

// ── Ledger skeleton (same-slot loading) ──
// Reserves the export row's slot and the ledger's final geometry: day-band
// heading + compact rows (40pt status disc + two meta lines + priceList
// amount) — the paddings and line heights the live rows declare.
function LedgerSkeleton() {
  return (
    <View>
      <View style={skeletonStyles.exportSlot}>
        <SkeletonTextLine width="38%" height={TypographyV2.body.lineHeight} />
      </View>
      <View style={skeletonStyles.sectionLabel}>
        <SkeletonTextLine width={96} height={TypographyV2.label.lineHeight} />
      </View>
      {Array.from({ length: 6 }).map((_, i) => (
        <View key={i} style={skeletonStyles.txRow}>
          <SkeletonBlock width={Space.xlXxl} height={Space.xlXxl} radius={Radius.full} />
          <View style={skeletonStyles.txInfo}>
            <SkeletonTextLine width="58%" height={TypographyV2.meta.lineHeight} />
            <SkeletonTextLine width="38%" height={TypographyV2.meta.lineHeight} />
          </View>
          <SkeletonTextLine width={64} height={TypographyV2.priceList.lineHeight} />
        </View>
      ))}
    </View>
  );
}

const skeletonStyles = StyleSheet.create({
  exportSlot: {
    paddingHorizontal: Space.md,
    paddingTop: Space.xs },
  sectionLabel: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.xsSm },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: DENSITY_CONFIGS.compact.rowVerticalPadding,
    gap: Space.smPlus,
    minHeight: DENSITY_CONFIGS.compact.rowHeight },
  txInfo: {
    flex: 1,
    gap: Space.xxs },
});