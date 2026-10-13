'use client';

/**
 * MoodboardsRail — the hub's "Your moodboards" lane, port of the mobile
 * MoodboardHomeScreen owned rail: a horizontal scroller led by the
 * dashed create tile, owned-board cards, then rail-end pagination — a
 * deliberate Load more step, an inline retry on a failed append, and a
 * quiet cap once the list is exhausted. Live guests get a sign-in tile;
 * a failed first page degrades to an inline retry tile.
 */

import { DATA_MODE } from '@/lib/api/client';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { Notice } from '@/components/ui/Notice';
import type { useMyMoodboards } from '@/lib/hooks/moodboard-queries';
import {
  OwnedBoardCard,
  type OwnedBoardCardData,
} from './MoodboardBoardCard';

const LIVE = DATA_MODE === 'live';

/** Rail skeleton — three board-shaped tiles matching the owned rail's
 *  square collage cover (title + count overlay inside the frame). */
function RailSkeleton() {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <div key={i} className="w-40 shrink-0 sm:w-44 lg:flex lg:w-64 lg:items-center lg:gap-3" aria-hidden>
          <Skeleton className="aspect-square w-full rounded-xl lg:w-24 lg:shrink-0" />
          <div className="hidden min-w-0 flex-1 lg:block">
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="mt-2 h-3 w-3/5" />
          </div>
        </div>
      ))}
    </>
  );
}

interface MoodboardsRailProps {
  boards: OwnedBoardCardData[];
  /** The owned-boards feed — pagination walks the wire's nextOffset. */
  query: ReturnType<typeof useMyMoodboards>;
  /** Live session still resolving — hold the skeleton until truth lands. */
  sessionLoading: boolean;
  isOffline: boolean;
  /** Live guests have no owned boards — a sign-in tile replaces them. */
  guestGate: boolean;
  searchText: string;
  onCreate: () => void;
  onSignIn: () => void;
}

export function MoodboardsRail({
  boards,
  query,
  sessionLoading,
  isOffline,
  guestGate,
  searchText,
  onCreate,
  onSignIn,
}: MoodboardsRailProps) {
  return (
    <section aria-label="Your moodboards" className="mt-3">
      <div className="flex items-baseline justify-between px-4 sm:px-6">
        <h2 className="text-section-title font-semibold text-text-primary">
          Your moodboards
        </h2>
        {/* Quiet trailing action — the bleed pattern keeps the 15px
            meta label while the invisible frame carries the 44px
            target (ListingManagementToolbar grammar). */}
        <button
          type="button"
          onClick={onCreate}
          className="pressable relative shrink-0 text-meta text-text-secondary after:absolute after:-inset-x-1 after:-inset-y-4 after:content-[''] hover:text-text-primary"
        >
          New board
        </button>
      </div>
      <div className="no-scrollbar mt-3 flex gap-3 overflow-x-auto px-4 pb-1 sm:px-6">
        {/* Create tile — dashed frame, first in the rail */}
        <button
          type="button"
          onClick={onCreate}
          className="pressable block w-40 shrink-0 sm:w-44 lg:hidden"
        >
          <span className="flex aspect-square items-center justify-center rounded-xl border border-dashed border-border bg-surface text-text-muted transition-colors hover:text-text-primary">
            <Icon name="plus" size={32} />
          </span>
          <span className="block pt-2 text-left text-body font-semibold text-text-secondary">
            New moodboard
          </span>
          <span className="block text-left text-meta text-text-muted">
            Pick a theme
          </span>
        </button>

        {query.isLoading || (LIVE && sessionLoading) ? (
          <RailSkeleton />
        ) : LIVE && query.isError && !query.data ? (
          <div className="flex w-40 shrink-0 flex-col items-start justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-6 sm:w-44">
            <p className="text-meta text-text-muted">
              {isOffline
                ? 'You’re offline — your boards will load when you reconnect.'
                : 'Couldn’t load your boards.'}
            </p>
            <button
              type="button"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
              aria-busy={query.isFetching}
              className="pressable min-h-11 text-meta font-semibold text-text-primary disabled:opacity-50"
            >
              Try again
            </button>
          </div>
        ) : guestGate ? (
          <button
            type="button"
            onClick={onSignIn}
            className="pressable flex w-40 shrink-0 flex-col items-start justify-center gap-1 rounded-xl border border-border px-4 py-6 text-left sm:w-44"
          >
            <span className="text-meta font-semibold text-text-primary">Sign in</span>
            <span className="text-meta text-text-muted">
              Your boards live on your account.
            </span>
          </button>
        ) : (
          <>
            {boards.map((b) => <OwnedBoardCard key={b.id} board={b} />)}
            {boards.length === 0 ? (
              <p role="status" className="py-3 text-meta text-text-muted">
                {searchText.trim() ? 'No matching boards in your library.' : 'Your saved moodboards will appear here.'}
              </p>
            ) : null}
            {/* Rail-end pagination — the wire's nextOffset walks by
                hand (a deliberate step, not a scroll trap). The dashed
                frame is this rail's affordance-tile grammar (see the
                create tile); a failed append becomes an inline retry,
                an exhausted list ends with a quiet cap once paging
                actually happened. */}
            {query.hasNextPage || query.isFetchNextPageError ? (
              <div className="w-40 shrink-0 self-start sm:w-44 lg:w-48">
                <button
                  type="button"
                  onClick={() => void query.fetchNextPage()}
                  disabled={query.isFetchingNextPage}
                  aria-busy={query.isFetchingNextPage}
                  className="pressable flex aspect-square w-full items-center justify-center rounded-xl border border-dashed border-border px-3 text-center text-meta font-semibold text-text-secondary transition-colors hover:text-text-primary lg:aspect-auto lg:min-h-24 lg:rounded-none lg:border-0"
                >
                  {query.isFetchingNextPage
                    ? 'Loading…'
                    : query.isFetchNextPageError
                      ? 'Couldn’t load — try again'
                      : 'Load more'}
                </button>
              </div>
            ) : (query.data?.pages.length ?? 0) > 1 ? (
              <div className="flex w-24 shrink-0 flex-col items-center justify-center gap-2 self-stretch">
                <span className="h-8 w-px bg-border-subtle" aria-hidden />
                <p className="text-center text-meta text-text-muted">
                  That’s all your boards
                </p>
              </div>
            ) : null}
          </>
        )}
      </div>
      {query.isError && query.data ? (
        <Notice role="status" tone="warning" edge="band" className="mx-4 mt-3 sm:mx-6"
          action={<button type="button" onClick={() => void query.refetch()} disabled={query.isFetching} aria-busy={query.isFetching} className="pressable min-h-11 px-2 font-semibold disabled:opacity-50">{query.isFetching ? 'Checking…' : 'Try again'}</button>}
        >Couldn&rsquo;t refresh your boards. Showing the last loaded results.</Notice>
      ) : null}
    </section>
  );
}
