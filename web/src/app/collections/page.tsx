'use client';

/**
 * Collections — the hub. "Your collections" (your closet + saved boards) on
 * a square cover-collage grid; member-curated edits on a snap rail below,
 * matching the mobile collections/closet surface. Create is a name+privacy
 * sheet writing to the session collection store.
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/Toast';
import { UserCollectionCard } from '@/components/collections/UserCollectionCard';
import { CuratedRail } from '@/components/collections/CuratedRail';
import { CreateCollectionSheet } from '@/components/collections/CreateCollectionSheet';
import { CollectionsPageSkeleton } from '@/components/collections/CollectionsSkeleton';
import { StateGate } from '@/components/flagship/StateGate';
import { DATA_MODE } from '@/lib/api/client';
import { useArchivedCollections, useUserCollections } from '@/lib/hooks/collections-queries';
import { useMyListings } from '@/lib/hooks/queries';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useSession } from '@/lib/session/SessionProvider';
import { useHydrated } from '@/lib/store/useStore';
import { useCollectionEdits } from '@/lib/store/collectionEdits';
import { BoardSortControl } from '@/components/profile/BoardSortControl';
import { sortBoards, useBoardPrefs } from '@/components/profile/boardPrefs';
import { useBoardCoverThumbs } from '@/components/profile/boardMedia';
import { getListingCoverUri } from '@/lib/utils/media';
import type { UserCollection } from '@/lib/data/fixtures-collections';

/** One grid row — the session collection plus the owner's cover pick. */
type BoardRow = UserCollection & { coverItemId: string | null; archived: boolean };

/** Board card — the collage resolves through the live-aware hook so a
 *  live board never renders catalogue ghosts (fixture keeps the same
 *  derivation). */
function CollectionBoardCard({ collection }: { collection: BoardRow }) {
  const thumbs = useBoardCoverThumbs(
    collection.itemIds,
    4,
    undefined,
    collection.coverItemId,
  );
  return (
    <UserCollectionCard
      href={`/collection/${collection.id}`}
      name={collection.name}
      thumbs={thumbs}
      count={collection.itemIds.length}
      isPrivate={collection.isPrivate}
      updatedAt={collection.updatedAt}
    />
  );
}

export default function CollectionsPage() {
  const router = useRouter();
  const { show } = useToast();
  const { user, isGuest, sessionLoading } = useSession();
  const { requireAuth, wall } = useSignupWall();
  const [createOpen, setCreateOpen] = useState(false);

  /** Creation is account-bound — guests get the soft wall, not the sheet. */
  const requestCreate = () => {
    if (requireAuth('save_item')) setCreateOpen(true);
  };

  // Both reads are owner-scoped in live mode — guests get the sign-in
  // wall below, so the queries stay parked instead of firing a 401.
  const {
    data: collections,
    isLoading,
    isError,
    refetch,
  } = useUserCollections({ enabled: !!user });
  const { data: myListings } = useMyListings({ enabled: !!user });
  const hydrated = useHydrated();
  const overlays = useCollectionEdits((s) => s.boards);
  const boardPrefs = useBoardPrefs((s) => s.boards);
  const boardSort = useBoardPrefs((s) => s.sort);

  const closetThumbs = useMemo(
    () =>
      (myListings ?? [])
        .map((l) => getListingCoverUri(l.images))
        .filter(Boolean)
        .slice(0, 4),
    [myListings],
  );

  // Owner edits made on /collection/[id] persist in the overlay stores —
  // apply them post-hydration so the hub's counts, privacy and collages
  // agree. Archived boards leave the grid; the detail route still resolves
  // them and offers unarchive.
  //
  // The archive TRUTH differs by mode: live reads are server-filtered (the
  // default lane never carries archived rows), so a stale local flag must not
  // hide a server-active board — the server's stamp is the state. Fixture
  // boards have no server row, so the local pref flag owns their archive.
  const boards = useMemo<BoardRow[]>(
    () =>
      sortBoards(
        (collections ?? [])
          .map((c) => {
            const pref = hydrated ? boardPrefs[c.id] : undefined;
            const override = hydrated ? overlays[c.id]?.itemIds : undefined;
            return {
              ...c,
              itemIds: override ?? c.itemIds,
              isPrivate: pref?.isPrivate ?? c.isPrivate,
              coverItemId: pref?.coverItemId ?? null,
              archived:
                DATA_MODE === 'live'
                  ? c.archivedAt != null
                  : pref?.archived === true,
            };
          })
          .filter((c) => !c.archived),
        boardSort,
      ),
    [collections, hydrated, overlays, boardPrefs, boardSort],
  );

  // The archive lane is a separate server read (GET /collections?archived=true,
  // most recently archived first). A failed archive read never raises the
  // active grid's error state — the lanes stay disjoint.
  const { data: archivedCollections } = useArchivedCollections({ enabled: !!user });
  const archivedBoards = useMemo<BoardRow[]>(
    () =>
      (archivedCollections ?? []).map((c) => ({
        ...c,
        coverItemId: null,
        archived: true,
      })),
    [archivedCollections],
  );

  const handleCreated = (collection: UserCollection) => {
    show('Collection created', 'success');
    router.push(`/collection/${collection.id}`);
  };

  // Session load is still a pending truth — the wall and the query gate
  // both need the resolved member before either renders honestly.
  if (sessionLoading || (user && isLoading)) {
    return (
      <div className="mx-auto max-w-shell pb-16">
        <CollectionsPageSkeleton />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="mx-auto max-w-shell">
        <StateGate
          domain="inventory"
          isLoading={false}
          isError
          onRetry={() => void refetch()}
          copy={{
            error: "Couldn't load collections",
            errorRecovery: "Your collections couldn't be synced. Check your connection and try again.",
          }}
        >
          {null}
        </StateGate>
      </div>
    );
  }

  // This hub is the member's own boards — guests get the sign-in ask, not
  // the fixture demo account's collections.
  if (isGuest || !user) {
    return (
      <div className="mx-auto max-w-shell">
        <EmptyState
          icon="folder"
          title="Your collections live here"
          subtitle="Sign in to see your boards and closet."
          actionLabel="Sign in"
          onAction={() => router.push('/auth')}
        />
      </div>
    );
  }

  const closetCount = myListings?.length ?? 0;
  const nothingToShow = boards.length === 0 && closetCount === 0;

  return (
    <div className="mx-auto max-w-shell pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-5 sm:px-6">
        <h1 className="text-screen-title text-text-primary">Collections</h1>
        <div className="flex items-center gap-1">
          <Link
            href="/poster/archive"
            className="pressable inline-flex h-9 items-center gap-1.5 rounded-md px-3.5 text-caption font-medium text-text-primary transition-colors hover:bg-surface-alt"
          >
            <Icon name="images" size={16} />
            Poster archive
          </Link>
          <Button
            variant="outline"
            size="sm"
            icon="plus"
            onClick={requestCreate}
          >
            New collection
          </Button>
        </div>
      </div>

      <section aria-label="Your collections" className="mt-6">
        <h2 className="sr-only">Your collections</h2>
        <div className="flex items-center justify-end gap-3 border-b border-border-subtle px-4 pb-3 sm:px-6">
          <span className="tnum text-meta text-text-muted">
            {boards.length + 1} {boards.length + 1 === 1 ? 'board' : 'boards'}
          </span>
          <BoardSortControl />
        </div>

        {nothingToShow ? (
          <EmptyState
            icon="folder"
            title="No collections yet"
            subtitle="Group saved items by style, season, or vibe."
            actionLabel="Create collection"
            onAction={requestCreate}
            compact
          />
        ) : (
          <div className="mt-5 grid grid-cols-2 gap-3 px-4 sm:grid-cols-3 sm:px-6 lg:grid-cols-4 xl:grid-cols-5">
            {/* Your closet — the shopfront board, always first (closet-<id>). */}
            <UserCollectionCard
              href={`/collection/closet-${user.id}`}
              name="Your closet"
              thumbs={closetThumbs}
              count={closetCount}
            />
            {boards.map((c) => (
              <CollectionBoardCard key={c.id} collection={c} />
            ))}
          </div>
        )}
      </section>

      {/* Archived collections — one quiet heading over the same card grammar.
          The detail route still resolves each row and offers unarchive. The
          section renders below the empty state too: a member whose only
          collections are archived still finds their way back. */}
      {archivedBoards.length > 0 ? (
        <section aria-label="Archived collections" className="mt-10">
          <h2 className="px-4 text-caption font-semibold uppercase tracking-wide text-text-muted sm:px-6">
            Archived · {archivedBoards.length}{' '}
            {archivedBoards.length === 1 ? 'collection' : 'collections'}
          </h2>
          <div className="mt-4 grid grid-cols-2 gap-3 px-4 sm:grid-cols-3 sm:px-6 lg:grid-cols-4 xl:grid-cols-5">
            {archivedBoards.map((c) => (
              <CollectionBoardCard key={c.id} collection={c} />
            ))}
          </div>
        </section>
      ) : null}

      <CuratedRail />

      <CreateCollectionSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={handleCreated}
      />
      {wall}
    </div>
  );
}
