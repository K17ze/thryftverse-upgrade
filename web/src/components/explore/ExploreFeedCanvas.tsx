'use client';

/**
 * ExploreFeedCanvas — the desktop (lg+) feed body, adapted from
 * HomeFeed's composition rule: the masonry renders as sequential chunks
 * with the member-authored bands — CuratedEditsRail, LooksMoodboards,
 * ClosetsToFollow — interleaved between them instead of stacked as
 * equal-weight shelves ahead of the feed. Products lead.
 *
 * A band only renders while the feed actually continues past its
 * breakpoint, so a department-filtered or short serve stays clean —
 * the same honesty rule the home bands follow. Loading, error and
 * empty states fall back to the single-grid path unchanged.
 */

import { Fragment, useMemo } from 'react';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import { MasonryGrid } from '@/components/feed/MasonryGrid';
import { CuratedEditsRail } from '@/components/discovery/CuratedEditsRail';
import { LooksMoodboards } from './LooksMoodboards';
import { ClosetsToFollow } from './ClosetsToFollow';

/** Authored bands keyed by the feed position (unit count) they follow. */
const BANDS: { after: number; Module: React.ComponentType }[] = [
  { after: 10, Module: CuratedEditsRail },
  { after: 20, Module: LooksMoodboards },
  { after: 30, Module: ClosetsToFollow },
];

interface ExploreFeedCanvasProps {
  units: DiscoveryFeedUnit[];
  columns: number;
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  emptySubtitle?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}

export function ExploreFeedCanvas({
  units,
  columns,
  isLoading,
  isError,
  onRetry,
  emptyTitle,
  emptySubtitle,
  emptyActionLabel,
  onEmptyAction,
}: ExploreFeedCanvasProps) {
  // Split the feed at the band breakpoints → chunks interleaved with bands.
  const chunks = useMemo(() => {
    const bounds = [0, ...BANDS.map((b) => b.after), units.length];
    const out: DiscoveryFeedUnit[][] = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      out.push(units.slice(bounds[i], bounds[i + 1]));
    }
    return out;
  }, [units]);

  // Single-grid states — loading skeleton, retry, or the (possibly
  // department-scoped) empty state. Same grammar the stacked
  // composition renders below lg.
  if (isLoading || isError || units.length === 0) {
    return (
      <div className="mt-3 px-2">
        <MasonryGrid
          units={units}
          columns={columns}
          isLoading={isLoading}
          isError={isError}
          onRetry={onRetry}
          emptyTitle={emptyTitle}
          emptySubtitle={emptySubtitle}
          emptyActionLabel={emptyActionLabel}
          onEmptyAction={onEmptyAction}
          showSeller
        />
      </div>
    );
  }

  return (
    <div className="mt-3 flex flex-col">
      {chunks.map((chunk, i) => {
        const band = i < BANDS.length ? BANDS[i] : null;
        const showBand = band !== null && units.length > band.after;
        if (chunk.length === 0 && !showBand) return null;
        return (
          <Fragment key={i}>
            {chunk.length > 0 ? (
              /* Same top-up the stacked composition gives the grid — the
                  tiles' outer columns land on the 24px canvas edge the
                  pills row and the band headers share. */
              <div className="px-2">
                <MasonryGrid units={chunk} columns={columns} prioritizeFirst={i === 0} showSeller />
              </div>
            ) : null}
            {showBand ? (
              // Offscreen bands skip layout/paint; `auto` swaps the
              // estimate for the real height after first render.
              <div
                style={{
                  contentVisibility: 'auto',
                  containIntrinsicSize: 'auto 360px',
                }}
              >
                <band.Module />
              </div>
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}
