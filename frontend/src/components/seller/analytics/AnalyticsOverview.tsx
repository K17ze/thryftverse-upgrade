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
import { namespaceT } from '../../../i18n/i18n';

type Colors = ThemeColors;
type Styles = ReturnType<typeof createAnalyticsStyles>;

const tt: ReturnType<typeof namespaceT> = (key, options) => namespaceT('analytics')(`seller.${key}`, options);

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
        ? tt('a11y.deltaUnchanged')
        : tt(delta > 0 ? 'a11y.deltaUp' : 'a11y.deltaDown', { percent: Math.abs(delta).toFixed(1) });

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

/** Traffic-source key → locale key. `deep_link` stores an underscore; the
 *  catalogue key is camelCase like every other copy key. */
const TRAFFIC_SOURCE_LABEL_KEY: Record<string, string> = {
  search: 'search',
  browse: 'browse',
  recommendations: 'recommendations',
  promotion: 'promotion',
  direct: 'direct',
  deep_link: 'deepLink',
};

export function AnalyticsOverview({ model }: { model: SellerAnalyticsModel }) {
 const { styles, colors, analytics, heroLabel, heroValue, revenueDelta, prevRevenueGbp, periodLabel, comparisonLabel, formatFromFiat, activeDimension, handleDimensionChange, itemsSold, avgOrderValue, totalViews, periodDays, conversionRate, dimensionChartData, chartViewMode, setChartViewMode, chartSeries, salesSparklineValues, itemsSoldDelta, viewsDelta, totalSaves, savesDelta, impressionsValue, clickThroughRate, conversionDelta, sellThroughRate, activeListings, followers, inquiries, trafficSources } = model;
 // The chart titles itself from the series it actually draws: the sales
 // dimension says "Net sales" only when the backend's trend metric is net
 // (ledger present); on the gross fallback the label stays "Sales". The
 // hero and the chart agree because both read the same payload — the chart
 // never guesses from the hero's label.
 const isNetTrendSeries = analytics?.trend?.metric === 'netSales';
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
                    accessibilityLabel={tt(
                      revenueDelta > 0 ? 'a11y.deltaUp' : 'a11y.deltaDown',
                      { percent: Math.abs(revenueDelta).toFixed(0) },
                    )}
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
                  ? tt('hero.priorValue', {
                    comparison: comparisonLabel,
                    value: formatFromFiat(prevRevenueGbp, 'GBP', { displayMode: 'fiat' }),
                  })
                  : tt('hero.lastPeriod', { period: periodLabel })}
              </Text>
            </View>

            {/* ── Dimension selector tabs ── */}
            <View style={styles.dimensionTabRow}>
              {([
                { key: 'sales', label: tt('tab.sales') },
                { key: 'orders', label: tt('tab.orders') },
                { key: 'views', label: tt('tab.views') },
                { key: 'conversion', label: tt('tab.conversion') },
              ] as const).map((dim) => {
                const isActive = activeDimension === dim.key;
                return (
                  <Pressable
                    key={dim.key}
                    style={({ pressed }) => [styles.dimensionTab, { minHeight: Control.hit }, pressed && { opacity: 0.6 }]}
                    onPress={() => handleDimensionChange(dim.key)}
                    accessibilityRole="button"
                    accessibilityLabel={tt('a11y.showDimension', { label: dim.label })}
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
                    {tt(activeDimension === 'sales' && isNetTrendSeries ? 'dimension.netSales' : `dimension.${activeDimension}`)}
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
                    accessibilityLabel={tt('chart.bar')}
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
                    accessibilityLabel={tt('chart.line')}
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

                  {/* The legend names both series in BOTH modes — bar mode
                     draws the previous period as a muted tick since wave
                     136; a line-only legend would hide the comparison it
                     describes. */}
                  {chartSeries.length > 1 ? (
                    <View style={styles.chartLegend}>
                      <View style={styles.legendItem}>
                        <View style={[styles.legendDot, { backgroundColor: colors.brand }]} />
                        <Text style={[styles.legendText, { color: colors.textMuted }]}>{tt('legend.thisPeriod', { period: periodLabel })}</Text>
                      </View>
                      <View style={styles.legendItem}>
                        <View style={[styles.legendDot, { backgroundColor: colors.textMuted }]} />
                        <Text style={[styles.legendText, { color: colors.textMuted }]}>{tt('legend.previousPeriod', { period: periodLabel })}</Text>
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
                    {tt(activeDimension === 'sales' || activeDimension === 'orders' ? 'empty.noSales' : 'empty.noTraffic')}
                  </Text>
                  <Text style={[styles.chartEmptyText, { color: colors.textMuted }]}>
                    {tt('empty.recovery')}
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
                  label={tt('metrics.impressions')}
                  value={groupedNumber(impressionsValue, 0)}
                  subLabel={tt('metrics.impressionsHint')}
                  delta={null}
                  separated
                />
              ) : null}
              {clickThroughRate != null ? (
                <MetricDeltaLine
                  styles={styles}
                  colors={colors}
                  label={tt('metrics.clickThrough')}
                  value={`${clickThroughRate.toFixed(1)}%`}
                  subLabel={tt('metrics.clickThroughHint')}
                  delta={null}
                  separated
                />
              ) : null}
              <MetricDeltaLine
                styles={styles}
                colors={colors}
                label={tt('metrics.views')}
                value={totalViews != null ? groupedNumber(totalViews, 0) : '—'}
                subLabel={totalViews != null ? tt('metrics.viewsPerDay', { value: Math.round(totalViews / periodDays) }) : undefined}
                delta={viewsDelta}
                separated
              />
              {totalSaves != null ? (
                <MetricDeltaLine
                  styles={styles}
                  colors={colors}
                  label={tt('metrics.watchlistSaves')}
                  value={groupedNumber(totalSaves, 0)}
                  delta={savesDelta}
                  separated
                />
              ) : null}
              {/* Mid-funnel engagement: buyer-initiated listing conversations.
                  A true zero renders — the read happened and found nothing;
                  only an absent measurement suppresses the row. */}
              {inquiries != null ? (
                <MetricDeltaLine
                  styles={styles}
                  colors={colors}
                  label={tt('metrics.inquiries')}
                  value={groupedNumber(inquiries, 0)}
                  subLabel={tt('metrics.inquiriesHint')}
                  delta={null}
                  separated
                />
              ) : null}
              <MetricDeltaLine
                styles={styles}
                colors={colors}
                label={tt('metrics.orders')}
                value={itemsSold != null ? String(itemsSold) : '—'}
                subLabel={avgOrderValue != null ? tt('metrics.aov', { value: formatFromFiat(avgOrderValue, 'GBP', { displayMode: 'fiat' }) }) : undefined}
                delta={itemsSoldDelta}
                separated
              />
              <MetricDeltaLine
                styles={styles}
                colors={colors}
                label={tt('metrics.conversionRate')}
                value={conversionRate != null ? `${conversionRate.toFixed(1)}%` : '—'}
                subLabel={itemsSold != null && totalViews != null ? tt('basis.conversion', { sold: itemsSold, views: groupedNumber(totalViews, 0) }) : undefined}
                delta={conversionDelta}
                separated
              />
              {sellThroughRate != null ? (
                <MetricDeltaLine
                  styles={styles}
                  colors={colors}
                  label={tt('metrics.sellThrough')}
                  value={`${sellThroughRate.toFixed(1)}%`}
                  subLabel={itemsSold != null && activeListings != null ? tt('basis.sellThrough', { sold: itemsSold, listed: itemsSold + activeListings }) : undefined}
                  delta={null}
                  separated
                />
              ) : null}
              {/* Followers — current count with in-window gained. `lost` is
                  null (no write path emits unfollow events yet), so no loss
                  figure is asserted; the row says nothing about it. */}
              {followers != null ? (
                <MetricDeltaLine
                  styles={styles}
                  colors={colors}
                  label={tt('metrics.followers')}
                  value={groupedNumber(followers.total, 0)}
                  subLabel={followers.gained > 0 ? tt('metrics.followersGained', { count: groupedNumber(followers.gained, 0) }) : undefined}
                  delta={null}
                  separated
                />
              ) : null}
            </View>

            {/* ── Traffic by source — migration 407 breakdown ── */}
            {/* Fail-closed: the section renders only when the backend
                measured sources AND at least one has current-period views.
                Deltas appear only when the previous period is itself tracked
                (post-migration) — an untracked period never drives a growth
                claim. The unsourced remainder is labelled, never folded
                silently into a source. */}
            {trafficSources != null ? (
              <View style={styles.trafficSourceSection}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{tt('trafficSources.title')}</Text>
                </View>
                {trafficSources.rows.map((row) => {
                  const labelKey = TRAFFIC_SOURCE_LABEL_KEY[row.source] ?? row.source;
                  const delta =
                    trafficSources.previousPeriodTracked && row.previousViews > 0
                      ? ((row.views - row.previousViews) / row.previousViews) * 100
                      : null;
                  return (
                    <MetricDeltaLine
                      key={row.source}
                      styles={styles}
                      colors={colors}
                      label={tt(`trafficSources.${labelKey}`)}
                      value={groupedNumber(row.views, 0)}
                      delta={delta != null ? Math.round(delta * 10) / 10 : null}
                      separated
                    />
                  );
                })}
                {trafficSources.unsourcedViews > 0 ? (
                  <Text style={[styles.metricLineSub, { color: colors.textMuted }]}>
                    {tt('trafficSources.unsourced', { count: groupedNumber(trafficSources.unsourcedViews, 0) })}
                  </Text>
                ) : null}
              </View>
            ) : null}


 </>);
}
