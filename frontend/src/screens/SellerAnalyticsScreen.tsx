import React, { useCallback, useRef, useState } from 'react';
import { View, Text, ScrollView, Pressable } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { Space, Radius, Control, HitSlop } from '../theme/designTokens';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { EmptyState } from '../components/EmptyState';
import { OfflineBanner } from '../components/OfflineBanner';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { haptics } from '../utils/haptics';
import { useSellerAnalytics, type Period } from '../components/seller/analytics/useSellerAnalytics';
import { AnalyticsDateRangeSheet } from '../components/seller/analytics/AnalyticsDateRangeSheet';
import { ListingAnalyticsDetail } from '../components/seller/analytics/ListingAnalyticsDetail';
import { AnalyticsOverview } from '../components/seller/analytics/AnalyticsOverview';
import { AnalyticsPortfolio } from '../components/seller/analytics/AnalyticsPortfolio';
import { AnalyticsListings } from '../components/seller/analytics/AnalyticsListings';
import { AnalyticsListingScope } from '../components/seller/analytics/AnalyticsListingScope';
import { readerLocale } from '../utils/readerLocale';
import { IconSize } from '../theme/iconTokens';
import { namespaceT } from '../i18n/i18n';
export type { MetricDimension, ChartViewMode } from '../components/seller/analytics/useSellerAnalytics';

const tt: ReturnType<typeof namespaceT> = (key, options) => namespaceT('analytics')(`seller.${key}`, options);
/** Same vocabulary as the inventory ledger: the same absence, described the same way. */
const iv: ReturnType<typeof namespaceT> = (key) => namespaceT('inventory')(key);
const ct: ReturnType<typeof namespaceT> = (key) => namespaceT('common')(`buttons.${key}`);

const PRESET_OPTIONS: { key: '7d' | '30d' | '90d'; days: number }[] = [
  { key: '7d', days: 7 },
  { key: '30d', days: 30 },
  { key: '90d', days: 90 },
];

function isCustomPeriod(period: Period): period is { startDate: string; endDate: string } {
  return typeof period !== 'string';
}

function formatCustomRangeLabel(period: { startDate: string; endDate: string }): string {
  const start = new Date(period.startDate + 'T00:00:00.000Z');
  const end = new Date(period.endDate + 'T00:00:00.000Z');
  const fmt = (d: Date) => d.toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return tt('range.between', { start: fmt(start), end: fmt(end) });
}


export default function SellerAnalyticsScreen() {
 const model = useSellerAnalytics();
 const { a11yRef, styles, colors, navigation, selectedListingId, isLoading, isError, refreshFailed, hasZeroListings, load, isOffline, onRefresh, partialError, isStalePeriodData, isRefreshing, period, setPeriod, handleListingSelect, listings } = model;
 const [isRangeSheetVisible, setRangeSheetVisible] = useState(false);
 const customTriggerRef = useRef<View>(null);

 // Funnel bottleneck → needs-attention rail. The insight card scrolls the
 // reader to the listings it is about — measured position, no fabricated
 // navigation target.
 const analyticsScrollRef = useRef<ScrollView>(null);
 const listingsSectionYRef = useRef(0);
 const handleSeeAttentionListings = useCallback(() => {
   haptics.selection();
   analyticsScrollRef.current?.scrollTo({ y: Math.max(0, listingsSectionYRef.current - Space.md), animated: true });
 }, []);

 const isCustom = isCustomPeriod(period);
  // ── Loading state ──
  if (isLoading) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={selectedListingId ? tt('listingTitle') : tt('title')} onBack={() => navigation.goBack()} />}
      >
        <View style={styles.scrollContent}>
          <View style={styles.periodRowSkeleton}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={[styles.skeletonBlock, { width: 48, height: 20 }]} />
            ))}
          </View>
          <View style={{ height: Space.md }} />
          <View style={[styles.skeletonBlock, { width: 120, height: 16 }]} />
          <View style={{ height: Space.xs }} />
          <View style={[styles.skeletonBlock, { width: 180, height: 32 }]} />
          <View style={{ height: Space.lg }} />
          <View style={[styles.skeletonBlock, { height: 210, borderRadius: Radius.md }]} />
          <View style={{ height: Space.lg }} />
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={styles.skeletonKpiRow}>
              <View style={[styles.skeletonBlock, { width: '35%', height: 16 }]} />
              <View style={{ flex: 1 }} />
              <View style={[styles.skeletonBlock, { width: 72, height: 16 }]} />
            </View>
          ))}
        </View>
      </FlagshipScreen>
    );
  }

  // ── Error state ──
  if (isError && listings.length === 0) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={selectedListingId ? tt('listingTitle') : tt('title')} onBack={() => navigation.goBack()} />}
      >
        <EmptyState
          icon="cloud-offline-outline"
          iconColor={colors.dangerText}
          title={tt('loadErrorTitle')}
          subtitle={tt('loadErrorSubtitle')}
          ctaLabel={ct('retry')}
          onCtaPress={() => void load()}
        />
      </FlagshipScreen>
    );
  }

  // ── Empty state: 0 listings ──
  if (hasZeroListings) {
    return (
      <FlagshipScreen
        ref={a11yRef}
        header={<FlagshipHeader title={tt('title')} onBack={() => navigation.goBack()} />}
      >
        <EmptyState
          icon="analytics"
          title={iv('emptyTitle')}
          subtitle={iv('emptySubtitle')}
          ctaLabel={iv('emptyCta')}
          onCtaPress={() => navigation.navigate('Sell')}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      ref={a11yRef}
      header={
        <FlagshipHeader
          title={selectedListingId ? tt('listingTitle') : tt('title')}
          onBack={() => navigation.goBack()}
          rightAction={
            selectedListingId ? (
              <Pressable
                onPress={() => handleListingSelect(null)}
                style={styles.clearScopeButton}
                accessibilityRole="button"
                accessibilityLabel={tt('a11y.storeOverview')}
                accessibilityHint={tt('a11y.storeOverviewHint')}
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
              >
                <Text style={[styles.clearScopeText, { color: colors.brand }]}>{tt('scope.storeOverviewLabel')}</Text>
              </Pressable>
            ) : undefined
          }
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      {isOffline ? <OfflineBanner onRetry={() => void onRefresh()} /> : null}

      {/* A failed refresh over retained figures degrades to this screen's own
          advisory row — the last-good numbers stay, never a swapped-out
          dashboard (useSellerAnalytics' refreshFailed channel — the
          useWalletData split). */}
      {refreshFailed ? (
        <View style={[styles.partialBanner, { borderBottomColor: colors.border }]}>
          <Text style={[styles.partialBannerText, { color: colors.textMuted }]}>
            {tt('refreshFailed')}
          </Text>
        </View>
      ) : partialError ? (
        <View style={[styles.partialBanner, { borderBottomColor: colors.border }]}>
          <Text style={[styles.partialBannerText, { color: colors.textMuted }]}>
            {tt('partial.loadFailed')}
          </Text>
        </View>
      ) : isStalePeriodData ? (
        <View style={[styles.partialBanner, { borderBottomColor: colors.border }]}>
          <Text style={[styles.partialBannerText, { color: colors.textMuted }]}>
            {tt('partial.stalePeriod')}
          </Text>
        </View>
      ) : null}

      <ScrollView
        ref={analyticsScrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<AppRefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={colors.brand} />}
      >
        {/* ── Period selector — hairline tabs with custom range ── */}
        <View style={styles.periodRow}>
          {PRESET_OPTIONS.map((opt) => {
            const isActive = period === opt.key;
            // The tab is deliberately compact; the announced label is not. A screen reader
            // must never have to read "7d" as a word.
            const shortLabel = tt('period.shortDays', { days: opt.days });
            const spokenLabel = tt('period.days', { days: opt.days });
            return (
              <AnimatedPressable
                key={opt.key}
                style={styles.periodTab}
                onPress={() => {
                  haptics.tap();
                  setPeriod(opt.key);
                }}
                accessibilityRole="button"
                accessibilityLabel={tt('a11y.periodPreset', { label: spokenLabel })}
                accessibilityHint={tt('a11y.periodPresetHint', { label: spokenLabel })}
                accessibilityState={{ selected: isActive }}
                hitSlop={HitSlop.around(IconSize.lg)}
              >
                <Text
                  style={[
                    styles.periodTabText,
                    { color: isActive ? colors.textPrimary : colors.textMuted },
                  ]}
                >
                  {shortLabel}
                </Text>
                {isActive ? (
                  <View style={[styles.periodTabIndicator, { backgroundColor: colors.textPrimary }]} />
                ) : null}
              </AnimatedPressable>
            );
          })}
          <View ref={customTriggerRef} collapsable={false}>
            <AnimatedPressable
              style={styles.periodTab}
              onPress={() => {
                haptics.tap();
                setRangeSheetVisible(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={tt('a11y.customRange')}
              accessibilityHint={tt('a11y.customRangeHint')}
              accessibilityState={{ selected: isCustom }}
              hitSlop={HitSlop.around(IconSize.lg)}
            >
              <Text
                style={[
                  styles.periodTabText,
                  { color: isCustom ? colors.textPrimary : colors.textMuted },
                ]}
              >
                {tt('range.customLabel')}
              </Text>
              {isCustom ? (
                <View style={[styles.periodTabIndicator, { backgroundColor: colors.textPrimary }]} />
              ) : null}
            </AnimatedPressable>
          </View>
        </View>

        {/* Active custom range label — shown only when a custom range is applied */}
        {isCustom ? (
          <Text
            style={[styles.customRangeLabel, { color: colors.textMuted }]}
            accessibilityLabel={tt('a11y.customRangeApplied', { range: formatCustomRangeLabel(period) })}
            accessibilityHint={tt('a11y.customRangeAppliedHint')}
          >
            {formatCustomRangeLabel(period)}
          </Text>
        ) : null}

        {/* ========================================================================= */}
        {/* VIEW A: SPECIFIC LISTING DEEP-DIVE                                        */}
        {/* ========================================================================= */}
        {selectedListingId ? (
<ListingAnalyticsDetail model={model} />
        ) : (
          <>
            <AnalyticsOverview model={model} />
            <AnalyticsPortfolio model={model} onSeeAttentionListings={handleSeeAttentionListings} />
            <View onLayout={(e) => { listingsSectionYRef.current = e.nativeEvent.layout.y; }}>
              <AnalyticsListings model={model} />
            </View>
            <AnalyticsListingScope model={model} />
          </>
        )}
      </ScrollView>

      {/* ── Custom Date Range Bottom Sheet ── */}
      <AnalyticsDateRangeSheet
        visible={isRangeSheetVisible}
        onDismiss={() => setRangeSheetVisible(false)}
        onApply={(startDate, endDate) => {
          setPeriod({ startDate, endDate });
        }}
        initialStartDate={isCustom ? period.startDate : undefined}
        initialEndDate={isCustom ? period.endDate : undefined}
        triggerRef={customTriggerRef as React.RefObject<View>}
      />
    </FlagshipScreen>
  );
}
