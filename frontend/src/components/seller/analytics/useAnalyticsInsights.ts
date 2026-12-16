import { useMemo, useCallback } from 'react';
import type { ThemeColors } from '../../../theme/ThemeContext';
import type { ListingApiItem } from '../../../services/listingsApi';
import type { SellerAnalytics, DailyBreakdownPoint, TopPerformerListing, NeedsAttentionListing } from '../../../services/commerceApi';
import type { ChartPoint, ChartSeries } from '../../charts';
import type { useFormattedPrice } from '../../../hooks/useFormattedPrice';
import type { MetricDimension, Period } from './useSellerAnalytics';
import { namespaceT } from '../../../i18n/i18n';
import { readerLocale } from '../../../utils/readerLocale';
import { useTaxonomy } from '../../../context/TaxonomyContext';
import { buildCategoryIndex, categoryDisplayName } from '../../../utils/categoryTree';

/**
 * Every sentence this hook produces comes from the `analytics` catalogue, and every date is written in
 * the locale the reader is reading in. Both were previously hardcoded here: `en-GB` for the axis labels
 * and period ranges (while the screen that consumes them formatted its own dates from `readerLocale()`),
 * and `£` for the chart peak and average (while the same screen formatted its money through
 * `formatFromFiat`). A seller in another language or another currency was reading two different
 * conventions inside one screen.
 */
const tt: ReturnType<typeof namespaceT> = (key, options) => namespaceT('analytics')(`seller.${key}`, options);

/** A calendar day as the reader would read it — the same convention the screen's own header uses. */
function formatDay(date: Date): string {
  return date.toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

interface Input {
 listings: ListingApiItem[]; selectedListingId: string | null; analytics: SellerAnalytics | null; period: Period; activeDimension: MetricDimension;
 dailyBreakdown: DailyBreakdownPoint[]; topPerformersData: TopPerformerListing[]; needsAttentionData: NeedsAttentionListing[]; colors: ThemeColors;
 formatFromFiat: ReturnType<typeof useFormattedPrice>['formatFromFiat'];
}
export function useAnalyticsInsights({ listings, selectedListingId, analytics, period, activeDimension, dailyBreakdown, topPerformersData, needsAttentionData, colors, formatFromFiat }: Input) {
  // The taxonomy the seller filed their items in. It is app-wide context, not a second fetch.
  const { categories: taxonomyCategories } = useTaxonomy();

  // ── Selected listing meta ──
  const currentListingItem = useMemo(() => {
    if (!selectedListingId) return null;
    return listings.find((l) => l.id === selectedListingId) ?? null;
  }, [listings, selectedListingId]);

  // ── Metric Calculations ──
  const heroLabel = useMemo(() => {
    if (!analytics) return tt('hero.revenue');
    if (analytics.netSalesGbpMinor != null && analytics.completeness === 'complete') {
      return tt('hero.netSales');
    }
    return tt('hero.revenue');
  }, [analytics]);

  const heroValue = useMemo<number | null>(() => {
    if (!analytics) return null;
    if (analytics.netSalesGbpMinor != null && analytics.completeness === 'complete') {
      return analytics.netSalesGbpMinor / 100;
    }
    return analytics.revenueGbpMinor / 100;
  }, [analytics]);

  const itemsSold = analytics?.itemsSold ?? null;
  const totalViews = analytics?.totalViews ?? null;
  const activeListings = analytics?.activeListings ?? null;
  const avgRating = analytics?.avgRating ?? null;
  const reviewCount = analytics?.reviewCount ?? 0;

  const avgOrderValue = useMemo<number | null>(() => {
    if (heroValue == null || itemsSold == null || itemsSold === 0) return null;
    return heroValue / itemsSold;
  }, [heroValue, itemsSold]);

  const conversionRate = useMemo<number | null>(() => {
    if (!analytics || totalViews == null || itemsSold == null) return null;
    return totalViews > 0 ? (itemsSold / totalViews) * 100 : null;
  }, [analytics, totalViews, itemsSold]);

  // ── Period-over-period deltas ──
  const deltaPct = useCallback((current: number, previous: number): number | null => {
    if (previous <= 0) return null;
    const pct = ((current - previous) / previous) * 100;
    return Math.min(Math.max(Math.round(pct * 10) / 10, -999), 999);
  }, []);

  const revenueDelta = useMemo(() => {
    if (!analytics?.comparison) return null;
    const useNet = analytics.netSalesGbpMinor != null;
    const current = useNet ? analytics.netSalesGbpMinor! : analytics.revenueGbpMinor;
    const previous = useNet
      ? analytics.comparison.netSalesGbpMinor ?? analytics.comparison.revenueGbpMinor
      : analytics.comparison.revenueGbpMinor;
    return deltaPct(current, previous);
  }, [analytics, deltaPct]);

  const itemsSoldDelta = useMemo(() => {
    if (!analytics?.comparison) return null;
    return deltaPct(analytics.itemsSold, analytics.comparison.itemsSold);
  }, [analytics, deltaPct]);

  const viewsDelta = useMemo(() => {
    if (!analytics?.comparison) return null;
    return deltaPct(analytics.totalViews, analytics.comparison.totalViews);
  }, [analytics, deltaPct]);

  // ── Traffic metric set (eBay Seller Hub → Performance → Traffic grammar) ──
  // Every figure below derives from aggregates the API already serves —
  // nothing is fabricated: impressions comes from the funnel (nullable by
  // contract), saves are our watcher analogue, and each delta uses the
  // previous equal-period `comparison` block.
  const totalSaves = analytics?.totalSaves ?? null;

  const savesDelta = useMemo(() => {
    if (!analytics?.comparison || totalSaves == null) return null;
    return deltaPct(totalSaves, analytics.comparison.totalSaves);
  }, [analytics, totalSaves, deltaPct]);

  const impressionsValue = analytics?.funnel?.impressions ?? null;
  const recommendationViews = analytics?.funnel?.recommendationViews ?? null;

  // Click-through rate — eBay glossary: how often listings surfaced to
  // buyers were clicked. Single population: views of recommendation-
  // surfaced listings ÷ recommendation impressions. The previous ratio
  // divided ALL views (every origin) by recommendation impressions — two
  // populations that do not nest, so the "rate" could exceed 100%. Null
  // (row suppressed) unless both sides of the same population are measured;
  // a zero numerator is a true zero and renders.
  const clickThroughRate = useMemo(() => {
    if (impressionsValue == null || impressionsValue <= 0 || recommendationViews == null) return null;
    return (recommendationViews / impressionsValue) * 100;
  }, [impressionsValue, recommendationViews]);

  // ── Traffic by source (migration 407 breakdown) ──
  // Fail-closed: the section exists only when the backend measured sources
  // (block present) AND at least one source has current-period views. A
  // source with no rows is absent from the payload, never a zero row.
  // `unsourcedViews` labels the NULL-source remainder — pre-migration rows
  // and clients predating capture — instead of letting the breakdown imply
  // it accounts for every view.
  const trafficSources = useMemo(() => {
    const block = analytics?.trafficBySource;
    if (!block || !Array.isArray(block.sources)) return null;
    const rows = block.sources
      .filter((s) => s.views > 0)
      .sort((a, b) => b.views - a.views);
    if (rows.length === 0) return null;
    return {
      rows,
      previousPeriodTracked: block.previousPeriodTracked === true,
      unsourcedViews: typeof block.unsourcedViews === 'number' ? block.unsourcedViews : 0,
    };
  }, [analytics]);

  // ── Followers (aggregate growth — never identities) ──
  // `lost` is null until a write path emits unfollow interactions; the row
  // renders the current count with in-window gained, and says nothing about
  // loss rather than asserting a fabricated zero.
  const followers = analytics?.followers ?? null;

  // ── Mid-funnel inquiries (buyer-initiated listing DMs) ──
  const inquiries = analytics?.inquiries ?? null;

  // Conversion delta — the prior-period rate is rebuilt from the comparison
  // block (sold ÷ views), then compared relative like the other deltas.
  const conversionDelta = useMemo(() => {
    if (!analytics?.comparison || conversionRate == null) return null;
    const prevViews = analytics.comparison.totalViews;
    if (prevViews <= 0) return null;
    const prevRate = (analytics.comparison.itemsSold / prevViews) * 100;
    return deltaPct(conversionRate, prevRate);
  }, [analytics, conversionRate, deltaPct]);

  // Sell-through — sold ÷ (sold + currently live). No prior snapshot of
  // live inventory exists, so this metric carries no delta.
  const sellThroughRate = useMemo(() => {
    if (itemsSold == null || activeListings == null) return null;
    const denominator = itemsSold + activeListings;
    return denominator > 0 ? (itemsSold / denominator) * 100 : null;
  }, [itemsSold, activeListings]);

  const prevRevenueGbp = useMemo(() => {
    if (!analytics?.comparison) return null;
    const val = analytics.comparison.netSalesGbpMinor ?? analytics.comparison.revenueGbpMinor;
    return val != null ? val / 100 : null;
  }, [analytics]);

  const periodDays = useMemo(() => {
    if (typeof period === 'string') {
      return period === '7d' ? 7 : period === '90d' ? 90 : 30;
    }
    const start = new Date(period.startDate + 'T00:00:00.000Z');
    const end = new Date(period.endDate + 'T00:00:00.000Z');
    return Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
  }, [period]);

  const periodLabel = useMemo(() => {
    if (typeof period === 'string') {
      return tt('period.days', { days: periodDays });
    }
    const start = new Date(period.startDate + 'T00:00:00.000Z');
    const end = new Date(period.endDate + 'T00:00:00.000Z');
    return tt('range.between', { start: formatDay(start), end: formatDay(end) });
  }, [period, periodDays]);

  // Comparison basis label — eBay's "vs. prior N days" grammar. Presets name
  // the window; custom ranges shift back by their own length, matching the
  // API contract that `comparison` is the previous equal-length period.
  const comparisonLabel = useMemo(() => {
    if (typeof period === 'string') {
      return tt('comparison.priorPeriod', { period: periodLabel });
    }
    const priorEnd = new Date(period.startDate + 'T00:00:00.000Z');
    priorEnd.setUTCDate(priorEnd.getUTCDate() - 1);
    const priorStart = new Date(priorEnd);
    priorStart.setUTCDate(priorStart.getUTCDate() - (periodDays - 1));
    return tt('comparison.priorRange', {
      range: tt('range.between', { start: formatDay(priorStart), end: formatDay(priorEnd) }),
    });
  }, [period, periodLabel, periodDays]);

  const formatDayLabel = (date: string): string => {
    const d = new Date(`${date}T00:00:00`);
    return isNaN(d.getTime()) ? date : formatDay(d);
  };

  // ── Multi-Dimension Chart Data ──
  const dimensionChartData = useMemo(() => {
    if (!analytics?.trend?.current || analytics.trend.current.length === 0) {
      return { currentPoints: [], prevPoints: [], peakText: null, avgText: null, valueFormat: (v: number) => String(v) };
    }

    const hasDaily = dailyBreakdown.length > 0;
    const dailyMap = new Map<string, DailyBreakdownPoint>(dailyBreakdown.map((d) => [d.date, d]));

    let currentPoints: ChartPoint[] = [];
    let prevPoints: ChartPoint[] = [];
    let peakText: string | null = null;
    let avgText: string | null = null;
    let valueFormat: (v: number) => string = (v) => String(Math.round(v));

    if (activeDimension === 'sales') {
      // No zero-clamp: a net series can hold a day whose refunds exceed its
      // gross, and that day is negative — the BarChart draws it below the
      // zero line. Clamping here would quietly rewrite a measured value
      // into a fabricated zero and break the chart↔hero sum agreement.
      currentPoints = analytics.trend.current.map((d) => ({
        x: formatDayLabel(d.date),
        y: Math.round(d.value / 100),
      }));
      prevPoints = (analytics.trend.previous ?? []).map((d) => ({
        x: formatDayLabel(d.date),
        y: Math.round(d.value / 100),
      }));
      valueFormat = (v) => formatFromFiat(Math.round(v), 'GBP', { displayMode: 'fiat' });

      const maxPoint = currentPoints.reduce((max, p) => (p.y > max.y ? p : max), { x: '', y: 0 });
      if (maxPoint.y > 0) {
        // The unit comes from the chart's own title, so this annotation carries no count noun — the
        // peak of a money series is a money amount, formatted as this reader reads money.
        peakText = tt('chart.peak', {
          value: formatFromFiat(maxPoint.y, 'GBP', { displayMode: 'fiat' }),
          date: maxPoint.x,
        });
      }
      if (heroValue != null && heroValue > 0) {
        avgText = tt('chart.avgPerDay', {
          value: formatFromFiat(Math.round(heroValue / periodDays), 'GBP', { displayMode: 'fiat' }),
        });
      }
    } else if (activeDimension === 'orders') {
      if (!hasDaily) {
        return { currentPoints: [], prevPoints: [], peakText: null, avgText: null, valueFormat: (v: number) => String(Math.round(v)) };
      }
      currentPoints = dailyBreakdown.map((d) => ({
        x: formatDayLabel(d.date),
        y: d.sales,
      }));
      valueFormat = (v) => `${Math.round(v)}`;
      const maxPoint = currentPoints.reduce((max, p) => (p.y > max.y ? p : max), { x: '', y: 0 });
      if (maxPoint.y > 0) {
        peakText = tt('chart.peak', { value: Math.round(maxPoint.y), date: maxPoint.x });
      }
      if (itemsSold != null && itemsSold > 0) {
        avgText = tt('chart.avgPerDay', { value: (itemsSold / periodDays).toFixed(1) });
      }
    } else if (activeDimension === 'views') {
      if (!hasDaily) {
        return { currentPoints: [], prevPoints: [], peakText: null, avgText: null, valueFormat: (v: number) => String(Math.round(v)) };
      }
      currentPoints = dailyBreakdown.map((d) => ({
        x: formatDayLabel(d.date),
        y: d.views,
      }));
      valueFormat = (v) => `${Math.round(v)}`;
      const maxPoint = currentPoints.reduce((max, p) => (p.y > max.y ? p : max), { x: '', y: 0 });
      if (maxPoint.y > 0) {
        peakText = tt('chart.peak', { value: Math.round(maxPoint.y), date: maxPoint.x });
      }
      if (totalViews != null && totalViews > 0) {
        avgText = tt('chart.avgPerDay', { value: Math.round(totalViews / periodDays) });
      }
    } else if (activeDimension === 'conversion') {
      if (!hasDaily) {
        return { currentPoints: [], prevPoints: [], peakText: null, avgText: null, valueFormat: (v: number) => `${v.toFixed(1)}%` };
      }
      currentPoints = analytics.trend.current.map((d) => {
        const dailyItem = dailyMap.get(d.date);
        if (!dailyItem) return { x: formatDayLabel(d.date), y: 0 };
        const dayViews = dailyItem.views;
        const dayOrders = dailyItem.sales;
        const rate = dayViews > 0 ? (dayOrders / dayViews) * 100 : 0;
        return {
          x: formatDayLabel(d.date),
          y: Math.min(100, Math.round(rate * 10) / 10),
        };
      });
      valueFormat = (v) => `${v.toFixed(1)}%`;
      if (conversionRate != null) {
        peakText = tt('chart.storeAverage', { value: `${conversionRate.toFixed(1)}%` });
        avgText = tt('basis.conversion', { sold: itemsSold ?? 0, views: totalViews ?? 0 });
      }
    }

    return { currentPoints, prevPoints, peakText, avgText, valueFormat };
  }, [analytics, dailyBreakdown, activeDimension, periodDays, heroValue, itemsSold, totalViews, conversionRate, formatFromFiat]);

  const chartSeries = useMemo<ChartSeries[]>(() => {
    if (dimensionChartData.currentPoints.length === 0) return [];
    return [
      { label: tt('legend.thisPeriod', { period: periodLabel }), color: colors.brand, data: dimensionChartData.currentPoints },
      ...(dimensionChartData.prevPoints.length > 0
        ? [{ label: tt('legend.previousPeriod', { period: periodLabel }), color: colors.textMuted, data: dimensionChartData.prevPoints }]
        : []),
    ];
  }, [dimensionChartData, periodLabel, colors]);

  // ── Sales sparkline (hero) — the daily trend values the hero's chart
  // draws: net of refunds and fees when the ledger is complete, gross on
  // the fallback (the payload's trend.metric states which). Y values only,
  // in major units — negatives kept, never clamped; empty when no daily
  // data exists (never fabricated).
  const salesSparklineValues = useMemo<number[]>(() => {
    const trend = analytics?.trend?.current;
    if (!trend || trend.length === 0) return [];
    return trend.map((d) => Math.round(d.value / 100));
  }, [analytics]);

  // ── Category & Portfolio Mix ──
  const categoryIndex = useMemo(() => buildCategoryIndex(taxonomyCategories), [taxonomyCategories]);

  // ── Category positioning ("how you compare") ──
  // Fail-closed: the row exists only when the backend served a benchmark
  // that cleared the anonymity floor. The category is labelled through the
  // same taxonomy the category mix uses — a token the taxonomy does not
  // carry renders as filed, never blank. The seller's own medians stay
  // null until they have sales in the category; the row then states the
  // market alone rather than inventing a comparison.
  const categoryPosition = useMemo(() => {
    const block = analytics?.categoryBenchmark;
    if (!block) return null;
    return {
      ...block,
      label: categoryDisplayName(categoryIndex, block.category) ?? block.category,
    };
  }, [analytics, categoryIndex]);
  const categoryMix = useMemo(() => {
    if (listings.length === 0) return [];
    // Grouping stays on the value the listing actually stores. Two filings that happen to display
    // the same word are still two filings, and merging their totals would make the mix disagree
    // with the seller's own listings.
    const map = new Map<string, { count: number; totalGbp: number }>();
    let totalStoreValue = 0;
    for (const item of listings) {
      const token = item.category?.trim() ?? '';
      const price = item.priceGbp || 0;
      totalStoreValue += price;
      const existing = map.get(token) || { count: 0, totalGbp: 0 };
      map.set(token, { count: existing.count + 1, totalGbp: existing.totalGbp + price });
    }
    // A listing's category is a taxonomy row the seller chose. Reading `women-shoes` back to them
    // is reading a seller their own database, so the mix is labelled with the name they filed the
    // item under — qualified by its parent where that name is shared, so two slices of one
    // seller's store never print the same word. A token the taxonomy does not carry is shown
    // exactly as it was stored, and a listing with no category is labelled rather than left blank.
    const grouped = Array.from(map.entries()).map(([token, stats]) => ({
      token,
      label: categoryDisplayName(categoryIndex, token) ?? tt('portfolio.uncategorized'),
      count: stats.count,
      totalGbp: stats.totalGbp,
    }));
    const colorPalette = [colors.brand, colors.textSecondary, colors.textMuted, colors.successText];
    return grouped
      .map(({ token, label, ...stats }, i) => ({
        category: token,
        label,
        count: stats.count,
        totalGbp: stats.totalGbp,
        pct: totalStoreValue > 0 ? Math.round((stats.totalGbp / totalStoreValue) * 100) : 0,
        color: colorPalette[i % colorPalette.length],
      }))
      .sort((a, b) => b.totalGbp - a.totalGbp);
  }, [listings, colors, categoryIndex]);

  // ── Conversion Funnel Pipeline ──
  const funnelPipeline = useMemo(() => {
    if (!analytics?.funnel) return null;
    const f = analytics.funnel;
    const stages: { id: string; label: string; value: number | null }[] = [
      { id: 'impressions', label: tt('funnel.impressions'), value: f.impressions },
      { id: 'views', label: tt('funnel.views'), value: f.views },
      { id: 'saves', label: tt('funnel.saves'), value: f.saves },
      { id: 'offers', label: tt('funnel.offers'), value: f.offers },
      { id: 'purchases', label: tt('funnel.purchases'), value: f.purchases },
    ];
    return { stages };
  }, [analytics]);

  // ── Enriched Top Performers ──
  const topPerformers = useMemo(() => {
    const listingMap = new Map(listings.map((l) => [l.id, l]));
    return topPerformersData.map((t) => {
      const listing = listingMap.get(t.id);
      return {
        id: t.id,
        title: t.title,
        price: t.priceGbpMinor / 100,
        views: t.viewsCount,
        likes: t.likesCount,
        status: t.status,
        imageUrl: listing?.imageUrl ?? listing?.images?.[0] ?? null,
      };
    });
  }, [listings, topPerformersData]);

  // ── Enriched Needs Attention ──
  const needsAttention = useMemo(() => {
    const listingMap = new Map(listings.map((l) => [l.id, l]));
    return needsAttentionData.map((a) => {
      const listing = listingMap.get(a.listingId);
      return {
        id: a.listingId,
        title: a.title,
        price: a.priceGbp,
        views: a.views,
        likes: a.likes,
        offers: a.offerCount,
        status: a.status,
        reason: a.reason,
        imageUrl: a.coverImageUrl ?? listing?.imageUrl ?? listing?.images?.[0] ?? null,
      };
    });
  }, [listings, needsAttentionData]);


  // ── Funnel Bottleneck & Conversion Levers (Shopify 2026 Mobile Model) ──
  const funnelBottleneck = useMemo<{
    stageFrom: string;
    stageTo: string;
    dropOffPct: number;
    recommendation: string;
  } | null>(() => {
    if (!funnelPipeline || funnelPipeline.stages.length < 2) return null;
    let maxDrop = -1;
    let result: { stageFrom: string; stageTo: string; dropOffPct: number; recommendation: string } | null = null;
    for (let i = 1; i < funnelPipeline.stages.length; i++) {
      const prev = funnelPipeline.stages[i - 1].value;
      const curr = funnelPipeline.stages[i].value;
      // A null stage is "unavailable", not zero — never compute a drop-off
      // against a stage the backend could not measure.
      if (prev != null && curr != null && prev > 0) {
        const dropPct = Math.round(((prev - curr) / prev) * 100);
        if (dropPct > maxDrop && dropPct > 30) {
          maxDrop = dropPct;
          const recs: Record<string, string> = {
            views: tt('lever.views'),
            saves: tt('lever.saves'),
            offers: tt('lever.offers'),
            purchases: tt('lever.purchases'),
          };
          result = {
            stageFrom: funnelPipeline.stages[i - 1].label,
            stageTo: funnelPipeline.stages[i].label,
            dropOffPct: dropPct,
            recommendation: recs[funnelPipeline.stages[i].id] ?? tt('lever.general'),
          };
        }
      }
    }
    return result;
  }, [funnelPipeline]);

  const aovValue = analytics?.aovGbpMinor != null ? analytics.aovGbpMinor / 100 : avgOrderValue;
  const repeatBuyerRate = analytics?.repeatBuyerPct ?? null;

 return { currentListingItem, heroLabel, heroValue, itemsSold, totalViews, activeListings, avgRating, reviewCount, avgOrderValue, aovValue, repeatBuyerRate, conversionRate, funnelBottleneck, deltaPct, revenueDelta, itemsSoldDelta, viewsDelta, totalSaves, savesDelta, impressionsValue, clickThroughRate, conversionDelta, sellThroughRate, comparisonLabel, prevRevenueGbp, periodDays, periodLabel, dimensionChartData, chartSeries, salesSparklineValues, categoryMix, categoryPosition, funnelPipeline, topPerformers, needsAttention, trafficSources, followers, inquiries };
}
