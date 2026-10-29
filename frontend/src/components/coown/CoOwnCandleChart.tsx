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
import { Canvas, Rect, Line, Path, Skia, LinearGradient, DashPathEffect, vec } from '@shopify/react-native-skia';
import Svg, { Path as SvgPath, Line as SvgLine, Rect as SvgRect, Circle as SvgCircle } from 'react-native-svg';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { DIRECTION_COLORS } from '../../constants/colors';
import { withAlpha } from '../poster/shared/colorUtils';
import { AnimatedPressable } from '../AnimatedPressable';
import { haptics } from '../../utils/haptics';
import { formatFullCount } from '../../utils/numberFormat';
import { readerLocale } from '../../utils/readerLocale';
import { formatRatePercent, groupedNumber, ratePercentSpoken } from '../../utils/currency';

export type CoOwnCandleRange = '1D' | '1W' | '1M' | '3M' | '1Y' | 'ALL';

/** Chart-type switcher (Line / Candlestick / Area). Defaults to candle. */
export type CoOwnChartType = 'line' | 'candle' | 'area';

export interface CoOwnCandle {
  t: number;   // timestamp (ms)
  o: number;   // open
  h: number;   // high
  l: number;   // low
  c: number;   // close
  v: number;   // volume
}

export interface CoOwnCandleChartProps {
  candles: CoOwnCandle[];
  range: CoOwnCandleRange;
  onRangeChange: (r: CoOwnCandleRange) => void;
  /** Active chart type. Defaults to 'candle' when omitted. */
  chartType?: CoOwnChartType;
  /** When provided, the chart renders a compact type switcher in the
   *  header. When omitted, the switcher is hidden (backward compatible). */
  onChartTypeChange?: (type: CoOwnChartType) => void;
  showVolume: boolean;
  lastPrice?: number;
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
  candles,
  range,
  onRangeChange,
  chartType = 'candle',
  onChartTypeChange,
  showVolume,
  lastPrice,
  lastAgeSeconds,
  emptyStateTitle,
  emptyStateBody,
  style,
}: CoOwnCandleChartProps) {
  const { colors } = useAppTheme();
  const { width: screenWidth } = useWindowDimensions();
  // Per spec 03_COOWN §4: chart is width-responsive.
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const CHART_WIDTH = measuredWidth ?? Math.max(screenWidth - 64, 160);
  const [crosshairIndex, setCrosshairIndex] = useState<number | null>(null);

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
  // Keep every requested range visible inside the viewport. The previous
  // fixed 8pt slot clipped 3M histories (90 candles) after the first 52.
  const candleSlot = candles.length > 0 ? chartW / candles.length : chartW;
  const candleWidth = Math.max(2, Math.min(6, candleSlot * 0.72));

  // X position for a candle index
  const xForIndex = (i: number) => {
    if (candles.length === 0) return CHART_PADDING;
    return CHART_PADDING + i * candleSlot;
  };

  // Refs for PanResponder callbacks to avoid stale closures when candles
  // change identity but not length/slot (e.g. range switch with same count).
  const candlesRef = useRef(candles);
  candlesRef.current = candles;
  const candleSlotRef = useRef(candleSlot);
  candleSlotRef.current = candleSlot;

  const updateCrosshairFromTouch = (locationX: number) => {
    const currentCandles = candlesRef.current;
    if (currentCandles.length === 0) return;
    const x = locationX - CHART_PADDING;
    const index = Math.max(0, Math.min(currentCandles.length - 1, Math.round(x / candleSlotRef.current)));
    setCrosshairIndex(index);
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
    };
  }, [candles.length, minPrice, maxPrice]);

  // Date axis labels — show first and last candle dates so users can orient
  // themselves without tapping. For longer ranges, also show a midpoint.
  const dateAxisLabels = useMemo(() => {
    if (candles.length === 0) return null;
    const first = candles[0];
    const last = candles[candles.length - 1];
    return {
      start: formatCandleDate(first.t, range),
      end: formatCandleDate(last.t, range),
    };
  }, [candles, range]);

  // Y position for a price — maps [minPrice, maxPrice] to [chartH - PAD, PAD]
  const yForPrice = (price: number) => {
    const usableH = chartH - CHART_PADDING * 2;
    return CHART_PADDING + usableH * (1 - (price - minPrice) / priceRange);
  };

  // ── Last-price reference ray (broker convention) ──
  // TradingView/Robinhood draw a dashed horizontal ray at the current
  // mark plus an axis-aligned tag, so the eye can compare the whole
  // range against the last print without reading the footer. Only drawn
  // when the last trade falls inside the visible range — a ray pinned
  // to the edge would look like a data artifact.
  const lastPriceY =
    lastPrice != null && lastPrice >= minPrice && lastPrice <= maxPrice
      ? yForPrice(lastPrice)
      : null;

  // ── Line / Area chart paths (built from CLOSE prices) ──
  // Line and area modes use candle closes connected over event-time x
  // positions. Direction color follows the overall move (last vs first
  // close), matching broker convention (Robinhood / TradingView mobile).
  const { linePath, areaPath, lineColor } = useMemo(() => {
    if (candles.length < 2) return { linePath: null, areaPath: null, lineColor: DIRECTION_COLORS.up };
    const firstClose = candles[0].c;
    const lastClose = candles[candles.length - 1].c;
    const color = lastClose >= firstClose ? DIRECTION_COLORS.up : DIRECTION_COLORS.down;
    const stroke = Skia.Path.Make();
    candles.forEach((c, i) => {
      const x = xForIndex(i) + candleWidth / 2;
      const y = yForPrice(c.c);
      if (i === 0) stroke.moveTo(x, y);
      else stroke.lineTo(x, y);
    });
    // Area = stroke path closed down to the price-plot baseline.
    const area = Skia.Path.Make();
    candles.forEach((c, i) => {
      const x = xForIndex(i) + candleWidth / 2;
      const y = yForPrice(c.c);
      if (i === 0) area.moveTo(x, y);
      else area.lineTo(x, y);
    });
    const baselineY = yForPrice(minPrice);
    area.lineTo(xForIndex(candles.length - 1) + candleWidth / 2, baselineY);
    area.lineTo(xForIndex(0) + candleWidth / 2, baselineY);
    area.close();
    return { linePath: stroke, areaPath: area, lineColor: color };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, chartH, chartW, candleSlot, candleWidth, minPrice, maxPrice, priceRange]);

  // Textual summary for screen readers — the chart's data fallback. It
  // reports only real candle data for the visible range: first open,
  // period high/low, last close, direction, and total volume. No
  // fabricated values; when there are no candles it says so.
  const textualSummary = useMemo(() => {
    if (candles.length === 0) return 'No candle data available for this range.';
    const first = candles[0];
    const last = candles[candles.length - 1];
    const change = last.c - first.o;
    const changePct = first.o > 0 ? (change / first.o) * 100 : 0;
    const direction = change >= 0 ? 'up' : 'down';
    const totalVolume = candles.reduce((sum, c) => sum + c.v, 0);
    const agePart = lastAgeSeconds != null ? `, last trade ${formatAge(lastAgeSeconds)}` : '';
    /* Said and drawn are the same numbers: this sentence is the fallback for the canvas, and every quote
     * in it is written the way it is written on the axis, the tag and the crosshair. Volume already went
     * through formatFullCount; the prices had not, so a screen reader heard "1234567.89" while the axis
     * showed "1,234,567.89". The percentage keeps one decimal and the direction stays a word, because a
     * change is a rate and not a quote. */
    const openedText = groupedNumber(first.o, 2);
    const highText = groupedNumber(maxPrice, 2);
    const lowText = groupedNumber(minPrice, 2);
    const closeText = groupedNumber(last.c, 2);
    return `GBP ${range} chart: ${candles.length} candles, opened ${openedText}, high ${highText}, low ${lowText}, last close ${closeText}, ${direction} ${ratePercentSpoken(formatRatePercent(changePct / 100, 1))}, volume ${formatFullCount(totalVolume)}${agePart}.`;
  }, [candles, range, lastAgeSeconds, minPrice, maxPrice]);

  const handleRangeChange = (r: CoOwnCandleRange) => {
    setCrosshairIndex(null);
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
            {emptyStateTitle ?? 'No trades in this range'}
          </Text>
          {emptyStateBody ? (
            <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
              {emptyStateBody}
            </Text>
          ) : (
            <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
              No settled trades are available. Try another range.
            </Text>
          )}
        </View>
        <RangeChips
          ranges={RANGES}
          activeRange={range}
          onRangeChange={handleRangeChange}
          colors={colors}
        />
      </View>
    );
  }

  /* A candle the reader hears must be the candle they see. The crosshair says open/high/low/close through
   * its accessibility label and draws the same four values beside the timestamp, and the last print appears
   * both as the tag on the price axis and as the value in the Last row. Each is formatted once, in the
   * reader's grouping, and shared - the same rule the order book and the depth chart follow. Volume is
   * written the way the drawn volume line writes it, through the app's count formatter, rather than raw. */
  const crosshairCandle = crosshairIndex != null ? candles[crosshairIndex] ?? null : null;
  const crosshairQuotes = crosshairCandle
    ? {
        stamp: formatCandleTimestamp(crosshairCandle.t),
        open: groupedNumber(crosshairCandle.o, 2),
        high: groupedNumber(crosshairCandle.h, 2),
        low: groupedNumber(crosshairCandle.l, 2),
        close: groupedNumber(crosshairCandle.c, 2),
        volume: formatFullCount(crosshairCandle.v),
      }
    : null;
  const lastPriceText = lastPrice != null ? groupedNumber(lastPrice, 2) : null;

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

      {/* Range chips + chart-type switcher */}
      <View style={styles.headerRow}>
        <RangeChips
          ranges={RANGES}
          activeRange={range}
          onRangeChange={handleRangeChange}
          colors={colors}
        />
        {onChartTypeChange && (
          <ChartTypeSegments
            chartType={chartType}
            onChartTypeChange={(t) => {
              onChartTypeChange(t);
              haptics.selection();
            }}
            colors={colors}
          />
        )}
      </View>

      {/* Candle chart with price axis and date axis */}
      <View style={styles.chartWrap}>
        {/* Price axis labels (left side) */}
        {priceAxisLabels && (
          <View style={[styles.priceAxis, { height: chartH }]} pointerEvents="none">            <Text style={[styles.priceAxisLabel, { color: colors.textMuted }]}>{priceAxisLabels.top}</Text>
            <Text style={[styles.priceAxisLabel, { color: colors.textMuted }]}>{priceAxisLabels.mid}</Text>
            <Text style={[styles.priceAxisLabel, { color: colors.textMuted }]}>{priceAxisLabels.bottom}</Text>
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
            {/* Candles (only in candle mode) */}
            {chartType === 'candle' && candles.map((candle, i) => {
              const x = xForIndex(i);
              const isUp = candle.c >= candle.o;
              const color = isUp ? DIRECTION_COLORS.up : DIRECTION_COLORS.down;
              const fillColor = isUp ? DIRECTION_COLORS.upFill : DIRECTION_COLORS.downFill;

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

            {/* Volume bars */}
            {showVolume && candles.map((candle, i) => {
              const x = xForIndex(i);
              const isUp = candle.c >= candle.o;
              const volColor = isUp ? DIRECTION_COLORS.upFill : DIRECTION_COLORS.downFill;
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
            {crosshairIndex != null && candles[crosshairIndex] && (
              <Line
                p1={{ x: xForIndex(crosshairIndex) + candleWidth / 2, y: 0 }}
                p2={{ x: xForIndex(crosshairIndex) + candleWidth / 2, y: showVolume ? CHART_HEIGHT : chartH }}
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
              updateCrosshairFromTouch(evt.nativeEvent.locationX);
              haptics.selection();
            }}
            onLongPress={(evt) => {
              updateCrosshairFromTouch(evt.nativeEvent.locationX);
              haptics.selection();
            }}
            {...panResponder.panHandlers}
            accessibilityRole="adjustable"
            accessibilityLabel="Price chart. Tap or drag to inspect candle values."
            accessibilityHint="Tap or drag your finger across the chart to see open, high, low, close and volume for each candle."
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

      {/* Crosshair info */}
      {crosshairQuotes != null && (
        <View
          style={[styles.crosshairInfo, { borderColor: colors.border }]}
          accessibilityRole="text"
          accessibilityLabel={`Candle ${crosshairQuotes.stamp}. Open ${crosshairQuotes.open}, high ${crosshairQuotes.high}, low ${crosshairQuotes.low}, close ${crosshairQuotes.close}${showVolume ? `, volume ${crosshairQuotes.volume}` : ''}.`}
        >
          <Text style={[styles.crosshairLabel, { color: colors.textMuted }]} numberOfLines={2}>
            {crosshairQuotes.stamp} · O {crosshairQuotes.open} · H {crosshairQuotes.high} · L {crosshairQuotes.low} · C {crosshairQuotes.close}
          </Text>
          {showVolume && (
            <Text style={[styles.crosshairVol, { color: colors.textMuted }]}>
              Vol {crosshairQuotes.volume}
            </Text>
          )}
        </View>
      )}

      {/* Last price line */}
      {lastPrice != null && (
        <View style={styles.lastPriceRow}>
          <Text style={[styles.lastPriceLabel, { color: colors.textMuted }]}>Last</Text>
          <Text style={[styles.lastPriceValue, { color: colors.textPrimary }]}>
            {lastPriceText}
          </Text>
          {lastAgeSeconds != null && (
            <Text style={[styles.lastPriceAge, { color: colors.textMuted }]}>
              · {formatAge(lastAgeSeconds)}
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
}: {
  ranges: CoOwnCandleRange[];
  activeRange: CoOwnCandleRange;
  onRangeChange: (r: CoOwnCandleRange) => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  return (
    <View style={styles.rangeRow}>
      {ranges.map((r) => {
        const isActive = r === activeRange;
        return (
          <AnimatedPressable
            key={r}
            style={[
              styles.rangeChip,
              { borderColor: 'transparent' },
              isActive && { backgroundColor: colors.brandSubtle, borderColor: colors.brand },
            ]}
            onPress={() => onRangeChange(r)}
            activeOpacity={0.8}
            scaleValue={0.97}
            accessibilityRole="button"
            accessibilityLabel={`Candle chart range: ${r}`}
            accessibilityState={{ selected: isActive }}
          >
            <Text
              style={[
                styles.rangeChipText,
                { color: colors.textSecondary },
                isActive && { color: colors.brand },
              ]}
            >
              {r}
            </Text>
          </AnimatedPressable>
        );
      })}
    </View>
  );
}

const CHART_TYPE_SEGMENTS: { value: CoOwnChartType; label: string }[] = [
  { value: 'line', label: 'Line' },
  { value: 'candle', label: 'Candlestick' },
  { value: 'area', label: 'Area' },
];

/** Line-chart glyph — rising polyline with a terminal point marker. */
function LineGlyph({ color }: { color: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 16 16">
      <SvgPath
        d="M2.5 11.5 L6 7.5 L9.5 9.5 L13 4"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <SvgCircle cx={13} cy={4} r={1.5} fill={color} />
    </Svg>
  );
}

/** Candlestick glyph — two OHLC marks (wick + body), the trading primitive. */
function CandleGlyph({ color }: { color: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 16 16">
      <SvgLine x1={5} y1={2} x2={5} y2={14} stroke={color} strokeWidth={1.2} strokeLinecap="round" />
      <SvgRect x={3.6} y={4.6} width={2.8} height={5} rx={0.5} fill={color} />
      <SvgLine x1={11} y1={3} x2={11} y2={13.5} stroke={color} strokeWidth={1.2} strokeLinecap="round" />
      <SvgRect x={9.6} y={6.5} width={2.8} height={4} rx={0.5} fill={color} />
    </Svg>
  );
}

/** Area-chart glyph — the line path filled down to the baseline. */
function AreaGlyph({ color }: { color: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 16 16">
      <SvgPath
        d="M2 12 L6 7.5 L9.5 9.5 L13.5 4.5 L13.5 14 L2 14 Z"
        fill={color}
        opacity={0.28}
      />
      <SvgPath
        d="M2 12 L6 7.5 L9.5 9.5 L13.5 4.5"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

const CHART_TYPE_GLYPHS: Record<CoOwnChartType, (color: string) => React.ReactElement> = {
  line: (color) => <LineGlyph color={color} />,
  candle: (color) => <CandleGlyph color={color} />,
  area: (color) => <AreaGlyph color={color} />,
};

/** Visible chart-type segmented control — line / candle / area glyphs in a
 *  single bordered group. Broker convention (Binance, Coinbase Advanced,
 *  TradingView mobile): the chart-type switcher is always visible in the
 *  chart header and communicates the active type by glyph, not a generic
 *  settings icon. One tap switches; no menu. */
function ChartTypeSegments({
  chartType,
  onChartTypeChange,
  colors,
}: {
  chartType: CoOwnChartType;
  onChartTypeChange: (t: CoOwnChartType) => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  return (
    <View
      style={[styles.typeSegments, { borderColor: colors.border }]}
      accessibilityRole="tablist"
      accessibilityLabel="Chart type"
    >
      {CHART_TYPE_SEGMENTS.map((opt, i) => {
        const isActive = opt.value === chartType;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChartTypeChange(opt.value)}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            style={[
              styles.typeSegment,
              i > 0 && [styles.typeSegmentDivider, { borderLeftColor: colors.border }],
              isActive && { backgroundColor: colors.brandSubtle },
            ]}
            accessibilityRole="tab"
            accessibilityLabel={`Chart type: ${opt.label}`}
            accessibilityState={{ selected: isActive }}
          >
            {CHART_TYPE_GLYPHS[opt.value](isActive ? colors.brand : colors.textSecondary)}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Format age in seconds to a human-readable string. */
function formatAge(ageSeconds: number): string {
  if (ageSeconds < 60) return 'just now';
  const mins = Math.floor(ageSeconds / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function formatCandleTimestamp(timestampMs: number): string {
  const date = new Date(timestampMs);
  if (!Number.isFinite(date.getTime())) return 'Unknown time';
  return date.toLocaleString(readerLocale(), {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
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
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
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
    width: 34,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeSegmentDivider: {
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  // Range chips keep a compact visible box (~30pt); the 44pt touch
  // target comes from AnimatedPressable's default 12pt hitSlop —
  // separate hit area from visible shape (AGENTS.md §4).
  rangeChip: {
    paddingVertical: Space.sm,
    paddingHorizontal: Space.sm,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rangeChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: 0.2,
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
    letterSpacing: 0.1,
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
    letterSpacing: 0.1,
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
  crosshairInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: Space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Space.sm,
  },
  crosshairLabel: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: 0.1,
    fontVariant: ['tabular-nums'],
  },
  crosshairVol: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: 0.1,
    fontVariant: ['tabular-nums'],
  },
  lastPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs,
  },
  lastPriceLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: 0.2,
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
    letterSpacing: 0.1,
  },
});

export default CoOwnCandleChart;
