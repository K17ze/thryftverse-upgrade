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

import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import { MasonryGrid } from '@/components/feed/MasonryGrid';
import { DiscoveryFeedBranch, type DiscoveryFeedBand } from '@/components/feed/DiscoveryFeedBranch';
import { useDiscoveryFeedLayout } from '@/components/feed/useDiscoveryFeedLayout';
import { CuratedEditsRail } from '@/components/discovery/CuratedEditsRail';
import { LooksMoodboards } from './LooksMoodboards';
import { ClosetsToFollow } from './ClosetsToFollow';

/** Authored bands keyed by the feed position (unit count) they follow. */
const BANDS: DiscoveryFeedBand[] = [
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
  const { ref, bands } = useDiscoveryFeedLayout(units, columns, BANDS, { dense: true });

  // Single-grid states — loading skeleton, retry, or the (possibly
  // department-scoped) empty state. Same grammar the stacked
  // composition renders below lg.
  if (isLoading || isError || units.length === 0) {
    return (
      <div ref={ref} className="mt-3 px-2">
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
          dense
        />
      </div>
    );
  }

  return (
    <div ref={ref} className="mt-3 flex flex-col">
      <DiscoveryFeedBranch units={units} columns={columns} bands={bands} wallClassName="px-2" dense />
    </div>
  );
}
