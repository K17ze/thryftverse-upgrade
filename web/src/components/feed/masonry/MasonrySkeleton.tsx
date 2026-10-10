'use client';

/**
 * MasonrySkeleton — the masonry feed's loading state, parity-exact with
 * the grid it replaces. It is the distributor's twin, not a loose
 * impression of it:
 *
 * - Same column source: consumes `useMasonryColumns` directly (identical
 *   column count, identical SSR snapshot and hydration correction timing
 *   as the real grid — at 390/768/1280 both agree on 2/3/4 columns).
 * - Same container math: measures itself with the band's own
 *   `useContainerWidth` (same 1280 fallback, same first-commit timing),
 *   so column widths and the dense shortest-column slotting run the same
 *   arithmetic as `Band` — in px, media + a fixed `TILE_INFO_ESTIMATE_PX`
 *   metadata reservation, exactly the distributor's estimate formula.
 * - Same ratio source: the deterministic draw spans the feed's portrait
 *   ratio band (server-truth `mediaAspectRatio` values cluster here; per
 *   unit they are unknowable before the response, so the skeleton draws
 *   the distribution, seeded so SSR and every client mount agree).
 *
 * The metadata reservation is the load-bearing parity fix: the real
 * TileMetadata budget is a fixed ≈88px at every column count, so the
 * skeleton reserves exactly that (the old width-proportional meta block
 * under-reserved at mobile widths and the swap grew every tile). What
 * remains at the swap is only the per-tile ratio delta — statistical by
 * necessity, structural parity by design.
 *
 * Lives in feed/masonry (not ui/) because it shares the masonry domain's
 * hooks and constants; `ui/Skeleton`'s older MasonrySkeleton remains for
 * consumers outside this domain.
 */

import { useMemo } from 'react';
import { Skeleton } from '@/components/ui/Skeleton';
import { TILE_INFO_ESTIMATE_PX } from './MasonryTypes';
import { useMasonryColumns } from './useMasonryColumns';
import { useContainerWidth } from './useContainerWidth';

/** Deterministic 0..1 hash — the skeleton's ratio draw must be identical
 *  on the server render and every client mount; Math.random() would tear
 *  hydration and reshuffle tile heights each pass. */
function ratioSample(seed: number): number {
  let a = (seed + 0x9e3779b9) >>> 0;
  a = Math.imul(a ^ (a >>> 16), 0x21f0aaad);
  a = Math.imul(a ^ (a >>> 15), 0x735a2d97);
  a ^= a >>> 15;
  return (a >>> 0) / 4294967296;
}

/** Feed listing media displays inside the clamped band
 *  (clampFeedMediaAspectRatio — 0.75 portrait floor; real serve ratios
 *  cluster ≈0.75–1.0, median ~0.8 — the same band `unitRatio` resolves,
 *  whose fallback is the 3:4 editorial default). The skeleton draws from
 *  that band — the average of two uniform samples biases toward the
 *  median, matching the feed's real ratio spread. */
function skeletonTileRatio(index: number): number {
  const a = ratioSample(index * 2 + 11);
  const b = ratioSample(index * 2 + 97);
  return 0.75 + ((a + b) / 2) * 0.3;
}

export function MasonrySkeleton({
  columns: columnsProp,
  count,
}: {
  columns?: number;
  count?: number;
}) {
  const measuredColumns = useMasonryColumns();
  const columns = columnsProp ?? measuredColumns;
  const [containerRef, width, rowGapPx] = useContainerWidth();

  const lanes = useMemo(() => {
    const effectiveWidth = width > 0 ? width : 1280;
    const colWidth = (effectiveWidth - (columns - 1) * rowGapPx) / columns;
    const heights = new Array<number>(columns).fill(0);
    const out: number[][] = Array.from({ length: columns }, () => []);
    // Default `columns * 3` tiles — enough rows to fill the viewport at
    // any column count (a six-tile grid collapses to one row on wide
    // canvases and the loaded feed doubles the page height).
    for (let i = 0; i < (count ?? columns * 3); i += 1) {
      let target = 0;
      for (let c = 1; c < columns; c += 1) {
        if (heights[c] < heights[target]) target = c;
      }
      out[target].push(i);
      // The distributor's estimate formula: media at the column width
      // over the ratio, plus the fixed metadata reservation.
      heights[target] += colWidth / skeletonTileRatio(i) + TILE_INFO_ESTIMATE_PX;
    }
    return out;
  }, [columns, count, width, rowGapPx]);

  return (
    <div
      ref={containerRef}
      className="flex items-start gap-[max(4px,var(--density-row-gap))] px-1.5 sm:px-2 lg:px-4"
      role="status"
      aria-busy
      aria-label="Loading feed"
    >
      {lanes.map((lane, c) => (
        <div
          key={c}
          className="flex min-w-0 flex-1 flex-col gap-[max(4px,var(--density-row-gap))]"
        >
          {lane.map((i) => (
            <div key={i}>
              <Skeleton
                className="w-full rounded-xl"
                style={{ aspectRatio: String(skeletonTileRatio(i)) }}
              />
              {/* Metadata — the exact TileMetadata reservation (fixed
                  px, border-box), with shimmer bars sketching the real
                  line structure: identity (2-line clamp) → price →
                  facts. */}
              <div
                className="flex flex-col px-0.5 pt-2"
                style={{ height: TILE_INFO_ESTIMATE_PX }}
              >
                <Skeleton className="h-4 w-[70%]" />
                <Skeleton className="mt-1 h-4 w-[45%]" />
                <Skeleton className="mt-1.5 h-5 w-[30%]" />
                <Skeleton className="mt-1 h-3.5 w-[52%]" />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
