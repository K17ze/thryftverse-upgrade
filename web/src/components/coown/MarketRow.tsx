'use client';

import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import type {
  AssetLifecycleState,
  CandlePoint,
  CoOwnAsset,
} from '@/lib/contracts/coown';
import { coOwnMarkGbp, deriveLifecycleState } from '@/lib/contracts/coown';
import { formatCount } from '@/lib/utils/format';
import { AssetThumb } from './AssetThumb';
import { gbp, gbpCompact, pctAllocated } from './format';
import { LifecycleTag } from './LifecycleTag';
import { MovePill } from './MovePill';
import { Sparkline } from './Sparkline';

/**
 * Desktop column grammar — shared by the header rail and every row so the
 * two always stay aligned. Holders + allocation join at lg.
 */
export const MARKET_GRID =
  'hidden md:grid md:grid-cols-[minmax(0,1fr)_7rem_5.5rem_5.5rem_2.5rem] lg:grid-cols-[minmax(0,1fr)_7rem_5.5rem_4rem_5.5rem_7rem_2.5rem]';

function AllocationMeter({ pct }: { pct: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="h-1 flex-1 overflow-hidden rounded-full bg-surface-alt">
        <span className="block h-full rounded-full bg-text-primary" style={{ width: `${pct}%` }} />
      </span>
      <span className="w-9 text-right text-meta text-text-secondary tnum">{pct}%</span>
    </div>
  );
}

function WatchStar({
  watched,
  onToggle,
  title,
  className = '',
}: {
  watched: boolean;
  onToggle: () => void;
  title: string;
  className?: string;
}) {
  return (
    <IconButton
      quiet
      name="star"
      filled={watched}
      size={18}
      /* Watched keeps the star amber on the glyph itself — a `text-*` on the
         button would lose the cascade to the chrome's own colour and get
         re-tinted by its hover state. */
      iconClassName={watched ? 'text-rating-star' : undefined}
      aria-pressed={watched}
      aria-label={watched ? `Remove ${title} from watchlist` : `Watch ${title}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
      className={`pointer-events-auto relative z-elevated ${className}`}
    />
  );
}

/**
 * Per-row 7d sparkline — the list resolves every visible series in one
 * batched read and hands each row its candles. Until the series lands
 * the cell stays empty: an absent sparkline beats a fabricated one.
 */
function MarketSparkline({
  candles,
  title,
  width,
  height,
}: {
  candles: CandlePoint[] | undefined;
  title: string;
  width: number;
  height: number;
}) {
  if (!candles || candles.length < 2) {
    return <span className="inline-block" style={{ width, height }} aria-hidden="true" />;
  }
  return (
    <Sparkline
      candles={candles}
      width={width}
      height={height}
      label={`${title} 7-day trend`}
    />
  );
}

export function MarketRow({
  asset,
  watched,
  onToggleWatch,
  candles,
  lifecycleTagStates,
}: {
  asset: CoOwnAsset;
  watched: boolean;
  onToggleWatch: (assetId: string) => void;
  candles?: CandlePoint[];
  /** States worth a tag — the ones the surrounding tab can't already
   *  assert, so a plain trading row on the Trading board stays quiet. */
  lifecycleTagStates: readonly AssetLifecycleState[];
}) {
  const tier = asset.issuer.verificationTier;
  const showLifecycleTag = lifecycleTagStates.includes(deriveLifecycleState(asset));

  return (
    <li className="group relative transition-colors hover:bg-row">
      {/* Stretched link — the whole row trades; the star keeps its own target. */}
      <Link
        href={`/co-own/${asset.id}`}
        className="absolute inset-0 z-0 rounded-lg"
        aria-label={`Trade ${asset.title}`}
      />

      {/* Mobile — stacked row */}
      <div className="pointer-events-none relative z-1 py-4 md:hidden">
        <div className="flex items-start gap-3">
          <AssetThumb src={asset.imageUrl} alt="" className="h-14 w-14 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="clamp-1 text-body-emphasis font-semibold text-text-primary">{asset.title}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-meta text-text-secondary">
              <span className="truncate">@{asset.issuer.username}</span>
              {tier ? (
                <Icon name="verified" size={14} className="shrink-0 text-commerce-trust" aria-label={tier} />
              ) : null}
            </p>
            {showLifecycleTag ? <LifecycleTag asset={asset} className="mt-1" /> : null}
          </div>
          <WatchStar
            watched={watched}
            onToggle={() => onToggleWatch(asset.id)}
            title={asset.title}
            className="-mr-2 -mt-1"
          />
        </div>
        <div className="mt-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-body-emphasis text-text-primary tnum">{gbp(coOwnMarkGbp(asset))}</p>
            <MovePill pct={asset.marketMovePct24h} className="mt-1" />
          </div>
          <MarketSparkline candles={candles} title={asset.title} width={96} height={28} />
        </div>
        <div className="mt-3 flex items-center gap-3">
          <AllocationMeter pct={pctAllocated(asset)} />
          <p className="shrink-0 text-meta text-text-secondary tnum">
            {formatCount(asset.holders)} holders · {gbpCompact(asset.volume24hGbp)}
          </p>
        </div>
      </div>

      {/* Desktop — one dense market row */}
      <div className={`${MARKET_GRID} pointer-events-none relative z-1 items-center gap-4 px-1 py-3.5`}>
        <div className="flex min-w-0 items-center gap-3">
          <AssetThumb src={asset.imageUrl} alt="" className="h-12 w-12 shrink-0" />
          <div className="min-w-0">
            <p className="clamp-1 text-body-emphasis font-semibold text-text-primary">{asset.title}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-meta text-text-secondary">
              <span className="truncate">@{asset.issuer.username}</span>
              {tier ? (
                <Icon name="verified" size={14} className="shrink-0 text-commerce-trust" aria-label={tier} />
              ) : null}
              {/* Halted/closed grammar — only when the state carries
                  information the current tab doesn't already assert. */}
              {showLifecycleTag ? <LifecycleTag asset={asset} /> : null}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-body-emphasis text-text-primary tnum">{gbp(coOwnMarkGbp(asset))}</p>
          <MovePill pct={asset.marketMovePct24h} className="mt-1" />
        </div>
        <MarketSparkline candles={candles} title={asset.title} width={76} height={26} />
        <p className="hidden text-body text-text-secondary tnum lg:block">{formatCount(asset.holders)}</p>
        <p className="text-body text-text-secondary tnum">{gbpCompact(asset.volume24hGbp)}</p>
        <div className="hidden lg:block">
          <AllocationMeter pct={pctAllocated(asset)} />
        </div>
        <WatchStar
          watched={watched}
          onToggle={() => onToggleWatch(asset.id)}
          title={asset.title}
          className="justify-self-end"
        />
      </div>
    </li>
  );
}
