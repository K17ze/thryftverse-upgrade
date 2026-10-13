'use client';

/**
 * MoodboardsDiscovery — the hub's public discovery feed, port of the
 * mobile MoodboardHomeScreen discovery lane: a balanced shortest-column
 * masonry of public boards with curator rows, the StateGate covering
 * load/error/empty/filtered, and a deliberate Load-more tail that
 * retries inline or ends quietly once the feed is exhausted.
 */

import { useMemo } from 'react';
import { StateGate } from '@/components/flagship/StateGate';
import { Icon } from '@/components/ui/Icon';
import { ListEnd } from '@/components/ui/ListEnd';
import { Skeleton } from '@/components/ui/Skeleton';
import type { usePublicMoodboards } from '@/lib/hooks/moodboard-queries';
import {
  PublicBoardCard,
  type PublicBoardCardData,
} from './MoodboardBoardCard';

/** Discovery skeleton — balanced-height tiles + curator rows in the same
 *  masonry grammar the loaded board cards use. */
function DiscoverSkeleton({ columns }: { columns: number }) {
  const ratios = ['4/3', '1/1', '3/4', '4/5', '5/4', '1/1'];
  const cols: string[][] = Array.from({ length: columns }, () => []);
  ratios.forEach((r, i) => cols[i % columns].push(r));
  return (
    <div role="status"
      className="mt-3 grid items-start gap-3"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))` }}
      aria-busy
      aria-label="Loading boards"
    >
      {cols.map((rows, ci) => (
        <div key={ci} className="flex flex-col gap-3">
          {rows.map((r, ri) => (
            <div key={ri}>
              <Skeleton className="w-full rounded-xl" style={{ aspectRatio: r }} />
              <Skeleton className="mt-2 h-3.5 w-4/5" />
              <Skeleton className="mt-1.5 h-3 w-2/5" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Balanced shortest-column distribution keyed on tile aspect ratio —
 *  same grammar as MasonryGrid, local to the board-card masonry. */
function distributeBoards<T extends { aspectRatio: number }>(
  boards: T[],
  columns: number,
): T[][] {
  const heights = new Array(columns).fill(0);
  const cols: T[][] = Array.from({ length: columns }, () => []);
  for (const b of boards) {
    let target = 0;
    for (let c = 1; c < columns; c += 1) {
      if (heights[c] < heights[target]) target = c;
    }
    cols[target].push(b);
    heights[target] += 1 / b.aspectRatio + 0.3;
  }
  return cols;
}

interface MoodboardsDiscoveryProps {
  boards: PublicBoardCardData[];
  /** The public-boards feed — pagination walks the wire's nextOffset. */
  query: ReturnType<typeof usePublicMoodboards>;
  /** Shared feed column rhythm — capped inside the section. */
  columns: number;
  /** Active search text — drives the filtered-empty copy. */
  searchText: string;
  onCreate: () => void;
}

export function MoodboardsDiscovery({
  boards,
  query,
  columns,
  searchText,
  onCreate,
}: MoodboardsDiscoveryProps) {
  // Balanced masonry tracks the shared feed column rhythm, capped at 5 —
  // the 1200px canvas keeps tiles ~230px at the top end.
  const discoveryColumns = Math.min(columns, 5);
  const discoveryCols = useMemo(
    () => distributeBoards(boards, discoveryColumns),
    [boards, discoveryColumns],
  );
  const filtered = Boolean(searchText.trim());

  return (
    <section aria-label="Discover moodboards" className="mt-8 px-4 sm:px-6">
      <h2 className="text-section-title font-semibold text-text-primary">
        Discover
      </h2>
      <StateGate
        domain="search"
        isLoading={query.isLoading}
        isError={query.isError && !query.data}
        stale={query.isError && Boolean(query.data)}
        retryPending={query.isFetching}
        isEmpty={boards.length === 0}
        filtered={filtered}
        skeleton={<DiscoverSkeleton columns={discoveryColumns} />}
        onRetry={() => void query.refetch()}
        emptyAction={{ label: 'New moodboard', onClick: onCreate }}
        copy={{
          error: "Couldn't load boards",
          errorRecovery: 'Check your connection and try again.',
          offline: 'Boards will load when you reconnect.',
          stale: "Couldn't refresh boards. Showing the last loaded results.",
          empty: 'No public boards yet — start your own and share it when it’s ready.',
          emptyFiltered: `No boards match “${searchText.trim()}”`,
        }}
        compact
      >
        <div
          className="mt-3 grid items-start gap-3"
          style={{ gridTemplateColumns: `repeat(${discoveryColumns}, minmax(0,1fr))` }}
        >
          {discoveryCols.map((col, ci) => (
            <div key={ci} className="flex flex-col gap-3">
              {col.map((b, rowIndex) => (
                <PublicBoardCard key={b.id} board={b} priority={ci === 0 && rowIndex === 0} />
              ))}
            </div>
          ))}
        </div>
      </StateGate>

      {/* Discovery pagination — Load more walks the wire's nextOffset
          by hand (a deliberate step, not a scroll trap). A failed
          append disarms to an inline retry; an exhausted feed ends
          with the same quiet marker the home/explore tails use. */}
      {query.hasNextPage || query.isFetchNextPageError ? (
        <div className="flex flex-col items-center gap-2 pt-8">
          {query.isFetchNextPageError ? (
            <button
              type="button"
              onClick={() => void query.fetchNextPage()}
              className="pressable rounded-md px-3 py-2 text-caption font-semibold text-brand"
            >
              Couldn&apos;t load more — try again
            </button>
          ) : query.isFetchingNextPage ? (
            <>
              <Icon
                name="refresh"
                size={18}
                className="animate-spin text-text-muted"
              />
              <p className="sr-only" role="status">
                Loading more boards
              </p>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void query.fetchNextPage()}
              className="pressable min-h-11 rounded-md px-4 text-body font-semibold text-brand"
            >
              Load more
            </button>
          )}
        </div>
      ) : query.hasNextPage === false && boards.length > 0 ? (
        <ListEnd />
      ) : null}
    </section>
  );
}
