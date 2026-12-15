import React from 'react';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Control, FontFamily, HitSlop, Radius, Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { formatCoOwnGbp, formatRatePercent, percentNumberToRatio } from '../../../utils/currency';
import { formatContractRatePercent } from '../assetFeeDisclosure';
import {
  listCoOwnExecutions,
  type MarketCoOwnAsset,
  type MarketCoOwnExecution,
  type MarketHistoryItem,
  type CoOwnOrderBookSnapshot,
  type CoOwnOrderBookEntry,
} from '../../../services/marketApi';
import {
  CommerceDetailSection,
  CommerceDetailUnavailableInline,
} from '../../commerce/detail';
import { CoOwnOrderBook, CoOwnDepthChart } from '../';
import { resolveMarketSession } from '../marketSessionState';
import {
  CoOwnExecutionTapeSkeleton,
  CoOwnOpenOrdersSkeleton,
  CoOwnOrderBookSkeleton,
} from '../CoOwnSkeletons';
import type { AssetLifecycleState } from './types';
import { formatFullCount } from '../../../utils/numberFormat';
import { readerLocale } from '../../../utils/readerLocale';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

type OrderBookView = 'ladder' | 'depth' | 'tape';

export interface AssetMarketSectionProps {
  asset: MarketCoOwnAsset;
  orderBook: CoOwnOrderBookSnapshot | null;
  orderBookStreaming: boolean;
  orderBookError: boolean;
  onRetryOrderBook: () => void;
  bestBid: CoOwnOrderBookEntry | null;
  bestAsk: CoOwnOrderBookEntry | null;
  spreadGbp: number | null;
  depthStatusLabel: string;
  reconciliationActive: boolean;
  /** True when the backend source watermark is stale or degraded. */
  marketDataStale?: boolean;
  marketDataAgeLabel?: string;
  isOffline: boolean;
  onOpenPriceAlert: () => void;
  onSelectOrderBookLevel: (side: 'bid' | 'ask', price: number) => void;
  lifecycleState: AssetLifecycleState;
  /** The viewer's open/partially_filled orders for this asset, or null while loading. */
  yourOpenOrders?: MarketHistoryItem[] | null;
  /** True when the open-orders fetch failed — panel shows a quiet unavailable line. */
  yourOpenOrdersFailed?: boolean;
  onRetryOpenOrders?: () => void;
  /** True while the open-orders fetch is in-flight — panel shows a loading indicator. */
  yourOpenOrdersLoading?: boolean;
  /** Cancel an open order by ID. The parent waits for the server receipt. */
  onCancelOrder?: (orderId: number) => void;
  /** Whether a cancel is in-flight for the given orderId. */
  cancellingOrderId?: number | null;
  /** Reconcile a cancellation whose response did not confirm an outcome. */
  onRetryCancellation?: () => void;
}

export function AssetMarketSection({
  asset,
  orderBook,
  orderBookStreaming,
  orderBookError,
  onRetryOrderBook,
  bestBid,
  bestAsk,
  spreadGbp,
  depthStatusLabel,
  reconciliationActive,
  marketDataStale = false,
  marketDataAgeLabel,
  isOffline,
  onOpenPriceAlert,
  onSelectOrderBookLevel,
  lifecycleState,
  yourOpenOrders = null,
  yourOpenOrdersFailed = false,
  onRetryOpenOrders,
  yourOpenOrdersLoading = false,
  onCancelOrder,
  cancellingOrderId = null,
  onRetryCancellation,
}: AssetMarketSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');

  // ── Execution tape — last settled trades for this asset ──
  // The public executions feed carries no counterparty or side data, so the
  // tape prints time · price · units only. Failed/reversed settlements are
  // not trades and never print.
  const [executions, setExecutions] = React.useState<MarketCoOwnExecution[] | null>(null);
  const [executionsLoading, setExecutionsLoading] = React.useState(true);
  const [executionsFailed, setExecutionsFailed] = React.useState(false);
  const [orderBookView, setOrderBookView] = React.useState<OrderBookView>('ladder');

  const executionRequest = React.useRef(0);
  const loadExecutions = React.useCallback(() => {
    const request = ++executionRequest.current;
    setExecutionsLoading(true);
    setExecutionsFailed(false);
    // Clear the previous asset's tape immediately so a slow response for the
    // old asset can never overwrite the new asset's feed.
    setExecutions(null);
    void listCoOwnExecutions(asset.id, { limit: 25 })
      .then((result) => {
        if (request !== executionRequest.current) return;
        const settled = result.items
          .filter((e) => e.settlementStatus == null || e.settlementStatus === 'settled')
          .slice(0, 12);
        setExecutions(settled);
        setExecutionsLoading(false);
      })
      .catch(() => {
        if (request !== executionRequest.current) return;
        setExecutions(null);
        setExecutionsFailed(true);
        setExecutionsLoading(false);
      });

  }, [asset.id]);

  React.useEffect(() => {
    loadExecutions();
    return () => { executionRequest.current += 1; };
  }, [loadExecutions]);

  const tapeExecutions = executions ?? [];

  // ── 24h market stats — one compact strip under the transaction surface.
  // Null segments are omitted, never rendered as zeros.
  const snapshot = asset.marketSnapshot ?? null;
  const movePct24h = snapshot?.marketMovePct24h ?? asset.marketMovePct24h ?? null;
  const volume24hGbp = snapshot?.volume24hGbp ?? asset.volume24hGbp ?? null;
  const statsSpreadGbp = snapshot?.bestBidGbp != null && snapshot?.bestAskGbp != null
    ? Math.max(0, snapshot.bestAskGbp - snapshot.bestBidGbp)
    : spreadGbp;
  const hasStatsStrip = movePct24h != null || volume24hGbp != null || statsSpreadGbp != null;

  const isSecondaryMarket = lifecycleState === 'secondaryTrading';
  const orderBookIsLive = orderBook?.source === 'live';
  const depthStatus = isSecondaryMarket && marketDataStale
    ? marketDataAgeLabel
      ? t('market.depthStaleWithAge', { age: marketDataAgeLabel })
      : t('market.depthStale')
    : depthStatusLabel;
  const hasBidsOrAsks =
    (orderBook?.bids && orderBook.bids.length > 0) ||
    (orderBook?.asks && orderBook.asks.length > 0);

  // The snapshot carries its own session state. `asset.isOpen` is the venue's
  // standing permission to accept orders; a snapshot that arrives saying it is
  // closed outranks it. Before this, `connectionStatus: 'closed'` was parsed
  // by no surface in the app: a closed market rendered as a live, tappable
  // ladder with a Buy action under it.
  const snapshotClosed = snapshot?.connectionStatus === 'closed';
  const session = resolveMarketSession({
    isOffline,
    quoteFetchFailed: orderBookError,
    synchronizing: orderBookStreaming && !hasBidsOrAsks,
    reconciliationActive,
    dataStale: isSecondaryMarket && marketDataStale,
    secondaryMarket: isSecondaryMarket,
    assetOpen: asset.isOpen,
    snapshotClosed,
  });
  const isMarketOpen = asset.isOpen
    && !snapshotClosed
    && !reconciliationActive
    && !isOffline
    && !(isSecondaryMarket && marketDataStale);
  // A closed venue still has a resting book, and showing it frozen is more
  // useful than showing a notice: the reader can see where the depth sits.
  // One condition governs both the ladder branch and the quote-strip demotion,
  // so they cannot disagree about whether the spread band is on screen.
  const bookSessionVisible = isMarketOpen || (session.closed && isSecondaryMarket);

  // The embedded ladder's spread band is the canonical bid/spread/ask
  // location (audit F11). It renders only when the ladder is on screen —
  // live book, market open, ladder tab — under the exact conditions of the
  // book branch below. When it renders, the quote strip demotes to the
  // context the band lacks (units resting at the top of the book) instead
  // of repeating the same quote twice.
  const canonicalBandVisible =
    orderBookView === 'ladder'
    && bookSessionVisible
    && hasBidsOrAsks
    && !orderBookError
    && !(orderBook != null && !orderBookIsLive)
    && !(isSecondaryMarket && marketDataStale);

  const mappedBids = React.useMemo(() => (
    orderBook?.bids.map((b) => ({
      price: b.unitPriceGbp,
      size: b.units,
      orderCount: b.orderCount,
    })) ?? []
  ), [orderBook?.bids]);

  const mappedAsks = React.useMemo(() => (
    orderBook?.asks.map((a) => ({
      price: a.unitPriceGbp,
      size: a.units,
      orderCount: a.orderCount,
    })) ?? []
  ), [orderBook?.asks]);

  // ── Cumulative depth for the depth chart view ──
  // Bids sorted descending (best bid first), asks sorted ascending (best
  // ask first). Cumulative units accumulate from the best price outward.
  const depthBids = React.useMemo(() => {
    let cumulative = 0;
    return mappedBids.map((b) => {
      cumulative += b.size;
      return { price: b.price, cumulativeUnits: cumulative, orderCount: b.orderCount ?? 1 };
    });
  }, [mappedBids]);

  const depthAsks = React.useMemo(() => {
    let cumulative = 0;
    return mappedAsks.map((a) => {
      cumulative += a.size;
      return { price: a.price, cumulativeUnits: cumulative, orderCount: a.orderCount ?? 1 };
    });
  }, [mappedAsks]);

  const midPrice = bestBid && bestAsk
    ? (bestBid.unitPriceGbp + bestAsk.unitPriceGbp) / 2
    : null;

  // Reference vs execution price semantics (spec 03_COOWN §2)
  const lastExecutionPriceGbp = asset.marketSnapshot?.lastExecutionPriceGbp ?? null;

  // Age of the last settled execution — lets the ladder's spread band
  // print "Last 12.34 · 2h ago" instead of a bare price.
  const lastExecutionAgeSeconds = React.useMemo(() => {
    const iso = snapshot?.lastExecutionAt;
    if (!iso) return null;
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return null;
    return Math.max(0, Math.floor((Date.now() - t) / 1000));
  }, [snapshot?.lastExecutionAt]);

  // Price levels where the viewer has a resting order — fed to the ladder
  // so it can mark "your" levels (Binance/Polymarket own-order marker
  // convention). Only open/partially_filled orders mark the book; the
  // resting price is the order's quoted unit price, same field the
  // open-orders panel displays.
  const yourLevelPrices = React.useMemo(() => {
    const bidPrices: number[] = [];
    const askPrices: number[] = [];
    for (const order of yourOpenOrders ?? []) {
      if (order.status !== 'open' && order.status !== 'partially_filled') continue;
      const price = order.unitPriceGbp;
      if (typeof price !== 'number' || !Number.isFinite(price)) continue;
      if (order.action === 'sell-units') askPrices.push(price);
      else bidPrices.push(price);
    }
    return { bidPrices, askPrices };
  }, [yourOpenOrders]);

  // ── Quote freshness stamp — the age of the data actually rendered ──
  // Prefer the book's serverTimestamp (transport truth), then the market
  // snapshot's source watermark, then the parent's age label. When none
  // exist the line is omitted entirely — never a fabricated "just now".
  const freshnessLabel = React.useMemo(() => {
    const iso = orderBook?.serverTimestamp || snapshot?.sourceAsOf || null;
    if (iso) {
      const stamp = new Date(iso);
      if (Number.isFinite(stamp.getTime())) {
        const sameDay = stamp.toDateString() === new Date().toDateString();
        const formatted = sameDay
          ? stamp.toLocaleTimeString(readerLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          : stamp.toLocaleString(readerLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
        return t('market.updatedAt', { time: formatted });
      }
    }
    return marketDataAgeLabel ? t('market.updatedAt', { time: marketDataAgeLabel }) : null;
  }, [orderBook?.serverTimestamp, snapshot?.sourceAsOf, marketDataAgeLabel, t]);

  // Top-of-book state label — one honest status, never fake numbers. The kind,
  // its label key and its dot tone come from one resolver (marketSessionState)
  // so the colour can never be chosen by comparing translated text.
  const sessionLabel = session.labelKey ? t(session.labelKey) : null;

  // Connection dot — colour reinforces the label, never replaces it.
  const connectionDotColor =
    session.dotTone === 'live'
      ? colors.successText
      : session.dotTone === 'attention'
        ? colors.warningText
        : colors.textMuted;

  // When offline, the source watermark is stale, or the session is closed,
  // rendered bid/ask values are last-known, not live — mute them so the
  // numbers read as quotes, not actionable prices.
  const quotesMuted = isOffline || (isSecondaryMarket && marketDataStale) || session.closed;

  return (
    <View style={styles.container}>
      {/* ── 1. Top-of-Book Quote Strip ──
          Pillar 3: replaces the former CommerceDetailTransactionSurface
          (which duplicated the identity's 32pt price hero). The identity
          block already owns the dominant price; the market tab shows the
          broker quote header: best bid | spread | best ask, with market
          state and 24h stats on a compact status line below. Flat on
          canvas, hairline-separated, tabular numerals throughout. Per
          Design.md `top-of-book-strip` component contract. */}
      <View style={[styles.topOfBookStrip, { borderBottomColor: colors.borderSubtle }]}>
        {/* Connection state + freshness — shown when quotes are loading,
         * offline, errored, paused or stale, plus the source timestamp of
         * the data on screen (Robinhood "15 min delayed" / Coinbase `time`
         * pattern). The dot reinforces the label; text always carries the
         * truth. Never show fake numbers — show an honest state label
         * until real data resolves. */}
        {sessionLabel != null || freshnessLabel != null ? (
          <View style={styles.topOfBookMetaRow}>
            <View
              style={[styles.topOfBookMetaDot, { backgroundColor: connectionDotColor }]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            {sessionLabel != null ? (
              <Text
                style={[styles.topOfBookStateText, { color: colors.textMuted }]}
                accessibilityRole="text"
                accessibilityLabel={t('market.stateA11y', { label: sessionLabel })}
              >
                {sessionLabel}
              </Text>
            ) : null}
            {freshnessLabel != null ? (
              <Text
                style={[styles.topOfBookFreshness, { color: colors.textMuted }]}
                accessibilityRole="text"
                accessibilityLiveRegion="polite"
                accessibilityLabel={freshnessLabel}
              >
                {sessionLabel != null ? `· ${freshnessLabel}` : freshnessLabel}
              </Text>
            ) : null}
          </View>
        ) : null}
        {canonicalBandVisible ? (
          /* The embedded ladder's spread band is already carrying the
             canonical bid/spread/ask quote — repeating the same values as
             a second large-type header would be noise (audit F11). The
             strip instead carries the one datum the band does not: the
             units resting at each top-of-book level. */
          <View style={styles.topOfBookQuoteRow}>
            <Text
              style={[styles.topOfBookDepthNote, { color: colors.textMuted }]}
              accessibilityRole="text"
            >
              {[
                bestBid ? t('market.topBidUnits', { count: formatFullCount(bestBid.units) }) : null,
                bestAsk ? t('market.topAskUnits', { count: formatFullCount(bestAsk.units) }) : null,
              ].filter(Boolean).join(' · ') || t('market.noTopUnits')}
            </Text>
          </View>
        ) : (
          /* No canonical band on screen (depth/tape view, error, stale or
             sync state) — this strip is the only quote surface, so it
             keeps the full bid/spread/ask row. Values are unclamped:
             executable quotes wrap rather than truncate (audit F10). */
          <View style={styles.topOfBookQuoteRow}>
            <View style={styles.topOfBookSide}>
              <Text style={[styles.topOfBookLabel, { color: colors.textMuted }]}>
                {t('market.bid')}
              </Text>
              <Text
                style={[styles.topOfBookValue, { color: quotesMuted ? colors.textMuted : colors.coownUp }]}
                accessibilityRole="text"
                accessibilityLabel={bestBid
                  ? `${t('market.bidPriceA11y', { price: formatCoOwnGbp(bestBid.unitPriceGbp) })}${quotesMuted ? t('market.lastKnown') : ''}`
                  : t('market.bidUnavailable')}
              >
                {bestBid ? formatCoOwnGbp(bestBid.unitPriceGbp) : '—'}
              </Text>
              {bestBid ? (
                <Text
                  style={[styles.topOfBookSize, { color: colors.textMuted }]}
                  accessibilityLabel={t('market.unitsAtBid', { count: formatFullCount(bestBid.units) })}
                >
                  {t('market.units', { count: formatFullCount(bestBid.units) })}
                </Text>
              ) : null}
            </View>

            <View style={styles.topOfBookSpread}>
              <Text style={[styles.topOfBookLabel, { color: colors.textMuted }]}>
                {t('market.spread')}
              </Text>
              <Text
                style={[styles.topOfBookValue, { color: colors.textSecondary }]}
              >
                {spreadGbp != null ? formatCoOwnGbp(spreadGbp) : '—'}
              </Text>
            </View>

            <View style={[styles.topOfBookSide, styles.topOfBookAskSide]}>
              <Text style={[styles.topOfBookLabel, { color: colors.textMuted }]}>
                {t('market.ask')}
              </Text>
              <Text
                style={[styles.topOfBookValue, { color: quotesMuted ? colors.textMuted : colors.coownDown }]}
                accessibilityRole="text"
                accessibilityLabel={bestAsk
                  ? `${t('market.askPriceA11y', { price: formatCoOwnGbp(bestAsk.unitPriceGbp) })}${quotesMuted ? t('market.lastKnown') : ''}`
                  : t('market.askUnavailable')}
              >
                {bestAsk ? formatCoOwnGbp(bestAsk.unitPriceGbp) : '—'}
              </Text>
              {bestAsk ? (
                <Text
                  style={[styles.topOfBookSize, { color: colors.textMuted }]}
                  accessibilityLabel={t('market.unitsAtAsk', { count: formatFullCount(bestAsk.units) })}
                >
                  {t('market.units', { count: formatFullCount(bestAsk.units) })}
                </Text>
              ) : null}
            </View>
          </View>
        )}
      </View>

      {/* Market state + 24h stats — compact status line */}
      <View style={[styles.marketStatusRow, { borderBottomColor: colors.borderSubtle }]}>
        <View style={styles.marketStateDotWrap}>
          <View
            style={[
              styles.marketStateDot,
              { backgroundColor: connectionDotColor },
            ]}
          />
          <Text
            style={[
              styles.marketStateText,
              {
                color: session.dotTone === 'live'
                  ? colors.coownUp
                  : session.dotTone === 'attention'
                    ? colors.warningText
                    : colors.textMuted,
              },
            ]}
          >
            {t(session.venueLabelKey)}
          </Text>
        </View>
        {hasStatsStrip ? (
          <View style={styles.statsStrip}>
            <Text style={[styles.statsLabel, { color: colors.textMuted }]}>24h</Text>
            {movePct24h != null ? (
              <Text
                style={[
                  styles.statsValue,
                  {
                    color: movePct24h > 0
                      ? colors.coownUp
                      : movePct24h < 0
                        ? colors.coownDown
                        : colors.textSecondary,
                  },
                ]}
              >
                {formatRatePercent(percentNumberToRatio(movePct24h), 1, { signed: true })}
              </Text>
            ) : null}
            {volume24hGbp != null ? (
              <Text style={[styles.statsValue, { color: colors.textMuted }]}>
                Vol {formatCoOwnGbp(volume24hGbp)}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      {/* Venue metadata — truthful market model label. Co-Own is an
          issuer-run fractional market, not a public exchange. This line
          makes the market model explicit so users cannot mistake it for
          a regulated securities exchange. */}
      <View style={styles.venueMetadataRow}>
        <Text style={[styles.venueMetadataText, { color: colors.textMuted }]}>
          {t('market.venueNote')}
        </Text>
      </View>

      {/* ── Status row above the card (depth status + alert) ── */}
      <View style={styles.orderBookStatusRow}>
        <View style={styles.depthStatusRow}>
          <View
            style={[
              styles.liveIndicatorDot,
              {
                backgroundColor: isSecondaryMarket && marketDataStale
                  ? colors.warningText
                  : orderBookStreaming
                    ? colors.successText
                    : colors.textMuted,
              },
            ]}
          />
          <Text style={[styles.depthStatusText, { color: colors.textSecondary }]}>
            {depthStatus}
          </Text>
        </View>
        <Pressable
          onPress={onOpenPriceAlert}
          hitSlop={HitSlop.around(IconSize.xs)}
          style={({ pressed }) => [styles.alertActionBtn, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
          accessibilityLabel={t('market.alertA11y')}
        >
          <AppIcon
            name="notifications-outline"
            size={IconSize.xs}
            color={colors.brand}
            decorative
          />
          <Text style={[styles.alertActionText, { color: colors.brand }]}>{t('market.alert')}</Text>
        </Pressable>
      </View>

      {/* ── 3. Order Book card — Book / Depth / Trades in one panel ──
          The order book owns the dominant dedicated box on the market tab
          (Binance/Kraken convention: the book is a bounded terminal panel,
          not loose rows on canvas). surfaceAlt + full-strength border make
          the panel edge unambiguous on both themes; contents stay flat. */}
      <View style={[styles.orderBookCard, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
        {/* Card header: Order Book label + Book/Depth/Trades segmented control */}
        <View style={[styles.orderBookCardHeader, { borderBottomColor: colors.border }]}>
          <Text
            style={[styles.orderBookCardTitle, { color: colors.textPrimary }]}
            accessibilityRole="header"
          >
            {t('market.orderBookTitle')}
          </Text>
          <View style={styles.orderBookTabs}>
            {(['ladder', 'depth', 'tape'] as const).map((view) => {
              const isActive = orderBookView === view;
              return (
                <Pressable
                  key={view}
                  onPress={() => setOrderBookView(view)}
                  hitSlop={HitSlop.around(IconSize.compact)}
                  style={({ pressed }) => [styles.orderBookTab, pressed && { opacity: 0.7 }]}
                  accessibilityRole="tab"
                  accessibilityLabel={t('market.viewA11y', { view: view === 'ladder' ? t('market.tabBook') : view === 'depth' ? t('market.tabDepth') : t('market.tabTrades') })}
                  accessibilityState={{ selected: isActive }}
                >
                  <Text
                    style={[
                      styles.orderBookTabText,
                      { color: isActive ? colors.textPrimary : colors.textSecondary },
                      isActive && { fontFamily: FontFamily.semibold },
                    ]}
                  >
                    {view === 'ladder' ? t('market.tabBook') : view === 'depth' ? t('market.tabDepth') : t('market.tabTrades')}
                  </Text>
                  {isActive && <View style={[styles.orderBookTabUnderline, { backgroundColor: colors.brand }]} />}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Card content — flat, no nested cards.
            The Tape view is independent of the order book state (it shows
            settled executions, not resting liquidity). Ladder and Depth
            are subject to the order book error/stale/sync/empty states. */}
        <View style={styles.orderBookCardContent}>
          {orderBookView === 'tape' ? (
            executionsLoading ? (
              <CoOwnExecutionTapeSkeleton />
            ) : executionsFailed ? (
              <CommerceDetailUnavailableInline
                title={t('market.tapeUnavailableTitle')}
                body={isOffline
                  ? t('market.tapeOfflineBody')
                  : t('market.tapeFailedBody')}
                onRetry={loadExecutions}
              />
            ) : tapeExecutions.length > 0 ? (
              <View>
                {isOffline ? (
                  <Text style={[styles.offlineNoteText, { color: colors.textMuted }]}>
                    {t('market.tapeOfflineNote')}
                  </Text>
                ) : null}
                {tapeExecutions.map((execution, idx) => {
                  const prev = tapeExecutions[idx + 1] ?? null;
                  const tick = prev == null || execution.unitPriceGbp === prev.unitPriceGbp
                    ? 0
                    : execution.unitPriceGbp > prev.unitPriceGbp ? 1 : -1;
                  const tickColor = tick === 0
                    ? colors.textPrimary
                    : tick > 0 ? colors.coownUp : colors.coownDown;
                  return (
                    <View
                      key={execution.id}
                      style={[styles.tapeRow, idx > 0 && { borderTopColor: colors.borderSubtle }]}
                    >
                      <Text style={[styles.tapeTime, { color: colors.textMuted }]}>
                        {new Date(execution.executedAt).toLocaleTimeString(readerLocale(), {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                      <Text style={[styles.tapePrice, { color: tickColor }]}>
                        {tick > 0 ? '▲ ' : tick < 0 ? '▼ ' : ''}
                        {formatCoOwnGbp(execution.unitPriceGbp)}
                      </Text>
                      <Text style={[styles.tapeUnits, { color: colors.textSecondary }]}>
                        {t('market.tradeUnits', { count: formatFullCount(execution.units) })}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : (
              <Text style={[styles.noTradesText, { color: colors.textMuted }]}>
                {t('market.tapeEmpty')}
              </Text>
            )
          ) : orderBookError || (orderBook != null && !orderBookIsLive) ? (
            <View style={styles.depthNoticeBlock}>
              <Text style={[styles.depthNoticeTitle, { color: colors.textPrimary }]}>{t('market.liveUnavailableTitle')}</Text>
              <Text style={[styles.depthNoticeBody, { color: colors.textSecondary }]}>
                {orderBookError ? t('market.liveUnavailableBody') : t('market.notLiveBody')}
              </Text>
              <Pressable
                onPress={onRetryOrderBook}
                hitSlop={HitSlop.around(IconSize.compact)}
                style={({ pressed }) => [styles.retryLink, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
                accessibilityLabel={t('market.retryOrderBook')}
              >
                <Text style={[styles.retryLinkText, { color: colors.brand }]}>{t('market.retry')}</Text>
              </Pressable>
            </View>
          ) : isSecondaryMarket && marketDataStale ? (
            <View style={styles.depthNoticeBlock}>
              <Text style={[styles.depthNoticeTitle, { color: colors.textPrimary }]}>{t('market.staleTitle')}</Text>
              <Text style={[styles.depthNoticeBody, { color: colors.textSecondary }]}>
                {marketDataAgeLabel
                  ? t('market.staleBodyKnown', { age: marketDataAgeLabel })
                  : t('market.staleBody')}
              </Text>
              <Pressable
                onPress={onRetryOrderBook}
                hitSlop={HitSlop.around(IconSize.compact)}
                style={({ pressed }) => [styles.retryLink, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
                accessibilityLabel={t('market.refreshMarketData')}
              >
                <Text style={[styles.retryLinkText, { color: colors.brand }]}>{t('market.refresh')}</Text>
              </Pressable>
            </View>
          ) : bookSessionVisible && hasBidsOrAsks ? (
            orderBookView === 'ladder' ? (
              <View>
                <CoOwnOrderBook
                  bids={mappedBids}
                  asks={mappedAsks}
                  // A snapshot that reports its session as closed draws the
                  // frozen book — the depth is still worth reading, the
                  // levels are not tappable and the book says why.
                  mode={session.closed
                    ? 'closed'
                    : lifecycleState === 'secondaryTrading'
                      ? 'continuous'
                      : 'call_auction'}
                  onSelectLevel={onSelectOrderBookLevel}
                  lastPrice={lastExecutionPriceGbp ?? undefined}
                  lastAgeSeconds={lastExecutionAgeSeconds}
                  yourBidPrices={yourLevelPrices.bidPrices}
                  yourAskPrices={yourLevelPrices.askPrices}
                  embedded
                />
              </View>
            ) : orderBookView === 'depth' ? (
              <CoOwnDepthChart
                bids={depthBids}
                asks={depthAsks}
                midPrice={midPrice}
                lastPrice={lastExecutionPriceGbp}
                compact
              />
            ) : null
          ) : orderBook == null && !orderBookError && isMarketOpen ? (
            <CoOwnOrderBookSkeleton style={{ paddingHorizontal: 0 }} />
          ) : (
            <View style={styles.depthNoticeBlock}>
              <Text style={[styles.depthNoticeTitle, { color: colors.textPrimary }]}>
                {lifecycleState === 'initialOffering'
                  ? t('market.primaryOffering')
                  : session.closed
                    ? t('market.marketClosed')
                    : t('market.noBidsOrAsks')}
              </Text>
              <Text style={[styles.depthNoticeBody, { color: colors.textSecondary }]}>
                {lifecycleState === 'initialOffering'
                  ? t('market.offeringNotice', { price: formatCoOwnGbp(asset.unitPriceGbp) })
                  : session.closed
                    ? t('market.closedBody')
                    : t('market.emptyBookNotice')}
              </Text>
            </View>
          )}
        </View>
      </View>

      {/* ── 2. Your Open Orders — inline panel (Kalshi/Polymarket parity) ──
          Shows the viewer's resting orders for THIS asset only. Each row
          carries side, type, limit price, remaining/total units, and a
          cancel control. Loading/empty/error states are all explicit.
          Omitted entirely for anonymous viewers (yourOpenOrders = null
          with no failure and no loading → not rendered). */}
      {yourOpenOrders != null || yourOpenOrdersFailed || yourOpenOrdersLoading || onRetryCancellation ? (
        <CommerceDetailSection label={t('market.openOrdersTitle')}>
          {onRetryCancellation ? (
            <View>
              <Text
                style={[styles.offlineNoteText, { color: colors.warningText }]}
                accessibilityLiveRegion="polite"
              >
                {cancellingOrderId != null
                  ? t('market.cancelChecking', { defaultValue: 'Checking cancellation…' })
                  : t('market.cancelUnconfirmed', { defaultValue: 'Cancellation is awaiting confirmation.' })}
              </Text>
              {cancellingOrderId == null ? (
                <Pressable
                  style={styles.retryLink}
                  accessibilityRole="button"
                  disabled={isOffline}
                  accessibilityState={{ disabled: isOffline }}
                  onPress={onRetryCancellation}
                >
                  <Text style={[styles.retryLinkText, { color: isOffline ? colors.textMuted : colors.brand }]}>
                    {t('market.cancelRetry', { defaultValue: 'Retry cancellation' })}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {yourOpenOrdersFailed ? (
            <View>
            <CommerceDetailUnavailableInline
              title={t('market.openOrdersUnavailable')}
              body={isOffline
                ? t('market.openOrdersOfflineBody')
                : t('market.openOrdersFailedBody')}
            />
            {onRetryOpenOrders && <Pressable onPress={onRetryOpenOrders} disabled={isOffline}
              accessibilityRole="button" accessibilityLabel={t('market.openOrdersRetryA11y')}
              accessibilityState={{ disabled: isOffline }}
              style={({ pressed }) => [styles.retryLink, { opacity: isOffline ? 0.4 : pressed ? 0.7 : 1 }]}>
              <Text style={[styles.retryLinkText, { color: colors.textPrimary }]}>{t('market.retry')}</Text>
            </Pressable>}
            </View>
          ) : yourOpenOrdersLoading ? (
            <CoOwnOpenOrdersSkeleton />
          ) : yourOpenOrders != null && yourOpenOrders.length > 0 ? (
            <View>
              {isOffline ? (
                <Text style={[styles.offlineNoteText, { color: colors.textMuted }]}>
                  {t('market.openOrdersOfflineNote')}
                </Text>
              ) : null}
              {yourOpenOrders.map((order, idx) => {
                const isBuy = order.action === 'buy-units';
                const isCancelling = cancellingOrderId != null && order.orderId != null && cancellingOrderId === order.orderId;
                const canCancel = onCancelOrder != null && order.orderId != null && cancellingOrderId == null &&
                  onRetryCancellation == null && !isOffline;
                const sideColor = isBuy ? colors.coownUp : colors.coownDown;
                // Honest order type: the label states what the contract
                // says. A null orderType is unknown — the row shows the
                // side alone rather than defaulting to "limit", which
                // would fabricate a lifecycle fact the server never sent.
                const typeLabel = order.orderType
                  ? order.orderType === 'protected_market' ? 'protected' : order.orderType
                  : null;
                // Lifecycle state, stated: a partially filled order is
                // distinct from a resting one. The fill fraction alone
                // ("3/10u") is data; this token is the status the
                // reference order panels name explicitly. Text carries
                // the state — the warning tone only reinforces it.
                const isPartialFill = order.status === 'partially_filled';
                return (
                  <View
                    key={order.id}
                    style={[
                      styles.openOrderRow,
                      idx > 0 && { borderTopColor: colors.borderSubtle },
                    ]}
                  >
                    {/* Compact leading token: colored dot + side · type */}
                    <View style={styles.openOrderLeading}>
                      <View style={[styles.sideDot, { backgroundColor: sideColor }]} />
                      <Text style={[styles.openOrderSideType, { color: colors.textPrimary }]}>
                        {isBuy ? t('market.sideBuy') : t('market.sideSell')}
                        {typeLabel ? ` · ${typeLabel}` : ''}
                      </Text>
                    </View>

                    {/* Price and units inline */}
                    <Text style={[styles.openOrderPrice, { color: colors.textPrimary }]}>
                      {order.unitPriceGbp != null ? formatCoOwnGbp(order.unitPriceGbp) : '—'}
                    </Text>
                    <Text style={[styles.openOrderUnits, { color: colors.textSecondary }]}>
                      {order.remainingUnits != null
                        ? `${order.remainingUnits}/${order.units ?? order.remainingUnits}u`
                        : `${order.units ?? '—'}u`}
                    </Text>
                    {isPartialFill ? (
                      <Text
                        style={[styles.partialFillToken, { color: colors.warningText }]}
                        numberOfLines={1}
                      >
                        {t('market.partialFill', { defaultValue: 'Partial fill' })}
                      </Text>
                    ) : null}

                    {canCancel ? (
                      <Pressable
                        onPress={() => onCancelOrder!(order.orderId!)}
                        hitSlop={HitSlop.around(IconSize.md)}
                        style={({ pressed }) => [styles.cancelLink, pressed && { opacity: 0.6 }]}
                        accessibilityRole="button"
                        accessibilityLabel={t('market.cancelA11y', { side: isBuy ? t('market.sideBuy') : t('market.sideSell'), id: order.orderId })}
                      >
                        <Text style={[styles.cancelLinkText, { color: colors.warningText }]}>
                          {t('market.cancel')}
                        </Text>
                      </Pressable>
                    ) : isCancelling ? (
                      <ActivityIndicator size="small" color={colors.textMuted} />
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : (
            <Text style={[styles.noOpenOrdersText, { color: colors.textMuted }]}>
              {t('market.openOrdersEmpty')}
            </Text>
          )}
        </CommerceDetailSection>
      ) : null}

      {/* ── 4. Trading rules — honest static summary ──
          Reference facts only; nothing here is tappable (no rules sheet
          is wired on this surface — the full fee schedule and terms live
          in the Asset dossier and prospectus sheets). Values wrap rather
          than clip so complete terms stay readable at 200% text.
          The price-protection copy mirrors the backend order contract:
          'protected_market' orders carry maxPriceGbp/minPriceGbp caps and
          never fill beyond their protection price (utils/tradeFlow.ts,
          marketApi.ts). The contract has no market-wide circuit-breaker
          concept, so the row names the mechanism it actually backs. */}
      <CommerceDetailSection label={t('market.rulesTitle')}>
        <View style={styles.rulesCompactList}>
          <View style={[styles.ruleCompactRow, { borderTopColor: colors.borderSubtle }]}>
            <Text style={[styles.ruleCompactLabel, { color: colors.textSecondary }]}>{t('market.rulePriceProtection')}</Text>
            <Text style={[styles.ruleCompactValue, { color: colors.textPrimary }]}>
              {t('market.rulePriceProtectionValue')}
            </Text>
          </View>
          <View style={[styles.ruleCompactRow, { borderTopColor: colors.borderSubtle }]}>
            <Text style={[styles.ruleCompactLabel, { color: colors.textSecondary }]}>{t('market.ruleSettlement')}</Text>
            <Text style={[styles.ruleCompactValue, { color: colors.textPrimary }]}>
              1ZE{asset.tradingFeeRate != null ? ` · ${t('market.feeSuffix', { rate: formatContractRatePercent(asset.tradingFeeRate) })}` : ''}
            </Text>
          </View>
        </View>
      </CommerceDetailSection>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Space.md,
    gap: Space.md,
  },
  // ── Order book card ──
  orderBookStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.sm,
  },
  orderBookCard: {
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  orderBookCardHeader: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  orderBookCardTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
  },
  orderBookTabs: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: Space.sm,
  },
  orderBookTab: {
    flex: 1,
    paddingVertical: Space.xs,
    paddingHorizontal: Space.xs,
    alignItems: 'center',
    minHeight: Control.row,
    justifyContent: 'center',
  },
  orderBookTabText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  orderBookTabUnderline: {
    position: 'absolute',
    bottom: 0,
    left: Space.xs,
    right: Space.xs,
    height: 2,
    borderRadius: Radius.full,
  },
  orderBookCardContent: {
    padding: Space.md,
  },
  depthStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  liveIndicatorDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.full,
  },
  depthStatusText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
  },
  alertActionBtn: {
    minHeight: Control.row,
    paddingHorizontal: Space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
  },
  alertActionText: {
    fontSize: TypographyV2.caption.size,
    fontFamily: FontFamily.medium,
  },
  // ── Flat depth notice — left-aligned text, no centered icon box ──
  depthNoticeBlock: {
    paddingVertical: Space.md,
    gap: Space.xs,
  },
  depthNoticeTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
  },
  depthNoticeBody: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.metaCopy.lineHeight,
  },
  retryLink: {
    minHeight: Control.row,
    justifyContent: 'center',
    marginTop: Space.xs,
    alignSelf: 'flex-start',
  },
  retryLinkText: {
    fontSize: TypographyV2.captionElevated.size,
    fontFamily: FontFamily.semibold,
  },
  statsStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: Space.xs,
  },
  venueMetadataRow: {
    paddingTop: Space.xs,
  },
  venueMetadataText: {
    fontSize: TypographyV2.caption.size,
    lineHeight: TypographyV2.caption.lineHeight,
    fontFamily: TypographyV2.caption.fontFamily,
    letterSpacing: TypographyV2.caption.letterSpacing,
  },
  statsLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  statsValue: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  tapeRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
    paddingVertical: Space.xsSm,
    gap: Space.sm,
  },
  tapeTime: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  tapePrice: {
    flex: 1,
    fontSize: TypographyV2.captionElevated.size,
    lineHeight: TypographyV2.captionElevated.lineHeight,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
  },
  tapeUnits: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  noTradesText: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.metaCopy.lineHeight,
  },
  // Offline qualifier above cached tape/open-orders content — quiet meta
  // line so last-known data is never mistaken for live.
  offlineNoteText: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    paddingBottom: Space.xs,
  },
  // ── Compact trading rules — flat hairline-separated rows ──
  rulesCompactList: {
    marginTop: Space.xs,
  },
  ruleCompactRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  ruleCompactLabel: {
    fontSize: TypographyV2.captionElevated.size,
    fontFamily: FontFamily.medium,
  },
  ruleCompactValue: {
    fontSize: TypographyV2.captionElevated.size,
    fontFamily: FontFamily.regular,
    flex: 1,
    textAlign: 'right',
    marginLeft: Space.md,
  },
  marketStateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  marketStateDotWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    flexShrink: 0,
  },
  marketStateDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.full,
  },
  marketStateText: {
    fontSize: TypographyV2.caption.size,
    fontFamily: FontFamily.medium,
  },
  // ── Pillar 3: Top-of-Book Quote Strip ──
  // Flat on canvas, hairline-separated from the order book below.
  // Bid/ask use coownUp/coownDown; spread is neutral. Tabular numerals.
  topOfBookStrip: {
    flexDirection: 'column',
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // Meta row: connection dot + state label + freshness stamp, one line.
  topOfBookMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingBottom: Space.xs,
  },
  topOfBookMetaDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.full,
  },
  topOfBookFreshness: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
    flexShrink: 1,
  },
  topOfBookStateText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  topOfBookQuoteRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  topOfBookSide: {
    flexDirection: 'column',
    gap: Space.xxs,
    flex: 1,
  },
  topOfBookAskSide: {
    alignItems: 'flex-end',
  },
  topOfBookSpread: {
    flexDirection: 'column',
    alignItems: 'center',
    gap: Space.xxs,
    flex: 1,
  },
  topOfBookLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  topOfBookValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  topOfBookSize: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  // Quiet depth line used while the ladder's spread band carries the
  // canonical quote — reports the units resting at the top of the book.
  topOfBookDepthNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  marketStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingVertical: Space.xsSm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Space.sm,
  },
  // ── Compact open orders — one-line rows, colored dot + inline text ──
  openOrderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
    paddingVertical: Space.sm,
  },
  openOrderLeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    minWidth: 90,
  },
  sideDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.full,
  },
  openOrderSideType: {
    fontSize: TypographyV2.captionElevated.size,
    fontFamily: FontFamily.medium,
    textTransform: 'capitalize',
  },
  openOrderPrice: {
    fontSize: TypographyV2.captionElevated.size,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
  },
  openOrderUnits: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    fontVariant: ['tabular-nums'],
    flex: 1,
  },
  // Lifecycle status token — the partially-filled state, stated in the
  // row's own meta band. Warning tone reinforces the word; the word is
  // the signal (never colour alone).
  partialFillToken: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    flexShrink: 0,
  },
  cancelLink: {
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs,
  },
  cancelLinkText: {
    fontSize: TypographyV2.caption.size,
    fontFamily: FontFamily.semibold,
  },
  noOpenOrdersText: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    paddingVertical: Space.xs,
  },
});
