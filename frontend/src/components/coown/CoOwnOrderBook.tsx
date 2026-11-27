/**
 * CoOwnOrderBook — executable top-of-book + depth.
 *
 * Two columns (asks descending on top, bids descending below) with depth
 * bars from theme direction subtles. Spread row in the middle. Tap a level to
 * pre-fill the order ticket.
 *
 * States: empty book → "No open orders" per side; halted → frozen with
 * overlay; RFQ → "Request for quote" CTA instead of book.
 *
 * See docs/coown/flagship-exchange-upgrade/04 §A3 + 05 §3.
 */
import React from 'react';
import { View, Text, StyleSheet, Pressable, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Control, ExchangeLayout, FontFamily, LetterSpacing, Radius, Space } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import { buildDepthRows } from '../../utils/orderBookDepth';
import { formatFullCount } from '../../utils/numberFormat';
import { basisPointsSpoken, formatBasisPoints, groupedNumber } from '../../utils/currency';
import { formatQuoteAge } from '../../utils/quoteAge';
import type { CoOwnMarketMode } from '../../data/coOwnModels';

/**
 * Order-book row height = the canonical 44pt touch target — levels are
 * interactive (tap a level to pre-fill the order ticket), so rows keep
 * the full hit height rather than tightening for density.
 */
const BOOK_ROW_HEIGHT = 44;
/** Fixed-width price rail — wider to accommodate larger tabular figures. */
const PRICE_COL_WIDTH = 90;
/** Fixed-width size rail — wider to accommodate larger tabular figures. */
const SIZE_COL_WIDTH = 80;
/**
 * Responsive layout breakpoint (audit F10): the price + units rails need
 * ~170pt plus a usable cumulative column and row padding — roughly 240pt
 * measured in 1×-text points. Text scales with the OS font scale while the
 * rails do not, so the comparison divides the measured book width by the
 * active fontScale. Below the threshold each level switches to a structured
 * stacked row (exact price on its own line, units + running total below) —
 * executable quotes are never truncated or abbreviated to fit.
 */
const RAIL_LAYOUT_MIN_WIDTH = PRICE_COL_WIDTH + SIZE_COL_WIDTH + 70;
/**
 * Book render mode is the venue session — the same five-member union the
 * market snapshot carries and the market surfaces resolve against. It was
 * declared a third time here; a book mode that drifts from the contract mode
 * is how a closed venue ends up drawing a live, tappable ladder.
 */
export type CoOwnBookMode = CoOwnMarketMode;

export interface CoOwnBookLevel {
  price: number;
  size: number;
  orderCount?: number;
  cumulative?: number;
}

export interface CoOwnOrderBookProps {
  bids: CoOwnBookLevel[];
  asks: CoOwnBookLevel[];
  visibleLevels?: number; // 5 mobile, 10 tablet
  lastPrice?: number;
  lastAgeSeconds?: number | null;
  onSelectLevel?: (side: 'bid' | 'ask', price: number) => void;
  mode: CoOwnBookMode;
  /** Removes the outer card treatment when the book sits inside the
   * page's single market surface. Data, row targets and states remain
   * identical. */
  embedded?: boolean;
  onRequestQuote?: () => void;
  /** Prices (GBP) where the viewer has a resting bid at this level —
   *  matched with a half-penny tolerance. Marked in the ladder so the
   *  book answers "where am I in the queue" (Binance/Polymarket own-order
   *  marker convention). */
  yourBidPrices?: readonly number[];
  /** Same as yourBidPrices, for the ask side. */
  yourAskPrices?: readonly number[];
}

export function CoOwnOrderBook({
  bids,
  asks,
  visibleLevels = ExchangeLayout.bookVisibleLevels,
  lastPrice,
  lastAgeSeconds,
  onSelectLevel,
  mode,
  embedded = false,
  onRequestQuote,
  yourBidPrices,
  yourAskPrices,
}: CoOwnOrderBookProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  // Halted trading is one of the exchange states the whole product shares a
  // wording for, so it resolves through the shared state vocabulary rather
  // than a book-local sentence.
  const { t: stateCopy } = useAppTranslation('stateCopy');
  // A11y suffix for levels carrying the viewer's resting order.
  const yourLevelA11y = t('orderBook.yourLevelA11y');

  // ── Responsive financial layout (audit F10) ──
  // Measure the real width the book is given (the card insets differ
  // between embedded and standalone contexts) and the OS text scale.
  // onLayout reports the container's BORDER-box width, so the container's
  // own padding plus the per-row horizontal padding are subtracted to get
  // the width the rails actually live in. Before the first layout event,
  // the fallback subtracts a conservative estimate of the parent's insets
  // too — a borderline width errs toward stacked rather than flashing the
  // rails for one frame then reflowing.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = React.useState(0);
  const onContainerLayout = React.useCallback(
    (event: LayoutChangeEvent) => {
      const next = event.nativeEvent.layout.width;
      if (next > 0 && next !== measuredWidth) setMeasuredWidth(next);
    },
    [measuredWidth],
  );
  // Inner chrome: container padding (standalone only — embedded drops it)
  // plus the level row's paddingHorizontal on both sides.
  const innerChrome = (embedded ? 0 : Space.xl) + Space.sm;
  // Unmeasured fallback chrome: a conservative estimate of the parent's
  // insets (section padding + card padding ≈ Space.xl each side).
  const parentChromeEstimate = Space.xl * 2;
  const availableWidth = measuredWidth > 0
    ? measuredWidth - innerChrome
    : windowWidth - innerChrome - parentChromeEstimate;
  const stackedLayout = availableWidth / Math.max(fontScale || 1, 1) < RAIL_LAYOUT_MIN_WIDTH;

  const containerStyle = [
    styles.container,
    embedded && styles.containerEmbedded,
    {
      backgroundColor: colors.surface,
      borderColor: colors.border,
    },
  ];

  // RFQ mode — flat inline notice instead of centered icon box
  if (mode === 'rfq') {
    return (
      <View style={containerStyle} onLayout={onContainerLayout}>
        <View style={styles.rfqBlock}>
          <Text style={[styles.rfqTitle, { color: colors.textPrimary }]}>{t('market.rfqTitle')}</Text>
          <Text style={[styles.rfqSubtitle, { color: colors.textSecondary }]}>
            {t('market.rfqBody')}
          </Text>
          <Pressable
            style={[styles.rfqBtn, { backgroundColor: colors.brand }]}
            onPress={onRequestQuote}
            disabled={!onRequestQuote}
            accessibilityState={{ disabled: !onRequestQuote }}
            accessibilityRole="button"
            accessibilityLabel={t('market.rfqAction')}
          >
            <Text style={[styles.rfqBtnText, { color: colors.background }]}>
              {onRequestQuote ? t('market.rfqAction') : t('market.rfqUnavailable')}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // Halted / closed — flat inline notice + frozen levels
  if (mode === 'halted' || mode === 'closed') {
    const title = mode === 'halted' ? stateCopy('variants.halted.headline') : t('market.marketClosed');
    const body = mode === 'halted' ? stateCopy('variants.halted.body') : t('market.closedBody');
    return (
      <View style={containerStyle} onLayout={onContainerLayout}>
        <View style={styles.haltedBlock}>
          <Text style={[styles.haltedTitle, { color: colors.textSecondary }]}>{title}</Text>
          <Text style={[styles.haltedSubtitle, { color: colors.textMuted }]}>
            {body}
          </Text>
        </View>
        {/* Show frozen book levels with reduced opacity */}
        <View style={[styles.bookWrap, { opacity: 0.4 }]}>
          <BookSide
            levels={asks.slice(0, visibleLevels)}
            side="ask"
            colors={colors}
            maxCumulative={getMaxCumulative(asks, bids)}
            onSelectLevel={undefined}
            stacked={stackedLayout}
            yourPrices={yourAskPrices}
            yourLevelA11y={yourLevelA11y}
          />
          <SpreadRow
            bestBid={bids[0]?.price}
            bestAsk={asks[0]?.price}
            lastPrice={lastPrice}
            lastAgeSeconds={lastAgeSeconds}
            colors={colors}
          />
          <BookSide
            levels={bids.slice(0, visibleLevels)}
            side="bid"
            colors={colors}
            maxCumulative={getMaxCumulative(asks, bids)}
            onSelectLevel={undefined}
            stacked={stackedLayout}
            yourPrices={yourBidPrices}
            yourLevelA11y={yourLevelA11y}
          />
        </View>
      </View>
    );
  }

  const maxCumulative = getMaxCumulative(asks, bids);
  const visibleAsks = asks.slice(0, visibleLevels);
  const visibleBids = bids.slice(0, visibleLevels);
  // Bid/ask imbalance — the resting-unit ratio across the visible book.
  // Rendered as a proportional green/red strip beneath the ladder
  // (Binance B/S gauge convention). Only shown when both sides carry units.
  const bidsTotal = visibleBids.reduce((sum, l) => sum + l.size, 0);
  const asksTotal = visibleAsks.reduce((sum, l) => sum + l.size, 0);
  const imbalanceTotal = bidsTotal + asksTotal;
  const bidShare = imbalanceTotal > 0 ? bidsTotal / imbalanceTotal : null;

  // Call auction — show indicative auction note
  const isCallAuction = mode === 'call_auction';

  return (
    <View style={containerStyle} onLayout={onContainerLayout}>
      {/* Header — hidden when embedded (parent section provides the title) */}
      {/* Header — hidden when embedded (parent section provides the title) */}
      {!embedded ? (
        <View style={styles.headerRow}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>{t('market.orderBookTitle')}</Text>
          {isCallAuction && <AuctionBadge colors={colors} label={t('market.modeCallAuction')} />}
        </View>
      ) : isCallAuction ? (
        <View style={styles.headerRow}>
          <AuctionBadge colors={colors} label={t('market.modeCallAuction')} />
        </View>
      ) : null}

      {/* Column headers — fixed-width rails keep price/quantity columns
          aligned across every row so depth reads as comparable columns
          (U24). The cumulative column flexes to fill remaining space.
          When the responsive layout switches rows to stacked (measured
          width / fontScale below RAIL_LAYOUT_MIN_WIDTH), the header stacks
          to match: price line first, units + running total below — the
          same order the stacked rows use. */}
      {stackedLayout ? (
        <View style={[styles.colHeaderRow, styles.colHeaderRowStacked, { borderColor: colors.border }]}>
          <Text style={[styles.colHeaderStacked, { color: colors.textMuted }]}>{t('market.columnPrice')}</Text>
          <Text style={[styles.colHeaderStacked, { color: colors.textMuted }]}>
            {`${t('market.columnUnits')} · ${t('market.columnCumulative')}`}
          </Text>
        </View>
      ) : (
        <View style={[styles.colHeaderRow, { borderColor: colors.border }]}>
          <Text style={[styles.colHeader, styles.colHeaderPrice, { color: colors.textMuted }]}>{t('market.columnPrice')}</Text>
          <Text style={[styles.colHeader, styles.colHeaderSize, { color: colors.textMuted }]}>{t('market.columnUnits')}</Text>
          <Text style={[styles.colHeader, { color: colors.textMuted, textAlign: 'right' }]}>{t('market.columnCumulative')}</Text>
        </View>
      )}

      {/* Asks (descending — highest at top) */}
      <BookSide
        levels={visibleAsks}
        side="ask"
        colors={colors}
        maxCumulative={maxCumulative}
        onSelectLevel={onSelectLevel}
        reverseOrder
        stacked={stackedLayout}
        yourPrices={yourAskPrices}
        yourLevelA11y={yourLevelA11y}
      />

      {/* Spread row — recessed band between the two sides */}
      <SpreadRow
        bestBid={bids[0]?.price}
        bestAsk={asks[0]?.price}
        lastPrice={lastPrice}
        lastAgeSeconds={lastAgeSeconds}
        bandColor={embedded ? colors.surface : colors.surfaceAlt}
        colors={colors}
      />

      {/* Bids (descending — highest at top) */}
      <BookSide
        levels={visibleBids}
        side="bid"
        colors={colors}
        maxCumulative={maxCumulative}
        onSelectLevel={onSelectLevel}
        stacked={stackedLayout}
        yourPrices={yourBidPrices}
        yourLevelA11y={yourLevelA11y}
      />

      {/* Bid/ask imbalance — proportional B/S strip under the ladder.
          Reads like Binance's B/S gauge: green share = resting bid units,
          red share = resting ask units across the visible depth. Visible
          "Bid"/"Ask" words sit at the strip ends so the gauge explains
          itself in monochrome; the caption states the scope because the
          ratio is scaled against the levels on screen, not the full book. */}
      {bidShare != null ? (
        <View>
          <View
            style={styles.imbalanceWrap}
            accessibilityRole="text"
            accessibilityLabel={t('market.imbalanceA11y', {
              bid: Math.round(bidShare * 100),
              ask: Math.round((1 - bidShare) * 100),
            })}
          >
            <Text style={[styles.imbalanceLabel, { color: colors.coownUp }]}>
              {t('market.imbalanceBid', { pct: Math.round(bidShare * 100) })}
            </Text>
            <View style={[styles.imbalanceTrack, { backgroundColor: colors.coownDown }]}>
              <View
                style={[
                  styles.imbalanceFill,
                  { backgroundColor: colors.coownUp, width: `${bidShare * 100}%` },
                ]}
              />
            </View>
            <Text style={[styles.imbalanceLabel, { color: colors.coownDown }]}>
              {t('market.imbalanceAsk', { pct: Math.round((1 - bidShare) * 100) })}
            </Text>
          </View>
          <Text style={[styles.imbalanceScope, { color: colors.textMuted }]}>
            {t('market.imbalanceScope')}
          </Text>
        </View>
      ) : null}

      {/* Empty state — flat inline notice, no centered icon box */}
      {bids.length === 0 && asks.length === 0 && (
        <View style={styles.emptyBlock}>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t('market.noBidsOrAsks')}</Text>
          <Text style={[styles.emptyHint, { color: colors.textSecondary }]}>
            {t('market.startTradingHint')}
          </Text>
        </View>
      )}
    </View>
  );
}

/** Max cumulative depth across both sides — the scale for the classic
 *  order-book fan: each row's fill is its cumulative units relative to the
 *  deepest side's total, so bars grow toward the far edge (Binance/Kraken
 *  book convention). */
function getMaxCumulative(asks: CoOwnBookLevel[], bids: CoOwnBookLevel[]): number {
  const asksTotal = asks.reduce((sum, l) => sum + l.size, 0);
  const bidsTotal = bids.reduce((sum, l) => sum + l.size, 0);
  return Math.max(asksTotal, bidsTotal, 1);
}

/**
 * A single book level row. Memoized: the book re-renders on every flushed
 * delta batch (~90ms), but only levels whose price/size/cumulative actually
 * changed should reconcile. Keys are stable per price level so React can
 * keep row identity across size updates.
 *
 * Rendering is intentionally bounded (≤ `visibleLevels` rows per side,
 * default 5) rather than virtualized: a ladder that shows at most ~20
 * rows doesn't justify a FlashList inside a nested ScrollView context.
 */
const BookLevelRow = React.memo(function BookLevelRow({
  level,
  side,
  cumulative,
  depthFraction,
  colors,
  onSelectLevel,
  stacked = false,
  isYourLevel = false,
  yourLevelA11y,
}: {
  level: CoOwnBookLevel;
  side: 'bid' | 'ask';
  cumulative: number;
  depthFraction: number;
  colors: ReturnType<typeof useAppTheme>['colors'];
  onSelectLevel?: (side: 'bid' | 'ask', price: number) => void;
  /**
   * Stacked mode (audit F10): when the measured width can't carry the
   * fixed rails at the active text scale, each level renders the exact
   * price on its own line with units + running total below. Quotes are
   * never truncated — the row grows instead.
   */
  stacked?: boolean;
  /** True when the viewer has a resting order at this price level.
   *  Marked with a leading edge accent so the book answers "where am I
   *  in the queue" (Binance/Polymarket own-order marker convention). */
  isYourLevel?: boolean;
  /** Localised a11y suffix appended to the level label when isYourLevel. */
  yourLevelA11y?: string;
}) {
  // Depth fills are the order book's core visual: full-strength theme
  // subtle tints so the green bid / red ask mass reads at a glance.
  const barColor = side === 'bid' ? colors.coownUpSubtle : colors.coownDownSubtle;
  // Per Design.md: use coownUp/coownDown for financial truth (bid=up/buy,
  // ask=down/sell), not generic success/danger.
  const priceColor = side === 'bid' ? colors.coownUp : colors.coownDown;
  /* One string for this level's price, used by the row and by what the row says out loud. The ladder's
   * column header already reads "Price · GBP", so the number carries the reader's grouping and nothing
   * else; the spoken label names the unit itself, because a screen reader has no column header. The
   * units in that sentence are grouped the same way the drawn units are - the row rendered grouped counts
   * while announcing them ungrouped, which is the same disagreement in a smaller form. Grouping follows
   * the reader's language (utils/currency.ts), which is how eBay's shipped money API is shaped: every
   * method on `com.ebay.mobile.currency.CurrencyFormatter` takes `java.util.Locale` as an argument
   * (verified against com.ebay.mobile/base.apk through REA). `toFixed` produced a dot-decimal, ungrouped
   * quote for every reader, in every language this app ships. */
  const levelPriceText = groupedNumber(level.price, 2);
  const levelA11y = `${side === 'bid' ? 'Bid' : 'Ask'} ${levelPriceText} GBP, ${formatFullCount(level.size)} units, ${formatFullCount(cumulative)} cumulative units${isYourLevel ? `, ${yourLevelA11y ?? 'includes your resting order'}` : ''}`;

  const depthBar = (
    <View
      style={[
        side === 'ask' ? styles.depthBarRight : styles.depthBarLeft,
        {
          width: `${Math.min(depthFraction * 100, 100)}%`,
          backgroundColor: barColor,
        },
      ]}
    />
  );

  // Own-order marker — a quiet brand accent on the row's inner edge so
  // "my level" scans at a glance without a label column. Bids anchor the
  // left edge, asks the right edge, matching each side's depth-bar axis.
  const yourLevelMark = isYourLevel ? (
    <View
      style={[
        side === 'bid' ? styles.yourLevelMarkLeft : styles.yourLevelMarkRight,
        { backgroundColor: colors.brand },
      ]}
    />
  ) : null;

  if (stacked) {
    return (
      <Pressable
        onPress={() => onSelectLevel?.(side, level.price)}
        disabled={!onSelectLevel}
        accessibilityRole={onSelectLevel ? 'button' : undefined}
        accessibilityLabel={levelA11y}
        accessibilityHint={onSelectLevel ? 'Opens a limit order at this price for review' : undefined}
        style={({ pressed }) => pressed && { opacity: 0.6 }}
      >
        <View style={[styles.levelRowStacked, { minHeight: BOOK_ROW_HEIGHT }]}>
          {depthBar}
          {yourLevelMark}
          <View style={styles.levelStackedText}>
            {/* Exact price on its own line — no numberOfLines clamp, so a
                long quote wraps instead of clipping at 200% text. */}
            <Text style={[styles.levelPriceStacked, { color: priceColor }]}>
              {levelPriceText}
            </Text>
            <Text style={[styles.levelStackedMeta, { color: colors.textSecondary }]}>
              {`${formatFullCount(level.size)} units · ${formatFullCount(cumulative)} total`}
            </Text>
          </View>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={() => onSelectLevel?.(side, level.price)}
      disabled={!onSelectLevel}
      accessibilityRole={onSelectLevel ? 'button' : undefined}
      accessibilityLabel={levelA11y}
      accessibilityHint={onSelectLevel ? 'Opens a limit order at this price for review' : undefined}
      style={({ pressed }) => pressed && { opacity: 0.6 }}
    >
      <View style={[styles.levelRow, { minHeight: BOOK_ROW_HEIGHT }]}>
        {/* Depth fill — behind the text, sized by CUMULATIVE units at this
            level so the book reads as the classic fan: short bars nearest
            the spread, full bars at the far edge. Bids grow from the left,
            asks from the right. */}
        {depthBar}
        {yourLevelMark}
        {/* Financial values must remain exact at large text sizes — no
            line clamp: the row height grows rather than silently clipping
            an executable quote (F10). */}
        <Text
          style={[styles.levelPrice, { color: priceColor }]}
        >
          {levelPriceText}
        </Text>
        <Text
          style={[styles.levelSize, { color: colors.textPrimary }]}
        >
          {formatFullCount(level.size)}
        </Text>
        <Text
          style={[styles.levelTotal, { color: colors.textSecondary }]}
        >
          {formatFullCount(cumulative)}
        </Text>
      </View>
    </Pressable>
  );
});

/** Price-match tolerance for own-order level markers — half a penny,
 *  matching the book's 2dp quote granularity. */
const YOUR_LEVEL_EPSILON_GBP = 0.005;

/** Render one side of the book (asks or bids). */
function BookSide({
  levels,
  side,
  colors,
  maxCumulative,
  onSelectLevel,
  reverseOrder,
  stacked = false,
  yourPrices,
  yourLevelA11y,
}: {
  levels: CoOwnBookLevel[];
  side: 'bid' | 'ask';
  colors: ReturnType<typeof useAppTheme>['colors'];
  maxCumulative: number;
  onSelectLevel?: (side: 'bid' | 'ask', price: number) => void;
  reverseOrder?: boolean;
  stacked?: boolean;
  /** Prices where the viewer has a resting order on this side. */
  yourPrices?: readonly number[];
  /** Localised a11y suffix for marked levels. */
  yourLevelA11y?: string;
}) {
  const { t } = useAppTranslation('coOwn');
  // The side label is always shown so the reader knows which half of the
  // book they are reading, including when that half is empty.
  const sideLabel = side === 'bid' ? t('market.sideBids') : t('market.sideAsks');

  // For asks, we want highest price at top (reverse of natural ascending)

  // Per-side empty states are differentiated (U25): "No bids" when only
  // asks exist, "No asks" when only bids exist, "No bids or asks" when the
  // entire book is empty (handled in the main render).
  if (levels.length === 0) {
    return (
      <View style={styles.sideWrap}>
        <Text style={[styles.sideLabelText, { color: side === 'bid' ? colors.coownUp : colors.coownDown }]}>
          {sideLabel}
        </Text>
        <View style={styles.sideEmptyWrap}>
          <Text style={[styles.sideEmptyText, { color: colors.textMuted }]}>
            {side === 'bid' ? t('market.noBids') : t('market.noAsks')}
          </Text>
        </View>
      </View>
    );
  }

  // Running cumulative totals — single linear pass from the best price
  // outward instead of a slice+reduce per row. Falls back to the level's
  // own size if the API provides a precomputed `cumulative` field.
  const rows = buildDepthRows(levels, reverseOrder);

  return (
    <View style={styles.sideWrap}>
      <Text style={[styles.sideLabelText, { color: side === 'bid' ? colors.coownUp : colors.coownDown }]}>
        {sideLabel}
      </Text>
      {rows.map(({ level, cumulative }) => {
        // Depth fills scale by cumulative units at this level relative to
        // the deepest side's total — the classic book fan.
        const depthFraction = cumulative / maxCumulative;
        const isYourLevel = yourPrices?.some(
          (p) => Number.isFinite(p) && Math.abs(p - level.price) <= YOUR_LEVEL_EPSILON_GBP,
        ) ?? false;

        return (
          <BookLevelRow
            key={`${side}-${level.price}`}
            level={level}
            side={side}
            cumulative={cumulative}
            depthFraction={depthFraction}
            colors={colors}
            onSelectLevel={onSelectLevel}
            stacked={stacked}
            isYourLevel={isYourLevel}
            yourLevelA11y={yourLevelA11y}
          />
        );
      })}
    </View>
  );
}

/** Spread band — between asks and bids. Rendered as a bid–spread–ask
 *  bar (Polymarket/Robinhood grammar): the green bid half and red ask
 *  half continue each side's depth-bar axis into the divider and meet
 *  at a neutral centre carrying the spread and last trade. Labels keep
 *  meaning colour-independent. */
function SpreadRow({
  bestBid,
  bestAsk,
  lastPrice,
  lastAgeSeconds,
  bandColor,
  colors,
}: {
  bestBid?: number;
  bestAsk?: number;
  lastPrice?: number;
  lastAgeSeconds?: number | null;
  bandColor?: string;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  const spread = bestBid != null && bestAsk != null ? bestAsk - bestBid : null;
  const mid = bestBid != null && bestAsk != null ? (bestBid + bestAsk) / 2 : null;
  const spreadBps = spread != null && mid != null && mid > 0 ? (spread / mid) * 10000 : null;
  const { t } = useAppTranslation('coOwn');
  const formatAgeLabel = (ageSeconds: number): string => formatQuoteAge(ageSeconds, t, 'long');
  // Trade-side inference (tick rule): a last price at/above the ask was a
  // buy lift, at/below the bid a sell hit, inside the spread is neutral.
  // Mirrors how Polymarket/Robinhood colour the last print on the band.
  const lastSide: 'buy' | 'sell' | null =
    lastPrice == null ? null
    : bestAsk != null && lastPrice >= bestAsk ? 'buy'
    : bestBid != null && lastPrice <= bestBid ? 'sell'
    : null;
  const lastColor =
    lastSide === 'buy' ? colors.coownUp
    : lastSide === 'sell' ? colors.coownDown
    : colors.textSecondary;

  /* One string per figure, so the band's drawn numbers and its spoken label are the same numbers.
   * The band is the one place in the book that quotes a magnitude rather than a level, and it carries no
   * column header of its own, so the spoken form names the unit - which is what the level rows already
   * do, and what the band's own speech left out before. `—` for an absent quote is the shape this
   * component already draws, and utils/currency.ts returns it for a value that is not a number. The basis point figure goes through the same module: a spread
    * is a rate, its digits group in the reader's language, and its speech is the drawn string with the unit
    * said as a word. A spread is a gap, so it is never signed - the band's colour is what says whether the
    * book is one-sided. */
  const bestBidText = bestBid != null ? groupedNumber(bestBid) : '—';
  const bestAskText = bestAsk != null ? groupedNumber(bestAsk) : '—';
  const spreadText = spread != null ? groupedNumber(spread) : '—';
  const lastPriceText = lastPrice != null ? groupedNumber(lastPrice) : '';

  /* The spoken band is assembled from the same keys the rest of the book speaks.
   * Before this it was one English sentence built with commas and conditionals —
   * an Arabic reader hearing a screen-reader band say "best bid … last trade …
   * buy-side" while the band itself was in Arabic. Each part is now a translated
   * sentence fragment carrying its own slots; the joiner is the only thing the
   * component still owns. The trade-side inference stays out of the spoken form:
   * it colours the last print, the band never shows it as text, and an a11y
   * label that says more than the screen invites a claim the user cannot check. */
  const spokenParts = [
    bestBid != null
      ? t('market.bidPriceA11y', { price: `${bestBidText} GBP` })
      : t('market.bidUnavailable'),
    bestAsk != null
      ? t('market.askPriceA11y', { price: `${bestAskText} GBP` })
      : t('market.askUnavailable'),
  ];
  if (spread != null) {
    spokenParts.push(
      spreadBps != null
        ? t('market.spreadBpsA11y', {
            price: spreadText,
            basisPoints: basisPointsSpoken(formatBasisPoints(spreadBps)),
          })
        : t('market.spreadA11y', { price: spreadText }),
    );
  }
  if (lastPrice != null) {
    spokenParts.push(
      lastAgeSeconds != null
        ? t('market.lastTradeAgeA11y', { price: lastPriceText, age: formatAgeLabel(lastAgeSeconds) })
        : t('market.lastTradeA11y', { price: lastPriceText }),
    );
  }

  return (
    <View
      style={[styles.spreadRow, { borderColor: colors.border, backgroundColor: bandColor }]}
      accessibilityRole="text"
      accessibilityLabel={spokenParts.join(', ')}
    >
      {/* Bid half — continues the bid depth-bar axis (bars grow from
          the left) into the band. */}
      <View style={[styles.spreadSide, bestBid != null && { backgroundColor: colors.coownUpSubtle }]}>
        <Text style={[styles.spreadSideLabel, { color: colors.textMuted }]}>{t('market.bid')}</Text>
        <Text style={[styles.spreadSideValue, { color: bestBid != null ? colors.coownUp : colors.textMuted }]}>
          {bestBidText}
        </Text>
      </View>

      {/* Neutral centre — spread magnitude + last trade, stacked. */}
      <View style={styles.spreadCenter}>
        <Text style={[styles.spreadCenterMeta, { color: colors.textMuted }]}>
          {t('market.spread')}{' '}
          <Text style={[styles.spreadCenterValue, { color: colors.textSecondary }]}>
            {spreadText}
            {spreadBps != null ? ` · ${formatBasisPoints(spreadBps)}` : ''}
          </Text>
        </Text>
        {lastPrice != null && (
          <Text style={[styles.spreadCenterMeta, { color: colors.textMuted }]}>
            {t('market.lastTradeLabel')}{' '}
            <Text style={{ color: lastColor }}>{lastPriceText}</Text>
            {lastAgeSeconds != null ? ` · ${formatAgeLabel(lastAgeSeconds)}` : ''}
          </Text>
        )}
      </View>

      {/* Ask half — ask depth bars grow from the right, so the red
          tone anchors the right edge. */}
      <View style={[styles.spreadSide, styles.spreadSideRight, bestAsk != null && { backgroundColor: colors.coownDownSubtle }]}>
        <Text style={[styles.spreadSideLabel, { color: colors.textMuted }]}>{t('market.ask')}</Text>
        <Text style={[styles.spreadSideValue, { color: bestAsk != null ? colors.coownDown : colors.textMuted }]}>
          {bestAskText}
        </Text>
      </View>
    </View>
  );
}

/** Call-auction marker. The same marker in both header forms (standalone
 *  and embedded), so the two cannot drift apart. */
function AuctionBadge({
  colors,
  label,
}: {
  colors: ReturnType<typeof useAppTheme>['colors'];
  label: string;
}) {
  return (
    <View style={[styles.auctionBadge, { backgroundColor: colors.warningSubtle }]}>
      <AppIcon concept="pending" size="micro" color="warningText" decorative />
      <Text style={[styles.auctionBadgeText, { color: colors.warningText }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.xs,
  },
  containerEmbedded: {
    borderRadius: Radius.none,
    borderWidth: 0,
    paddingHorizontal: 0,
    paddingTop: Space.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  auctionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
  },
  auctionBadgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  colHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: Space.xs,
    paddingTop: Space.xs,
    paddingHorizontal: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  colHeader: {
    flex: 1,
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  // Fixed-width rails so price and quantity columns align across every
  // row — depth reads as comparable columns, not variable-width text (U24).
  colHeaderPrice: {
    width: PRICE_COL_WIDTH,
    flex: 0,
    flexShrink: 0,
  },
  colHeaderSize: {
    width: SIZE_COL_WIDTH,
    flex: 0,
    flexShrink: 0,
    textAlign: 'right',
  },
  // Stacked layout (F10): header mirrors the two-line stacked level row —
  // price label on line one, units + running total on line two.
  colHeaderRowStacked: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: Space.xxs,
  },
  colHeaderStacked: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  sideWrap: {
    gap: 0,
  },
  // Explicit side label — "Bids" / "Asks" — so the side is named, not
  // just color-coded (U24).
  sideLabelText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing,
    paddingTop: Space.xs,
    paddingBottom: Space.xxs,
    paddingHorizontal: Space.xs,
  },
  sideEmptyWrap: {
    height: BOOK_ROW_HEIGHT * 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideEmptyText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  levelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    paddingHorizontal: Space.xs,
    position: 'relative',
  },
  // Stacked level row (F10): same 44pt target and depth-bar grammar, but
  // the exact price gets its own line and units + running total sit below.
  levelRowStacked: {
    overflow: 'hidden',
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xsSm,
    position: 'relative',
    justifyContent: 'center',
  },
  levelStackedText: {
    zIndex: 1,
    gap: Space.xxs,
  },
  levelPriceStacked: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  levelStackedMeta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  // Depth bars: bid side grows from left, ask side grows from right.
  // Two mutually exclusive base styles so the absolute edge is
  // unambiguous — no `left: undefined` override that RN may ignore.
  depthBarLeft: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    zIndex: 0,
  },
  depthBarRight: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    zIndex: 0,
  },
  // Own-order edge accent — a 3pt brand bar on the row's inner edge.
  // zIndex above the depth fill; the fixed rails and stacked text start
  // at paddingHorizontal Space.xs so the mark never collides with copy.
  yourLevelMarkLeft: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: 3,
    zIndex: 1,
  },
  yourLevelMarkRight: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: 3,
    zIndex: 1,
  },
  levelPrice: {
    width: PRICE_COL_WIDTH,
    flex: 0,
    flexShrink: 0,
    zIndex: 1,
    fontSize: TypographyV2.numericMeta.size,
    lineHeight: TypographyV2.numericMeta.lineHeight,
    fontFamily: TypographyV2.numericMeta.fontFamily,
    letterSpacing: TypographyV2.numericMeta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  levelSize: {
    width: SIZE_COL_WIDTH,
    flex: 0,
    flexShrink: 0,
    zIndex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  levelTotal: {
    flex: 1,
    zIndex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  spreadRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // Bid/ask halves — each side's depth-bar tone field extends into the
  // band so the divider reads as green | neutral | red, matching the
  // column axis (bids grow left, asks grow right).
  spreadSide: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingVertical: Space.xsSm,
    paddingHorizontal: Space.xs,
  },
  spreadSideRight: {
    justifyContent: 'center',
  },
  spreadSideLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
  },
  spreadSideValue: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  spreadCenter: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xxs,
    paddingVertical: Space.xsSm,
    paddingHorizontal: Space.sm,
  },
  spreadCenterValue: {
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
  },
  spreadCenterMeta: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  // Bid/ask imbalance strip — one thin proportional gauge under the
  // ladder. Green share = resting bid units, red share = resting ask
  // units. Labels carry the numbers; the bar carries the ratio.
  imbalanceWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingTop: Space.xsSm,
    paddingBottom: Space.xxs,
    paddingHorizontal: Space.xs,
  },
  imbalanceTrack: {
    flex: 1,
    height: 3,
    borderRadius: Radius.xs,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  imbalanceFill: {
    height: 3,
  },
  imbalanceLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
  },
  // Scope caption under the gauge — the ratio is computed from the levels
  // on screen, so the strip states that plainly.
  imbalanceScope: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    paddingHorizontal: Space.xs,
    paddingTop: Space.xxs,
    paddingBottom: Space.xxs,
  },
  emptyBlock: {
    paddingVertical: Space.md,
    gap: Space.xs,
  },
  emptyText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  emptyHint: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
    lineHeight: TypographyV2.metaCopy.lineHeight,
  },
  // RFQ state — flat block
  rfqBlock: {
    paddingVertical: Space.md,
    gap: Space.xs,
  },
  rfqTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  rfqSubtitle: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
    lineHeight: TypographyV2.metaCopy.lineHeight,
  },
  rfqBtn: {
    paddingHorizontal: Space.lg,
    paddingVertical: Space.smPlus,
    borderRadius: Radius.md,
    marginTop: Space.xs,
    minHeight: Control.row,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rfqBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  // Halted / closed state — flat block
  haltedBlock: {
    paddingVertical: Space.md,
    gap: Space.xs,
  },
  haltedTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  haltedSubtitle: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
    lineHeight: TypographyV2.metaCopy.lineHeight,
  },
  bookWrap: {
    gap: 0,
  },
});

export default CoOwnOrderBook;
