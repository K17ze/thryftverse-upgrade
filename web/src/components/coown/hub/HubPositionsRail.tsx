'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { type CoOwnAsset, type CoOwnPosition } from '@/lib/contracts/coown';
import { AssetThumb } from '../AssetThumb';
import { gbp, signedPct } from '../format';
import { hubPositionRows } from './hubTypes';

interface HubPositionsRailProps {
  positions: CoOwnPosition[];
  assets: CoOwnAsset[];
}

/**
 * Compact "what you hold" rail — holders land on their book before the
 * day's highlight, matching the mobile hub ordering (positions →
 * highlights → markets).
 */
export function HubPositionsRail({ positions, assets }: HubPositionsRailProps) {
  const rows = useMemo(() => hubPositionRows(positions, assets), [positions, assets]);
  if (rows.length === 0) return null;
  const totalValue = rows.every(row => row.value != null)
    ? rows.reduce((sum, row) => sum + row.value!, 0) : null;

  return (
    <section aria-label="Your positions" className="mt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 className="text-section-title font-semibold text-text-primary">
          Your positions
        </h2>
        {/* The figure is a labelled number and the link is an action.
            "Portfolio · £3,867.00" made the total part of a link label, so it
            could not be read as a measurement and could not be pressed. */}
        <div className="flex flex-wrap items-baseline gap-4">
          <p className="text-meta text-text-muted">
            Loaded positions value{' '}
            <span className="text-body font-semibold text-text-primary tnum">{totalValue == null ? 'Valuation unavailable' : gbp(totalValue)}</span>
          </p>
          <Link
            href="/co-own/portfolio"
            className="text-meta text-text-secondary underline decoration-border-strong underline-offset-4 hover:text-text-primary"
          >
            Open portfolio
          </Link>
        </div>
      </div>
      {/* Row rules carry the two columns; the cap under the list is decoration. */}
      <ul className="mt-3 divide-y divide-border-subtle">
        {rows.slice(0, 4).map(({ position, title, imageUrl, value, pnlPct }) => {
          return (
            <li key={position.assetId}>
              <Link
                href={`/co-own/${encodeURIComponent(position.assetId)}`}
                className="group flex flex-wrap items-center gap-3 px-1 py-3 transition-colors hover:bg-row"
              >
                <AssetThumb src={imageUrl} alt="" className="h-10 w-10 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="clamp-1 text-body font-semibold text-text-primary">
                    {title}
                  </p>
                  <p className="mt-0.5 text-meta text-text-muted tnum">
                    {position.units} {position.units === 1 ? 'unit' : 'units'} · avg{' '}
                    {gbp(position.avgEntryPriceGbp)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-body font-semibold text-text-primary tnum">
                    {value == null ? 'Valuation unavailable' : gbp(value)}
                  </p>
                  <p
                    className={`mt-0.5 text-meta tnum ${
                      pnlPct == null || pnlPct === 0 ? 'text-text-muted' : pnlPct > 0 ? 'text-coown-up' : 'text-coown-down'
                    }`}
                  >
                    {pnlPct == null ? 'Performance unavailable' : `${signedPct(pnlPct)} since entry`}
                  </p>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
