/**
 * CoOwnCandleChart — candlestick chart for power users.
 *
 * Uses @shopify/react-native-skia for performant candle rendering.
 * Falls back to react-native-svg if skia path fails.
 *
 * Features: candle bodies with DIRECTION_COLORS, volume bars below,
 * range chips, line/candle toggle (handled by parent), crosshair on
 * long-press, textual summary for screen readers.
 *
 * Sparse-trade rule (source §17.5): charts must not imply continuity
 * where observations are sparse — render sparse trades as discrete marks,
 * not interpolated lines across gaps.
 *
 * See docs/coown/flagship-exchange-upgrade/04 §A5.
 */
import React, { useState, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, ViewStyle, useWindowDimensions, PanResponder, Pressable } from 'react-native';
import { Canvas, Circle, Rect, Line, Path, Skia, LinearGradient, DashPathEffect, vec } from '@shopify/react-native-skia';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Control, HitSlop, LetterSpacing, Radius, Space } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import { DIRECTION_COLORS } from '../../constants/colors';
import { withAlpha } from '../../utils/color';
import { AnimatedPressable } from '../AnimatedPressable';
import { haptics } from '../../utils/haptics';
import { formatFullCount } from '../../utils/numberFormat';
import { readerLocale } from '../../utils/readerLocale';
import { formatCoOwnGbp, formatRatePercent, groupedNumber } from '../../utils/currency';
import { formatQuoteAge } from '../../utils/quoteAge';
import { ChartTypeGlyph } from '../charts/chartTypeGlyphs';
import type { ChartType } from '../charts/types';
import { buildCandleChartSummary, candleChangeRatio, nextCandleInspectionIndex, speakFormattedPercent } from './candleChartAccessibility';
import { candleAxisPosition, candleRuns, candleTimeAxis, nearestCandleIndex, type CandleWindow } from './candleTimeAxis';

export type CoOwnCandleRange = '1D' | '1W' | '1M' | '3M' | '1Y' | 'ALL';

/** Chart-type switcher (Line / Candlestick / Area). Defaults to candle.
 *  The chart types themselves are owned by the chart layer
 *  (`components/charts/types.ts`), which also draws the switcher's marks. This alias
 *  keeps the name this feature's callers already import while moving the definition to
 *  the layer that renders it. */
export type CoOwnChartType = ChartType;

export interface CoOwnCandle {
  t: number;   // timestamp (ms)
  periodStart?: number;
  periodEnd?: number;
  o: number;   // open
  h: number;   // high
  l: number;   // low
  c: number;   // close
  v: number;   // volume
}

export interface CoOwnCandleChartProps {
  candles: CoOwnCandle[];
  range: CoOwnCandleRange;
  window?: CandleWindow;
  onRangeChange: (r: CoOwnCandleRange) => void;
  /** Active chart type. Defaults to 'candle' when omitted. */
  chartType?: CoOwnChartType;
  /** When provided, the chart renders a compact type switcher in the
   *  header. When omitted, the switcher is hidden (backward compatible). */
  onChartTypeChange?: (type: CoOwnChartType) => void;
  showVolume: boolean;
  lastPrice?: number;
  lastPriceAt?: string | null;
  lastAgeSeconds?: number | null;
  /** Title shown when the chart has no candles (loading/empty/error states).
   *  The chart is always mounted (F12) so range controls survive state changes. */
  emptyStateTitle?: string;
  /** Body copy shown beneath emptyStateTitle. */
  emptyStateBody?: string;
  style?: ViewStyle;
}

const RANGES: CoOwnCandleRange[] = ['1D', '1W', '1M', '3M', '1Y', 'ALL'];

const CHART_HEIGHT = 200;
const VOLUME_HEIGHT = 30;
const CHART_PADDING = 8;
const PRICE_AXIS_WIDTH = 52;

export function CoOwnCandleChart({
  candles: samples,
  range,
  window,
  onRangeChange,
  chartType = 'candle',
  onChartTypeChange,
  showVolume,
  lastPrice,
  lastPriceAt,
  lastAgeSeconds,
  emptyStateTitle,
  emptyStateBody,
  style,
}: CoOwnCandleChartProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const { width: screenWidth } = useWindowDimensions();
  const candles = useMemo(() => samples
    .filter(({ t, o, h, l, c, v }) => [t, o, h, l, c, v].every(Number.isFinite)
      && (!window || (t < window.to && t + window.bucketMs > window.from)))
    .sort((a, b) => a.t - b.t), [samples, window]);
  // Per spec 03_COOWN §4: chart is width-responsive.
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const CHART_WIDTH = measuredWidth ?? Math.max(screenWidth - 64, 160);
  const [selection, setSelection] = useState<{ stamp: number; range: CoOwnCandleRange } | null>(null);

  // Compute price range across all candles
  const { minPrice, maxPrice, maxVolume } = useMemo(() => {
    if (candles.length === 0) {
      return { minPrice: 0, maxPrice: 1, maxVolume: 1 };
    }
    const lows = candles.map((c) => c.l);
    const highs = candles.map((c) => c.h);
    const vols = candles.map((c) => c.v);
    return {
      minPrice: Math.min(...lows),
      maxPrice: Math.max(...highs),
      maxVolume: Math.max(...vols, 1),
    };
  }, [candles]);

  const priceRange = maxPrice - minPrice || 1;
  // chartH is the candle area height — always reserve the volume band
  // so the price scale is stable whether or not volume is rendered.
  const chartH = CHART_HEIGHT - VOLUME_HEIGHT;
  const chartW = CHART_WIDTH - PRICE_AXIS_WIDTH - CHART_PADDING * 2;
  const { centers, bodyWidth: candleWidth } = useMemo(
    () => candleTimeAxis(candles.map((candle) => candleAxisPosition(candle, window)), CHART_PADDING, chartW, window),
    [candles, chartW, window],
  );
  const xForIndex = (i: number) => (centers[i] ?? CHART_PADDING) - candleWidth / 2;

  // Refs for PanResponder callbacks to avoid stale closures when candles
  // change identity (e.g. a range switch with the same candle count).
  const candlesRef = useRef(candles);
  candlesRef.current = candles;
  const centersRef = useRef(centers);
  centersRef.current = centers;
  const rangeRef = useRef(range);
  rangeRef.current = range;

  // Long-press inspection guard: RN fires onPress again on release after
  // onLongPress, which would immediately toggle the just-selected candle
  // back off. Remember the stamp a long-press selected so the release
  // press keeps it instead of clearing it.
  const longPressStampRef = useRef<{ stamp: number; at: number } | null>(null);

  const candleAtTouch = (locationX: number): CoOwnCandle | null => {
    const index = nearestCandleIndex(centersRef.current, locationX);
    return index == null ? null : candlesRef.current[index] ?? null;
  };

  const updateCrosshairFromTouch = (locationX: number, toggle = false) => {
    const index = nearestCandleIndex(centersRef.current, locationX);
    const candle = index == null ? null : candlesRef.current[index];
    if (candle) {
      const currentRange = rangeRef.current;
      setSelection((previous) => {
        if (previous?.stamp === candle.t && previous.range === currentRange) return toggle ? null : previous;
        return { stamp: candle.t, range: currentRange };
      });
    }
  };

  // Drag/pan inspection: only claim the responder for horizontal drags so
  // the parent ScrollView retains vertical scroll. Tap-to-inspect is handled
  // by a Pressable on the overlay.
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gestureState) =>
          candlesRef.current.length > 0 &&
          Math.abs(gestureState.dx) > 6 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
        onPanResponderGrant: (evt) => {
          updateCrosshairFromTouch(evt.nativeEvent.locationX);
          haptics.selection();
        },
        onPanResponderMove: (evt) => {
          updateCrosshairFromTouch(evt.nativeEvent.locationX);
        },
        onPanResponderRelease: () => {
          // Keep the crosshair visible after release so the user can read
          // the OHLC values without holding their finger down.
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Price axis labels — show 3 price levels (max, mid, min) as compact text.
  // Rendered as RN Text outside the Skia canvas for accessibility and clarity.
  /* Grouped the way the reader reads numbers, because the same quotes appear on the last-price tag, the
   * Last row, the crosshair line and in the spoken summary below - a five- or six-figure quote written
   * "1234567.89" here and "1,234,567.89" there reads as two different prices. The unit is written by the
   * surrounding text and by the summary's own "GBP" prefix, so the axis carries digits only. This is the
   * same split the reference apps make: Coinbase reads its values through NumberFormat with the currency
   * taken from the amount (p022c9.b.c -> NumberFormat.getCurrencyInstance(locale) then setCurrency), and
   * eBay's com.ebay.mobile.currency.CurrencyAmount carries value:java.math.BigDecimal beside
   * currencyCode:java.lang.String (verified through REA against the shipped artifacts). */
  const priceAxisLabels = useMemo(() => {
    if (candles.length === 0) return null;
    return {
      top: groupedNumber(maxPrice, 2),
      mid: groupedNumber((maxPrice + minPrice) / 2, 2),
      bottom: groupedNumber(minPrice, 2),
      flat: maxPrice === minPrice,
    };
  }, [candles.length, minPrice, maxPrice]);

  // Date axis labels — show first and last candle dates so users can orient
  // themselves without tapping. For longer ranges, also show a midpoint.
  const dateAxisLabels = useMemo(() => {
    if (candles.length === 0) return null;
    const first = window?.from ?? candles[0].t;
    const last = window?.to ?? candles[candles.length - 1].t;
    return {
      start: formatCandleDate(first, range),
      end: formatCandleDate(last, range),
    };
  }, [candles, range, window]);

  // Y position for a price — maps [minPrice, maxPrice] to [chartH - PAD, PAD]
  const yForPrice = (price: number) => {
    if (maxPrice === minPrice) return chartH / 2;
    const usableH = chartH - CHART_PADDING * 2;
    return CHART_PADDING + usableH * (1 - (price - minPrice) / priceRange);
  };

  // ── Last-price reference ray (broker convention) ──
  // TradingView/Robinhood draw a dashed horizontal ray at the current
  // mark plus an axis-aligned tag, so the eye can compare the whole
  // range against the last print without reading the footer. Only drawn
  // when the last trade falls inside the visible range — a ray pinned
  // to the edge would look like a data artifact.
  const lastPriceTime = Date.parse(lastPriceAt ?? '');
  const lastPriceY =
    lastPrice != null && lastPrice >= minPrice && lastPrice <= maxPrice
      && (!window || (lastPriceTime >= window.from && lastPriceTime < window.to))
      ? yForPrice(lastPrice)
      : null;

  // ── Line / Area chart paths (built from CLOSE prices) ──
  // Line and area modes use candle closes connected over event-time x
  // positions. Direction color follows the overall move (last vs first
  // close), matching broker convention (Robinhood / TradingView mobile).
  const { linePath, areaPath, lineColor, isolated } = useMemo(() => {
    if (candles.length === 0) return { linePath: null, areaPath: null, lineColor: colors.textSecondary, isolated: [] };
    const firstClose = candles[0].c;
    const lastClose = candles[candles.length - 1].c;
    const color = lastClose === firstClose ? colors.textSecondary
      : lastClose > firstClose ? DIRECTION_COLORS.up : DIRECTION_COLORS.down;
    const stroke = Skia.Path.Make();
    const area = Skia.Path.Make();
    const isolated: number[] = [];
    const baselineY = chartH - CHART_PADDING;
    candleRuns(candles.map((candle) => candle.t), window?.bucketMs).forEach((run) => {
      if (run.length === 1) {
        isolated.push(run[0]);
        return;
      }
      run.forEach((i, position) => {
        const x = centers[i];
        const y = yForPrice(candles[i].c);
        if (position === 0) {
          stroke.moveTo(x, y);
          area.moveTo(x, y);
        } else {
          stroke.lineTo(x, y);
          area.lineTo(x, y);
        }
      });
      area.lineTo(centers[run[run.length - 1]], baselineY);
      area.lineTo(centers[run[0]], baselineY);
      area.close();
    });
    return { linePath: stroke, areaPath: area, lineColor: color, isolated };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, chartH, centers, minPrice, maxPrice, priceRange, window?.bucketMs, colors.textSecondary]);

  // Textual summary for screen readers — the chart's data fallback. It
  // reports only real candle data for the visible range: first open,
  // period high/low, last close, direction, and total volume. No
  // fabricated values; when there are no candles it says so.
  const textualSummary = useMemo(() => {
    if (candles.length === 0) return buildCandleChartSummary(null, t);
    const first = candles[0];
    const last = candles[candles.length - 1];
    const change = last.c - first.o;
    const changeRatio = candleChangeRatio(first.o, last.c);
    const direction = change > 0 ? 'up' : change < 0 ? 'down' : 'unchanged';
    const totalVolume = candles.reduce((sum, c) => sum + c.v, 0);
    /* Said and drawn are the same numbers: this sentence is the fallback for the canvas, and every quote
     * in it is written the way it is written on the axis, the tag and the crosshair. Volume already went
     * through formatFullCount; the prices had not, so a screen reader heard "1234567.89" while the axis
     * showed "1,234,567.89". The percentage keeps one decimal and the direction stays a word, because a
     * change is a rate and not a quote. */
    const openedText = groupedNumber(first.o, 2);
    const highText = groupedNumber(maxPrice, 2);
    const lowText = groupedNumber(minPrice, 2);
    const closeText = groupedNumber(last.c, 2);
    const changeDescription = changeRatio === null
      ? t('chart.summary.changeUnavailable')
      : t('chart.summary.change', {
          direction: t(`chart.summary.direction.${direction}`),
          percent: spokenRatePercent(changeRatio, t),
        });
    return buildCandleChartSummary({
      range: range === 'ALL' ? t('chart.range.5Y', { defaultValue: 'five years' }) : t(`chart.range.${range}`),
      count: candles.length,
      opened: openedText,
      high: highText,
      low: lowText,
      close: closeText,
      change: changeDescription,
      volume: formatFullCount(totalVolume),
      age: lastAgeSeconds != null ? formatQuoteAge(lastAgeSeconds, t, 'long') : undefined,
    }, t);
  }, [candles, range, lastAgeSeconds, minPrice, maxPrice, t]);

  const handleRangeChange = (r: CoOwnCandleRange) => {
    setSelection(null);
    onRangeChange(r);
    haptics.tap();
  };

  // Empty state
  if (candles.length === 0) {
    return (
      <View onLayout={(event) => setMeasuredWidth(event.nativeEvent.layout.width)} style={[styles.container, style]}>
        <Text
          style={styles.a11ySummary}
          accessible
          importantForAccessibility="yes"
          accessibilityLabel={textualSummary}
          accessibilityRole="text"
        >
          {textualSummary}
        </Text>
        <View style={styles.emptyWrap}>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            {emptyStateTitle ?? t('chart.empty.title')}
          </Text>
          {emptyStateBody ? (
            <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
              {emptyStateBody}
            </Text>
          ) : (
            <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
              {t('chart.empty.body')}
            </Text>
          )}
        </View>
        <RangeChips
          ranges={RANGES}
          activeRange={range}
          onRangeChange={handleRangeChange}
          colors={colors}
          t={t}
        />
      </View>
    );
  }

  /* A candle the reader hears must be the candle they see. The crosshair says open/high/low/close through
   * its accessibility label and draws the same four values beside the timestamp, and the last print appears
   * both as the tag on the price axis and as the value in the Last row. Each is formatted once, in the
   * reader's grouping, and shared - the same rule the order book and the depth chart follow. Volume is
   * written the way the drawn volume line writes it, through the app's count formatter, rather than raw. */
  const selectedIndex = selection?.range === range ? candles.findIndex((candle) => candle.t === selection.stamp) : -1;
  const inspectionIndex = selectedIndex >= 0 ? selectedIndex : null;
  const crosshairCandle = inspectionIndex != null ? candles[inspectionIndex] ?? null : null;
  const crosshairQuotes = crosshairCandle
    ? {
        stamp: formatCandleTimestamp(candleDisplayStart(crosshairCandle, window), range, t('chart.unknownTime')),
        open: groupedNumber(crosshairCandle.o, 2),
        high: groupedNumber(crosshairCandle.h, 2),
        low: groupedNumber(crosshairCandle.l, 2),
        close: groupedNumber(crosshairCandle.c, 2),
        volume: formatFullCount(crosshairCandle.v),
      }
    : null;
  const lastPriceText = lastPrice != null ? groupedNumber(lastPrice, 2) : null;
  const readout = crosshairCandle ?? candles[candles.length - 1];

  return (
    <View onLayout={(event) => setMeasuredWidth(event.nativeEvent.layout.width)} style={[styles.container, style]}>
      {/* Textual summary for screen readers — the data fallback for the
          visual canvas. Visually hidden but always in the a11y tree. */}
      <Text
        style={styles.a11ySummary}
        accessible
        importantForAccessibility="yes"
        accessibilityLabel={textualSummary}
        accessibilityRole="text"
      >
        {textualSummary}
      </Text>

      {/* The price readout keeps its position during scrubbing. The same selected
          values are exposed through the adjustable plot below. */}
      <View style={styles.headerRow}>
        <View style={styles.readout} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={[styles.readoutValue, { color: colors.textPrimary }]}>
            {formatCoOwnGbp(readout.c)}
          </Text>
          <Text style={[styles.readoutStamp, { color: colors.textSecondary }]}>
            {t(crosshairCandle ? 'chart.readout.selectedClose' : 'chart.readout.rangeClose')} · {formatCandleTimestamp(candleDisplayStart(readout, window), range, t('chart.unknownTime'))}
          </Text>
        </View>
        {onChartTypeChange && (
          <ChartTypeSegments
            chartType={chartType}
            onChartTypeChange={(t) => {
              onChartTypeChange(t);
              haptics.selection();
            }}
            colors={colors}
            t={t}
          />
        )}
      </View>
      <View style={styles.readoutMetrics} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={[styles.readoutStamp, { color: colors.textSecondary }]}>
          O {groupedNumber(readout.o, 2)}   H {groupedNumber(readout.h, 2)}   L {groupedNumber(readout.l, 2)}
        </Text>
        {showVolume && (
          <Text style={[styles.readoutStamp, { color: colors.textSecondary }]}>
            {t('chart.readout.volume', { volume: formatFullCount(readout.v) })}
          </Text>
        )}
      </View>

      {/* Candle chart with price axis and date axis */}
      <View style={styles.chartWrap}>
        {/* Price axis labels (left side) */}
        {priceAxisLabels && (
          <View style={[styles.priceAxis, { height: chartH }, priceAxisLabels.flat && styles.flatPriceAxis]} pointerEvents="none">
            {!priceAxisLabels.flat && <Text style={[styles.priceAxisLabel, { color: colors.textMuted }]}>{priceAxisLabels.top}</Text>}
            <Text style={[styles.priceAxisLabel, { color: colors.textMuted }]}>{priceAxisLabels.mid}</Text>
            {!priceAxisLabels.flat && <Text style={[styles.priceAxisLabel, { color: colors.textMuted }]}>{priceAxisLabels.bottom}</Text>}
            {/* Last-price axis tag — sits at the ray's Y so the mark is
                anchored on the scale (TradingView convention). */}
            {lastPrice != null && lastPriceY != null && (
              <Text
                style={[
                  styles.lastPriceAxisTag,
                  {
                    color: colors.textPrimary,
                    backgroundColor: colors.surfaceAlt,
                    top: Math.max(0, Math.min(chartH - 14, lastPriceY - 7)),
                  },
                ]}
              >
                {lastPriceText}
              </Text>
            )}
          </View>
        )}

        {/* Chart canvas + interaction layer */}
        <View style={styles.canvasContainer}>
          <Canvas style={{ width: CHART_WIDTH - PRICE_AXIS_WIDTH, height: showVolume ? CHART_HEIGHT : chartH }}>
            <Line p1={{ x: 0, y: chartH / 2 }} p2={{ x: CHART_WIDTH - PRICE_AXIS_WIDTH, y: chartH / 2 }}
              color={colors.borderSubtle} strokeWidth={StyleSheet.hairlineWidth} />
            {/* Candles (only in candle mode) */}
            {chartType === 'candle' && candles.map((candle, i) => {
              const x = xForIndex(i);
              const color = candle.c === candle.o ? colors.textSecondary
                : candle.c > candle.o ? DIRECTION_COLORS.up : DIRECTION_COLORS.down;
              const fillColor = candle.c === candle.o ? colors.textSecondary
                : candle.c > candle.o ? DIRECTION_COLORS.upFill : DIRECTION_COLORS.downFill;

              const bodyTop = yForPrice(Math.max(candle.o, candle.c));
              const bodyBottom = yForPrice(Math.min(candle.o, candle.c));
              const bodyHeight = Math.max(bodyBottom - bodyTop, 1);
              const wickTop = yForPrice(candle.h);
              const wickBottom = yForPrice(candle.l);

              return (
                <React.Fragment key={`candle-${i}`}>
                  {/* Wick (high-low line) */}
                  <Line
                    p1={{ x: x + candleWidth / 2, y: wickTop }}
                    p2={{ x: x + candleWidth / 2, y: wickBottom }}
                    color={color}
                    strokeWidth={1}
                  />
                  {/* Body */}
                  <Rect
                    x={x}
                    y={bodyTop}
                    width={candleWidth}
                    height={bodyHeight}
                    color={fillColor}
                  />
                </React.Fragment>
              );
            })}

            {/* Area chart fill (rendered before the line stroke) */}
            {chartType === 'area' && areaPath && (
              <Path path={areaPath} style="fill">
                <LinearGradient
                  start={vec(0, CHART_PADDING)}
                  end={vec(0, chartH - CHART_PADDING)}
                  colors={[withAlpha(lineColor, 0.32), withAlpha(lineColor, 0.04)]}
                />
              </Path>
            )}

            {/* Line / Area stroke (close prices connected) */}
            {(chartType === 'line' || chartType === 'area') && linePath && (
              <Path
                path={linePath}
                style="stroke"
                strokeWidth={1.5}
                strokeJoin="round"
                strokeCap="round"
                color={lineColor}
              />
            )}
            {chartType !== 'candle' && isolated.map((i) => (
              <Circle key={candles[i].t} cx={centers[i]} cy={yForPrice(candles[i].c)} r={2.5} color={lineColor} />
            ))}

            {/* Volume bars */}
            {showVolume && candles.map((candle, i) => {
              const x = xForIndex(i);
              const volColor = candle.c === candle.o ? colors.textMuted
                : candle.c > candle.o ? DIRECTION_COLORS.upFill : DIRECTION_COLORS.downFill;
              const volH = (candle.v / maxVolume) * (VOLUME_HEIGHT - 4);
              const volY = CHART_HEIGHT - volH;

              return (
                <Rect
                  key={`vol-${i}`}
                  x={x}
                  y={volY}
                  width={candleWidth}
                  height={volH}
                  color={volColor}
                />
              );
            })}

            {/* Last-price ray — dashed reference line at the current
                mark across the whole plot. Drawn before the crosshair so
                interaction takes visual priority. */}
            {lastPriceY != null && (
              <Line
                p1={{ x: 0, y: lastPriceY }}
                p2={{ x: CHART_WIDTH - PRICE_AXIS_WIDTH, y: lastPriceY }}
                color={colors.textMuted}
                strokeWidth={1}
              >
                <DashPathEffect intervals={[4, 4]} />
              </Line>
            )}

            {/* Crosshair — vertical line at selected candle */}
            {inspectionIndex != null && candles[inspectionIndex] && (
              <Line
                p1={{ x: xForIndex(inspectionIndex) + candleWidth / 2, y: 0 }}
                p2={{ x: xForIndex(inspectionIndex) + candleWidth / 2, y: showVolume ? CHART_HEIGHT : chartH }}
                color={colors.textMuted}
                strokeWidth={0.5}
              />
            )}
          </Canvas>
          {/* Transparent interaction layer with drag/pan support.
              The pan responder lets users scrub through candles by dragging
              their finger horizontally. Tap inspects the nearest candle.
              Vertical gestures pass through to the parent ScrollView. */}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={(evt) => {
              const candle = candleAtTouch(evt.nativeEvent.locationX);
              const longPress = longPressStampRef.current;
              longPressStampRef.current = null;
              if (
                candle != null
                && longPress != null
                && longPress.stamp === candle.t
                && Date.now() - longPress.at < 800
              ) {
                // Release after a long-press inspect — keep the selection.
                haptics.selection();
                return;
              }
              updateCrosshairFromTouch(evt.nativeEvent.locationX, true);
              haptics.selection();
            }}
            onLongPress={(evt) => {
              const candle = candleAtTouch(evt.nativeEvent.locationX);
              if (candle != null) {
                longPressStampRef.current = { stamp: candle.t, at: Date.now() };
              }
              updateCrosshairFromTouch(evt.nativeEvent.locationX);
              haptics.selection();
            }}
            {...panResponder.panHandlers}
            accessibilityRole="adjustable"
            accessibilityLabel={crosshairQuotes
              ? t('chart.crosshair.selected', {
                  stamp: crosshairQuotes.stamp,
                  open: crosshairQuotes.open,
                  high: crosshairQuotes.high,
                  low: crosshairQuotes.low,
                  close: crosshairQuotes.close,
                  volume: showVolume ? t('chart.crosshair.volume', { volume: crosshairQuotes.volume }) : '',
                })
              : t('chart.crosshair.unselected')}
            accessibilityHint={t('chart.crosshair.hint')}
            accessibilityActions={[
              { name: 'decrement', label: t('chart.crosshair.previous') },
              { name: 'increment', label: t('chart.crosshair.next') },
            ]}
            accessibilityValue={{
              min: 1,
              max: candles.length,
              now: inspectionIndex == null ? undefined : inspectionIndex + 1,
              text: inspectionIndex == null
                ? t('chart.crosshair.noneAvailable', { count: candles.length })
                : t('chart.crosshair.position', { current: inspectionIndex + 1, count: candles.length }),
            }}
            onAccessibilityAction={(event) => {
              const nextIndex = nextCandleInspectionIndex(
                inspectionIndex,
                candles.length,
                event.nativeEvent.actionName,
              );
              if (nextIndex !== inspectionIndex) {
                const candle = nextIndex == null ? null : candles[nextIndex];
                setSelection(candle ? { stamp: candle.t, range } : null);
                haptics.selection();
              }
            }}
          />
        </View>
      </View>

      {/* Date axis labels */}
      {dateAxisLabels && (
        <View style={styles.dateAxisRow}>
          <Text style={[styles.dateAxisLabel, { color: colors.textMuted }]}>
            {dateAxisLabels.start}
          </Text>
          <Text style={[styles.dateAxisLabel, { color: colors.textMuted }]}>
            {dateAxisLabels.end}
          </Text>
        </View>
      )}

      <RangeChips ranges={RANGES} activeRange={range} onRangeChange={handleRangeChange} colors={colors} t={t} />

      {/* Last price line */}
      {/* Keep the authoritative current quote visible while inspecting an
          historical window. The selected range may intentionally exclude the
          latest execution, but hiding the current quote makes price/range
          selection look like a quote mutation and breaks the next action's
          context. */}
      {lastPrice != null && (
        <View style={styles.lastPriceRow}>
          <Text style={[styles.lastPriceLabel, { color: colors.textMuted }]}>{t('chart.lastPrice')}</Text>
          <Text style={[styles.lastPriceValue, { color: colors.textPrimary }]}>
            {lastPriceText}
          </Text>
          {lastAgeSeconds != null && (
            <Text style={[styles.lastPriceAge, { color: colors.textMuted }]}>
              · {formatQuoteAge(lastAgeSeconds, t, 'long')}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

/** Range chip selector. */
function RangeChips({
  ranges,
  activeRange,
  onRangeChange,
  colors,
  t,
}: {
  ranges: CoOwnCandleRange[];
  activeRange: CoOwnCandleRange;
  onRangeChange: (r: CoOwnCandleRange) => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
  t: (key: string, options?: Record<string, string | number>) => string;
}) {
  return (
    <View style={styles.rangeRow}>
      {ranges.map((r) => {
        const isActive = r === activeRange;
        return (
          <AnimatedPressable
            key={r}
            style={styles.rangeChip}
            onPress={() => onRangeChange(r)}
            activeOpacity={0.8}
            scaleValue={0.97}
            hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
            accessibilityRole="button"
            accessibilityLabel={t('chart.rangeA11y', {
              range: r === 'ALL' ? t('chart.range.5Y', { defaultValue: 'five years' }) : t(`chart.range.${r}`),
            })}
            accessibilityState={{ selected: isActive }}
          >
            <Text
              style={[
                styles.rangeChipText,
                { color: colors.textSecondary },
                isActive && { color: colors.brand },
              ]}
            >
              {r === 'ALL' ? '5Y' : r}
            </Text>
            {isActive && <View style={[styles.rangeIndicator, { backgroundColor: colors.brand }]} />}
          </AnimatedPressable>
        );
      })}
    </View>
  );
}

const CHART_TYPE_SEGMENTS: CoOwnChartType[] = ['line', 'candle', 'area'];

/** Visible chart-type segmented control — line / candle / area marks in a
 *  single bordered group. Broker convention (Binance, Coinbase Advanced,
 *  TradingView mobile): the chart-type switcher is always visible in the
 *  chart header and communicates the active type by mark, not a generic
 *  settings icon. One tap switches; no menu. The marks come from the chart
 *  layer (`components/charts/chartTypeGlyphs.tsx`), which is also where the
 *  chart types are defined. */
function ChartTypeSegments({
  chartType,
  onChartTypeChange,
  colors,
  t,
}: {
  chartType: CoOwnChartType;
  onChartTypeChange: (t: CoOwnChartType) => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
  t: (key: string, options?: Record<string, string | number>) => string;
}) {
  return (
    <View
      style={[styles.typeSegments, { borderColor: colors.border }]}
      accessibilityRole="tablist"
      accessibilityLabel={t('chart.typeLabel')}
    >
      {CHART_TYPE_SEGMENTS.map((type, i) => {
        const isActive = type === chartType;
        return (
          <Pressable
            key={type}
            onPress={() => onChartTypeChange(type)}
            style={[
              styles.typeSegment,
              i > 0 && [styles.typeSegmentDivider, { borderLeftColor: colors.border }],
              isActive && { backgroundColor: colors.brandSubtle },
            ]}
            accessibilityRole="tab"
            accessibilityLabel={t('chart.typeA11y', { type: t(`chart.type.${type}`) })}
            accessibilityState={{ selected: isActive }}
          >
            <ChartTypeGlyph
              type={type}
              color={isActive ? colors.brand : colors.textSecondary}
              decorative
            />
          </Pressable>
        );
      })}
    </View>
  );
}

function spokenRatePercent(
  ratio: number,
  t: (key: string) => string,
): string {
  return speakFormattedPercent(formatRatePercent(ratio, 1), t('chart.summary.percentWord'));
}

function candleDisplayStart(candle: CoOwnCandle, window?: CandleWindow): number {
  const start = candle.periodStart ?? candle.t;
  return window ? Math.max(window.from, start) : start;
}

function formatCandleTimestamp(timestampMs: number, range: CoOwnCandleRange, unknownTime: string): string {
  const date = new Date(timestampMs);
  if (!Number.isFinite(date.getTime())) return unknownTime;
  return date.toLocaleString(readerLocale(), {
    day: '2-digit',
    month: 'short',
    ...(range === '1D' || range === '1W' ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }),
  });
}

/** Compact date format for axis labels — adapts to the range. */
function formatCandleDate(timestampMs: number, range: CoOwnCandleRange): string {
  const date = new Date(timestampMs);
  if (!Number.isFinite(date.getTime())) return '—';
  // For 1D, show time. For 1W/1M, show day + month. For longer, show month + year.
  if (range === '1D') {
    return date.toLocaleTimeString(readerLocale(), { hour: '2-digit', minute: '2-digit' });
  }
  if (range === '1Y' || range === 'ALL') {
    return date.toLocaleDateString(readerLocale(), { month: 'short', year: '2-digit' });
  }
  return date.toLocaleDateString(readerLocale(), { day: '2-digit', month: 'short' });
}

const styles = StyleSheet.create({
  container: {
    gap: Space.sm,
  },
  a11ySummary: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    opacity: 0,
  },
  rangeRow: {
    flexDirection: 'row',
    gap: Space.xs,
    flexWrap: 'wrap',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  readout: {
    flex: 1,
    minWidth: 0,
    gap: Space.xxs,
  },
  readoutValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  readoutStamp: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  readoutMetrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: Space.xs,
  },
  // Chart-type segmented group — one bordered pill, hairline dividers
  // between segments, active segment tinted. Hit areas reach 44pt via
  // hitSlop; the visible group stays compact per the icon grammar.
  typeSegments: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignSelf: 'flex-start',
  },
  typeSegment: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeSegmentDivider: {
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  // The 44pt cell stays flat. Selection is drawn as an underline.
  rangeChip: {
    minHeight: Control.hit, // Control.hit (44): the segment cell's target box, named rather than re-typed
    minWidth: Control.hit, // same target box on the other axis: 44pt minimum, named
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rangeIndicator: {
    position: 'absolute',
    bottom: Space.xs,
    height: 2,
    width: 16,
    borderRadius: Radius.full, // a 2pt x 16pt selection underline: radius >= half the thickness is a fully rounded cap, and Radius.full renders the same pixels without hand-typing a corner
  },
  rangeChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  chartWrap: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'center',
  },
  priceAxis: {
    width: PRICE_AXIS_WIDTH - CHART_PADDING,
    justifyContent: 'space-between',
    paddingVertical: CHART_PADDING,
    paddingRight: Space.xs,
  },
  priceAxisLabel: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  flatPriceAxis: {
    justifyContent: 'center',
  },
  // Last-price axis tag — sits on the scale at the ray's Y. Subtle fill
  // so it reads over the mid label when they coincide.
  lastPriceAxisTag: {
    position: 'absolute',
    right: Space.xs,
    fontSize: TypographyV2.meta.size - 1,
    lineHeight: TypographyV2.meta.lineHeight - 2,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
    paddingHorizontal: Space.xxs,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  canvasContainer: {
    position: 'relative',
  },
  dateAxisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingLeft: PRICE_AXIS_WIDTH,
    paddingTop: Space.xxs,
  },
  dateAxisLabel: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  emptyWrap: {
    minHeight: CHART_HEIGHT,
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: Space.xs,
  },
  emptyText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  emptySubtext: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  lastPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs,
  },
  lastPriceLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
  },
  lastPriceValue: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  lastPriceAge: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
});

export default CoOwnCandleChart;
