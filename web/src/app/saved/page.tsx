'use client';

/**
 * Saved — favourites, saved items, boards, searches and followed members
 * in one surface. Underline tabs (profile grammar) with honest per-type
 * counts; item grids unsave in place, and every segment has a designed
 * empty state with a recovery CTA.
 */

import { Suspense, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Loading from './loading';
import { ProfileTabs } from '@/components/profile/ProfileTabs';
import { tabId, tabPanelId } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListEnd } from '@/components/ui/ListEnd';
import { StateGate } from '@/components/flagship/StateGate';
import { Icon } from '@/components/ui/Icon';
import { ClosetGrid, ClosetGridSkeleton } from '@/components/profile/ClosetGrid';
import { SaveToBoardSheet } from '@/components/saved/SaveToBoardSheet';
import { SavedLooksRail } from '@/components/saved/SavedLooksRail';
import { FollowedMembers } from '@/components/saved/FollowedMembers';
import { BoardCard, BoardGrid } from '@/components/profile/BoardGrid';
import { BoardResults } from '@/components/profile/BoardResults';
import { boardHref } from '@/components/profile/profileViewModel';
import { useOwnerBoards, type OwnerBoard } from '@/components/profile/useOwnerBoards';
import { BoardSortControl } from '@/components/profile/BoardSortControl';
import { sortBoards, useBoardPrefs } from '@/components/profile/boardPrefs';
import { useBoardCoverThumbs } from '@/components/profile/boardMedia';
import { useListingIds } from '@/lib/hooks/listing-resolution';
import { useStore, useHydrated } from '@/lib/store/useStore';
import { useFollows } from '@/lib/store/follows';
import { USERS } from '@/lib/data/fixtures';
import { useSavedSearches } from '@/lib/store/savedSearches';
import { SavedSearchesPanel } from '@/components/saved/SavedSearchesPanel';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';

type Segment = 'favourites' | 'saved' | 'boards' | 'searches' | 'members';

/** Quiet unavailability line — live ids the server couldn't resolve
 *  (deleted listings, failed reads) are dropped from the grid; the count
 *  is disclosed instead of silently shrinking the list. */
function UnavailableNote({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <p className="px-4 pb-2 text-meta text-text-muted sm:px-6">
      {count} {count === 1 ? 'item' : 'items'} unavailable
    </p>
  );
}

/** Board card — the collage resolves through the live-aware hook so a
 *  live board never renders catalogue ghosts (fixture keeps the same
 *  derivation). Live moodboards carry wire thumbs + itemCount (membership
 *  isn't on the list wire) — those win over the empty itemIds collage. */
function SavedBoardCard({ board }: { board: OwnerBoard }) {
  const resolved = useBoardCoverThumbs(board.itemIds, 4, board.coverUri, board.coverItemId);
  const thumbs = board.thumbs && board.thumbs.length > 0 ? board.thumbs : resolved;
  return (
    <BoardCard
      href={boardHref(board)}
      title={board.title}
      thumbs={thumbs}
      count={board.itemCount === null ? null : board.itemCount ?? board.itemIds.length}
      isPrivate={board.isPrivate}
    />
  );
}

export default function SavedPage() {
  return <Suspense fallback={<Loading />}><SavedContent /></Suspense>;
}

function SavedContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isGuest } = useSession();
  const requestedSection = searchParams.get('section');
  const seg: Segment = requestedSection === 'saved' || requestedSection === 'boards' || requestedSection === 'searches' || requestedSection === 'members'
    ? requestedSection : 'favourites';
  const setSeg = (section: Segment) => {
    const params = new URLSearchParams(searchParams.toString());
    if (section === 'favourites') params.delete('section');
    else params.set('section', section);
    const query = params.toString();
    router.push(query ? `/saved?${query}` : '/saved', { scroll: false });
  };
  const tabsId = useId();
  // Store hydration gate — wishlist/saved/searches persist to localStorage.
  const mounted = useHydrated();
  // Hold-to-file web equivalent — the tile being offered to a board.
  const [filing, setFiling] = useState<{ id: string; title: string } | null>(null);

  const wishlist = useStore((s) => s.wishlist);
  const saved = useStore((s) => s.saved);
  // Sync-honesty channels — a failed live write or hydrate is disclosed,
  // never silently absorbed (item 10).
  const savedSyncError = useStore((s) => s.savedSyncError);
  const savedListsStale = useStore((s) => s.savedListsStale);
  const searches = useSavedSearches((s) => s.searches);
  const searchesReadStatus = useSavedSearches((s) => s.readStatus);

  // Id lists resolve through the shared live/fixture hook — one batched
  // read for both lists (live: GET /listings/:id per id, misses dropped
  // and counted; fixture: the catalogue). Each tab filters the merged
  // resolution by list membership, so tab content is exactly its list.
  const resolved = useListingIds(
    useMemo(() => [...new Set([...wishlist, ...saved])], [wishlist, saved]),
  );
  const favouriteListings = useMemo(
    () => resolved.items.filter((l) => wishlist.includes(l.id)),
    [resolved.items, wishlist],
  );
  const savedListings = useMemo(
    () => resolved.items.filter((l) => saved.includes(l.id)),
    [resolved.items, saved],
  );
  // Same derivation as the profile Boards tab — one source of truth:
  // fixture boards plus persisted owner edits, private boards included.
  // Guests are never the fixture 'me' — no id, no boards.
  const boardsQuery = useOwnerBoards(user?.id ?? '', true);
  const boardsRaw = boardsQuery.boards;
  const boardSort = useBoardPrefs((s) => s.sort);
  const boards = useMemo(() => sortBoards(boardsRaw, boardSort), [boardsRaw, boardSort]);
  const boardCount = boards.length;

  // Members badge — fixture counts the resolved rows (the persisted
  // follow set ∩ catalogue); live reads the session's own following
  // count, the number the profile's Following tab advertises.
  const followingIds = useFollows((s) => s.followingIds);
  const memberCount = isGuest
    ? undefined
    : DATA_MODE === 'live'
      ? (user?.following ?? undefined)
      : mounted
        ? USERS.filter((u) => followingIds.includes(u.id)).length
        : undefined;

  const tabs: { key: Segment; label: string; count?: number }[] = [
    // Segment keys stay stable for URLs; labels match the mobile closet
    // tab names (domain/closet.ts closetTabLabel: Saved / Wishlist).
    { key: 'favourites', label: 'Wishlist', count: mounted ? wishlist.length : undefined },
    { key: 'saved', label: 'Saved', count: mounted ? saved.length : undefined },
    { key: 'boards', label: 'Boards', count: boardsQuery.isLoading || boardsQuery.isError || boardsQuery.hasMore ? undefined : boardCount },
    { key: 'searches', label: 'Searches', count: mounted && (DATA_MODE !== 'live' || searchesReadStatus === 'ready') ? searches.length : undefined },
    { key: 'members', label: 'Members', count: memberCount },
  ];

  return (
    <div className="mx-auto max-w-content lg:max-w-shell">
      <div className="px-4 pt-5 sm:px-6">
        <h1 className="text-screen-title text-text-primary">Saved</h1>
      </div>

      <div className="mt-4">
        <ProfileTabs
          tabs={tabs}
          active={seg}
          onChange={setSeg}
          idBase={tabsId}
        />
      </div>

      <div
        className="py-4"
        role="tabpanel"
        id={tabPanelId(tabsId, seg)}
        aria-labelledby={tabId(tabsId, seg)}
      >
        {(savedSyncError || savedListsStale) && (seg === 'favourites' || seg === 'saved') ? (
          <p className="px-4 pb-2 text-meta text-warning-text sm:px-6">
            {savedSyncError
              ? "Some changes couldn't sync — check your connection and try again."
              : "Couldn't refresh your saved items — this list may be outdated."}
          </p>
        ) : null}
        {/* Members owns its async itself (live read + store hydrate), so
            it renders its own row-grammar skeleton rather than the grid's. */}
        {seg === 'members' ? (
          <FollowedMembers />
        ) : !mounted ? (
          <ClosetGridSkeleton />
        ) : seg === 'favourites' ? (
          <StateGate
            domain="listings"
            isLoading={resolved.isLoading}
            skeleton={<ClosetGridSkeleton />}
          >
            <>
              <UnavailableNote count={resolved.unresolvedCount} />
              <ClosetGrid
                items={favouriteListings}
                unsave="favourites"
                emptyIcon="heart"
                emptyTitle="Your wishlist is empty"
                emptySubtitle="Keep the pieces you want to come back to."
                actionLabel="Explore"
                onAction={() => router.push('/explore')}
              />
              {favouriteListings.length > 0 ? <ListEnd /> : null}
            </>
          </StateGate>
        ) : seg === 'saved' ? (
          <>
            {/* Saved looks — the read-back of the look save, riding the
                tab's chrome above the inventory grid (the native Closet's
                SAVED-tab consolidation: a secondary readout of the same
                bookmark gesture, guests render nothing). */}
            <SavedLooksRail />
            <StateGate
              domain="listings"
              isLoading={resolved.isLoading}
              skeleton={<ClosetGridSkeleton />}
            >
            <>
              <UnavailableNote count={resolved.unresolvedCount} />
              <ClosetGrid
                items={savedListings}
                unsave="saved"
                onFileItem={
                  isGuest ? undefined : (item) => setFiling({ id: item.id, title: item.title })
                }
                emptyIcon="bookmark"
                emptyTitle="Nothing saved yet"
                emptySubtitle="Tap the bookmark on a listing to save it here. Only you can see your saved items."
                actionLabel="Explore"
                onAction={() => router.push('/explore')}
              />
              {savedListings.length > 0 ? <ListEnd /> : null}
            </>
            </StateGate>
          </>
        ) : seg === 'searches' ? (
          <SavedSearchesPanel />
        ) : isGuest ? (
          <EmptyState
            icon="lock"
            title="Sign in to see your boards"
            subtitle="Collections and moodboards are tied to your account."
            actionLabel="Sign in"
            onAction={() => router.push('/auth')}
            compact
          />
        ) : (
          <BoardResults
            query={boardsQuery}
            empty={
              <EmptyState
                icon="layers" title="No boards yet"
                subtitle="Save items into boards to plan outfits and capsules."
                actionLabel="Explore" onAction={() => router.push('/explore')} compact
              />
            }
          >
            <div className="mb-3 flex items-center justify-between px-4 sm:px-6">
              <BoardSortControl />
              <Link
                href="/collections"
                className="pressable inline-flex items-center gap-1 text-meta font-semibold text-text-primary"
              >
                All collections
                <Icon name="forward" size={14} />
              </Link>
            </div>
            <BoardGrid>
              {boards.map((b) => (
                <SavedBoardCard key={b.id} board={b} />
              ))}
            </BoardGrid>
          </BoardResults>
        )}
      </div>

      <SaveToBoardSheet
        open={filing !== null}
        onClose={() => setFiling(null)}
        itemId={filing?.id ?? null}
        itemLabel={filing?.title}
      />
    </div>
  );
}
