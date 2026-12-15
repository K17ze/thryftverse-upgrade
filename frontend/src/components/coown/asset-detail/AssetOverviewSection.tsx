import React from 'react';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Control, FontFamily, HitSlop, PressScale, Space } from '../../../theme/designTokens';;
import { TypographyV2, MAX_FONT_SCALE } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { formatCoOwnGbp, formatRatePercent, percentNumberToRatio } from '../../../utils/currency';
import { fetchCoOwnPriceHistory, type MarketCoOwnAsset, type PriceCandle } from '../../../services/marketApi';
import { CoOwnCandleChart, type CoOwnCandleRange, type CoOwnChartType } from '../';
import { CommerceDetailFactRow } from '../../commerce/detail/CommerceDetailFactRow';
import { CoOwnDossierRibbon } from './CoOwnDossierRibbon';
import type { AssetLifecycleState, CandleDataPoint } from './types';
import { readerLocale } from '../../../utils/readerLocale';
import { withPriceHistoryDeadline } from './priceHistoryDeadline';
import type { CandleWindow } from '../candleTimeAxis';

export interface AssetOverviewSectionProps {
  asset: MarketCoOwnAsset;
  /** Embedded candles from the asset response — valid only for the default
   * one-week view. Other ranges must not silently display a shorter range. */
  candleData: CandleDataPoint[];
  candleRange: CoOwnCandleRange;
  onCandleRangeChange: (range: CoOwnCandleRange) => void;
  /** Active chart type (Line / Candlestick / Area). Optional — when
   * omitted the switcher is hidden and the chart defaults to candle. */
  chartType?: CoOwnChartType;
  onChartTypeChange?: (type: CoOwnChartType) => void;
  showVolume: boolean;
  onToggleVolume?: () => void;
  lastExecutionPriceGbp: number | null;
  /** Age of the last settled trade, derived from the backend timestamp. */
  lastExecutionAgeSeconds?: number | null;
  /** Market-source freshness, not response assembly time. */
  marketDataStale?: boolean;
  marketDataAgeLabel?: string;
  appraisedValuePerUnitGbp: number | null;
  referenceVsAppraisalPct: number | null;
  /** Pillar 2: Opens the unified asset dossier sheet (provenance,
   *  custody, valuation, fees). Replaces the former onOpenDiligence +
   *  onOpenRiskDisclosure inline sections. */
  onOpenDossier: () => void;
  /** Wave A: Opens the asset prospectus sheet (issuer, legal vehicle,
   *  economics, fees, conflicts, key risks, documents). */
  onOpenProspectus?: () => void;
  /** Wave A: Opens the risk disclosure sheet from the risk summary
   *  line under the "What you own" block. */
  onOpenRiskDisclosure?: () => void;
  lifecycleState: AssetLifecycleState;
  marketChartOnly?: boolean;
}

/** Range → server price-history query. All chart ranges map to a
 * supported server interval ('1h' | '4h' | '1d' | '1w'). */
const RANGE_HISTORY_PARAMS: Record<CoOwnCandleRange, { interval: '1h' | '4h' | '1d' | '1w'; limit: number; spanDays: number }> = {
  '1D': { interval: '1h', limit: 48, spanDays: 1 },
  '1W': { interval: '4h', limit: 43, spanDays: 7 },
  '1M': { interval: '1d', limit: 31, spanDays: 30 },
  '3M': { interval: '1d', limit: 91, spanDays: 90 },
  // The API returns the newest N buckets inside the explicit date window.
  // Include both partial calendar weeks at the edges so a 1Y/ALL selection
  // cannot silently collapse to roughly one year of history.
  '1Y': { interval: '1w', limit: 54, spanDays: 365 },
  'ALL': { interval: '1w', limit: 262, spanDays: 365 * 5 },
};

// A range change should not leave the chart in a permanent loading state if
// the transport stalls. The Coinbase bridge evidence uses bounded chart
// resolution waits; apply the same recovery principle at this native request
// boundary without importing its WebView implementation.
const PRICE_HISTORY_TIMEOUT_MS = 10_000;
const BUCKET_HOURS = { '1h': 1, '4h': 4, '1d': 24, '1w': 168 } as const;

type ChartHistory = {
  assetId: string;
  range: CoOwnCandleRange;
  window: CandleWindow;
} & ({ status: 'loading' | 'failed' } | { status: 'ready'; candles: CandleDataPoint[] });

/** Compute the explicit from/to window for a range so the server can never
 *  silently return an arbitrary latest-N slice. The window is anchored to
 *  "now" and extends backwards by the range's span. */
function rangeWindow(range: CoOwnCandleRange): { from: string; to: string } {
  const params = RANGE_HISTORY_PARAMS[range];
  const to = new Date();
  const from = new Date(to.getTime() - params.spanDays * 86_400_000);
  if (range === '1Y' || range === 'ALL') {
    from.setTime(to.getTime());
    from.setUTCFullYear(to.getUTCFullYear() - (range === '1Y' ? 1 : 5));
  }
  return { from: from.toISOString(), to: to.toISOString() };
}

/** Minor-unit candles → chart points in GBP. */
function toCandlePoints(candles: PriceCandle[]): CandleDataPoint[] {
  return candles.map((c) => ({
    t: new Date(c.timestamp).getTime(),
    ...(c.periodStart && c.periodEnd ? { periodStart: Date.parse(c.periodStart), periodEnd: Date.parse(c.periodEnd) } : {}),
    o: c.openGbpMinor / 100,
    h: c.highGbpMinor / 100,
    l: c.lowGbpMinor / 100,
    c: c.closeGbpMinor / 100,
    v: c.volumeUnits,
  }));
}

export function AssetOverviewSection({
  asset,
  candleData,
  candleRange,
  onCandleRangeChange,
  chartType,
  onChartTypeChange,
  showVolume,
  onToggleVolume,
  lastExecutionPriceGbp,
  appraisedValuePerUnitGbp,
  referenceVsAppraisalPct,
  onOpenDossier,
  onOpenProspectus,
  onOpenRiskDisclosure,
  lifecycleState,
  marketChartOnly = false,
  lastExecutionAgeSeconds = null,
  marketDataStale = false,
  marketDataAgeLabel,
}: AssetOverviewSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');

  // ── Ranged price history ──
  // The chart's range chips drive a real fetch. Only the embedded one-week
  // response can stand in for the default range; a failed 1M/1Y/ALL request
  // stays visibly unavailable instead of relabelling seven-day data.
  const [history, setHistory] = React.useState<ChartHistory | null>(null);
  // Retry nonce — incrementing this re-triggers the history fetch effect
  // without changing the range. Used by the "Retry price history" button.
  const [retryNonce, setRetryNonce] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    const { interval, limit } = RANGE_HISTORY_PARAMS[candleRange];
    const { from, to } = rangeWindow(candleRange);
    const context = {
      assetId: asset.id,
      range: candleRange,
      window: { from: Date.parse(from), to: Date.parse(to), bucketMs: BUCKET_HOURS[interval] * 3_600_000 },
    };
    setHistory({ ...context, status: 'loading' });
    const historyRequest = withPriceHistoryDeadline(
      (signal) => fetchCoOwnPriceHistory(asset.id, { interval, limit, from, to, signal }),
      PRICE_HISTORY_TIMEOUT_MS,
    );
    void historyRequest.promise
      .then(({ candles }) => {
        if (cancelled) return;
        // Distinguish "fetch succeeded with empty" ([]) from "fetch failed"
        // (null). A successful empty response must NOT fall back to embedded
        // candles — the server authoritatively says there is no data.
        setHistory({ ...context, status: 'ready', candles: toCandlePoints(candles) });
      })
      .catch(() => {
        if (cancelled) return;
        setHistory({ ...context, status: 'failed' });
      });
    return () => {
      cancelled = true;
      historyRequest.cancel();
    };
  }, [asset.id, candleRange, retryNonce]);

  const retryHistory = React.useCallback(() => {
    setRetryNonce((n) => n + 1);
  }, []);

  // The effect runs after render, so match both the range and the asset
  // before displaying a result or its error. This prevents another asset's
  // prices from appearing when navigation reuses this screen.
  const currentHistory = history?.assetId === asset.id && history.range === candleRange ? history : null;
  const chartLoading = !currentHistory || currentHistory.status === 'loading';
  const chartFailed = currentHistory?.status === 'failed';
  const usingEmbedded = currentHistory?.status !== 'ready' && candleRange === '1W';
  const chartCandles = currentHistory?.status === 'ready' ? currentHistory.candles : usingEmbedded ? candleData : [];
  const embeddedAsOf = Date.parse(asset.marketSnapshot?.asOf ?? '');
  const embeddedEnd = Number.isFinite(embeddedAsOf) ? embeddedAsOf : currentHistory?.window.to;
  const chartWindow = usingEmbedded && embeddedEnd != null
    ? { from: embeddedEnd - 7 * 86_400_000, to: embeddedEnd, bucketMs: 86_400_000 }
    : currentHistory?.window;
  const hasChartCandles = chartCandles.length > 0;
  const volumeAvailable = chartCandles.some((c) => c.v > 0);
  // "Saved history" — shown when the 1W fetch failed and the chart fell back
  // to the embedded asset candles. The label is honest: the data is from the
  // asset payload, not a fresh server response.
  const usingSavedHistory = chartFailed && usingEmbedded && hasChartCandles;

  const appraisalDateLabel = asset.appraisalValuedAt
    ? `Valuation updated ${new Date(asset.appraisalValuedAt).toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', year: 'numeric' })}`
    : null;

  // ── Wave A: "What you own" — the legal wrapper stated plainly ──
  // Competitor benchmark (Masterworks, Arrived, Rally): the SPV wrapper
  // is first-scroll content, not buried in a document. The lead line
  // adapts to what the contract actually publishes; when the vehicle
  // is declared 'none' we say so rather than implying a wrapper.
  const vehicleTypeLabel = asset.legalVehicleType === 'spv'
    ? 'SPV'
    : asset.legalVehicleType === 'series_llc'
      ? 'Series LLC'
      : asset.legalVehicleType === 'llc'
        ? 'LLC'
        : asset.legalVehicleType === 'trust'
          ? 'trust'
          : null;
  const ownershipLead = asset.legalVehicleType === 'none'
    ? 'You are buying units in this asset. No separate legal vehicle has been declared.'
    : asset.legalVehicleName
      ? `You are buying units of ${asset.legalVehicleName} that owns this asset.`
      : vehicleTypeLabel
      ? `You are buying units in a ${vehicleTypeLabel} that owns this asset.`
        : 'Ownership details have not been provided.';
  const vehicleRowValue = asset.legalVehicleType === 'none'
    ? 'None declared'
    : [asset.legalVehicleName, vehicleTypeLabel, asset.legalVehicleJurisdiction]
        .filter(Boolean)
        .join(' · ') || null;
  const governingLawValue = [
    asset.rights?.governingLaw,
    asset.rights?.jurisdiction,
  ].filter(Boolean).join(' · ') || null;

  const ownershipDetails = (
    <>
      {/* ── 1. Asset Dossier Ribbon — compact chip bar ──
          Pillar 2: replaces the former "Physical Asset & Provenance"
          section (story text, trust facts, condition/custody grid) and
          the "Due diligence & fees" section. One tappable ribbon opens
          the unified dossier sheet. Eliminates ~400px of card clutter. */}
      <CoOwnDossierRibbon asset={asset} onOpenDossier={onOpenDossier} />

      {/* ── 1b. What you own — the legal wrapper, stated plainly.
          First-scroll trust composition: the buyer sees what the unit
          legally is before the chart. Flat rows, hairline separators;
          every row renders only when the contract supplies data. */}
      <View style={[styles.ownBlock, { borderTopColor: colors.borderSubtle }]}>
        <Text style={[styles.ownLead, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {ownershipLead}
        </Text>
        {vehicleRowValue ? (
          <View style={styles.ownRow}>
            <Text style={[styles.ownRowLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              Legal vehicle
            </Text>
            <Text style={[styles.ownRowValue, { color: colors.textSecondary }]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {vehicleRowValue}
            </Text>
          </View>
        ) : null}
        {governingLawValue ? (
          <View style={styles.ownRow}>
            <Text style={[styles.ownRowLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              Governing law
            </Text>
            <Text style={[styles.ownRowValue, { color: colors.textSecondary }]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {governingLawValue}
            </Text>
          </View>
        ) : null}
        {asset.rights && asset.rights.transferable != null ? (
          <View style={styles.ownRow}>
            <Text style={[styles.ownRowLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              Transferability
            </Text>
            <Text style={[styles.ownRowValue, { color: colors.textSecondary }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {asset.rights.transferable ? 'Transferable' : 'Not transferable'}
            </Text>
          </View>
        ) : null}
        {onOpenProspectus ? (
          <Pressable
            onPress={onOpenProspectus}
            hitSlop={HitSlop.around(IconSize.xs)}
            style={({ pressed }) => [styles.ownLink, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel="Ownership rights and prospectus"
            accessibilityHint="Opens the asset prospectus with issuer, legal vehicle, economics, fees, conflicts and key risks."
          >
            <Text style={[styles.ownLinkText, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              Ownership rights & prospectus
            </Text>
            <AppIcon
              name="chevron-forward"
              size={IconSize.xs}
              color={colors.brand}
              decorative
            />
          </Pressable>
        ) : null}
      </View>

      {/* ── 1c. Risk summary — one honest line, stated once.
          This was two drawings of the same sentence inside one component: a
          Pressable when the sheet was reachable and a View when it was not,
          each with its own 14pt warning glyph and its own copy of the text.
          The shared fact row is that drawing with the press optional. */}
      <CommerceDetailFactRow
        concept="warning"
        text="You could lose all the money you invest. Units are illiquid and not protected by deposit-guarantee schemes."
        onPress={onOpenRiskDisclosure}
        accessibilityLabel="Risk warning: you could lose all the money you invest. Open the full risk disclosure."
      />
    </>
  );

  return (
    <View style={styles.container}>
      {/* ── 2. Valuation & Price Chart — flat on canvas, no card wrapper ──
          Stock-broker pattern: chart sits directly on the surface with
          hairline-separated metric rows below. No filled card container.
          The chart is its own label — readout, range row and last-price
          row — so no "Price history" heading repeats it above (the
          duplicate-heading tell). The context row carries only facts the
          chart cannot state itself: premium/discount vs appraisal, the
          stale flag, and the Volume toggle. */}
      <View style={styles.chartBlock}>
        {(!marketChartOnly && referenceVsAppraisalPct != null) || chartLoading || marketDataStale || (hasChartCandles && volumeAvailable && onToggleVolume) ? (
          <View style={styles.chartHeaderRow}>
            <View style={styles.chartHeaderLeft}>
              {!marketChartOnly && referenceVsAppraisalPct != null ? (
                <Text style={[styles.chartSubHeading, { color: colors.textSecondary }]} numberOfLines={1}>
                  <Text style={styles.chartSubHeadingStrong}>
                    {`${formatRatePercent(percentNumberToRatio(Math.abs(referenceVsAppraisalPct)), 1)} `}
                  </Text>
                  {referenceVsAppraisalPct >= 0 ? 'premium' : 'discount'} to appraisal
                  {chartLoading ? ' · loading…' : ''}
                </Text>
              ) : chartLoading ? (
                <Text style={[styles.chartSubHeading, { color: colors.textSecondary }]} numberOfLines={1}>
                  {t('assetOverview.history.loadingTitle')}
                </Text>
              ) : null}
              {marketDataStale ? (
                <Text style={[styles.chartStaleLine, { color: colors.warningText }]} numberOfLines={1}>
                  Stale{marketDataAgeLabel ? ` · ${marketDataAgeLabel}` : ''}
                </Text>
              ) : null}
            </View>
            {hasChartCandles && volumeAvailable && onToggleVolume ? (
              <Pressable
                onPress={onToggleVolume}
                hitSlop={HitSlop.around(IconSize.compact)}
                style={({ pressed }) => [styles.linkRow, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
                accessibilityLabel={showVolume ? 'Hide volume bars' : 'Show volume bars'}
                accessibilityState={{ selected: showVolume }}
              >
                <Text style={[styles.linkText, { color: showVolume ? colors.brand : colors.textMuted }]}>
                  Volume
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Candle chart — always mounted (F12) so range controls and retry
            survive loading/empty/error states. The chart receives the
            resolved candles (embedded data valid only for 1W) plus the
            state-specific empty copy via emptyStateTitle/emptyStateBody. */}
        <View style={styles.chartWrapper}>
          <CoOwnCandleChart
            key={asset.id}
            candles={chartCandles}
            range={candleRange}
            window={chartWindow}
            onRangeChange={onCandleRangeChange}
            chartType={chartType}
            onChartTypeChange={onChartTypeChange}
            showVolume={showVolume && volumeAvailable}
            lastPrice={lastExecutionPriceGbp ?? undefined}
            lastPriceAt={asset.marketSnapshot?.lastExecutionAt}
            lastAgeSeconds={lastExecutionAgeSeconds}
            emptyStateTitle={chartLoading
              ? t('assetOverview.history.loadingTitle')
              : chartFailed
              ? t('assetOverview.history.failedTitle')
              : lifecycleState === 'initialOffering'
                ? t('assetOverview.history.offeringTitle')
                : t('assetOverview.history.emptyTitle')}
            emptyStateBody={chartLoading
              ? t('assetOverview.history.loadingBody')
              : chartFailed
              ? t('assetOverview.history.failedBody')
              : appraisedValuePerUnitGbp != null
                ? t('assetOverview.history.offeringBody', {
                    price: formatCoOwnGbp(asset.unitPriceGbp),
                    appraisal: formatCoOwnGbp(appraisedValuePerUnitGbp),
                  })
                : t('assetOverview.history.referenceBody', { price: formatCoOwnGbp(asset.unitPriceGbp) })}
          />
        </View>
        {usingSavedHistory && (
          <View style={[styles.savedHistoryRow, { borderTopColor: colors.borderSubtle }]}>
            <Text style={[styles.savedHistoryLabel, { color: colors.textMuted }]}>
              {t('assetOverview.history.savedLabel')}
            </Text>
            <Pressable
              onPress={retryHistory}
              hitSlop={HitSlop.around(IconSize.xs)}
              style={({ pressed }) => [styles.retryBtn, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel={t('assetOverview.history.retryA11y')}
            >
              <AppIcon name="refresh" size={IconSize.xs} color={colors.brand} decorative />
              <Text style={[styles.retryBtnText, { color: colors.brand }]}>{t('assetOverview.history.retry')}</Text>
            </Pressable>
          </View>
        )}
        {chartFailed && !usingSavedHistory && (
          <View style={[styles.savedHistoryRow, { borderTopColor: colors.borderSubtle }]}>
            <Pressable
              onPress={retryHistory}
              hitSlop={HitSlop.around(IconSize.xs)}
              style={({ pressed }) => [styles.retryBtn, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel={t('assetOverview.history.retryA11y')}
            >
              <AppIcon name="refresh" size={IconSize.xs} color={colors.brand} decorative />
              <Text style={[styles.retryBtnText, { color: colors.brand }]}>{t('assetOverview.history.retryPrice')}</Text>
            </Pressable>
          </View>
        )}

        {/* Flat appraisal metrics — dominant value + supporting caption.
            Broker hierarchy: the appraised number dominates; valuer and
            valuation date ride one quiet caption line instead of competing
            as equal-width cells. */}
        {!marketChartOnly && <View style={[styles.valuationDetailRow, { borderTopColor: colors.borderSubtle }]}>
          <View style={styles.valuationPrimary}>
            <Text style={[styles.metaLabel, { color: colors.textMuted }]}>Appraised / unit</Text>
            <Text style={[styles.valuationBigNum, { color: colors.textPrimary }]}>
              {appraisedValuePerUnitGbp != null ? formatCoOwnGbp(appraisedValuePerUnitGbp) : '—'}
            </Text>
          </View>
          <View style={styles.valuationMetaCol}>
            <Text style={[styles.valuationMetaLine, { color: colors.textSecondary }]} numberOfLines={1}>
              {asset.appraisalValuer ?? 'Valuer not published'}
            </Text>
            <Text style={[styles.valuationMetaLine, { color: colors.textMuted }]} numberOfLines={1}>
              {appraisalDateLabel ?? 'Valuation date not published'}
            </Text>
          </View>
        </View>}
      </View>
      {!marketChartOnly && ownershipDetails}

      {/* ── 3. Due diligence & fees — now in the dossier sheet ──
          Pillar 2: the former "Due diligence & fees" section (document
          chips, fee rows, risk disclosure row) is consolidated into the
          CoOwnAssetDossierSheet opened via the ribbon above. The chart
          is the first Overview module. */}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    // Sections own horizontal padding (CommerceDetailSection paddingHorizontal:
    // Space.md) — no container-level horizontal padding, otherwise content is
    // double-inset. Vertical rhythm: container gap Space.sm + each section's
    // own paddingTop Space.md = 24pt block-to-block.
    paddingTop: Space.sm,
    gap: Space.sm,
  },
  chartBlock: {
    // Flat on canvas — no card fill, no border, no radius.
    // Hairline separators define structure, not containers.
    // Flat View (not a section) so it carries its own horizontal padding to
    // align with the sections' 16pt inset.
    paddingHorizontal: Space.md,
    paddingBottom: Space.xs,
  },
  chartHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: Space.xs,
  },
  chartHeaderLeft: {
    flex: 1,
    marginRight: Space.sm,
  },
  chartSubHeading: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    marginTop: Space.xxs,
  },
  chartSubHeadingStrong: {
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
  },
  chartStaleLine: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    marginTop: Space.xxs,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  linkText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
  },
  // Pillar 2: removed assetStoryWrap, assetStoryText, assetStoryLink,
  // assetStoryLinkText, trustFactualLine, trustFactualText,
  // provenanceMetaGrid, provenanceMetaItem, metaVal, documentsStrip,
  // docChip, docChipText, feeBreakdown, unpublishedText — the former
  // provenance/condition/custody/fee sections now live in the
  // CoOwnAssetDossierSheet. metaLabel is retained for the appraisal row.
  metaLabel: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.xxs,
  },
  chartWrapper: {
    marginVertical: Space.xs,
  },
  sparseChartBlock: {
    paddingVertical: Space.md,
    gap: Space.xs,
  },
  sparseChartTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
  },
  sparseChartBody: {
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontVariant: ['tabular-nums'],
  },
  savedHistoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Space.xs,
    marginTop: Space.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  savedHistoryLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  retryBtnText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
  },
  valuationDetailRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: Space.md,
    marginTop: Space.xs,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  valuationPrimary: {
    flexShrink: 0,
  },
  valuationMetaCol: {
    flex: 1,
    alignItems: 'flex-end',
    gap: Space.xxs,
  },
  valuationMetaLine: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
  },
  valuationBigNum: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
  },
  // Wave A — "What you own" + risk summary. Flat on canvas, hairline
  // separators, aligned to the sections' 16pt inset like chartBlock.
  ownBlock: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.xs,
    gap: Space.xs,
  },
  ownLead: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  ownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Space.md,
  },
  ownRowLabel: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
    flexShrink: 0,
  },
  ownRowValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    textAlign: 'right',
    flex: 1,
  },
  ownLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    minHeight: Control.row,
    marginTop: Space.xxs,
  },
  ownLinkText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
  },
});
