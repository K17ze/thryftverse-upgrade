import React, { useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Platform,
  UIManager } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { useNavigation } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { Space } from '../theme/designTokens';
import { RootStackParamList } from '../navigation/types';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { EmptyState } from '../components/EmptyState';
import { OfflineBanner } from '../components/OfflineBanner';
import { useConnectivity } from '../hooks/useConnectivity';
import { useHaptic } from '../hooks/useHaptic';
import { useA11yAudit } from '../hooks/useA11yAudit';
import type { ContentRankingItem } from '../services/creatorAnalyticsApi';
import {
  useCreatorAnalyticsDashboard,
  useCreatorPayout } from '../hooks/creatoranalytics';
import { IconSize } from '../theme/iconTokens';
import {
  CreatorAnalyticsPeriodSelector,
  CreatorAnalyticsFreshnessStrip,
  CreatorAnalyticsHero,
  CreatorAnalyticsAudience,
  CreatorAnalyticsMetrics,
  CreatorAnalyticsChart,
  CreatorAnalyticsTopContent,
  CreatorContentAnalyticsSheet,
  CreatorAnalyticsEarnings,
  CreatorAnalyticsSkeleton,
  createCreatorAnalyticsStyles,
  formatDateRange } from '../components/creatoranalytics';

type NavT = NativeStackNavigationProp<RootStackParamList>;

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// Backend sends machine tokens (dimension 'audience', reason
// 'insufficient_data') — translate at the render layer, never leak raw
// internal vocabulary into product copy.
const SUPPRESSED_DIMENSION_LABELS: Record<string, string> = {
  audience: 'Audience',
};
const SUPPRESSED_REASON_LABELS: Record<string, string> = {
  insufficient_data: 'hidden until you have more data',
};

// ── Main screen ───────────────────────────────────────────────────────
export default function CreatorAnalyticsDashboardScreen() {
  const a11yRef = useRef<any>(null);
  useA11yAudit(a11yRef, 'CreatorAnalyticsDashboardScreen');
  const { colors } = useAppTheme();
  const navigation = useNavigation<NavT>();
  const haptic = useHaptic();
  const { isOffline } = useConnectivity();

  const styles = useMemo(() => createCreatorAnalyticsStyles(colors), [colors]);

  const {
    period,
    summary,
    timeline,
    ranking,
    earnings,
    isLoading,
    isRefreshing,
    partialError,
    fatalError,
    isStalePeriodData,
    isEmpty,
    chartData,
    chartA11ySummary,
    heroThumbnail,
    load,
    onRefresh,
    onSelectPeriod,
    setEarnings } = useCreatorAnalyticsDashboard();

  const { isPayoutLoading, payoutError, onPayout } = useCreatorPayout(setEarnings);

  // The content whose per-content insights sheet is open (null = closed).
  const [contentItem, setContentItem] = useState<ContentRankingItem | null>(null);

  const onPressContentItem = (item: ContentRankingItem) => {
    // Tapping a ranked item opens its insights sheet. Navigation to the
    // content itself lives inside the sheet as its secondary action —
    // the capability is preserved, not lost.
    setContentItem(item);
  };

  // The sheet's secondary action — the dashboard's original row navigation.
  // Closes the sheet first: the reader asked to go see the content, and a
  // sheet left open over the pushed screen would strand it.
  const onViewContent = (item: ContentRankingItem) => {
    setContentItem(null);
    if (item.contentType === 'look') {
      navigation.navigate('LookDetail', { lookId: item.contentId });
    } else if (item.contentType === 'poster') {
      navigation.navigate('PosterViewer', { storyId: item.contentId });
    }
  };

  // ── Period selector: hairline tabs ──────────────────────────────────
  const periodSelector = (
    <CreatorAnalyticsPeriodSelector period={period} onSelectPeriod={onSelectPeriod} />
  );

  // ── Loading state ───────────────────────────────────────────────────
  if (isLoading) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title="Analytics"
            onBack={() => navigation.goBack()}
            rightAction={periodSelector}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: Space.md, paddingTop: Space.md }}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          <CreatorAnalyticsSkeleton />
        </ScrollView>
      </FlagshipScreen>
    );
  }

  // ── Fatal error state ───────────────────────────────────────────────
  if (fatalError && !summary) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title="Analytics"
            onBack={() => navigation.goBack()}
            rightAction={periodSelector}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: Space.md, paddingTop: Space.md }}
      >
        {isOffline ? <OfflineBanner onRetry={() => load(period)} /> : null}
        <FlagshipState
          variant="error"
          title="Couldn't load analytics"
          subtitle={isOffline ? undefined : fatalError}
          actionLabel={isOffline ? undefined : 'Retry'}
          onAction={isOffline ? undefined : () => { haptic.light(); load(period); }}
        />
      </FlagshipScreen>
    );
  }

  // ── Empty state ─────────────────────────────────────────────────────
  if (isEmpty) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title="Analytics"
            onBack={() => navigation.goBack()}
            rightAction={periodSelector}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: Space.md, paddingTop: Space.md }}
      >
        {isOffline ? <OfflineBanner onRetry={() => load(period)} /> : null}
        <EmptyState
          icon="bar-chart-outline"
          title="No analytics data yet"
          subtitle="Publish content to see insights."
          ctaLabel="Create content"
          onCtaPress={() => { haptic.light(); navigation.navigate('CreatorStudio', { type: 'poster', openEntry: true }); }}
        />
      </FlagshipScreen>
    );
  }

  // ── Populated state ─────────────────────────────────────────────────
  const currentSummary = summary;
  if (!currentSummary) return null;

  const s = currentSummary.summary;

  return (
    <>
    <FlagshipScreen
      ref={a11yRef}
      header={
        <FlagshipHeader
          title="Analytics"
          onBack={() => navigation.goBack()}
          rightAction={periodSelector}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      {isOffline ? (
        <View style={styles.bannerWrap}>
          <OfflineBanner onRetry={() => load(period)} />
        </View>
      ) : null}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <AppRefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={colors.brand} />
        }
      >
        {/* ── 1. DATA FRESHNESS ────────────────────────────────────── */}
        <CreatorAnalyticsFreshnessStrip summary={summary} />

        {isStalePeriodData ? (
          <View style={[styles.partialBanner, { backgroundColor: colors.surfaceAlt }]}>
            <Text style={[styles.partialText, { color: colors.textMuted }]}>
              Showing previous period · updating…
            </Text>
          </View>
        ) : null}

        {/* ── 2. PERFORMANCE HERO — media-anchored ─────────────────── */}
        <CreatorAnalyticsHero views={s.views} heroThumbnail={heroThumbnail} />

        {/* ── 3. COMPARISON CONTEXT — single line, not per-metric ──── */}
        <Text style={[styles.comparisonContext, { color: colors.textMuted }]}>
          {formatDateRange(currentSummary.range)} vs {formatDateRange(currentSummary.comparisonRange)}
        </Text>

        {/* ── 4. AUDIENCE — real split, or the suppressed callout ──────
            Mutually exclusive: the split renders only when the backend
            served real data; the callout covers the suppressed case and
            disappears ONLY when the split renders — never both, never
            neither silently. */}
        {currentSummary.audience ? (
          <CreatorAnalyticsAudience audience={currentSummary.audience} />
        ) : currentSummary.suppressedDimensions.length > 0 ? (
          <View style={styles.suppressedCallout}>
            <AppIcon concept="info" size={IconSize.xs} color="textMuted" decorative />
            <Text style={[styles.suppressedText, { color: colors.textMuted }]}>
              {currentSummary.suppressedDimensions
                .map((d) => `${SUPPRESSED_DIMENSION_LABELS[d.dimension] ?? d.dimension} ${SUPPRESSED_REASON_LABELS[d.reason] ?? 'unavailable'}`)
                .join(' · ')}
            </Text>
          </View>
        ) : null}

        {/* ── 5. SECONDARY METRICS — flat lines, no cards ──────────── */}
        <CreatorAnalyticsMetrics summary={s} />

        {/* ── 6. PARTIAL ERROR BANNER ──────────────────────────────── */}
        {partialError ? (
          <View style={[styles.partialBanner, { backgroundColor: colors.warningSubtle }]}>
            <AppIcon concept="error" size="xs" color="warningText" decorative />
            <Text style={[styles.partialText, { color: colors.textSecondary }]}>
              {partialError}
            </Text>
          </View>
        ) : null}

        {/* ── 7. TREND CHART ───────────────────────────────────────── */}
        <CreatorAnalyticsChart
          data={chartData}
          hasTimeline={timeline !== null}
          accessibilitySummary={chartA11ySummary}
        />

        {/* ── 8. TOP CONTENT — real thumbnails as colour ───────────── */}
        <CreatorAnalyticsTopContent ranking={ranking} onPressItem={onPressContentItem} />

        {/* ── 9. EARNINGS — flat ledger, not a dashboard card ──────── */}
        <CreatorAnalyticsEarnings
          earnings={earnings}
          isPayoutLoading={isPayoutLoading}
          isOffline={isOffline}
          payoutError={payoutError}
          onPayout={onPayout}
        />

        {/* ── 10. DATA FRESHNESS FOOTER ────────────────────────────── */}
        <View style={styles.footer}>
          <Text style={[styles.footerText, { color: colors.textMuted }]}>
            {`Updated ${new Date(currentSummary.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
          </Text>
        </View>

        <View style={{ height: Space.xl }} />
      </ScrollView>
    </FlagshipScreen>
      {/* The per-content insights sheet — a sibling of the screen shell so
          its backdrop covers the full surface, header included: the period
          selector behind it must not stay live under an open sheet. */}
      <CreatorContentAnalyticsSheet
        item={contentItem}
        period={period}
        onDismiss={() => setContentItem(null)}
        onViewContent={onViewContent}
      />
    </>
  );
}
