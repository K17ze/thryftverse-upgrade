'use client';

/**
 * PricePanel — the quote surface: unit price hero in plain language,
 * signed 24h move, the TradingView-style details strip (best bid/ask,
 * spread, day range, volume), the venue disclosure, the window picker
 * and a single clean line chart with a current-price marker.
 *
 * Every figure is a real contract field: top-of-book falls back to the
 * asset snapshot when the book is absent; the day range comes from the
 * 1D candle slice; volume is the asset's 24h traded value. Fields the
 * data doesn't carry are omitted, never zeroed.
 */

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { PriceChart } from '@/components/charts';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import type {
  CandlePoint,
  CoOwnAsset,
  OrderBookSnapshot,
  PriceWindow,
} from '@/lib/contracts/coown';
import { projectCoOwnMarket } from '../../../../../packages/domain/coownMarketProjection';
import { gbp, gbpCompact, signedPct } from '../format';

// Candles are a toggle-away island — the OHLC chart's chunk fetches on
// first switch; the line chart stays in the main bundle as the default
// read. The fallback reserves the chart's 260px frame.
const CandleChart = dynamic(
  () => import('@/components/charts').then((m) => m.CandleChart),
  {
    ssr: false,
    loading: () => <Skeleton className="h-65 w-full rounded-lg" />,
  },
);

const WINDOWS: { value: PriceWindow; label: string }[] = [
  { value: '1D', label: '1D' },
  { value: '1W', label: '1W' },
  { value: '1M', label: '1M' },
  { value: 'ALL', label: 'All' },
];

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'up' | 'down';
}) {
  return (
    <div className="min-w-0">
      <dt className="text-label tracking-label text-text-muted">
        {label}
      </dt>
      <dd
        className={`mt-0.5 text-body tnum ${
          tone === 'up'
            ? 'text-coown-up'
            : tone === 'down'
              ? 'text-coown-down'
              : 'text-text-primary'
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

export function PricePanel({
  asset,
  book,
  history,
  dayHistory,
  window: activeWindow,
  onWindowChange,
}: {
  asset: CoOwnAsset;
  book: OrderBookSnapshot | null | undefined;
  history: CandlePoint[] | undefined;
  /** The 1D candle slice — feeds the day-range stat, whatever window is on the chart. */
  dayHistory: CandlePoint[] | undefined;
  window: PriceWindow;
  onWindowChange: (w: PriceWindow) => void;
}) {
  const [asTable, setAsTable] = useState(false);
  // Line is the default read; candles carry the OHLC shape when asked for.
  const [chartMode, setChartMode] = useState<'line' | 'candles'>('line');
  // Top-of-book: the live snapshot first, then the asset's snapshot
  // fields — both are real contract data.
  const bestBid = book?.bids[0]?.unitPriceGbp ?? asset.bestBidGbp;
  const bestAsk = book?.asks[0]?.unitPriceGbp ?? asset.bestAskGbp;
  const spread = bestBid != null && bestAsk != null ? bestAsk - bestBid : null;

  // Day range — honest min/max over the 1D candle window.
  const dayLow =
    dayHistory != null && dayHistory.length > 0
      ? Math.min(...dayHistory.map((c) => c.l))
      : null;
  const dayHigh =
    dayHistory != null && dayHistory.length > 0
      ? Math.max(...dayHistory.map((c) => c.h))
      : null;

  const move = asset.marketMovePct24h;
  const moveFlat = move != null && Math.abs(move) < 0.05;
  const moveUp = move != null && move >= 0;
  // The headline quote is the market mark — the last settled secondary
  // print where one exists, the issuance price before the market opens.
  const market = projectCoOwnMarket({
    snapshot: asset.marketSnapshot,
    legacyLastTradePriceGbp: asset.lastTradePriceGbp,
    appraisedValueGbp: asset.dossier?.appraisalValueGbp,
    unitPriceGbp: asset.unitPriceGbp,
    bestBidGbp: asset.bestBidGbp,
    bestAskGbp: asset.bestAskGbp,
  });
  const mark = market.executionPriceGbp ?? market.referencePriceGbp ?? asset.unitPriceGbp;
  const hasPrinted = market.executionPriceGbp != null;

  const hasDetails =
    bestBid != null ||
    bestAsk != null ||
    (dayLow != null && dayHigh != null) ||
    asset.volume24hGbp != null;

  return (
    <section aria-label="Price and chart">
      {/* Quote hero — the unit price in natural language first. */}
      <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
        <p className="text-price-hero font-semibold leading-none text-text-primary tnum">
          {gbp(mark)}
        </p>
        <p className="pb-0.5 text-meta text-text-muted">
          per unit{hasPrinted ? ' · last trade' : ' · issue price'}
        </p>
      </div>
      {market.executionPriceGbp != null ? (
        <p className="mt-1 text-caption tnum text-text-muted">
          Last execution {gbp(market.executionPriceGbp)}
          {market.executionAt ? (
            <>
              {' · '}
              <time dateTime={market.executionAt}>
                {new Date(market.executionAt).toLocaleString('en-GB', {
                  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
                })}
              </time>
            </>
          ) : null}
        </p>
      ) : null}
      {move != null ? (
        <p
          className={`mt-1.5 text-body font-medium tnum ${
            moveFlat
              ? 'text-text-secondary'
              : moveUp
                ? 'text-coown-up'
                : 'text-coown-down'
          }`}
        >
          {moveFlat ? null : (
            <Icon
              name={moveUp ? 'deltaUp' : 'deltaDown'}
              size={12}
              filled
              className="mr-1 inline-block -translate-y-px"
            />
          )}
          {signedPct(move)}{' '}
          <span className="font-normal text-text-muted">past 24h</span>
        </p>
      ) : null}

      {/* Details strip — bid/ask/spread, day range and traded volume on
          one flat hairline row. Any field the data doesn't carry is
          simply absent. */}
      {hasDetails ? (
        <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3 border-y border-border-subtle py-3.5">
          {bestBid != null ? <Stat label="Bid" value={gbp(bestBid)} tone="up" /> : null}
          {bestAsk != null ? <Stat label="Ask" value={gbp(bestAsk)} tone="down" /> : null}
          {spread != null ? <Stat label="Spread" value={gbp(spread)} /> : null}
          {dayLow != null && dayHigh != null ? (
            <Stat label="Day range" value={`${gbp(dayLow)} – ${gbp(dayHigh)}`} />
          ) : null}
          {asset.volume24hGbp != null ? (
            <Stat label="24h vol" value={gbpCompact(asset.volume24hGbp)} />
          ) : null}
        </dl>
      ) : null}

      {/* Venue truth — this is an issuer-run fractional market, not a
          public exchange; the line keeps the market model explicit. */}
      <p className="mt-3 text-caption text-text-muted">
        Issuer-run fractional market · not a public exchange
      </p>
      {/* Freshness/provenance — the detail wire's market snapshot verdict.
          A stale or closed mark says so rather than reading as live. */}
      {asset.marketSnapshot ? (
        <p className="mt-1 text-caption tnum text-text-muted">
          {market.connectionStatus === 'live'
            ? 'Live pricing'
            : market.connectionStatus === 'stale' || market.connectionStatus === 'degraded'
              ? 'Pricing may be stale'
              : market.connectionStatus === 'closed' ? 'Market closed' : 'Pricing status unavailable'}
          {' · figures as of '}
          {market.sourceAsOf ? <time dateTime={market.sourceAsOf}>
            {new Date(market.sourceAsOf).toLocaleTimeString('en-GB', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </time> : 'time unavailable'}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl options={WINDOWS} value={activeWindow} onChange={onWindowChange} />
          <SegmentedControl
            options={[
              { value: 'line' as const, label: 'Line' },
              { value: 'candles' as const, label: 'Candles' },
            ]}
            value={chartMode}
            onChange={setChartMode}
          />
        </div>
        <button
          type="button"
          aria-pressed={asTable}
          onClick={() => setAsTable((v) => !v)}
          className="pressable -my-3 px-1 py-3 text-meta text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
        >
          {asTable ? 'View as chart' : 'View as table'}
        </button>
      </div>

      <div className="mt-4">
        {history ? (
          asTable ? (
            <PriceTable candles={history} window={activeWindow} title={asset.title} />
          ) : (
            <>
              {chartMode === 'candles' ? (
                <CandleChart
                  data={history}
                  ariaLabel={`${asset.title} OHLC candles, ${activeWindow} window`}
                />
              ) : (
                <PriceChart
                  data={history}
                  ariaLabel={`${asset.title} unit price, ${activeWindow} window`}
                  windowLabel={activeWindow}
                  currentPrice={mark}
                />
              )}
              {history.length >= 2 ? (
                <p className="mt-1.5 text-meta text-text-muted tnum">
                  {gbp(history[0]!.c)} to {gbp(history[history.length - 1]!.c)} over the window ·
                  range {gbp(Math.min(...history.map((c) => c.l)))}–
                  {gbp(Math.max(...history.map((c) => c.h)))}
                </p>
              ) : null}
            </>
          )
        ) : (
          <Skeleton className="h-65 w-full rounded-lg" />
        )}
      </div>
    </section>
  );
}

/** The chart's accessible twin — every candle as a plain data table. */
function PriceTable({
  candles,
  window: w,
  title,
}: {
  candles: CandlePoint[];
  window: PriceWindow;
  title: string;
}) {
  return (
    <div className="max-h-65 overflow-y-auto rounded-lg border border-border">
      <table className="w-full text-meta">
        <caption className="sr-only">
          {title} unit price history — {w} window
        </caption>
        <thead>
          <tr className="sticky top-0 border-b border-border-subtle bg-surface text-left text-label tracking-label text-text-muted">
            <th scope="col" className="px-3 py-2 font-semibold">Time</th>
            <th scope="col" className="py-2 text-right font-semibold">Open</th>
            <th scope="col" className="py-2 text-right font-semibold">High</th>
            <th scope="col" className="py-2 text-right font-semibold">Low</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Close</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle">
          {candles.map((c) => (
            <tr key={c.t}>
              <th scope="row" className="tnum px-3 py-2 font-normal text-text-secondary">
                {new Date(c.t).toLocaleString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </th>
              <td className="py-2 text-right text-text-secondary tnum">{gbp(c.o)}</td>
              <td className="py-2 text-right text-text-secondary tnum">{gbp(c.h)}</td>
              <td className="py-2 text-right text-text-secondary tnum">{gbp(c.l)}</td>
              <td className="px-3 py-2 text-right font-medium text-text-primary tnum">{gbp(c.c)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
