'use client';

/**
 * RelatedMoodboards — the continuation rail at the foot of board detail
 * (Pinterest "more boards" parity). Live mode reads GET
 * /moodboards/:id/related — the server ranks on real moodboard_items
 * listing overlap, then same curator, then recency. Fixture mode runs
 * the same two signals over PUBLIC_MOODBOARDS so both modes exercise the
 * identical module.
 *
 * Self-omitting: no header over an empty set — a board with no related
 * neighbours simply ends at the view area.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  OwnedBoardCard,
  type OwnedBoardCardData,
} from '@/components/moodboard/MoodboardBoardCard';
import { Rail } from '@/components/ui/Rail';
import { Skeleton } from '@/components/ui/Skeleton';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';
import { listingById } from '@/lib/data/fixtures';
import {
  PUBLIC_MOODBOARDS,
  type PublicMoodboard,
} from '@/lib/data/fixtures-content';

const LIVE = DATA_MODE === 'live';
const RELATED_LIMIT = 12;

/** Simulated fixture latency — the query's AbortSignal drops the pending
 *  timer on cancel/unmount so a torn-down fetch holds no dangling handle. */
const tick = (signal?: AbortSignal, ms = 240) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const id = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(id);
        resolve();
      },
      { once: true },
    );
  });

/** The fixture ranker mirrors the server contract: related = shares a
 *  real listing OR same curator, ordered overlap → curator → recency. */
function rankFixtureBoards(
  sourceId: string,
  sourceItemIds: string[],
  sourceOwnerId: string | null,
): PublicMoodboard[] {
  const src = new Set(sourceItemIds);
  return PUBLIC_MOODBOARDS.filter((b) => b.id !== sourceId)
    .map((b) => ({
      board: b,
      overlap: b.itemIds.reduce((n, id) => n + (src.has(id) ? 1 : 0), 0),
      sameCurator: b.ownerId === sourceOwnerId,
    }))
    .filter((r) => r.overlap > 0 || r.sameCurator)
    .sort(
      (a, b) =>
        b.overlap - a.overlap ||
        Number(b.sameCurator) - Number(a.sameCurator) ||
        b.board.updatedAt.localeCompare(a.board.updatedAt),
    )
    .map((r) => r.board)
    .slice(0, RELATED_LIMIT);
}

interface RelatedMoodboardsProps {
  boardId: string;
  /** Source board owner + items feed the fixture ranker's two signals;
   *  live mode derives both server-side. */
  ownerId?: string | null;
  itemIds?: string[];
}

export function RelatedMoodboards({
  boardId,
  ownerId,
  itemIds,
}: RelatedMoodboardsProps) {
  const query = useQuery<OwnedBoardCardData[]>({
    // Fixture ranking reads the board's live itemIds — key them in so an
    // edit re-derives the set (live mode ranks server-side instead).
    queryKey: [
      'related-moodboards',
      boardId,
      DATA_MODE,
      LIVE ? '' : (itemIds ?? []).join('\n'),
    ],
    enabled: Boolean(boardId),
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      if (LIVE) {
        const page = await socialService.fetchRelatedMoodboards(
          boardId,
          { limit: RELATED_LIMIT },
          signal,
        );
        return page.items.map((b) => ({
          id: b.id,
          title: b.title,
          isPrivate: false,
          itemCount: b.itemCount ?? b.thumbs?.length ?? 0,
          createdAt: b.createdAt,
          images: b.thumbs?.length ? b.thumbs : b.coverUri ? [b.coverUri] : [],
        }));
      }
      await tick(signal);
      return rankFixtureBoards(boardId, itemIds ?? [], ownerId ?? null).map(
        (b) => ({
          id: b.id,
          title: b.title,
          isPrivate: false,
          itemCount: b.itemIds.length,
          createdAt: b.createdAt,
          images: b.itemIds
            .map((id) => listingById(id)?.images[0])
            .filter((s): s is string => Boolean(s))
            .slice(0, 4),
        }),
      );
    },
  });

  const cards = useMemo(() => query.data ?? [], [query.data]);

  // Live read in flight — a quiet board-shaped skeleton band rather than
  // a rail popping in unannounced.
  if (query.isLoading) {
    return (
      <section
        role="status"
        aria-busy
        aria-label="Loading related boards"
        className="border-t border-border-subtle py-6"
      >
        <div className="mb-4 px-4 sm:px-6">
          <Skeleton className="h-5 w-44" />
        </div>
        <div className="flex gap-3 overflow-hidden px-4 sm:px-6">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="w-40 shrink-0 sm:w-44 lg:w-48">
              <Skeleton className="aspect-square w-full rounded-xl" />
              <Skeleton className="mt-2 h-4 w-3/5" />
              <Skeleton className="mt-1.5 h-3 w-2/5" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  // Honest self-omission — nothing related, or the serve failed: the
  // board simply ends here. Never a header over an empty rail.
  if (query.isError || cards.length === 0) return null;

  return (
    <section
      className="border-t border-border-subtle py-6"
      aria-labelledby="related-boards-heading"
    >
      <div className="mb-4 flex items-baseline justify-between gap-3 px-4 sm:px-6">
        <h2
          id="related-boards-heading"
          className="text-section-title font-semibold text-text-primary"
        >
          More boards like this
        </h2>
        <span className="tnum shrink-0 text-meta text-text-muted">
          {cards.length} {cards.length === 1 ? 'board' : 'boards'}
        </span>
      </div>
      <Rail label="More boards like this" count={cards.length}>
        {cards.map((b) => (
          /* listitem wraps the card's link — the role on the anchor
             itself would strip its implicit link role (CuratedEditsRail). */
          <div
            key={b.id}
            role="listitem"
            aria-roledescription="slide"
            className="shrink-0 snap-start"
          >
            <OwnedBoardCard board={b} />
          </div>
        ))}
      </Rail>
    </section>
  );
}
