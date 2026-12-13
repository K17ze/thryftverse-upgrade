import React, { useState, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import Svg, { Path, Defs, LinearGradient, Stop, Circle } from 'react-native-svg';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, HitSlop, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { listCoOwnExecutions, MarketCoOwnExecution } from '../../services/marketApi';
import { haptics } from '../../utils/haptics';
import { formatCoOwnGbp, formatRatePercent, groupedNumber, ratePercentSpoken } from '../../utils/currency';
import { formatFullCount } from '../../utils/numberFormat';
import { IconSize } from '../../theme/iconTokens';
import { formatQuoteAge } from '../../utils/quoteAge';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Types ────────────────────────────────────────────────────────────────────

type Period = '1D' | '1W' | '1M' | 'ALL';
type ChartMode = 'line' | 'candle';

export interface CoOwnPriceChartProps {
  assetId: string;
  unitPriceGbp: number;
  /** 24h movement percentage. When null/undefined, no movement badge is
   *  rendered — missing movement is never coerced to zero. */
  marketMovePct24h?: number | null;
  /** 24h volume in GBP. When null/undefined, the volume footer metric is
   *  hidden rather than rendered as zero. */
  volume24hGbp?: number | null;
  // Phase 2: last-age + 24h change timestamp
  lastAgeSeconds?: number | null;
  change24hTimestamp?: string;
  // Phase 2: candle chart delegate
  // Accepts either a pre-rendered node (backward compatible) or a render
  // function that receives { showVolume } so the volume toggle state flows
  // through to the candle chart.
  candleChart?: React.ReactNode | ((props: { showVolume: boolean }) => React.ReactNode);
}

interface PricePoint {
  timestamp: number;
  price: number;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const PERIOD_MS: Record<Period, number> = {
  '1D': 24 * 60 * 60 * 1000,
  '1W': 7 * 24 * 60 * 60 * 1000,
  '1M': 30 * 24 * 60 * 60 * 1000,
  ALL: Infinity,
};

const PERIOD_LABELS: Period[] = ['1D', '1W', '1M', 'ALL'];

/** Build a price series only from authoritative settled executions. */
function buildPriceSeries(executions: MarketCoOwnExecution[], period: Period): PricePoint[] {
  const now = Date.now();
  const cutoff = now - PERIOD_MS[period];
  return executions
    .filter((execution) => new Date(execution.executedAt).getTime() >= cutoff)
    .sort((a, b) => new Date(a.executedAt).getTime() - new Date(b.executedAt).getTime())
    .map((execution) => ({
      timestamp: new Date(execution.executedAt).getTime(),
      price: execution.unitPriceGbp,
    }));
}

/** Build an SVG path string for the sparkline. */
function buildSparklinePath(points: PricePoint[], width: number, height: number, padding: number): string {
  if (points.length < 2) return '';

  const timestamps = points.map((p) => p.timestamp);
  const prices = points.map((p) => p.price);
  const minT = Math.min(...timestamps);
  const maxT = Math.max(...timestamps);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);

  const tRange = maxT - minT || 1;
  const pRange = maxP - minP || 1;

  const chartW = width - padding * 2;
  const chartH = height - padding * 2;

  const x = (t: number) => padding + ((t - minT) / tRange) * chartW;
  const y = (p: number) => padding + chartH - ((p - minP) / pRange) * chartH;

  return points
    .map((point, i) => {
      const px = x(point.timestamp);
      const py = y(point.price);
      return i === 0 ? `M ${px} ${py}` : `L ${px} ${py}`;
    })
    .join(' ');
}

/** Build a filled area path (for the gradient under the sparkline). */
function buildAreaPath(points: PricePoint[], width: number, height: number, padding: number): string {
  const linePath = buildSparklinePath(points, width, height, padding);
  if (!linePath) return '';

  const lastX = padding + ((points[points.length - 1].timestamp - Math.min(...points.map((p) => p.timestamp))) /
    (Math.max(...points.map((p) => p.timestamp)) - Math.min(...points.map((p) => p.timestamp)) || 1)) *
    (width - padding * 2);
  const firstX = padding;

  return `${linePath} L ${lastX} ${height - padding} L ${firstX} ${height - padding} Z`;
}

// ── Component ────────────────────────────────────────────────────────────────

const CHART_HEIGHT = 120;
const CHART_PADDING = 8;

export function CoOwnPriceChart({
  assetId,
  unitPriceGbp,
  marketMovePct24h,
  volume24hGbp,
  lastAgeSeconds,
  change24hTimestamp,
  candleChart,
}: CoOwnPriceChartProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const { width: screenWidth } = useWindowDimensions();
  // Per spec 03_COOWN §4: chart is width-responsive. Use the smaller
  // of the actual screen width (minus horizontal padding) and a
  // sensible max to avoid over-stretching on tablets.
  const CHART_WIDTH = Math.min(Math.max(screenWidth - 32, 280), 440);
  const [period, setPeriod] = useState<Period>('1W');
  const [chartMode, setChartMode] = useState<ChartMode>('line');
  const [showVolume, setShowVolume] = useState(false);
  const [executions, setExecutions] = useState<MarketCoOwnExecution[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  React.useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setHasError(false);
    listCoOwnExecutions(assetId, { limit: 200 })
      .then((fetched) => {
        if (cancelled) return;
        setExecutions(fetched.items);
      })
      .catch(() => {
        if (cancelled) return;
        setHasError(true);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => { cancelled = true; };
  }, [assetId, reloadKey]);

  const priceSeries = useMemo(
    () => buildPriceSeries(executions, period),
    [executions, period],
  );

  const handlePeriodChange = useCallback((p: Period) => {
    setPeriod(p);
    haptics.tap();
  }, []);

  const handleModeToggle = useCallback(() => {
    setChartMode((m) => m === 'line' ? 'candle' : 'line');
    haptics.tap();
  }, []);

  const handleVolumeToggle = useCallback(() => {
    setShowVolume((v) => !v);
    haptics.selection();
  }, []);

  const handleRetry = useCallback(() => {
    haptics.tap();
    setReloadKey((k) => k + 1);
  }, []);

  // Movement is only rendered when genuinely derived. Missing movement
  // is never coerced to zero — spec 03 §6: "Do not show +0.0%".
  // Per Design.md proposed-semantic: use coownUp/coownDown for financial
  // truth, not generic success/danger.
  const hasMovement = marketMovePct24h != null && !Number.isNaN(marketMovePct24h);
  const isPositive = hasMovement && marketMovePct24h! >= 0;
  const changeColor = isPositive ? colors.coownUp : colors.coownDown;
  const sparklineColor = isPositive ? colors.coownUp : colors.coownDown;
  const gradientId = `sparkGradient-${isPositive ? 'up' : 'down'}`;

  const linePath = useMemo(
    () => buildSparklinePath(priceSeries, CHART_WIDTH, CHART_HEIGHT, CHART_PADDING),
    [priceSeries],
  );
  const areaPath = useMemo(
    () => buildAreaPath(priceSeries, CHART_WIDTH, CHART_HEIGHT, CHART_PADDING),
    [priceSeries],
  );

  const tradeCount = priceSeries.length;
  const hasHistory = priceSeries.length >= 2;

  const periodHigh = priceSeries.length > 0 ? Math.max(...priceSeries.map((p) => p.price)) : unitPriceGbp;
  const periodLow = priceSeries.length > 0 ? Math.min(...priceSeries.map((p) => p.price)) : unitPriceGbp;

  // Phase 2: last-age badge
  const lastAgeLabel = lastAgeSeconds != null ? formatQuoteAge(lastAgeSeconds, t) : null;
  const isStaleLast = lastAgeSeconds != null && lastAgeSeconds > 24 * 60 * 60;

  // Phase 2: textual summary for screen readers — only mentions movement
  // when it is genuinely derived.
  const textualSummary = useMemo(() => {
    const percentWord = t('chart.summary.percentWord');
    /* The series is GBP — settled executions' unit_price_gbp — so the opening clause names the
     * unit the way the order book and the value strip do: "Last trade {{price}} GBP". The key
     * this used to read (priceChart.summaryOpen) welded "1ZE" into its copy and would announce
     * a sterling series as 1ZE to a screen reader. The age rides in the same clause when it
     * exists, so "last trade" is said once. Recorded limitation: market.lastTradeA11y /
     * lastTradeAgeA11y ship in the en catalogue only — the same keys the live order book and
     * value strip already read, with i18next's en fallback for other readers. */
    const clauses = [lastAgeLabel
      ? t('market.lastTradeAgeA11y', { price: groupedNumber(unitPriceGbp), age: lastAgeLabel })
      : t('market.lastTradeA11y', { price: groupedNumber(unitPriceGbp) })];
    if (hasMovement) {
      clauses.push(t(isPositive ? 'priceChart.summaryUp' : 'priceChart.summaryDown', {
        rate: ratePercentSpoken(formatRatePercent(marketMovePct24h! / 100, 1), percentWord),
      }));
    }
    if (change24hTimestamp) clauses.push(t('priceChart.asOf', { timestamp: change24hTimestamp }));
    /* The sentence a screen reader gets must match the numbers on the screen: the High, Low and 24h volume
     * in the footer below already go through formatCoOwnGbp — they are GBP read-model figures (the series
     * is built from settled executions' unit_price_gbp) — and the trade count is drawn as a grouped count.
     * This line had neither, so the same last price was said as "1234567.89" and drawn as
     * "1,234,567.89". The percentage is a rate, not a quote, and keeps its own form. */
    const trades = Math.max(0, tradeCount);
    clauses.push(t('priceChart.summaryTrades', { count: trades, formatted: formatFullCount(trades) }));
    return clauses.join(', ');
  }, [t, unitPriceGbp, marketMovePct24h, hasMovement, isPositive, lastAgeLabel, change24hTimestamp, tradeCount]);

  // ── Error state — compact inline with a real Retry action ──
  // Spec 03 §6: "Price history unavailable" + Retry. No +0.0%. No large
  // blank chart.
  if (hasError) {
    return (
      <View style={styles.inlineState}>
        <View style={styles.inlineStateTextCluster}>
          <AppIcon concept="offline" size="compact" color="textMuted" style={styles.inlineStateIcon} decorative />
          <View style={styles.inlineStateCopy}>
            <Text style={[styles.inlineStateTitle, { color: colors.textSecondary }]} numberOfLines={1}>
              {t('assetOverview.history.failedTitle')}
            </Text>
            <Text style={[styles.inlineStateBody, { color: colors.textMuted }]} numberOfLines={2}>
              {t('assetOverview.history.failedBody')}
            </Text>
          </View>
        </View>
        <Pressable
          onPress={handleRetry}
          hitSlop={HitSlop.around(IconSize.compact)}
          accessibilityLabel={t('assetOverview.history.retryA11y')}
          accessibilityRole="button"
          style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
        >
          <Text style={[styles.retryText, { color: colors.textPrimary }]}>{t('assetOverview.history.retry')}</Text>
        </Pressable>
      </View>
    );
  }

  // ── Empty state — compact inline, no controls, no footer ──
  // Spec 03 §6: "No settled trade history yet"; hide period/mode/volume.
  if (!isLoading && !hasHistory && executions.length === 0) {
    return (
      <View style={styles.inlineState}>
        <View style={styles.inlineStateTextCluster}>
          <AppIcon name="bar-chart-outline" size="compact" color="textMuted" style={styles.inlineStateIcon} decorative />
          <View style={styles.inlineStateCopy}>
            <Text style={[styles.inlineStateTitle, { color: colors.textSecondary }]} numberOfLines={1}>
              {t('assetOverview.history.emptyTitle')}
            </Text>
            <Text style={[styles.inlineStateBody, { color: colors.textMuted }]} numberOfLines={2}>
              {t('priceChart.stateEmptyBody')}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Phase 2: textual summary for screen readers */}
      <Text
        style={styles.a11ySummary}
        accessibilityLabel={textualSummary}
        accessibilityRole="text"
      >
        {textualSummary}
      </Text>

      {/* Header: movement badge + last-age badge only.
          The current price is NOT repeated here — it lives in the
          transaction surface above (spec 02 §C: one dominant price). */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <AppIcon concept="analytics" size="sm" color="textMuted" decorative />
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>{t('priceChart.title')}</Text>
          {/* Phase 2: last-age badge */}
          {lastAgeLabel && (
            <View style={[styles.lastAgeBadge, { backgroundColor: isStaleLast ? colors.warningSubtle : colors.surfaceAlt }]}>
              <AppIcon concept="pending" size="micro" color={isStaleLast ? 'warningText' : 'textMuted'} decorative />
              <Text style={[styles.lastAgeText, { color: isStaleLast ? colors.warningText : colors.textMuted }]}>
                {lastAgeLabel}
              </Text>
            </View>
          )}
        </View>
        {hasMovement && (
          <View style={[styles.changeBadge, { backgroundColor: isPositive ? colors.coownUpSubtle : colors.coownDownSubtle }]}>
            <AppIcon
              name={isPositive ? 'trending-up' : 'trending-down'}
              size="micro"
              color={changeColor}
              decorative
            />
            <Text style={[styles.changeText, { color: changeColor }]}>
              {/* The badge states direction three ways already - the trending icon, its colour, and the
                  caption beside it - so the digits stay a magnitude. This is the shape Coinbase's own rate
                  formatter takes: `format(Math.abs(value))` with the arrow character outside the number. */}
              {formatRatePercent(marketMovePct24h! / 100, 1)}
            </Text>
          </View>
        )}
      </View>

      {/* Phase 2: 24h change timestamp */}
      {change24hTimestamp && (
        <Text style={[styles.changeTimestamp, { color: colors.textMuted }]} numberOfLines={1}>
          {t('priceChart.asOf', { timestamp: change24hTimestamp })}
        </Text>
      )}

      {/* Controls row: period selector + mode toggle + volume toggle.
          Only rendered when there is genuine history to chart. */}
      {hasHistory && (
        <View style={styles.controlsRow}>
          <View style={styles.periodRow}>
            {PERIOD_LABELS.map((p) => {
              const isActive = period === p;
              return (
                <AnimatedPressable
                  key={p}
                  style={[
                    styles.periodChip,
                    { borderColor: colors.border },
                    isActive && { backgroundColor: colors.brandSubtle, borderColor: colors.brand },
                  ]}
                  onPress={() => handlePeriodChange(p)}
                  activeOpacity={0.8}
                  scaleValue={0.97}
                  hitSlop={HitSlop.around(IconSize.compact)}
                  accessibilityRole="button"
                  accessibilityLabel={t('priceChart.periodA11y', { period: t(`priceChart.period.${p}`) })}
                  accessibilityState={{ selected: isActive }}
                >
                  <Text
                    style={[
                      styles.periodChipText,
                      { color: colors.textSecondary },
                      isActive && { color: colors.brand },
                    ]}
                  >
                    {t(`priceChart.period.${p}`)}
                  </Text>
                </AnimatedPressable>
              );
            })}
          </View>
          <View style={styles.toggleRow}>
            {/* Phase 2: volume toggle — only in candle mode (line charts
                don't render volume bars) and when volume data exists */}
            {chartMode === 'candle' && candleChart && volume24hGbp != null && (
              <AnimatedPressable
                style={[
                  styles.toggleBtn,
                  { borderColor: colors.border },
                  showVolume && { backgroundColor: colors.brandSubtle, borderColor: colors.brand },
                ]}
                onPress={handleVolumeToggle}
                activeOpacity={0.8}
                scaleValue={0.97}
                accessibilityRole="button"
                accessibilityLabel={showVolume ? t('priceChart.hideVolumeA11y') : t('priceChart.showVolumeA11y')}
                accessibilityState={{ selected: showVolume }}
              >
                <AppIcon name="stats-chart-outline" size={IconSize.xs} color={showVolume ? 'brand' : 'textMuted'} decorative />
              </AnimatedPressable>
            )}
            {/* Phase 2: line/candle toggle */}
            {candleChart && (
              <AnimatedPressable
                style={[
                  styles.toggleBtn,
                  { borderColor: colors.border },
                  chartMode === 'candle' && { backgroundColor: colors.brandSubtle, borderColor: colors.brand },
                ]}
                onPress={handleModeToggle}
                activeOpacity={0.8}
                scaleValue={0.97}
                accessibilityRole="button"
                accessibilityLabel={chartMode === 'candle' ? t('priceChart.switchToLineA11y') : t('priceChart.switchToCandleA11y')}
                accessibilityState={{ selected: chartMode === 'candle' }}
              >
                <AppIcon
                  concept="analytics"
                  variant={chartMode === 'candle' ? 'outline' : 'filled'}
                  size={IconSize.xs}
                  color={chartMode === 'candle' ? 'brand' : 'textMuted'}
                  decorative
                />
              </AnimatedPressable>
            )}
          </View>
        </View>
      )}

      {/* Chart area */}
      {chartMode === 'candle' && candleChart && hasHistory ? (
        typeof candleChart === 'function' ? candleChart({ showVolume }) : candleChart
      ) : isLoading ? (
        <View style={styles.chartLoading}>
          <View style={[styles.skeletonLine, { backgroundColor: colors.surfaceAlt, width: '60%' }]} />
          <View style={[styles.skeletonArea, { backgroundColor: colors.surfaceAlt }]} />
        </View>
      ) : !hasHistory ? (
        <View style={styles.chartEmpty}>
          <AppIcon name="bar-chart-outline" size="lg" color="textMuted" decorative />
          <Text style={[styles.chartEmptyText, { color: colors.textMuted }]}>
            {tradeCount === 0 ? t('priceChart.emptyNone') : t('priceChart.emptyOne')}
          </Text>
          <Text style={[styles.chartEmptySubtext, { color: colors.textSecondary }]}>
            {tradeCount === 0
              ? t('priceChart.emptyNoneSub')
              : t('priceChart.emptyOneSub')}
          </Text>
        </View>
      ) : (
        <View style={styles.chartWrap}>
          <Svg width={CHART_WIDTH} height={CHART_HEIGHT} style={styles.svg}>
            <Defs>
              <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={sparklineColor} stopOpacity="0.25" />
                <Stop offset="100%" stopColor={sparklineColor} stopOpacity="0" />
              </LinearGradient>
            </Defs>
            {/* Area fill */}
            {areaPath ? <Path d={areaPath} fill={`url(#${gradientId})`} /> : null}
            {/* Sparkline */}
            {linePath ? (
              <Path
                d={linePath}
                stroke={sparklineColor}
                strokeWidth={1.5}
                fill="none"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : null}
            {/* Phase 2: sparse-trade marks — discrete dots at each trade point */}
            {priceSeries.map((point, i) => {
              const timestamps = priceSeries.map((p) => p.timestamp);
              const prices = priceSeries.map((p) => p.price);
              const minT = Math.min(...timestamps);
              const maxT = Math.max(...timestamps);
              const minP = Math.min(...prices);
              const maxP = Math.max(...prices);
              const tRange = maxT - minT || 1;
              const pRange = maxP - minP || 1;
              const chartW = CHART_WIDTH - CHART_PADDING * 2;
              const chartH = CHART_HEIGHT - CHART_PADDING * 2;
              const px = CHART_PADDING + ((point.timestamp - minT) / tRange) * chartW;
              const py = CHART_PADDING + chartH - ((point.price - minP) / pRange) * chartH;
              return <Circle key={`mark-${i}`} cx={px} cy={py} r={2} fill={sparklineColor} />;
            })}
          </Svg>
          {/* Phase 2: sparse-trade note */}
          {tradeCount > 0 && tradeCount <= 5 && (
            <Text style={[styles.sparseNote, { color: colors.textMuted }]} numberOfLines={1}>
              {tradeCount} {tradeCount === 1 ? 'trade' : 'trades'} — sparse observations rendered as discrete marks
            </Text>
          )}
        </View>
      )}

      {/* Footer: high/low + volume + trade count.
          Only rendered when there is genuine history — spec 03 §6:
          "hide period/mode/volume controls" when history unavailable. */}
      {hasHistory && (
        <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
          <View style={styles.footerItem}>
            <Text style={[styles.footerLabel, { color: colors.textMuted }]}>{t('priceChart.footerHigh')}</Text>
            <Text style={[styles.footerValue, { color: colors.textPrimary }]}>
              {formatCoOwnGbp(periodHigh)}
            </Text>
          </View>
          <View style={[styles.footerDivider, { backgroundColor: colors.border }]} />
          <View style={styles.footerItem}>
            <Text style={[styles.footerLabel, { color: colors.textMuted }]}>{t('priceChart.footerLow')}</Text>
            <Text style={[styles.footerValue, { color: colors.textPrimary }]}>
              {formatCoOwnGbp(periodLow)}
            </Text>
          </View>
          {volume24hGbp != null && (
            <>
              <View style={[styles.footerDivider, { backgroundColor: colors.border }]} />
              <View style={styles.footerItem}>
                <Text style={[styles.footerLabel, { color: colors.textMuted }]}>{t('priceChart.footerVolume24h')}</Text>
                <Text style={[styles.footerValue, { color: colors.textPrimary }]}>
                  {formatCoOwnGbp(volume24hGbp)}
                </Text>
              </View>
            </>
          )}
          <View style={[styles.footerDivider, { backgroundColor: colors.border }]} />
          <View style={styles.footerItem}>
            <Text style={[styles.footerLabel, { color: colors.textMuted }]}>{t('priceChart.footerTrades')}</Text>
            <Text style={[styles.footerValue, { color: colors.textPrimary }]}>
              {formatFullCount(Math.max(0, tradeCount))}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    gap: Space.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  headerTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  changeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.sm,
  },
  changeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  periodRow: {
    flexDirection: 'row',
    gap: Space.xsSm,
  },
  // Period chips keep a compact visible box; the 44pt touch target is
  // supplied by the derived chrome-compact slop on the AnimatedPressable
  // (≈46pt effective). Separate hit area from visible shape (AGENTS.md §4).
  periodChip: {
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  chartWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.xs,
  },
  svg: {
    width: '100%',
  },
  chartLoading: {
    height: CHART_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
  },
  skeletonLine: {
    height: 12,
    borderRadius: Radius.sm,
  },
  skeletonArea: {
    width: '90%',
    height: CHART_HEIGHT - 40,
    borderRadius: Radius.md,
  },
  chartEmpty: {
    height: CHART_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
  },
  chartEmptyText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  chartEmptySubtext: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerItem: {
    flex: 1,
    gap: Space.xxs,
  },
  footerDivider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
    marginHorizontal: Space.xs,
  },
  footerLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  footerValue: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  // ── Phase 2: a11y summary (visually hidden) ──
  a11ySummary: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    opacity: 0,
  },
  // ── Phase 2: last-age badge ──
  lastAgeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs,
    borderRadius: Radius.sm,
    marginLeft: Space.xs,
  },
  lastAgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  // ── Phase 2: change timestamp ──
  changeTimestamp: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  // ── Phase 2: controls row ──
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Space.sm,
  },
  toggleRow: {
    flexDirection: 'row',
    gap: Space.xsSm,
  },
  toggleBtn: {
    width: 44,
    height: 44,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ── Phase 2: sparse-trade note ──
  sparseNote: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    marginTop: Space.xs,
  },
  // ── Inline states (error / empty) ──
  inlineState: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingVertical: Space.sm,
  },
  inlineStateTextCluster: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    flexShrink: 1,
  },
  inlineStateIcon: {
    marginTop: Space.xxs,
  },
  inlineStateCopy: {
    flexShrink: 1,
    gap: Space.xxs,
  },
  inlineStateTitle: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
  inlineStateBody: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  retryBtn: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xsSm,
    minHeight: Control.row,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
  retryText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
});
