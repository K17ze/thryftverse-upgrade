'use client';

/**
 * MasonryGrid — web port of PinterestMasonryGrid.
 * Balanced-column distribution: each item is appended to the currently-shortest
 * column using server-truth aspect ratios, so the grid has honest editorial rhythm
 * and no reflow. Honors unit.span — full-width breaks split the feed into bands.
 * Factored into domain subcomponents:
 * - MasonryTypes: aspect ratios, row quantisation, gap reading, band segments
 * - useMasonryColumns: responsive column derivation with hydration safety
 * - useContainerWidth: debounced container metrics (300ms, rAF-committed)
 * - measurementCache: identity-keyed measured heights that survive unmount —
 *   navigating to a PDP and back re-measures nothing
 * - MasonryBand: band rendering, single ResizeObserver per band, height
 *   ratchet, viewport windowing (±0.7 × viewport), role=list/listitem
 * - MasonrySkeleton: the loading twin — same hooks, same height math
 */

import { useMemo } from 'react';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import { MasonrySkeleton } from './masonry/MasonrySkeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { StateGate } from '@/components/flagship/StateGate';
import { ProductTile } from '@/components/cards/ProductTile';
import { Band, RenderUnit } from './masonry/MasonryBand';
import type { MasonryGridProps } from './masonry/MasonryTypes';

export { useMasonryColumns, columnsForWidth } from './masonry/useMasonryColumns';
export type { MasonryGridProps } from './masonry/MasonryTypes';

export function MasonryGrid({
  units,
  columns,
  isLoading,
  isError,
  onRetry,
  emptyTitle = 'Nothing here yet',
  emptySubtitle = 'New listings land here as members post them.',
  emptyActionLabel,
  onEmptyAction,
  prioritizeFirst,
  uniformRatio,
  showSeller,
  rememberPhoto,
  dense,
}: MasonryGridProps) {
  // Segment the feed into bands split by full-width units
  const bands = useMemo(() => {
    const result: { regular: DiscoveryFeedUnit[]; full: DiscoveryFeedUnit | null }[] = [];
    let current: DiscoveryFeedUnit[] = [];
    for (const unit of units) {
      const span = Math.max(1, Math.min(unit.span ?? 1, columns));
      if (span >= columns || unit.type === 'recommendation_break') {
        result.push({ regular: current, full: unit });
        current = [];
      } else {
        current.push(unit);
      }
    }
    result.push({ regular: current, full: null });
    return result;
  }, [units, columns]);

  if (isLoading) {
    return <MasonrySkeleton />;
  }

  if (isError) {
    return (
      <StateGate domain="listings" isLoading={false} isError onRetry={onRetry} compact>
        {null}
      </StateGate>
    );
  }

  if (units.length === 0) {
    return (
      <EmptyState
        icon="search"
        title={emptyTitle}
        subtitle={emptySubtitle}
        actionLabel={emptyActionLabel}
        onAction={onEmptyAction}
        compact
      />
    );
  }

  if (uniformRatio) {
    return (
      <ul
        className="grid gap-y-5 px-1.5 sm:gap-y-6 sm:px-2 lg:px-4"
        style={{
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          // Same density-tracked gutter the masonry bands use — a fixed
          // gap here drifted 2× wide under the regular density.
          columnGap: 'max(4px, var(--density-row-gap))',
        }}
      >
        {units.map((unit, i) => (
          <li key={unit.id} className="min-w-0">
            {unit.type === 'listing' ? (
              <ProductTile
                item={unit.listing}
                aspectRatio={uniformRatio}
                priority={prioritizeFirst === true && i < Math.min(columns, 4)}
                showSeller={showSeller}
                rememberPhoto={rememberPhoto}
              />
            ) : (
              <RenderUnit unit={unit} showSeller={showSeller} rememberPhoto={rememberPhoto} />
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    // A full-width break splits the feed into bands, and a band is the list:
    // each Band renders its own role="list" with role="listitem" cells
    // (MasonryBand). The wrapper here is layout only. Claiming one list here
    // would put nested lists where ARIA requires listitems, and a screen
    // reader would announce a list whose items are missing — the break is
    // interstitial content, not a row of the feed.
    <div className="flex flex-col gap-[calc(var(--density-section-gap)/2)]">
      {bands.map((band, bi) => (
        <div key={bi} className="contents">
          <Band
            units={band.regular}
            columns={columns}
            firstPriority={prioritizeFirst === true && bi === 0}
            showSeller={showSeller}
            rememberPhoto={rememberPhoto}
            dense={dense}
          />
          {band.full ? (
            <div
              className="px-1.5 sm:px-2 lg:px-4"
              style={{
                contentVisibility: 'auto',
                containIntrinsicSize: 'auto 480px',
              }}
            >
              <RenderUnit unit={band.full} showSeller={showSeller} rememberPhoto={rememberPhoto} />
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
