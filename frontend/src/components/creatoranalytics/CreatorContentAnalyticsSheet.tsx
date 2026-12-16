import React, { useMemo } from 'react';
import { View, Text } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { FlagshipState } from '../flagship';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { SkeletonLoader } from '../SkeletonLoader';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ChartPoint } from '../charts/types';
import type {
  ContentRankingItem,
  MetricValue,
} from '../../services/creatorAnalyticsApi';
import { useCreatorContentAnalytics } from '../../hooks/creatoranalytics';
import { createContentSheetStyles, createCreatorAnalyticsStyles, createSkeletonStyles } from './creatorAnalyticsStyles';
import { formatCount, formatDelta, formatRate, formatDateRange, shortDate } from './creatorAnalyticsFormat';
import { CreatorAnalyticsHero } from './CreatorAnalyticsHero';
import { CreatorAnalyticsChart } from './CreatorAnalyticsChart';
import type { PeriodKey } from './creatorAnalyticsTypes';

/**
 * Per-content analytics — the drill-down opened from a Top content row.
 *
 * The tapped content's timeline and metric deltas over the selected period,
 * read from the same summary/timeline endpoints the dashboard uses, carrying
 * the content filter they already accept. The composition mirrors the
 * dashboard's grammar compressed into one object: the content's own media
 * as the dominant figure, the trend chart, then the flat metric ledger with
 * each metric's period change beside it.
 *
 * Navigation to the content itself is preserved here as the sheet's
 * secondary action — the row's tap used to navigate; it now opens this
 * sheet, and the action carries the same destinations (looks and posters;
 * stories have no destination screen, so no control is offered for them
 * rather than a dead one).
 *
 * States: loading (skeleton matching this silhouette), populated, empty
 * (no events for this content in the period), and error — including the
 * deleted-content 404, stated as such with no retry that could only 404
 * again and no fabricated stats.
 */
export function CreatorContentAnalyticsSheet({
  item,
  period,
  onDismiss,
  onViewContent,
}: {
  item: ContentRankingItem | null;
  period: PeriodKey;
  onDismiss: () => void;
  /** Secondary action — the dashboard's original row navigation. */
  onViewContent: (item: ContentRankingItem) => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('analytics');
  const styles = useMemo(() => createContentSheetStyles(colors), [colors]);
  const dashboardStyles = useMemo(() => createCreatorAnalyticsStyles(colors), [colors]);
  const skeletonStyles = useMemo(() => createSkeletonStyles(colors), [colors]);

  const { status, summary, timeline, isNotFound, errorMessage, isEmpty, retry } =
    useCreatorContentAnalytics(item, period);

  // The chart's data + screen-reader summary, derived exactly as the
  // dashboard derives its own.
  const chartData = useMemo<ChartPoint[]>(() => {
    if (!timeline) return [];
    return timeline.points.map((p) => ({ x: shortDate(p.date), y: p.views }));
  }, [timeline]);

  // The chart canvas is invisible to screen readers, so the summary rides
  // the BarChart's accessibilityLabel — the same sentence grammar the
  // dashboard's chart uses.
  const chartA11ySummary = useMemo(() => {
    if (chartData.length === 0) return 'No views in this period';
    const total = chartData.reduce((sum, p) => sum + p.y, 0);
    const peak = chartData.reduce((best, p) => (p.y > best.y ? p : best), chartData[0]);
    return `Views over ${chartData.length} ${chartData.length === 1 ? 'day' : 'days'}, peak ${peak.y} on ${peak.x}, total ${total}`;
  }, [chartData]);

  // Navigation destinations that exist in this app — the row's original
  // capability set. A story has no destination screen, so no control.
  const canViewContent =
    item != null && (item.contentType === 'look' || item.contentType === 'poster');

  const handleViewContent = () => {
    if (!item) return;
    onViewContent(item);
  };

  const header = item ? (
    <View style={styles.sheetHeader}>
      <Text
        style={[styles.sheetTitle, { color: colors.textPrimary }]}
        numberOfLines={2}
        accessibilityRole="header"
      >
        {item.title}
      </Text>
    </View>
  ) : null;

  return (
    <BottomSheet
      visible={item !== null}
      onDismiss={onDismiss}
      snapPoint={0.7}
      variant="inspector"
      header={header}
    >
      <View style={styles.sheetBody}>
        {status === 'loading' ? (
          <SheetSkeleton styles={skeletonStyles} />
        ) : status === 'error' ? (
          isNotFound ? (
            // The deleted-content path: a fact, stated. No retry — one
            // cannot resurrect the content, and a control that can only
            // fail again is not a control.
            <FlagshipState
              compact
              variant="error"
              title={t('creator.notFoundTitle')}
              subtitle={t('creator.notFoundBody')}
            />
          ) : (
            <FlagshipState
              compact
              variant="error"
              title={t('creator.errorTitle')}
              subtitle={errorMessage ?? undefined}
              actionLabel={t('creator.retry')}
              onAction={retry}
            />
          )
        ) : status === 'ready' ? (
          <>
            {isEmpty ? (
              <FlagshipState
                compact
                variant="empty"
                icon="bar-chart-outline"
                title={t('creator.empty')}
                subtitle={t('creator.emptyHint')}
              />
            ) : (
              summary && (
                <>
                  <CreatorAnalyticsHero
                    views={summary.summary.views}
                    heroThumbnail={item?.thumbnailUrl ?? null}
                  />
                  <Text style={[dashboardStyles.comparisonContext, { color: colors.textMuted }]}>
                    {formatDateRange(summary.range)} vs {formatDateRange(summary.comparisonRange)}
                  </Text>
                  <CreatorAnalyticsChart
                    data={chartData}
                    hasTimeline={timeline !== null}
                    accessibilitySummary={chartA11ySummary}
                  />
                  <ContentMetricRows summary={summary.summary} colors={colors} styles={styles} />
                </>
              )
            )}
            {canViewContent ? (
              <AnimatedPressable
                onPress={handleViewContent}
                style={styles.viewContentRow}
                accessibilityRole="button"
                accessibilityLabel={t('creator.viewContent')}
                hapticFeedback="light"
              >
                <Text style={[styles.viewContentLabel, { color: colors.textPrimary }]}>
                  {t('creator.viewContent')}
                </Text>
                <AppIcon
                  name="chevron-forward"
                  size={IconSize.xs}
                  color="textMuted"
                  decorative
                />
              </AnimatedPressable>
            ) : null}
          </>
        ) : null}
      </View>
    </BottomSheet>
  );
}

// ── Metric ledger with period deltas ────────────────────────────────
// The dashboard's flat metric-line grammar with the signed period change
// beside each value. Views is the hero's figure, so it is not repeated
// here — the same split the dashboard makes.
function ContentMetricRows({
  summary,
  colors,
  styles,
}: {
  summary: {
    engagementRate: MetricValue;
    profileVisits: MetricValue;
    productClicks: MetricValue;
    likes: MetricValue;
    saves: MetricValue;
    comments: MetricValue;
    shares: MetricValue;
  };
  colors: ReturnType<typeof useAppTheme>['colors'];
  styles: ReturnType<typeof createContentSheetStyles>;
}) {
  const rows: Array<{ label: string; value: string; changeRatio: number | null }> = [
    { label: 'Engagement rate', value: formatRate(summary.engagementRate.value), changeRatio: summary.engagementRate.changeRatio },
    { label: 'Profile visits', value: formatCount(summary.profileVisits.value), changeRatio: summary.profileVisits.changeRatio },
    { label: 'Product clicks', value: formatCount(summary.productClicks.value), changeRatio: summary.productClicks.changeRatio },
    { label: 'Likes', value: formatCount(summary.likes.value), changeRatio: summary.likes.changeRatio },
    { label: 'Saves', value: formatCount(summary.saves.value), changeRatio: summary.saves.changeRatio },
    { label: 'Comments', value: formatCount(summary.comments.value), changeRatio: summary.comments.changeRatio },
    { label: 'Shares', value: formatCount(summary.shares.value), changeRatio: summary.shares.changeRatio },
  ];

  return (
    <View style={{ marginTop: Space.md }}>
      {rows.map((row, i) => {
        const delta = formatDelta(row.changeRatio);
        const deltaColor =
          row.changeRatio == null || row.changeRatio === 0
            ? colors.textMuted
            : row.changeRatio > 0
              ? colors.successText
              : colors.dangerText;
        return (
          <View key={row.label}>
            {i > 0 ? <View style={styles.metricSeparator} /> : null}
            <View style={styles.metricRowContent}>
              <Text style={[styles.metricLabel, { color: colors.textSecondary }]} numberOfLines={1}>
                {row.label}
              </Text>
              <View style={styles.metricRight}>
                <Text style={[styles.metricValue, { color: colors.textPrimary }]}>
                  {row.value}
                </Text>
                {delta ? (
                  <Text style={[styles.metricDelta, { color: deltaColor }]}>
                    {delta}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

// ── Loading skeleton — the sheet's own silhouette ────────────────────
function SheetSkeleton({
  styles,
}: {
  styles: ReturnType<typeof createSkeletonStyles>;
}) {
  return (
    <View>
      <SkeletonLoader width="100%" height={140} borderRadius={Radius.md} />
      <View style={{ height: Space.sm }} />
      <SkeletonLoader width={180} height={12} />
      <View style={{ height: Space.lg }} />
      <SkeletonLoader width={80} height={14} />
      <View style={{ height: Space.sm }} />
      <SkeletonLoader width="100%" height={180} borderRadius={Radius.lg} />
      <View style={{ height: Space.lg }} />
      {Array.from({ length: 5 }).map((_, i) => (
        <View key={i} style={styles.skelMetricRow}>
          <SkeletonLoader width="40%" height={14} />
          <SkeletonLoader width={60} height={16} />
        </View>
      ))}
    </View>
  );
}