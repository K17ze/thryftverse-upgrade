import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { FlagshipMetricLine } from '../../flagship';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import type { SellerAnalyticsModel } from './useSellerAnalytics';
import { groupedNumber } from '../../../utils/currency';
import { namespaceT } from '../../../i18n/i18n';

const tt: ReturnType<typeof namespaceT> = (key, options) => namespaceT('analytics')(`seller.${key}`, options);

export function AnalyticsPortfolio({
  model,
  onSeeAttentionListings,
}: {
  model: SellerAnalyticsModel;
  /** Scrolls the screen to the needs-attention rail — the insight becomes
   *  a path to the listings it is about, not a static verdict. Absent
   *  (e.g. a caller without the scroll owner) the card stays informational. */
  onSeeAttentionListings?: () => void;
}) {
  const {
    styles,
    colors,
    funnelPipeline,
    funnelBottleneck,
    conversionRate,
    periodLabel,
    categoryMix,
    categoryPosition,
    listings,
    formatFromFiat,
    activeListings,
    avgRating,
    reviewCount,
    analytics,
    aovValue,
    repeatBuyerRate,
  } = model;

  const renderBottleneckBody = () => (
    <>
      <View style={styles.bottleneckHeaderRow}>
        <Text style={[styles.bottleneckTitle, { color: colors.textPrimary }]}>
          {tt('portfolio.bottleneckTitle', { from: funnelBottleneck!.stageFrom, to: funnelBottleneck!.stageTo })}
        </Text>
        <Text style={[styles.bottleneckDrop, { color: colors.dangerText }]}>
          {tt('portfolio.bottleneckDrop', { percent: funnelBottleneck!.dropOffPct })}
        </Text>
      </View>
      <Text style={[styles.bottleneckRec, { color: colors.textSecondary }]}>
        {funnelBottleneck!.recommendation}
      </Text>
      {onSeeAttentionListings ? (
        <View style={styles.bottleneckActionRow}>
          <Text style={[styles.bottleneckActionText, { color: colors.brand }]}>
            {tt('portfolio.seeAttentionListings')}
          </Text>
          <AppIcon
            concept="forward"
            size={IconSize.xs}
            color="brand"
            accessible={false}
          />
        </View>
      ) : null}
    </>
  );

  return (
    <>
      {/* ── Conversion Funnel — flat metric rows ── */}
      {funnelPipeline && funnelPipeline.stages.some((s) => (s.value ?? 0) > 0) ? (
        <View style={styles.funnelSection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{tt('portfolio.journey')}</Text>
            <Text style={[styles.sectionSubtitleMuted, { color: colors.textMuted }]}>
              {tt('portfolio.aggregate', { period: periodLabel })}
            </Text>
          </View>

          <View style={styles.funnelList}>
            {funnelPipeline.stages.map((stage, idx) => {
              const prevValue = idx > 0 ? funnelPipeline.stages[idx - 1].value : stage.value;
              const stepConversion =
                idx > 0 && prevValue != null && prevValue > 0 && stage.value != null
                  ? Math.round((stage.value / prevValue) * 100)
                  : null;
              return (
                <FlagshipMetricLine
                  key={stage.id}
                  label={stage.label}
                  value={
                    stage.value == null
                      ? tt('portfolio.unavailable')
                      : stepConversion != null
                        ? `${groupedNumber(stage.value, 0)} · ${stepConversion}%`
                        : groupedNumber(stage.value, 0)
                  }
                  separated={idx > 0}
                />
              );
            })}
          </View>

          {/* ── Funnel Bottleneck Lever ── */}
          {funnelBottleneck ? (
            onSeeAttentionListings ? (
              <Pressable
                style={[styles.bottleneckCard, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
                onPress={onSeeAttentionListings}
                accessibilityRole="button"
                accessibilityLabel={tt('portfolio.seeAttentionListings')}
                accessibilityHint={tt('portfolio.bottleneckTitle', { from: funnelBottleneck.stageFrom, to: funnelBottleneck.stageTo })}
              >
                {renderBottleneckBody()}
              </Pressable>
            ) : (
              <View style={[styles.bottleneckCard, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}>
                {renderBottleneckBody()}
              </View>
            )
          ) : null}

          {conversionRate != null ? (
            <View style={styles.benchmarkRow}>
              <Text style={[styles.benchmarkLabel, { color: colors.textMuted }]}>
                {tt('portfolio.storeConversion')} <Text style={{ color: colors.textPrimary }}>{conversionRate.toFixed(1)}%</Text>
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* ── Category & Portfolio Mix ── */}
      {categoryMix.length > 0 ? (
        <View style={styles.categorySection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{tt('portfolio.categoryMix')}</Text>
            <Text style={[styles.sectionSubtitleMuted, { color: colors.textMuted }]}>
              {tt('portfolio.listedCount', { count: listings.length })}
            </Text>
          </View>

          {/* Proportional Segmented Bar */}
          <View style={[styles.categoryBarTrack, { backgroundColor: colors.surfaceAlt }]}>
            {categoryMix.map((cat) => (
              <View
                key={cat.category}
                style={{
                  width: `${cat.pct}%`,
                  height: '100%',
                  backgroundColor: cat.color,
                }}
              />
            ))}
          </View>

          {/* Category Legend Grid */}
          <View style={styles.categoryGrid}>
            {categoryMix.map((cat) => (
              <View key={cat.category} style={styles.categoryRow}>
                <View style={styles.categoryLeft}>
                  <View style={[styles.categoryDot, { backgroundColor: cat.color }]} />
                  <Text style={[styles.categoryName, { color: colors.textPrimary }]} numberOfLines={1}>
                    {cat.label}
                  </Text>
                </View>
                <View style={styles.categoryRight}>
                  <Text style={[styles.categoryCount, { color: colors.textMuted }]}>
                    {tt('portfolio.listedCount', { count: cat.count })} · {cat.pct}%
                  </Text>
                  <Text style={[styles.categoryValue, { color: colors.textPrimary }]}>
                    {formatFromFiat(cat.totalGbp, 'GBP', { displayMode: 'fiat' })}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* ── Category position — "how you compare" ── */}
      {/* Fail-closed: renders only when the backend served a benchmark
          that cleared the anonymity floor (categoryPosition != null and
          the marketplace median measured). The window is the benchmark's
          own — stated from the payload, never assumed to be the selected
          period. Without the seller's own sales the row states the market
          alone; it never invents a comparison. */}
      {categoryPosition && categoryPosition.marketplace.medianSoldPriceGbpMinor != null ? (
        <View style={styles.categoryPositionSection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
              {tt('categoryPosition.title')}
            </Text>
          </View>
          <Text style={[styles.categoryPositionLine, { color: colors.textSecondary }]}>
            {categoryPosition.seller.soldOrders > 0 &&
            categoryPosition.seller.medianSoldPriceGbpMinor != null
              ? tt('categoryPosition.comparison', {
                category: categoryPosition.label,
                yours: formatFromFiat(categoryPosition.seller.medianSoldPriceGbpMinor / 100, 'GBP', { displayMode: 'fiat' }),
                market: formatFromFiat(categoryPosition.marketplace.medianSoldPriceGbpMinor / 100, 'GBP', { displayMode: 'fiat' }),
              })
              : tt('categoryPosition.marketOnly', {
                category: categoryPosition.label,
                market: formatFromFiat(categoryPosition.marketplace.medianSoldPriceGbpMinor / 100, 'GBP', { displayMode: 'fiat' }),
              })}
          </Text>
          <Text style={[styles.metricLineSub, { color: colors.textMuted }]}>
            {tt('categoryPosition.basis', {
              count: categoryPosition.marketplace.soldOrders,
              days: categoryPosition.benchmarkWindowDays,
            })}
          </Text>
        </View>
      ) : null}

      {/* ── Key Performance Metrics (Audit & Ratings) ── */}
      <View style={styles.kpiList}>
        <View style={styles.kpiRow}>
          <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{tt('portfolio.activeListings')}</Text>
          <Text style={[styles.kpiValue, { color: colors.textPrimary }]}>
            {activeListings != null ? String(activeListings) : String(listings.length)}
          </Text>
        </View>
        {aovValue != null && aovValue > 0 ? (
          <View style={styles.kpiRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{tt('portfolio.aov')}</Text>
            <Text style={[styles.kpiValue, { color: colors.textPrimary }]}>
              {formatFromFiat(aovValue, 'GBP', { displayMode: 'fiat' })}
            </Text>
          </View>
        ) : null}
        {repeatBuyerRate != null && repeatBuyerRate > 0 ? (
          <View style={styles.kpiRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{tt('portfolio.repeatBuyers')}</Text>
            <Text style={[styles.kpiValue, { color: colors.textPrimary }]}>
              {`${repeatBuyerRate}%`}
            </Text>
          </View>
        ) : null}
        {avgRating != null ? (
          <View style={styles.kpiRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{tt('portfolio.merchantRating')}</Text>
            <Text style={[styles.kpiValue, { color: colors.textPrimary }]}>
              {avgRating.toFixed(1)} ★ {reviewCount > 0 ? tt('portfolio.ratingCount', { count: reviewCount }) : ''}
            </Text>
          </View>
        ) : null}
        {analytics?.responseRate != null ? (
          <View style={styles.kpiRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{tt('portfolio.responseRate')}</Text>
            <Text style={[styles.kpiValue, { color: colors.textPrimary }]}>
              {`${Math.round(analytics.responseRate)}%`}
            </Text>
          </View>
        ) : null}
        {analytics?.shipWithinDays != null ? (
          <View style={styles.kpiRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>{tt('portfolio.dispatchTime')}</Text>
            <Text style={[styles.kpiValue, { color: colors.textPrimary }]}>
              {analytics.shipWithinDays <= 1 ? tt('portfolio.shipWithin24h') : tt('portfolio.shipDays', { days: analytics.shipWithinDays })}
            </Text>
          </View>
        ) : null}
      </View>
    </>
  );
}
