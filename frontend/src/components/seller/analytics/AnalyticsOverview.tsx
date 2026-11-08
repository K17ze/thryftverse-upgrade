import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { AppIcon } from '../../common/AppIcon';
import { AnimatedNumber } from '../../common/AnimatedNumber';
import { Sparkline } from '../../charts/Sparkline';
import { Control, HitSlop } from '../../../theme/designTokens';
import { IconSize } from '../../../theme/iconTokens';
import { AnalyticsTrajectoryChart } from './AnalyticsTrajectoryChart';
import { haptics } from '../../../utils/haptics';
import type { SellerAnalyticsModel } from './useSellerAnalytics';
import type { ThemeColors } from '../../../theme/ThemeContext';
import type { createAnalyticsStyles } from './analyticsStyles';
import { groupedNumber } from '../../../utils/currency';

type Colors = ThemeColors;
type Styles = ReturnType<typeof createAnalyticsStyles>;

/**
 * Typed metric row — eBay Seller Hub traffic grammar:
 *   Label                          1,204
 *   definition sub           ▲ +12.4%
 * The comparison basis is stated once (hero sub-label); each row carries
 * only its signed delta with a trend glyph — no repeated "vs. prior" chrome.
 */
function MetricDeltaLine({
  styles,
  colors,
  label,
  subLabel,
  value,
  delta,
  separated,
}: {
  styles: Styles;
  colors: Colors;
  label: string;
  subLabel?: string;
  value: string;
  delta: number | null;
  separated?: boolean;
}) {
  const trendIcon =
    delta == null || delta === 0
      ? 'remove-outline'
      : delta > 0
        ? 'trending-up-outline'
        : 'trending-down-outline';
  const deltaColor =
    delta == null
      ? colors.textMuted
      : delta === 0
        ? colors.textMuted
        : delta > 0
          ? colors.successText
          : colors.dangerText;
  const deltaA11y =
    delta == null
      ? undefined
      : delta === 0
        ? 'No change compared to prior period'
        : `${delta > 0 ? 'Increase' : 'Decrease'} of ${Math.abs(delta).toFixed(1)} percent compared to prior period`;

  return (
    <View>
      {separated ? <View style={styles.metricLineSeparator} /> : null}
      <View style={styles.metricLineRow}>
        <View style={styles.metricLineLabelWrap}>
          <Text style={[styles.metricLineLabel, { color: colors.textSecondary }]} numberOfLines={1}>
            {label}
          </Text>
          {subLabel ? (
            <Text style={[styles.metricLineSub, { color: colors.textMuted }]} numberOfLines={1}>
              {subLabel}
            </Text>
          ) : null}
        </View>
        <View style={styles.metricLineRight}>
          <Text style={[styles.metricLineValue, { color: colors.textPrimary }]} numberOfLines={1}>
            {value}
          </Text>
          {delta != null ? (
            <View style={styles.metricDeltaRow} accessibilityLabel={deltaA11y}>
              <AppIcon name={trendIcon} size={IconSize.xs} color={deltaColor} accessible={false} opticalCenter />
              <Text style={[styles.metricDeltaText, { color: deltaColor }]}>
                {delta > 0 ? '+' : ''}{delta.toFixed(1)}%
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export function AnalyticsOverview({ model }: { model: SellerAnalyticsModel }) {
 const { styles, colors, heroLabel, heroValue, revenueDelta, prevRevenueGbp, periodLabel, comparisonLabel, formatFromFiat, activeDimension, handleDimensionChange, itemsSold, avgOrderValue, totalViews, periodDays, conversionRate, dimensionChartData, chartViewMode, setChartViewMode, chartSeries, salesSparklineValues, itemsSoldDelta, viewsDelta, totalSaves, savesDelta, impressionsValue, clickThroughRate, conversionDelta, sellThroughRate, activeListings } = model;
 return (<>
            {/* ── Dominant metric: Net Sales (flat, no card) ── */}
            <View style={styles.heroMetricWrap}>
              <Text style={[styles.heroMetricLabel, { color: colors.textSecondary }]}>
                {heroLabel}
              </Text>
              <View style={styles.heroMetricRow}>
                {heroValue != null ? (
                  <AnimatedNumber
                    value={heroValue}
                    format={(v) => formatFromFiat(v, 'GBP', { displayMode: 'fiat' })}
                    style={[styles.heroMetricValue, { color: colors.textPrimary }]}
                  />
                ) : (
                  <Text style={[styles.heroMetricValue, { color: colors.textPrimary }]}>—</Text>
                )}
                {revenueDelta != null && revenueDelta !== 0 ? (
                  <View
                    style={[
                      styles.heroDeltaPill,
                      { backgroundColor: revenueDelta > 0 ? colors.successSubtle : colors.dangerSubtle },
                    ]}
                    accessibilityLabel={`${revenueDelta > 0 ? 'Increase' : 'Decrease'} of ${Math.abs(revenueDelta).toFixed(0)} percent compared to prior period`}
                  >
                    <AppIcon
                      name={revenueDelta > 0 ? 'trending-up-outline' : 'trending-down-outline'}
                      size={IconSize.xs}
                      color={revenueDelta > 0 ? colors.successText : colors.dangerText}
                      accessible={false}
                      opticalCenter
                    />
                    <Text style={[
                      styles.heroDeltaText,
                      { color: revenueDelta > 0 ? colors.successText : colors.dangerText },
                    ]}>
                      {revenueDelta > 0 ? '+' : ''}{revenueDelta.toFixed(0)}%
                    </Text>
                  </View>
                ) : null}
                {salesSparklineValues.length >= 2 ? (
                  <View style={styles.heroSparkline}>
                    <Sparkline values={salesSparklineValues} width={72} height={28} />
                  </View>
                ) : null}
              </View>
              <Text style={[styles.heroMetricSub, { color: colors.textMuted }]}>
                {prevRevenueGbp != null
                  ? `${comparisonLabel} · Prev ${formatFromFiat(prevRevenueGbp, 'GBP', { displayMode: 'fiat' })}`
                  : `Last ${periodLabel}`}
              </Text>
            </View>

            {/* ── Dimension selector tabs ── */}
            <View style={styles.dimensionTabRow}>
              {([
                { key: 'sales', label: 'Sales' },
                { key: 'orders', label: 'Orders' },
                { key: 'views', label: 'Views' },
                { key: 'conversion', label: 'Conversion' },
              ] as const).map((dim) => {
                const isActive = activeDimension === dim.key;
                return (
                  <Pressable
                    key={dim.key}
                    style={({ pressed }) => [styles.dimensionTab, { minHeight: Control.hit }, pressed && { opacity: 0.6 }]}
                    onPress={() => handleDimensionChange(dim.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`Show ${dim.label} analytics`}
                    accessibilityState={{ selected: isActive }}
                    hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                  >
                    <Text
                      style={[
                        styles.dimensionTabText,
                        { color: isActive ? colors.textPrimary : colors.textMuted },
                        isActive && styles.dimensionTabTextActive,
                      ]}
                    >
                      {dim.label}
                    </Text>
                    {isActive ? (
                      <View style={[styles.dimensionTabIndicator, { backgroundColor: colors.textPrimary }]} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>

            {/* ── Interactive Chart Section ── */}
            <View style={styles.chartSection}>
              {/* Chart Header Toolbar */}
              <View style={styles.chartToolbar}>
                <View style={styles.chartTitleBlock}>
                  <Text style={[styles.chartActiveTitle, { color: colors.textPrimary }]}>
                    {activeDimension === 'sales'
                      ? 'Sales Trajectory'
                      : activeDimension === 'orders'
                      ? 'Order Volume'
                      : activeDimension === 'views'
                      ? 'Store Traffic'
                      : 'Conversion Trajectory'}
                  </Text>
                  {dimensionChartData.peakText ? (
                    <Text style={[styles.chartPeakSubtitle, { color: colors.textMuted }]}>
                      {dimensionChartData.peakText}
                      {dimensionChartData.avgText ? ` · ${dimensionChartData.avgText}` : ''}
                    </Text>
                  ) : null}
                </View>

                {/* Mode Selector (Bar vs Line) */}
                <View style={[styles.chartViewToggle, { backgroundColor: colors.surfaceAlt }]}>
                  <Pressable
                    style={[
                      styles.chartViewToggleBtn,
                      { minHeight: Control.hit },
                      chartViewMode === 'bar' && [styles.chartViewToggleBtnActive, { backgroundColor: colors.surfaceElevated }],
                    ]}
                    onPress={() => {
                      haptics.tap();
                      setChartViewMode('bar');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Bar Chart"
                    hitSlop={HitSlop.around(Control.hit)}
                  >
                    <AppIcon
                      name="bar-chart-outline"
                      size={IconSize.xs}
                      color={chartViewMode === 'bar' ? 'textPrimary' : 'textMuted'}
                      opticalCenter
                      accessible={false}
                    />
                  </Pressable>
                  <Pressable
                    style={[
                      styles.chartViewToggleBtn,
                      { minHeight: Control.hit },
                      chartViewMode === 'line' && [styles.chartViewToggleBtnActive, { backgroundColor: colors.surfaceElevated }],
                    ]}
                    onPress={() => {
                      haptics.tap();
                      setChartViewMode('line');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Line Chart"
                    hitSlop={HitSlop.around(Control.hit)}
                  >
                    <AppIcon
                      name="pulse-outline"
                      size={IconSize.xs}
                      color={chartViewMode === 'line' ? 'textPrimary' : 'textMuted'}
                      opticalCenter
                      accessible={false}
                    />
                  </Pressable>
                </View>
              </View>

              {/* Chart Canvas */}
              {dimensionChartData.currentPoints.length > 0 ? (
                <View style={styles.chartWrapper}>
                  <AnalyticsTrajectoryChart
                    points={dimensionChartData.currentPoints}
                    prevPoints={dimensionChartData.prevPoints}
                    viewMode={chartViewMode}
                    valueFormat={dimensionChartData.valueFormat}
                    activeDimension={activeDimension}
                    periodLabel={periodLabel}
                  />

                  {chartSeries.length > 1 && chartViewMode === 'line' ? (
                    <View style={styles.chartLegend}>
                      <View style={styles.legendItem}>
                        <View style={[styles.legendDot, { backgroundColor: colors.brand }]} />
                        <Text style={[styles.legendText, { color: colors.textMuted }]}>This {periodLabel}</Text>
                      </View>
                      <View style={styles.legendItem}>
                        <View style={[styles.legendDot, { backgroundColor: colors.textMuted }]} />
                        <Text style={[styles.legendText, { color: colors.textMuted }]}>Previous period</Text>
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={styles.chartEmpty}>
                  <AppIcon
                    concept="analytics"
                    size={IconSize.lg}
                    color="textMuted"
                    accessible={false}
                  />
                  <Text style={[styles.chartEmptyText, { color: colors.textMuted }]}>
                    {activeDimension === 'sales' || activeDimension === 'orders'
                      ? 'No sales in the selected timeframe'
                      : 'No traffic in the selected timeframe'}
                  </Text>
                  <Text style={[styles.chartEmptyText, { color: colors.textMuted }]}>
                    Try a wider date range to see activity.
                  </Text>
                </View>
              )}
            </View>

            {/* ── Traffic metric rows — eBay tile set as a flat ledger ── */}
            <View style={styles.metricsSection}>
              {impressionsValue != null ? (
                <MetricDeltaLine
                  styles={styles}
                  colors={colors}
                  label="Impressions"
                  value={groupedNumber(impressionsValue, 0)}
                  subLabel="Times shown in discovery"
                  delta={null}
                  separated
                />
              ) : null}
              {clickThroughRate != null ? (
                <MetricDeltaLine
                  styles={styles}
                  colors={colors}
                  label="Click-through rate"
                  value={`${clickThroughRate.toFixed(1)}%`}
                  subLabel="Views ÷ impressions"
                  delta={null}
                  separated
                />
              ) : null}
              <MetricDeltaLine
                styles={styles}
                colors={colors}
                label="Views"
                value={totalViews != null ? groupedNumber(totalViews, 0) : '—'}
                subLabel={totalViews != null ? `~${Math.round(totalViews / periodDays)}/day` : undefined}
                delta={viewsDelta}
                separated
              />
              {totalSaves != null ? (
                <MetricDeltaLine
                  styles={styles}
                  colors={colors}
                  label="Watchlist saves"
                  value={groupedNumber(totalSaves, 0)}
                  delta={savesDelta}
                  separated
                />
              ) : null}
              <MetricDeltaLine
                styles={styles}
                colors={colors}
                label="Orders"
                value={itemsSold != null ? String(itemsSold) : '—'}
                subLabel={avgOrderValue != null ? `AOV ${formatFromFiat(avgOrderValue, 'GBP', { displayMode: 'fiat' })}` : undefined}
                delta={itemsSoldDelta}
                separated
              />
              <MetricDeltaLine
                styles={styles}
                colors={colors}
                label="Conversion rate"
                value={conversionRate != null ? `${conversionRate.toFixed(1)}%` : '—'}
                subLabel={itemsSold != null && totalViews != null ? `${itemsSold} sold ÷ ${groupedNumber(totalViews, 0)} views` : undefined}
                delta={conversionDelta}
                separated
              />
              {sellThroughRate != null ? (
                <MetricDeltaLine
                  styles={styles}
                  colors={colors}
                  label="Sell-through rate"
                  value={`${sellThroughRate.toFixed(1)}%`}
                  subLabel={itemsSold != null && activeListings != null ? `${itemsSold} sold ÷ ${itemsSold + activeListings} listed` : undefined}
                  delta={null}
                  separated
                />
              ) : null}
            </View>


 </>);
}
