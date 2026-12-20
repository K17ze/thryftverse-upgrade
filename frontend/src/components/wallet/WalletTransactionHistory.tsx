import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ListPrefetch } from '../../constants/listPrefetch';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
   } from 'react-native';
import { AppRefreshControl } from '../AppRefreshControl';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { StatusIconChip } from '../common/StatusIconChip';
import { ListPaginationFooter, type ListPaginationFooterState } from '../ListPaginationFooter';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, Control } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { getWalletLedger, type WalletLedgerItem } from '../../services/walletApi';
import { shareWalletLedgerCsv } from '../../services/walletLedgerExport';
import { formatRelativeTime, formatDateRange } from '../../utils/dateFormat';
import { formatCoOwnIze } from '../../utils/currency';
import { DENSITY_CONFIGS } from '../../theme/density';
import { AppIcon } from '../common/AppIcon';
import { useToast } from '../../context/ToastContext';
import { parseApiError } from '../../lib/apiClient';
import {
  formatLedgerBalanceText,
  getLedgerKindMeta,
  groupLedgerByDay,
  isSupportedLedgerCurrency,
  resolveLedgerAmountTone,
  resolveLedgerSettlement,
  UNDATED_LEDGER_GROUP,
  type LedgerTimeGroup,
} from './ledgerViewModels';
import { useStore } from '../../store/useStore';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { EmptyState } from '../EmptyState';
import { useConnectivity } from '../../hooks/useConnectivity';
import { OfflineBanner } from '../OfflineBanner';
import { SyncRetryBanner } from '../SyncRetryBanner';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useHaptic } from '../../hooks/useHaptic';
import { WalletLedgerDetailSheet } from './WalletLedgerDetailSheet';

interface WalletTransactionHistoryProps {
  /** Optional filter — 'ALL' shows everything, '1ZE' or 'FIAT' filters by asset */
  assetFilter?: 'ALL' | '1ZE' | 'FIAT';
  /** Limit number of items to fetch */
  limit?: number;
  /** Renders the CSV export row above the list (the wallet history surface).
   *  The export covers the LOADED pages — when more pages exist the row says
   *  so, because a money record must not imply a full-history export. The
   *  wallet home's activity section does not pass this: one canonical
   *  export action lives on the canonical Activity destination. */
  exportable?: boolean;
}

// Kind labels/icons are sourced from ledgerViewModels.getLedgerKindMeta —
// the single map that also feeds LedgerRow, month rails and the CSV export.
// Unknown kinds fail closed there (humanized raw kind, neutral row), so a
// backend kind the UI has not mapped yet is still rendered truthfully.

// Flattened discriminated-union item type for FlashList.
// Each day group becomes a 'header' entry followed by its 'item' entries, in the
// order groupLedgerByDay returns them. The header is keyed by the day, not by the
// words the heading renders in: a heading is a display string, and the group it
// names is what a stable list key has to be. A group with no day to name — a row
// whose clock the app could not read — gets no header. Its rows still render.
type FlattenedListItem =
  | { type: 'header'; dayKey: string; sectionTitle: string }
  | { type: 'item' } & WalletLedgerItem;

function flattenSections(
  sections: LedgerTimeGroup[]
): FlattenedListItem[] {
  const result: FlattenedListItem[] = [];
  for (const section of sections) {
    if (section.key !== UNDATED_LEDGER_GROUP) {
      result.push({ type: 'header', dayKey: section.key, sectionTitle: section.title });
    }
    for (const item of section.items) {
      result.push({ type: 'item', ...item });
    }
  }
  return result;
}

export function WalletTransactionHistory({
  assetFilter = 'ALL',
  limit = 100,
  exportable = false }: WalletTransactionHistoryProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const currentUser = useStore((state) => state.currentUser);
  const { formatFromFiat } = useFormattedPrice();
  const { isOffline } = useConnectivity();
  const { t, i18n } = useAppTranslation('commerce');
  const haptic = useHaptic();
  const { show } = useToast();
  const [selectedItem, setSelectedItem] = useState<WalletLedgerItem | null>(null);
  // The export's in-flight state — the row disables while the file is being
  // written and the share sheet handed off (S1: a state change, no chrome).
  const [isExporting, setIsExporting] = useState(false);

  const [items, setItems] = useState<WalletLedgerItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // Error-channel split (useWalletData's refreshError pattern, 4cb4ad5b).
  // `isError` is the LOAD channel: the first read (or a retry after it)
  // failed and no rows are on screen, so the full error state is the honest
  // surface. `refreshFailed` is the REFRESH channel: the last-good ledger is
  // on screen and a later read failed — the rows stay and the failure rides
  // the inline SyncRetryBanner instead of swapping a populated activity list
  // for "your history is gone" over one network blip.
  const [isError, setIsError] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Whether the ledger read has ever succeeded for the current identity and
  // filter scope. The items array cannot answer this — an empty ledger is a
  // legitimate result — so the ledger lives here. Reset on every non-silent
  // load: a fresh scope's first read is not "last-good data" for the previous
  // scope's rows, so a failed first read there is a load failure, never a
  // refresh failure over someone else's history.
  const hasLoadedRef = React.useRef(false);
  // Keyset pagination: the endpoint hands back an opaque `nextCursor`
  // (null = exhausted); pages append deduped by id so a refresh that lands
  // mid-scroll never duplicates rows.
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [pageError, setPageError] = useState(false);
  const requestEpoch = React.useRef(0);
  const pageInFlight = React.useRef(false);

  const fetchLedger = useCallback(async (showLoading: boolean) => {
    if (!currentUser?.id) return;
    const epoch = ++requestEpoch.current;
    if (showLoading) {
      setIsLoading(true);
      // Non-silent = this scope's first read (mount / identity / filter
      // change) or an explicit retry from the error state. The rows in state
      // belong to the previous scope — the "has ever loaded" ledger resets
      // so a failed read here surfaces as the load channel, never as a
      // refresh failure qualifying another scope's rows.
      hasLoadedRef.current = false;
    }
    setIsError(false);
    setPageError(false);
    // A new attempt supersedes the previous failure: the inline notice
    // describes the last attempt, and this one is in flight.
    setRefreshFailed(false);

    try {
      const response = await getWalletLedger(currentUser.id, { asset: assetFilter, limit });
      if (epoch !== requestEpoch.current) return;
      // The read succeeded: these rows are now last-good data, so a later
      // failed refetch is a refresh failure over them, not a load failure.
      hasLoadedRef.current = true;
      setItems(response.items);
      setNextCursor(response.nextCursor ?? null);
      setHasMore(response.nextCursor != null);
    } catch {
      if (epoch !== requestEpoch.current) return;
      // With last-good rows on screen a failed refetch is a REFRESH failure:
      // the retained ledger stays and the failure rides the inline notice.
      // The full error state is reserved for the LOAD channel — a read that
      // never succeeded, so nothing is on screen to keep.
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
  }, [currentUser?.id, assetFilter, limit]);

  const loadMore = useCallback(async () => {
    if (!currentUser?.id || !hasMore || !nextCursor || isLoadingMore || isLoading || refreshing || pageInFlight.current) return;
    const epoch = requestEpoch.current;
    pageInFlight.current = true;
    setIsLoadingMore(true);
    try {
      const response = await getWalletLedger(currentUser.id, { asset: assetFilter, limit, cursor: nextCursor });
      if (epoch !== requestEpoch.current) return;
      setItems((previous) => {
        // Dedupe by id — ledger ids are unique; keyset order is preserved
        // by append (pages arrive in id DESC order from the endpoint).
        const seen = new Set(previous.map((item) => item.id));
        const fresh = response.items.filter((item) => !seen.has(item.id));
        return [...previous, ...fresh];
      });
      setNextCursor(response.nextCursor ?? null);
      setHasMore(response.nextCursor != null);
    } catch {
      if (epoch === requestEpoch.current) setPageError(true);
    } finally {
      pageInFlight.current = false;
      if (epoch === requestEpoch.current) setIsLoadingMore(false);
    }
  }, [currentUser?.id, assetFilter, limit, hasMore, nextCursor, isLoadingMore, isLoading, refreshing]);

  useEffect(() => {
    void fetchLedger(true);
    return () => { requestEpoch.current += 1; };
  }, [fetchLedger]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    void fetchLedger(false);
  }, [fetchLedger]);

  // The date span the LOADED pages cover — oldest to newest, on the
  // reader's clock. Derived from the rows in hand, because the export is
  // exactly those rows: a range computed from anything else would describe
  // a ledger this surface has not read.
  const coveredRangeLabel = React.useMemo(() => {
    if (items.length === 0) return '';
    let oldest = items[0].createdAt;
    let newest = items[0].createdAt;
    for (const item of items) {
      // Keyset pages arrive newest-first and append older rows, but the
      // span is stated from comparison, not from array position — a page
      // that landed out of order must not widen or shrink the claim.
      if (item.createdAt < oldest) oldest = item.createdAt;
      if (item.createdAt > newest) newest = item.createdAt;
    }
    return formatDateRange(oldest, newest);
  }, [items]);

  const handleExport = useCallback(async () => {
    if (isExporting || items.length === 0) return;
    setIsExporting(true);
    try {
      // The Co-Own statements grammar: write the loaded rows to the cache
      // and hand them to the share sheet. A cancelled share is not a
      // failure (failOnCancel: false).
      await shareWalletLedgerCsv(items);
    } catch (cause) {
      show(parseApiError(cause, t('wallet.history.exportError')).message, 'error');
    } finally {
      setIsExporting(false);
    }
  }, [isExporting, items, show, t]);

  const renderTransactionRow = useCallback(({ item }: { item: WalletLedgerItem }) => {
    const kindInfo = getLedgerKindMeta(item.kind);
    // Same fail-closed settlement gate as LedgerRow — one resolver, both
    // list paths (walletLedgerTruth pins the shared grammar).
    const settlement = resolveLedgerSettlement(item.settlementStatus);
    const settlementLabel = settlement
      ? t(`wallet.txDetail.status.${settlement.status}`)
      : null;
    const isPositive = item.amount > 0;
    // amountDisplay is already major-unit for FIAT — `amount` is minor units
    // and must never reach a major-unit formatter. Sign is explicit: debits
    // render "−£x" — the previous Math.abs() made debits look like credits.
    const sign = isPositive ? '+' : '\u2212';
    // 1ZE amounts go through the shared currency formatter — reader-locale
    // grouping at the ledger's 3-decimal precision — not a bare toFixed,
    // which writes dot-decimal ungrouped for every reader.
    const amountText = item.asset === '1ZE'
      ? `${sign}${formatCoOwnIze(Math.abs(item.amountDisplay), 3)}`
      : `${sign}${formatFromFiat(Math.abs(item.amountDisplay), isSupportedLedgerCurrency(item.currency) ? item.currency : 'GBP', { displayMode: 'fiat' })}`;

    // Direction-aware icon color: inflows use success, outflows use textPrimary,
    // neutral trades use brand. This pairs glyph + colour per AGENTS.md §13.
    const iconColor = isPositive ? colors.successText : kindInfo.direction === 'neutral' ? colors.brand : colors.textSecondary;
    // Same amount-tone gate as LedgerRow: an unsettled amount never wears a
    // settled tone, so the chip and the column never contradict on one row.
    const amountColor = colors[resolveLedgerAmountTone(settlement, isPositive ? 'successText' : 'textPrimary')];
    // The running balance beneath the amount — the reconciling-ledger line
    // LedgerRow already carries. One ledger, one grammar: the Activity list
    // and the month list must not disagree about what a row says.
    const balanceText = formatLedgerBalanceText(item, formatFromFiat);

    // Depop evidence (TransactionItemView.setValueContentDescription): when
    // the value is negative the row announces "negative", not just the glyph.
    // Ours names the direction explicitly: "credit of"/"debit of" + amount.
    const directionWord = isPositive ? t('wallet.direction.credit') : t('wallet.direction.debit');
    const rowA11y = t('wallet.history.rowA11y', {
      label: kindInfo.label,
      direction: directionWord,
      amount: amountText,
      time: formatRelativeTime(item.createdAt) });
    // The row's spoken grammar must carry what it now shows — a running
    // balance rendered silently is a state announced only by sight (§18).
    const balanceA11y = balanceText !== '—'
      ? `${rowA11y}, ${t('wallet.txDetail.balanceAfter')} ${balanceText}`
      : rowA11y;
    const spokenRow = settlementLabel ? `${balanceA11y}, ${settlementLabel}` : balanceA11y;

    return (
      <Pressable
        style={styles.txRow}
        accessibilityRole="button"
        accessibilityLabel={spokenRow}
        onPress={() => {
          haptic.selection();
          setSelectedItem(item);
        }}
      >
        {/* Direction/category status disc — the shared status-chip grammar
            the skeleton row below already silhouettes. */}
        <StatusIconChip icon={kindInfo.icon} accentColor={iconColor} size="sm" />
        <View style={styles.txContent}>
          <View style={styles.txLabelRow}>
            <Text style={styles.txLabel} numberOfLines={1} ellipsizeMode="tail">{kindInfo.label}</Text>
            {settlement && settlementLabel ? (
              <Text
                style={[styles.txSettlementChip, { color: colors[settlement.tone] }]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {settlementLabel}
              </Text>
            ) : null}
          </View>
          <Text style={styles.txTime}>{formatRelativeTime(item.createdAt)}</Text>
        </View>
        <View style={styles.txAmountColumn}>
          <Text style={[styles.txAmount, { color: amountColor }]}>
            {amountText}
          </Text>
          <Text style={styles.txBalance}>{balanceText}</Text>
        </View>
      </Pressable>
    );
  }, [colors, styles, formatFromFiat, t, haptic]);

  const renderSectionHeader = useCallback(({ sectionTitle }: { sectionTitle: string }) => (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionHeaderText}>{sectionTitle}</Text>
    </View>
  ), [styles]);

  const renderItem: ListRenderItem<FlattenedListItem> = useCallback(({ item }) => {
    if (item.type === 'header') {
      return renderSectionHeader({ sectionTitle: item.sectionTitle });
    }
    return renderTransactionRow({ item });
  }, [renderSectionHeader, renderTransactionRow]);

  const keyExtractor = useCallback((item: FlattenedListItem): string => {
    if (item.type === 'header') {
      return `header-${item.dayKey}`;
    }
    return String(item.id);
  }, []);

  const getItemType = useCallback((item: FlattenedListItem) => item.type, []);

  // Day grouping is pure derivation from the rows in hand, and it walks the whole
  // ledger. Derived on every render, it re-ran on each pagination toggle — a
  // ledger is exactly the list long enough for that to show up while scrolling.
  // The language is a dependency because the headings are derived from the day
  // keys: switching the app's language re-derives the bands instead of leaving
  // someone reading an old language's month names. (Same rule as
  // hooks/auctiondetail/useAuctionDetailPresentation.ts.)
  const flattenedData = useMemo<FlattenedListItem[]>(
    () => flattenSections(groupLedgerByDay(items)),
    [items, i18n.language],
  );

  // What the last row may truthfully say. `end` is a claim about the ledger and
  // only the ledger's own exhausted cursor may make it; a page that could not be
  // read is not the end of someone's money history.
  const paginationState: ListPaginationFooterState | null = pageError
    ? 'error'
    : isLoadingMore
      ? 'loading'
      : !hasMore && items.length > 0
        ? 'end'
        : null;

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        {Array.from({ length: 6 }).map((_, i) => (
          <View key={i} style={styles.skeletonRow}>
            <View style={[styles.skeletonIcon, { backgroundColor: colors.surfaceAlt }]} />
            <View style={styles.skeletonContent}>
              <View style={[styles.skeletonLine, { width: '40%', backgroundColor: colors.surfaceAlt }]} />
              <View style={[styles.skeletonLine, { width: '25%', height: 12, backgroundColor: colors.surfaceAlt }]} />
            </View>
            {/* Right column silhouettes the loaded row: amount + running balance. */}
            <View style={styles.txAmountColumn}>
              <View style={[styles.skeletonLine, { width: 70, backgroundColor: colors.surfaceAlt }]} />
              <View style={[styles.skeletonLine, { width: 52, height: 12, backgroundColor: colors.surfaceAlt }]} />
            </View>
          </View>
        ))}
      </View>
    );
  }

  // Load channel only: fetchLedger sets isError when the first read (or a
  // retry after it) failed and no rows are on screen, so this full error
  // state is the honest surface. A failed refresh over a populated ledger
  // keeps the list mounted below and rides the inline notice instead.
  if (isError) {
    return (
      <View style={styles.stateContainer}>
        <OfflineBanner />
        <EmptyState
          icon="cloud-offline-outline"
          title={t('wallet.history.errorTitle')}
          subtitle={t('wallet.history.errorSubtitle')}
          ctaLabel={t('wallet.history.retry')}
          onCtaPress={() => void fetchLedger(true)}
        />
      </View>
    );
  }

  if (items.length === 0) {
    return (
      <EmptyState
        icon="receipt-outline"
        title={t('wallet.history.emptyTitle')}
        subtitle={t('wallet.history.emptySubtitle')}
        density="compact"
      />
    );
  }

  return (
    <View style={styles.container}>
      {/* ── Status band — one notice at a time ──
          A failed pull-to-refresh never replaces the populated ledger: the
          retained rows stay and the inline notice names the failure
          (fetchLedger's refresh channel — the useWalletData split). When the
          device is offline the notice says offline in the wallet family's
          copy — the cause — and while the notice stands it owns this band,
          so the passive compact banner is not stacked beneath it. */}
      {refreshFailed ? (
        <SyncRetryBanner
          message={isOffline ? t('stateCopy:wallet.offline') : t('wallet.history.errorSubtitle')}
          onRetry={() => void fetchLedger(false)}
          retryLabel={t('wallet.history.retry')}
          telemetryContext="wallet_history_sync"
          containerStyle={styles.refreshNotice}
        />
      ) : isOffline ? (
        <OfflineBanner compact />
      ) : null}
      {/* ── CSV export — the one action, above the list it exports ──
          The row covers the LOADED pages: the filename carries the covered
          date range, and while more pages exist the meta line says so —
          a money record must never imply a full-history export. */}
      {exportable ? (
        <View style={styles.exportBlock}>
          <Pressable
            style={({ pressed }) => [
              styles.exportRow,
              (pressed || isExporting) && styles.exportPressed,
            ]}
            onPress={() => void handleExport()}
            disabled={isExporting}
            accessibilityRole="button"
            accessibilityLabel={t('wallet.history.exportCsv')}
            accessibilityHint={t('wallet.history.exportCsvHint')}
            accessibilityState={{ disabled: isExporting, busy: isExporting }}
          >
            <AppIcon concept="download" size="sm" color="brand" decorative />
            <Text style={[styles.exportRowText, { color: colors.brand }]}>
              {t('wallet.history.exportCsv')}
            </Text>
          </Pressable>
          {hasMore ? (
            <Text style={[styles.exportMeta, { color: colors.textMuted }]}>
              {coveredRangeLabel
                ? t('wallet.history.exportPartial', { range: coveredRangeLabel })
                : t('wallet.history.exportPartialNoRange')}
            </Text>
          ) : null}
        </View>
      ) : null}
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
              loading: t('wallet.history.loadingMore'),
              failed: t('wallet.history.loadMoreFailed'),
              retry: t('wallet.history.retry'),
              end: t('wallet.history.end'),
            }}
            onRetry={() => { setPageError(false); void loadMore(); }}
          />
        ) : null}
      />
      <WalletLedgerDetailSheet item={selectedItem} onClose={() => setSelectedItem(null)} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  // The money lists' density posture (wave 94): the compact config in
  // theme/density.ts IS the row grammar — 56pt rows (the Design.md C2
  // dense-value band, 52–64pt; the local row-height constant this read
  // replaces was the same named point, now sourced from the one posture the
  // Activity list, the History destination and the month-rail ledger all
  // share), 8pt row padding, hairline separators do the separating work, and
  // the posture's section gap opens the day bands. One posture, one source —
  // the two ledger list paths cannot disagree about a row's height again.
  const compact = DENSITY_CONFIGS.compact;
  return StyleSheet.create({
    container: {
      flex: 1 },
    // Inline refresh notice (WalletScreen's status-band geometry): inset to
    // the list's horizontal padding so it aligns with the rows below.
    refreshNotice: {
      marginHorizontal: Space.md,
      marginTop: Space.sm },
    // ── CSV export row ──
    // The family's text-action grammar (WithdrawPayoutSection's action
    // row): a transparent 44pt target, brand text, no containment — the
    // label is the affordance. Sits above the list, under the status band.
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
    // The partial-coverage line — meta typeset, below the action it
    // qualifies. It exists so a paginated ledger never exports quietly.
    exportMeta: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      marginTop: Space.xxs },
    listContent: {
      paddingHorizontal: Space.md },
    loadingContainer: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      gap: 0 },
    stateContainer: {
      flex: 1 },
    txRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: compact.rowVerticalPadding,
      gap: Space.smPlus,
      // DenseValueRow (Design.md C2) puts a flat row in the 52–64pt band;
      // the compact posture's rowHeight is that band's named point.
      minHeight: compact.rowHeight },
    txContent: {
      flex: 1,
      gap: Space.xxs },
    // Label + optional settlement chip share one line — same grammar as
    // LedgerRow's labelRow (one resolver, both list paths).
    txLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      minWidth: 0 },
    // Flat tinted meta text — the state word is the signal; a container
    // would be a second surface per row (AGENTS.md §4 surface budget).
    txSettlementChip: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      flexShrink: 0 },
    // Labels use captionElevated per spec — clear, scannable metadata
    txLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textPrimary,
      // The settlement chip is fixed; the label yields first.
      flexShrink: 1,
      minWidth: 0 },
    txTime: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted },
    // Amount + running balance share one right-aligned column — the same
    // anatomy LedgerRow's amountColumn carries, so both list paths reconcile.
    txAmountColumn: {
      alignItems: 'flex-end',
      gap: Space.xxs },
    // Amounts use priceList with tabular-nums per spec — financial numerics
    txAmount: {
      fontSize: TypographyV2.priceList.size,
      lineHeight: TypographyV2.priceList.lineHeight,
      fontFamily: TypographyV2.priceList.fontFamily,
      letterSpacing: TypographyV2.priceList.letterSpacing,
      fontVariant: ['tabular-nums'],
      textAlign: 'right' },
    // Running balance — the quiet line under the amount, LedgerRow's grammar.
    txBalance: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      fontVariant: ['tabular-nums'],
      color: colors.textMuted,
      textAlign: 'right' },
    sectionHeader: {
      // The day band opens at the posture's section gap — the compact
      // tightening that makes the ledger table-dense.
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
      // Starts where the row's status disc ends: the row's own `paddingHorizontal:
      // Space.md` plus the disc `StatusIconChip` draws at `Space.xlXxl` (40).
      // This was a literal 52, which is on no published spacing step and left a
      // 4pt gap into the disc it was clearing. Not device-checked: no Android
      // device is connected in this environment.
      marginLeft: Space.md + Space.xlXxl },
    skeletonRow: {
      flexDirection: 'row',
      alignItems: 'center',
      // The skeleton keeps the final silhouette — it reads the same posture
      // the loaded row reads (padding AND row height), so no geometry shift
      // lands on resolve.
      paddingVertical: compact.rowVerticalPadding,
      minHeight: compact.rowHeight,
      gap: Space.smPlus },
    skeletonIcon: {
      // Matches the StatusIconChip disc (Space.xlXxl = 40pt Radius.full) the
      // loaded row renders — the skeleton keeps the final silhouette.
      width: Space.xlXxl,
      height: Space.xlXxl,
      borderRadius: Radius.full },
    skeletonContent: {
      flex: 1,
      gap: Space.xs },
    skeletonLine: {
      height: 14,
      borderRadius: Radius.sm } });
}
