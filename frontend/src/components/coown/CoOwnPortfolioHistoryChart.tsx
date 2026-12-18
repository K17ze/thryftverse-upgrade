/**
 * CoOwnPortfolioHistoryChart — the holder surface's time-series answer.
 *
 * Renders the user's REAL daily valuation snapshots (GET
 * /co-own/portfolio/history, written by the coown_portfolio_snapshot
 * worker from the same projection the positions list renders) as one line
 * over event-time. This augments the cost-vs-value comparison
 * (CoOwnPortfolioPerformanceChart) — it never replaces it: the comparison
 * is the zero-history truth, this chart is the history as it accumulates.
 *
 * Honesty rules (the family's sparse-observation rule, §17.5, lifted to a
 * daily series):
 *  - Only real snapshot points are drawn. A day with no snapshot (missed
 *    worker tick) is absent — the line breaks across the gap and the
 *    spacing shows it; nothing is interpolated.
 *  - A snapshot whose marked value is null (positions held, none priced)
 *    is not drawn as £0 — it is skipped, exactly like an absent day.
 *  - The range selector offers the family's range grammar; the chart
 *    renders the real points within the selected window, and says so when
 *    a window holds none.
 *  - The "since" note anchors the series to the first snapshot that
 *    actually exists — the history starts where the data starts.
 *
 * Visual grammar is the co-own chart family's: Skia canvas, direction
 * colour from the overall move, gradient area fill, isolated observations
 * as discrete dots, meta-size axis labels, the shared range-chip row
 * (CoOwnRangeChips), and a visually-hidden textual summary as the
 * screen-reader fallback. Money is drawn through the caller's renderer —
 * the same one the summary card and position rows use — so the axis, the
 * readout and the spoken summary can never disagree with the rest of the
 * screen about which currency is being shown.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { Canvas, Circle, Path, Line, LinearGradient, vec, Skia } from '@shopify/react-native-skia';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { DIRECTION_COLORS } from '../../constants/colors';
import { withAlpha } from '../../utils/color';
import { formatRatePercent, ratePercentSpoken, type BoundCurrencyRenderer } from '../../utils/currency';
import { readerLocale } from '../../utils/readerLocale';
import { haptics } from '../../utils/haptics';
import { CoOwnRangeChips } from './CoOwnRangeChips';
import { candleRuns } from './candleTimeAxis';
import type { CoOwnPortfolioHistoryPoint } from '../../services/coOwnPortfolioHistory';

export type CoOwnPortfolioHistoryRange = '1D' | '1W' | '1M' | '1Y' | '5Y';

const RANGES: CoOwnPortfolioHistoryRange[] = ['1D', '1W', '1M', '1Y', '5Y'];

const DAY_MS = 24 * 60 * 60 * 1000;
const RANGE_MS: Record<CoOwnPortfolioHistoryRange, number> = {
  '1D': DAY_MS,
  '1W': 7 * DAY_MS,
  '1M': 30 * DAY_MS,
  '1Y': 365 * DAY_MS,
  '5Y': 5 * 365 * DAY_MS,
};

const CHART_HEIGHT = 180;
const CHART_PADDING = 8;
// The axis carries the reader's own money strings (currency symbol +
// grouping), so it is wider than the candle chart's digits-only axis.
const PRICE_AXIS_WIDTH = 78;

export interface CoOwnPortfolioHistoryChartProps {
  /** Real snapshot points, oldest first. Empty until the first daily
   *  capture lands — the chart says so instead of drawing nothing. */
  points: CoOwnPortfolioHistoryPoint[];
  /** The honest anchor: the earliest snapshot date that exists. Null when
   *  no snapshot has been captured yet. */
  firstSnapshotDate: string | null;
  /** Money renderer bound to the currency the portfolio's figures are
   *  stored in — the same one the summary card and position rows use. */
  formatAmount: BoundCurrencyRenderer;
  /** The history read is in flight and nothing has loaded yet. */
  loading?: boolean;
  /** The history read failed — the positions list is unaffected; this
   *  section says it is unavailable rather than hiding the question. */
  unavailable?: boolean;
}

/** 'YYYY-MM-DD' → the reader's date, e.g. "18 Dec 2026". */
function formatSnapshotDate(date: string): string {
  const ts = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(ts)) return date;
  return new Date(ts).toLocaleDateString(readerLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Compact axis label — adapts to the range like the family's date axis. */
function formatAxisDate(ts: number, range: CoOwnPortfolioHistoryRange): string {
  const date = new Date(ts);
  if (!Number.isFinite(date.getTime())) return '—';
  if (range === '1Y' || range === '5Y') {
    return date.toLocaleDateString(readerLocale(), { month: 'short', year: '2-digit' });
  }
  return date.toLocaleDateString(readerLocale(), { day: '2-digit', month: 'short' });
}

export function CoOwnPortfolioHistoryChart({
  points,
  firstSnapshotDate,
  formatAmount,
  loading = false,
  unavailable = false,
}: CoOwnPortfolioHistoryChartProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const { width: screenWidth } = useWindowDimensions();
  const [range, setRange] = useState<CoOwnPortfolioHistoryRange>('1M');
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const chartWidth = measuredWidth ?? Math.max(screenWidth - 64, 160);

  const handleRangeChange = (next: CoOwnPortfolioHistoryRange) => {
    setRange(next);
    haptics.tap();
  };

  // ── Quiet states: loading / unavailable / no series yet ──
  // No range chips here — there is nothing to range over. The chip row
  // appears with the series and survives every in-range state after it.
  if (loading) {
    return (
      <View style={[styles.container, { borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('portfolio.history.title')}</Text>
        <View style={styles.emptyWrap}>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t('portfolio.history.loading')}</Text>
        </View>
      </View>
    );
  }
  if (unavailable) {
    return (
      <View style={[styles.container, { borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('portfolio.history.title')}</Text>
        <View style={styles.emptyWrap}>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t('portfolio.history.unavailable')}</Text>
        </View>
      </View>
    );
  }
  if (points.length === 0) {
    return (
      <View style={[styles.container, { borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('portfolio.history.title')}</Text>
        <View style={styles.emptyWrap}>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t('portfolio.history.emptyTitle')}</Text>
          <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
            {t('portfolio.history.emptyBody')}
          </Text>
        </View>
      </View>
    );
  }

  // ── The selected window holds only real instants ──
  // Memoized on the series and the range so the downstream position/run
  // memos keep their identity across unrelated re-renders (the chart lives
  // inside a FlashList header — a new array per render would recompute the
  // axis geometry every pass).
  const visible = useMemo(() => {
    const now = Date.now();
    const windowFrom = now - RANGE_MS[range];
    return points
      .map((point) => ({ point, ts: Date.parse(`${point.date}T00:00:00Z`) }))
      .filter(({ ts }) => Number.isFinite(ts) && ts >= windowFrom && ts <= now)
      // A null mark is not a zero: the day is skipped, exactly like an
      // absent snapshot. The series never draws an unknown as £0.
      .filter(({ point }) => point.markedGbp != null)
      .sort((a, b) => a.ts - b.ts);
  }, [points, range]);

  const timestamps = visible.map(({ ts }) => ts);
  const values = visible.map(({ point }) => point.markedGbp as number);

  const minPrice = values.length ? Math.min(...values) : 0;
  const maxPrice = values.length ? Math.max(...values) : 1;
  const priceRange = maxPrice - minPrice || 1;
  const chartH = CHART_HEIGHT;
  const chartW = chartWidth - PRICE_AXIS_WIDTH - CHART_PADDING * 2;

  // Event-time positions: real instants on the x-axis, so a missed day
  // shows as horizontal spacing, not a smoothed-over gap.
  const centers = useMemo(() => {
    if (!timestamps.length) return [];
    const first = timestamps[0];
    const last = timestamps[timestamps.length - 1];
    const span = last - first;
    let smallestStep = span;
    for (let i = 1; i < timestamps.length; i += 1) {
      const step = timestamps[i] - timestamps[i - 1];
      if (step > 0) smallestStep = Math.min(smallestStep, step);
    }
    const bucketWidth = span > 0 ? chartW * smallestStep / (span + smallestStep) : chartW;
    return timestamps.map((time) => CHART_PADDING + (span > 0
      ? bucketWidth / 2 + (chartW - bucketWidth) * (time - first) / span
      : chartW / 2));
  }, [timestamps, chartW]);

  const yForPrice = (price: number) => {
    if (maxPrice === minPrice) return chartH / 2;
    const usableH = chartH - CHART_PADDING * 2;
    return CHART_PADDING + usableH * (1 - (price - minPrice) / priceRange);
  };

  // One run per uninterrupted sequence of days. A missing day never draws
  // an interpolated price — it breaks the run (the family's sparse rule).
  const runs = useMemo(() => candleRuns(timestamps, DAY_MS), [timestamps]);
  const lineRuns = runs.filter((run) => run.length >= 2);
  const isolated = runs.filter((run) => run.length === 1).map((run) => run[0]);

  // Line + area are built only when a real multi-day run exists, so the
  // rendered Path count is honest: no line is ever drawn through a gap or
  // across a single observation.
  const { linePath, areaPath, lineColor } = useMemo(() => {
    if (!lineRuns.length) {
      return { linePath: null, areaPath: null, lineColor: colors.textSecondary };
    }
    // Direction follows the overall move across the drawn runs (family
    // convention: last vs first close), not the raw first/last point when
    // gaps split the series.
    const firstDrawn = visible[lineRuns[0][0]].point.markedGbp as number;
    const lastRun = lineRuns[lineRuns.length - 1];
    const lastDrawn = visible[lastRun[lastRun.length - 1]].point.markedGbp as number;
    const color = lastDrawn === firstDrawn ? colors.textSecondary
      : lastDrawn > firstDrawn ? DIRECTION_COLORS.up : DIRECTION_COLORS.down;
    const stroke = Skia.Path.Make();
    const area = Skia.Path.Make();
    const baselineY = chartH - CHART_PADDING;
    lineRuns.forEach((run) => {
      run.forEach((index, position) => {
        const x = centers[index];
        const y = yForPrice(values[index]);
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
    return { linePath: stroke, areaPath: area, lineColor: color };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, lineRuns, centers, values, chartH, minPrice, maxPrice, priceRange, colors.textSecondary]);

  // ── Readout: the latest real valuation in the visible window ──
  const latestVisible = visible.length ? visible[visible.length - 1] : null;
  const latestText = latestVisible ? formatAmount(latestVisible.point.markedGbp as number) : null;

  // ── Screen-reader summary: the chart's data fallback. Only real values,
  // formatted exactly as the axis draws them. No count is interpolated —
  // a "1 valuations" sentence is the grammar this family refuses. ──
  const textualSummary = useMemo(() => {
    const rangeLabel = t(`chart.range.${range}`);
    if (!visible.length) {
      return t('portfolio.history.summary.emptyRange');
    }
    const first = formatAmount(visible[0].point.markedGbp as number);
    const last = formatAmount(visible[visible.length - 1].point.markedGbp as number);
    if (visible.length === 1) {
      return t('portfolio.history.summary.singlePoint', {
        range: rangeLabel,
        value: last,
        date: formatSnapshotDate(latestVisible!.point.date),
      });
    }
    const firstValue = visible[0].point.markedGbp as number;
    const lastValue = visible[visible.length - 1].point.markedGbp as number;
    const change = lastValue - firstValue;
    let changeText: string;
    if (firstValue === 0) {
      changeText = t('portfolio.history.summary.changeUnavailable');
    } else {
      const rateText = formatRatePercent(change / firstValue, 1);
      const direction = change > 0 ? 'up' : change < 0 ? 'down' : 'unchanged';
      changeText = change === 0
        ? t('portfolio.history.summary.changeUnchanged')
        : t(`portfolio.history.summary.change${direction}`, {
            percent: rateText,
            percentWord: t('portfolio.history.summary.percentWord'),
          });
    }
    return t('portfolio.history.summary.template', {
      range: rangeLabel,
      first,
      last,
      change: changeText,
    });
  }, [visible, range, formatAmount, t, latestVisible]);

  const dateAxis = visible.length
    ? { start: formatAxisDate(timestamps[0], range), end: formatAxisDate(timestamps[timestamps.length - 1], range) }
    : null;

  const flat = maxPrice === minPrice;
  // The anchor note describes the SERIES, not the window: while the whole
  // series holds at most one real valuation the note says the history has
  // just begun; once a run exists it orients the axis with its first date.
  const seriesDrawableCount = points.filter((point) => point.markedGbp != null).length;
  const sinceNote = firstSnapshotDate
    ? (seriesDrawableCount <= 1
        ? t('portfolio.history.firstPointNote', { date: formatSnapshotDate(firstSnapshotDate) })
        : t('portfolio.history.sinceNote', { date: formatSnapshotDate(firstSnapshotDate) }))
    : null;

  return (
    <View
      style={[styles.container, { borderBottomColor: colors.border }]}
      onLayout={(event) => setMeasuredWidth(event.nativeEvent.layout.width)}
    >
      {/* Textual summary for screen readers — visually hidden, always in
          the a11y tree. The chart's data fallback. */}
      <Text
        style={styles.a11ySummary}
        accessible
        importantForAccessibility="yes"
        accessibilityLabel={textualSummary}
        accessibilityRole="text"
      >
        {textualSummary}
      </Text>

      <Text style={[styles.title, { color: colors.textPrimary }]}>{t('portfolio.history.title')}</Text>

      {/* Readout — the latest real valuation in the window, drawn through
          the screen's one money renderer. */}
      <View style={styles.readout}>
        {latestText != null && (
          <Text style={[styles.readoutValue, { color: colors.textPrimary }]}>{latestText}</Text>
        )}
        {latestVisible && (
          <Text style={[styles.readoutStamp, { color: colors.textSecondary }]}>
            {t('portfolio.history.readoutStamp', { date: formatSnapshotDate(latestVisible.point.date) })}
          </Text>
        )}
      </View>

      {visible.length === 0 ? (
        // The window holds no real valuations — say so; the chips below
        // stay so the reader can widen the range.
        <View style={styles.emptyWrap}>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            {t('portfolio.history.emptyRangeTitle')}
          </Text>
        </View>
      ) : (
        <View style={styles.chartWrap}>
          {/* Price axis — the reader's own money strings, so the scale can
              never disagree with the readout or the rows above. */}
          <View style={[styles.priceAxis, { height: chartH }, flat && styles.flatPriceAxis]} pointerEvents="none">
            {!flat && (
              <Text style={[styles.priceAxisLabel, { color: colors.textMuted }]} numberOfLines={1}>
                {formatAmount(maxPrice)}
              </Text>
            )}
            <Text style={[styles.priceAxisLabel, { color: colors.textMuted }]} numberOfLines={1}>
              {formatAmount((maxPrice + minPrice) / 2)}
            </Text>
            {!flat && (
              <Text style={[styles.priceAxisLabel, { color: colors.textMuted }]} numberOfLines={1}>
                {formatAmount(minPrice)}
              </Text>
            )}
          </View>

          <View style={styles.canvasContainer}>
            <Canvas style={{ width: chartWidth - PRICE_AXIS_WIDTH, height: chartH }}>
              {/* Mid hairline — the family's centre reference. */}
              <Line
                p1={{ x: 0, y: chartH / 2 }}
                p2={{ x: chartWidth - PRICE_AXIS_WIDTH, y: chartH / 2 }}
                color={colors.borderSubtle}
                strokeWidth={StyleSheet.hairlineWidth}
              />
              {/* Area fill under the line (family gradient). */}
              {areaPath && (
                <Path path={areaPath} style="fill">
                  <LinearGradient
                    start={vec(0, CHART_PADDING)}
                    end={vec(0, chartH - CHART_PADDING)}
                    colors={[withAlpha(lineColor, 0.32), withAlpha(lineColor, 0.04)]}
                  />
                </Path>
              )}
              {/* The valuation line — real points only, runs never bridged. */}
              {linePath && (
                <Path
                  path={linePath}
                  style="stroke"
                  strokeWidth={1.5}
                  strokeJoin="round"
                  strokeCap="round"
                  color={lineColor}
                />
              )}
              {/* Isolated observations are discrete marks, not a line. */}
              {isolated.map((index) => (
                <Circle
                  key={timestamps[index]}
                  cx={centers[index]}
                  cy={yForPrice(values[index])}
                  r={2.5}
                  color={lineColor}
                />
              ))}
            </Canvas>
          </View>
        </View>
      )}

      {/* Date axis — the real first/last instants of the window. */}
      {dateAxis && (
        <View style={styles.dateAxisRow}>
          <Text style={[styles.dateAxisLabel, { color: colors.textMuted }]}>{dateAxis.start}</Text>
          <Text style={[styles.dateAxisLabel, { color: colors.textMuted }]}>{dateAxis.end}</Text>
        </View>
      )}

      {/* The honest anchor: the series starts where the first real
          snapshot is. While the series holds a single observation the note
          carries the meaning; once a run exists it orients the axis. */}
      {sinceNote && (
        <Text style={[styles.sinceNote, { color: colors.textMuted }]} numberOfLines={2}>
          {sinceNote}
        </Text>
      )}

      <CoOwnRangeChips
        ranges={RANGES}
        activeRange={range}
        onRangeChange={handleRangeChange}
        labelFor={(r) => t('portfolio.history.rangeA11y', { range: t(`chart.range.${r}`) })}
        colors={colors}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // The section's edge grammar matches the cost-vs-value comparison it
  // augments: hairline separator below, breathing room after.
  container: {
    gap: Space.sm,
    marginBottom: Space.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: Space.lg,
  },
  a11ySummary: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    opacity: 0,
  },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    marginBottom: Space.xxs,
  },
  readout: {
    gap: Space.xxs,
  },
  readoutValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  readoutStamp: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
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
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
    textAlign: 'right',
  },
  flatPriceAxis: {
    justifyContent: 'center',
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
  sinceNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});

export default CoOwnPortfolioHistoryChart;
