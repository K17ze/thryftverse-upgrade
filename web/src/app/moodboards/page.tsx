'use client';

/**
 * Moodboards hub — port of the mobile MoodboardHomeScreen:
 * a search field, the "Your moodboards" rail (owned
 * boards), and the public discovery masonry with curator rows. The
 * page is the orchestrator — feed queries, overlay merges and the
 * search input live here; full-library search belongs to the queries.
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
import { ScopedSearchField } from '@/components/ui/ScopedSearchField';
import {
  type OwnedBoardCardData,
  type PublicBoardCardData,
} from '@/components/moodboard/MoodboardBoardCard';
import { MoodboardsRail } from '@/components/moodboard/MoodboardsRail';
import { MoodboardsDiscovery } from '@/components/moodboard/MoodboardsDiscovery';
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
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue';

const LIVE = DATA_MODE === 'live';

export default function MoodboardsPage() {
  const router = useRouter();
  const { user, isGuest, sessionLoading } = useSession();
  const { isOffline } = useOnlineStatus();
  const columns = useMasonryColumns();
  const privacyPrefs = useBoardPrefs((s) => s.boards);
  const renames = useMoodboardEdits((s) => s.boards);
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const searchQuery = useDebouncedValue(query.trim(), 250);

  // Both lists paginate on the same {items, hasMore, nextOffset}
  // contract — GET /me/moodboards (auth-gated — guests have none) and
  // GET /moodboards (public boards) in live mode, the sliced fixture
  // pools otherwise. Search filters the full pool before pagination.
  // In live mode no local overlay merges — the server is
  // the source of truth.
  const myBoardsQuery = useMyMoodboards({
    enabled: LIVE ? !isGuest : true,
    ownerId: user?.id ?? 'me',
    q: searchQuery,
  });
  const publicBoardsQuery = usePublicMoodboards(true, undefined, searchQuery);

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
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }, [myBoardRows, renames, privacyPrefs]);

  const publicBoards = useMemo<PublicBoardCardData[]>(() => {
    return publicBoardRows
      .map((b) => ({
        id: b.id,
        title: b.title,
        coverUri: b.coverUri,
        aspectRatio: b.aspectRatio ?? 4 / 3,
        curator: b.curator ?? null,
        curatorAvatar: b.curatorAvatar ?? null,
        itemCount: b.itemCount ?? b.thumbs?.length ?? 0,
      }));
  }, [publicBoardRows]);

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
          maxLength={120}
          className="ml-auto w-44 sm:w-64 lg:w-72"
        />
      </header>

      {/* Your boards — compact desktop library, with creation in the header. */}
      <MoodboardsRail
        boards={ownedBoards}
        query={myBoardsQuery}
        sessionLoading={sessionLoading}
        isOffline={isOffline}
        guestGate={LIVE && isGuest}
        searchText={searchQuery}
        onCreate={() => setCreateOpen(true)}
        onSignIn={() => router.push('/auth')}
      />

      {/* Discover — public boards, balanced masonry with curator rows */}
      <MoodboardsDiscovery
        boards={publicBoards}
        query={publicBoardsQuery}
        columns={columns}
        searchText={searchQuery}
        onCreate={() => setCreateOpen(true)}
      />

      <CreateMoodboardSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
      />
    </div>
  );
}
