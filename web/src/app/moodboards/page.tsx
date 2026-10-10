'use client';

/**
 * Moodboards hub — port of the mobile MoodboardHomeScreen:
 * a search field, the "Your moodboards" rail (create tile + owned
 * boards), and the public discovery masonry with curator rows.
 *
 * Both lists paginate on the wire's {items, hasMore, nextOffset}
 * contract (limit+1 server-side; the fixture pools slice into the same
 * shape) — the rail grows via a rail-end Load more, the masonry via a
 * quiet tail action, and an exhausted feed says so. In fixture mode the
 * owned rail merges fixture MOODBOARDS with member-created overlays;
 * discovery resolves PUBLIC_MOODBOARDS from the content fixtures.
 */

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { StateGate } from '@/components/flagship/StateGate';
import { Icon } from '@/components/ui/Icon';
import { ListEnd } from '@/components/ui/ListEnd';
import { ScopedSearchField } from '@/components/ui/ScopedSearchField';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  OwnedBoardCard,
  PublicBoardCard,
  type OwnedBoardCardData,
  type PublicBoardCardData,
} from '@/components/moodboard/MoodboardBoardCard';
import { CreateMoodboardSheet } from '@/components/moodboard/CreateMoodboardSheet';
import { useMasonryColumns } from '@/components/feed/MasonryGrid';
import type { ProfileBoard } from '@/components/profile/fixtures';
import { useBoardPrefs } from '@/components/profile/boardPrefs';
import { listingById } from '@/lib/data/fixtures';
import type { Moodboard } from '@/lib/contracts/domain';
import { useMoodboardEdits } from '@/lib/store/moodboards';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';
import {
  useMyMoodboards,
  usePublicMoodboards,
} from '@/lib/hooks/moodboard-queries';
import { useOnlineStatus } from '@/lib/offline/useOnlineStatus';

const LIVE = DATA_MODE === 'live';

/** Rail skeleton — three board-shaped tiles matching the owned rail's
 *  square collage cover (title + count overlay inside the frame). */
function RailSkeleton() {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <div key={i} className="w-40 shrink-0 sm:w-44 lg:w-48" aria-hidden>
          <Skeleton className="aspect-square w-full rounded-xl" />
        </div>
      ))}
    </>
  );
}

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

export default function MoodboardsPage() {
  const router = useRouter();
  const { user, isGuest, sessionLoading } = useSession();
  const { isOffline } = useOnlineStatus();
  const columns = useMasonryColumns();
  const privacyPrefs = useBoardPrefs((s) => s.boards);
  const renames = useMoodboardEdits((s) => s.boards);
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const q = query.trim().toLowerCase();

  // Both lists paginate on the same {items, hasMore, nextOffset}
  // contract — GET /me/moodboards (auth-gated — guests have none) and
  // GET /moodboards (public boards) in live mode, the sliced fixture
  // pools otherwise. Pages walk nextOffset; search stays a filter over
  // what's loaded. In live mode no local overlay merges — the server is
  // the source of truth.
  const myBoardsQuery = useMyMoodboards({
    enabled: LIVE ? !isGuest : true,
    ownerId: user?.id ?? 'me',
  });
  const publicBoardsQuery = usePublicMoodboards();

  const myBoardRows = useMemo(
    () => (myBoardsQuery.data?.pages ?? []).flatMap((p) => p.items),
    [myBoardsQuery.data],
  );
  const publicBoardRows = useMemo(
    () => (publicBoardsQuery.data?.pages ?? []).flatMap((p) => p.items),
    [publicBoardsQuery.data],
  );

  const ownedBoards = useMemo<OwnedBoardCardData[]>(() => {
    if (LIVE) {
      return (myBoardRows as Moodboard[])
        .filter((b) => !q || b.title.toLowerCase().includes(q))
        .map((b) => ({
          id: b.id,
          title: b.title,
          isPrivate: b.isPublic !== true,
          itemCount: b.itemCount ?? b.thumbs?.length ?? 0,
          createdAt: b.createdAt,
          images: b.thumbs && b.thumbs.length > 0
            ? b.thumbs
            : b.coverUri
              ? [b.coverUri]
              : [],
        }));
    }
    return (myBoardRows as ProfileBoard[])
      .map((b) => ({
        id: b.id,
        title: renames[b.id]?.title ?? b.title,
        isPrivate: privacyPrefs[b.id]?.isPrivate ?? b.isPrivate ?? false,
        itemCount: b.itemIds.length,
        createdAt: b.createdAt,
        images: b.itemIds
          .map((id) => listingById(id)?.images[0])
          .filter((s): s is string => Boolean(s)),
      }))
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
      .filter((b) => !q || b.title.toLowerCase().includes(q));
  }, [myBoardRows, renames, privacyPrefs, q]);

  const publicBoards = useMemo<PublicBoardCardData[]>(() => {
    return publicBoardRows
      .filter(
        (b) =>
          !q ||
          b.title.toLowerCase().includes(q) ||
          (b.description ?? '').toLowerCase().includes(q) ||
          (b.curator ?? '').toLowerCase().includes(q),
      )
      .map((b) => ({
        id: b.id,
        title: b.title,
        coverUri: b.coverUri,
        aspectRatio: b.aspectRatio ?? 4 / 3,
        curator: b.curator ?? null,
        curatorAvatar: b.curatorAvatar ?? null,
        itemCount: b.itemCount ?? b.thumbs?.length ?? 0,
      }));
  }, [q, publicBoardRows]);

  // Balanced masonry tracks the shared feed column rhythm, capped at 5 —
  // the 1200px canvas keeps tiles ~230px at the top end.
  const discoveryColumns = Math.min(columns, 5);
  const discoveryCols = useMemo(
    () => distributeBoards(publicBoards, discoveryColumns),
    [publicBoards, discoveryColumns],
  );

  return (
    <div className="mx-auto max-w-content pb-16">
      {/* Header — title + quiet search, mirroring the mobile home header */}
      <header className="flex items-center gap-3 px-4 pb-2 pt-3 sm:px-6">
        <h1 className="text-screen-title text-text-primary">
          Moodboards
        </h1>
        <ScopedSearchField
          value={query}
          onChange={setQuery}
          placeholder="Search boards"
          aria-label="Search moodboards"
          className="ml-auto w-44 sm:w-64 lg:w-72"
        />
      </header>

      {/* Your boards — horizontal rail led by the create tile */}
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
            onClick={() => setCreateOpen(true)}
            className="pressable relative shrink-0 text-meta text-text-secondary after:absolute after:-inset-x-1 after:-inset-y-4 after:content-[''] hover:text-text-primary"
          >
            New board
          </button>
        </div>
        <div className="no-scrollbar mt-3 flex gap-3 overflow-x-auto px-4 pb-1 sm:px-6">
          {/* Create tile — dashed frame, first in the rail */}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            aria-label="Create a new moodboard"
            className="pressable block w-40 shrink-0 sm:w-44 lg:w-48"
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

          {myBoardsQuery.isLoading || (LIVE && sessionLoading) ? (
            <RailSkeleton />
          ) : LIVE && myBoardsQuery.isError ? (
            <div className="flex w-40 shrink-0 flex-col items-start justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-6 sm:w-44">
              <p className="text-meta text-text-muted">
                {isOffline
                  ? 'You’re offline — your boards will load when you reconnect.'
                  : 'Couldn’t load your boards.'}
              </p>
              <button
                type="button"
                onClick={() => void myBoardsQuery.refetch()}
                className="pressable text-meta font-semibold text-text-primary"
              >
                Try again
              </button>
            </div>
          ) : LIVE && isGuest ? (
            <button
              type="button"
              onClick={() => router.push('/auth')}
              className="pressable flex w-40 shrink-0 flex-col items-start justify-center gap-1 rounded-xl border border-border px-4 py-6 text-left sm:w-44"
            >
              <span className="text-meta font-semibold text-text-primary">Sign in</span>
              <span className="text-meta text-text-muted">
                Your boards live on your account.
              </span>
            </button>
          ) : (
            <>
              {ownedBoards.map((b) => <OwnedBoardCard key={b.id} board={b} />)}
              {/* Rail-end pagination — the wire's nextOffset walks by
                  hand (a deliberate step, not a scroll trap). The dashed
                  frame is this rail's affordance-tile grammar (see the
                  create tile); a failed append becomes an inline retry,
                  an exhausted list ends with a quiet cap once paging
                  actually happened. */}
              {myBoardsQuery.hasNextPage ||
              myBoardsQuery.isFetchNextPageError ? (
                <div className="w-40 shrink-0 self-start sm:w-44 lg:w-48">
                  <button
                    type="button"
                    onClick={() => void myBoardsQuery.fetchNextPage()}
                    disabled={myBoardsQuery.isFetchingNextPage}
                    aria-busy={myBoardsQuery.isFetchingNextPage}
                    className="pressable flex aspect-square w-full items-center justify-center rounded-xl border border-dashed border-border px-3 text-center text-meta font-semibold text-text-secondary transition-colors hover:text-text-primary"
                  >
                    {myBoardsQuery.isFetchingNextPage
                      ? 'Loading…'
                      : myBoardsQuery.isFetchNextPageError
                        ? 'Couldn’t load — try again'
                        : 'Load more'}
                  </button>
                </div>
              ) : (myBoardsQuery.data?.pages.length ?? 0) > 1 ? (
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
      </section>

      {/* Discover — public boards, balanced masonry with curator rows */}
      <section aria-label="Discover moodboards" className="mt-8 px-4 sm:px-6">
        <h2 className="text-section-title font-semibold text-text-primary">
          Discover
        </h2>
        <StateGate
          domain="search"
          isLoading={publicBoardsQuery.isLoading}
          isError={publicBoardsQuery.isError}
          isEmpty={publicBoards.length === 0}
          filtered={Boolean(q)}
          skeleton={<DiscoverSkeleton columns={discoveryColumns} />}
          onRetry={() => void publicBoardsQuery.refetch()}
          emptyAction={{ label: 'New moodboard', onClick: () => setCreateOpen(true) }}
          copy={{
            error: "Couldn't load boards",
            errorRecovery: 'Check your connection and try again.',
            offline: 'Boards will load when you reconnect.',
            empty: 'No public boards yet — start your own and share it when it’s ready.',
            emptyFiltered: `No boards match “${query.trim()}”`,
          }}
          compact
        >
          <div
            className="mt-3 grid items-start gap-3"
            style={{ gridTemplateColumns: `repeat(${discoveryColumns}, minmax(0,1fr))` }}
          >
            {discoveryCols.map((col, ci) => (
              <div key={ci} className="flex flex-col gap-3">
                {col.map((b) => (
                  <PublicBoardCard key={b.id} board={b} />
                ))}
              </div>
            ))}
          </div>
        </StateGate>

        {/* Discovery pagination — Load more walks the wire's nextOffset
            by hand (a deliberate step, not a scroll trap). A failed
            append disarms to an inline retry; an exhausted feed ends
            with the same quiet marker the home/explore tails use. */}
        {publicBoardsQuery.hasNextPage ||
        publicBoardsQuery.isFetchNextPageError ? (
          <div className="flex flex-col items-center gap-2 pt-8">
            {publicBoardsQuery.isFetchNextPageError ? (
              <button
                type="button"
                onClick={() => void publicBoardsQuery.fetchNextPage()}
                className="pressable rounded-md px-3 py-2 text-caption font-semibold text-brand"
              >
                Couldn&apos;t load more — try again
              </button>
            ) : publicBoardsQuery.isFetchingNextPage ? (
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
                onClick={() => void publicBoardsQuery.fetchNextPage()}
                className="pressable min-h-11 rounded-md px-4 text-body font-semibold text-brand"
              >
                Load more
              </button>
            )}
          </div>
        ) : publicBoardsQuery.hasNextPage === false &&
          publicBoards.length > 0 ? (
          <ListEnd />
        ) : null}
      </section>

      <CreateMoodboardSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
      />
    </div>
  );
}
