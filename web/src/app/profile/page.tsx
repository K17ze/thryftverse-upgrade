'use client';

/**
 * My Profile — port of MyProfileScreen: identity hero (88px avatar, bio,
 * location, rating, flat stats strip), edit/share/settings actions, and
 * tabs in mobile order: Listings | Looks | Boards | Saved | Reviews.
 * Boards merges moodboards and saved collections into one grid — private
 * boards carry a lock and are owner-only.
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session/SessionProvider';
import { useMyListings, useReviews, useReviewSummary } from '@/lib/hooks/queries';
import { useMyStorefront } from '@/lib/hooks/seller-queries';
import { ProfileReadGate } from '@/components/profile/ProfileTabPanels';
import { useStore } from '@/lib/store/useStore';
import { LOOKS } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';
import { useOwnerBoards } from '@/components/profile/useOwnerBoards';
import { ShopRail } from '@/components/profile/ShopRail';
import { OwnerAwayBanner } from '@/components/profile/OwnerAwayBanner';
import { ProfileUtilityRail } from '@/components/profile/ProfileUtilityRail';
import { ProfileCompletionNudge } from '@/components/profile/ProfileCompletionNudge';
import { sortBoards, useBoardPrefs } from '@/components/profile/boardPrefs';
import { CreateBoardSheet } from '@/components/profile/CreateBoardSheet';
import { OwnerBoardsPanel } from '@/components/profile/OwnerBoardsPanel';
import { ProfileHero, type ProfileStatKey } from '@/components/profile/ProfileHero';
import { scrollElementTo } from '@/lib/lenis';
import { ProfileTabs } from '@/components/profile/ProfileTabs';
import { useHeroScrolledOut } from '@/components/profile/useHeroScrolledOut';
import { tabId, tabPanelId } from '@/components/ui/Tabs';
import { ClosetGrid, ClosetGridSkeleton } from '@/components/profile/ClosetGrid';
import { SaveToBoardSheet } from '@/components/saved/SaveToBoardSheet';
import { ClosetListingsSection } from '@/components/closet';
import { LooksGrid, LooksGridSkeleton } from '@/components/profile/LooksGrid';
import { ReviewList, ReviewListSkeleton, ReviewSummary } from '@/components/profile/ReviewList';
import { ProfileAbout } from '@/components/profile/ProfileAbout';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListEnd } from '@/components/ui/ListEnd';
import { useListingIds } from '@/lib/hooks/listing-resolution';

type TabKey = 'listings' | 'looks' | 'boards' | 'saved' | 'about' | 'reviews';

export default function ProfilePage() {
  const router = useRouter();
  const { user, isGuest } = useSession();
  const [tab, setTab] = useState<TabKey>('listings');
  const tabsId = useId();
  // Collapsed-header signal (mobile parity): once the hero scrolls fully
  // under the site header, the tab rail re-surfaces identity + Edit.
  const { heroRef, scrolledOut } = useHeroScrolledOut();
  // File-to-board picker state — the saved tile being offered to a board.
  const [filing, setFiling] = useState<{ id: string; title: string } | null>(null);
  const [createBoardOpen, setCreateBoardOpen] = useState(false);
  // Store hydration gate — saved ids live in localStorage.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (isGuest) router.replace('/auth');
  }, [isGuest, router]);

  const saved = useStore((s) => s.saved);
  const savedSyncError = useStore((s) => s.savedSyncError);
  const savedListsStale = useStore((s) => s.savedListsStale);
  const listingsQuery = useMyListings();
  const { data: myListings, isPending: listingsLoading } = listingsQuery;
  const reviewsQuery = useReviews(user?.id ?? '');
  const { data: reviews, isPending: reviewsLoading } = reviewsQuery;
  const { data: reviewSummary } = useReviewSummary(user?.id ?? '');
  const storefrontQuery = useMyStorefront();
  const publishedStorefront = storefrontQuery.data?.status === 'published' ? storefrontQuery.data : null;

  const listings = myListings ?? [];
  // Live mode reads the server's creator-scoped look list; fixture mode
  // filters the bundled set.
  const looksQuery = useQuery({
    queryKey: ['looks', 'creator', user?.id, DATA_MODE],
    queryFn: () => socialService.fetchLooks({ creatorId: user?.id }),
    enabled: DATA_MODE === 'live' && !!user?.id,
  });
  const looks = useMemo(
    () =>
      DATA_MODE === 'live'
        ? (looksQuery.data ?? [])
        : LOOKS.filter((l) => l.creatorId === user?.id),
    [looksQuery.data, user?.id],
  );
  const looksLoading = DATA_MODE === 'live' && looksQuery.isPending;
  const looksError = DATA_MODE === 'live' && looksQuery.isError;
  // One board derivation shared with /saved — fixture truth plus the
  // owner's persisted title/item edits. No 'me' fallback: a null user is
  // a guest (walled above), never the demo account.
  const boardsQuery = useOwnerBoards(user?.id ?? '', true);
  const boardsRaw = boardsQuery.boards;

  const boardSort = useBoardPrefs((s) => s.sort);
  const boards = useMemo(() => sortBoards(boardsRaw, boardSort), [boardsRaw, boardSort]);
  // Id lists resolve through the shared live/fixture hook — live ids are
  // fetched per id (misses dropped and counted); fixture keeps the
  // catalogue. Never swapped for fixture rows in live mode.
  const { items: savedListings, isLoading: savedLoading, unresolvedCount: savedUnavailable } =
    useListingIds(useMemo(() => [...new Set(saved)], [saved]));

  // Stat seams scroll the tabbed content into view — the stat that only
  // vibrates is a dead affordance (mobile FRESH-06). scroll-mt clears the
  // sticky header + tab rail (~112px below md, ~120px at md+).
  const tabContentRef = useRef<HTMLDivElement>(null);
  const onStatPress = (stat: ProfileStatKey) => {
    setTab(stat === 'reviews' ? 'reviews' : 'listings');
    requestAnimationFrame(() => {
      const el = tabContentRef.current;
      if (el) scrollElementTo(el);
    });
  };

  if (isGuest || !user) return null;

  // Mobile tab grammar — Shop | Looks | About | Reviews, plus the web's
  // Boards/Saved owner surfaces in the same rail.
  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: 'listings', label: 'Shop', count: myListings === undefined ? undefined : listings.length },
    { key: 'looks', label: 'Looks', count: looksLoading || looksError ? undefined : looks.length },
    { key: 'boards', label: 'Boards', count: boardsQuery.isLoading || boardsQuery.isError || boardsQuery.hasMore ? undefined : boards.length },
    { key: 'saved', label: 'Saved', count: mounted ? saved.length : undefined },
    { key: 'about', label: 'About' },
    // Mobile parity — the rail only carries Reviews once reviews exist;
    // a designed empty state can't justify a tab that never fills.
    ...(user.reviewCount > 0 || (reviews?.length ?? 0) > 0 || reviewsQuery.isError || tab === 'reviews'
      ? [{ key: 'reviews' as const, label: 'Reviews', count: user.reviewCount }]
      : []),
  ];

  return (
    <div className="mx-auto max-w-content">
      {/* Desktop two-pane grammar: the hero's identity stack pins as a
          280px rail at lg; everything below flows in the content
          column. Below lg the same children stack in the original
          MyProfileScreen order — no mobile regression. */}
      <ProfileHero
        user={user}
        listingCount={myListings === undefined ? user.listingCount : listings.length}
        variant="self"
        onStatPress={onStatPress}
        identityRef={heroRef}
        railNav={<ProfileUtilityRail layout="rail" />}
      >
        {/* Mobile MyProfileScreen order: away state → utility rail → the
            curated shop window, all between the identity hero and tabs
            (highlights rail removed per product call). Each rail self-hides
            when its data is absent. The tile row is the <lg form of the
            quick links — at lg the same destinations render as the
            identity rail's nav list (railNav above). */}
        <OwnerAwayBanner />
        {publishedStorefront?.announcement?.trim() ? (
          <p className="mx-4 mt-4 whitespace-pre-line text-body text-text-primary sm:mx-6">{publishedStorefront.announcement.trim()}</p>
        ) : null}
        {storefrontQuery.isError ? (
          <div role="status" className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3 sm:mx-6">
            <p className="text-meta text-warning-text">Couldn&apos;t refresh your shop details.{publishedStorefront ? ' Showing previously saved details.' : ''}</p>
            <Button variant="quiet" size="sm" disabled={storefrontQuery.isFetching} onClick={() => void storefrontQuery.refetch()}>{storefrontQuery.isFetching ? 'Retrying…' : 'Try again'}</Button>
          </div>
        ) : null}
        <div className="lg:hidden">
          <ProfileUtilityRail />
        </div>
        <ShopRail ownerId={user.id} isOwner listings={listings} />

        <div className="mt-5">
          <ProfileTabs
            tabs={tabs}
            active={tab}
            onChange={setTab}
            idBase={tabsId}
            identity={{
              user,
              action: (
                <Button
                  variant="outline"
                  size="sm"
                  icon="edit"
                  onClick={() => router.push('/profile/edit')}
                >
                  Edit
                </Button>
              ),
            }}
            identityVisible={scrolledOut}
          />
        </div>

        {/* tabpanel for the tablist above — paired with the active tab
            by id (the shared Tabs primitive owns the tab ids). */}
        <div
          className="scroll-mt-28 py-4 md:scroll-mt-30"
          ref={tabContentRef}
          role="tabpanel"
          id={tabPanelId(tabsId, tab)}
          aria-labelledby={tabId(tabsId, tab)}
        >
        {tab === 'listings' ? (
          <ProfileReadGate label="listings" isLoading={listingsLoading} isError={listingsQuery.isError}
            isFetching={listingsQuery.isFetching} hasData={listings.length > 0}
            onRetry={() => void listingsQuery.refetch()} skeleton={<ClosetGridSkeleton />}>
          <ClosetListingsSection
            items={listings}
            isLoading={listingsLoading}
            emptyIcon="bag"
            emptyTitle="Nothing for sale yet"
            emptySubtitle="List your first item — it takes less than a minute."
            actionLabel="Start selling"
            onAction={() => router.push('/sell')}
            editable
            stickyToolbar
            footer={listingsQuery.isError ? undefined : <ListEnd />}
          />
          </ProfileReadGate>
        ) : null}

        {tab === 'looks' ? (
          <ProfileReadGate label="looks" isLoading={looksLoading} isError={looksError}
            isFetching={looksQuery.isFetching} hasData={looks.length > 0}
            onRetry={() => void looksQuery.refetch()} skeleton={<LooksGridSkeleton />}>
            <LooksGrid
              looks={looks}
              emptyTitle="No looks yet"
              emptySubtitle="Looks you create will appear here."
            />
            {looks.length > 0 ? <ListEnd /> : null}
          </ProfileReadGate>
        ) : null}

        {tab === 'boards' ? (
          <>
            <OwnerBoardsPanel boards={boards} query={boardsQuery} onNewBoard={() => setCreateBoardOpen(true)} />
          </>
        ) : null}

        {tab === 'saved' ? (
          !mounted || savedLoading ? (
            <ClosetGridSkeleton />
          ) : (
            <>
              {savedSyncError || savedListsStale ? (
                <p className="px-4 pb-2 text-meta text-warning-text sm:px-6">
                  {savedSyncError
                    ? "Some changes couldn't sync — check your connection and try again."
                    : "Couldn't refresh your saved items — this list may be outdated."}
                </p>
              ) : null}
              {savedUnavailable > 0 ? (
                <p className="px-4 pb-2 text-meta text-text-muted sm:px-6">
                  {savedUnavailable} {savedUnavailable === 1 ? 'item' : 'items'} unavailable
                </p>
              ) : null}
              <ClosetGrid
                items={savedListings}
                unsave="saved"
                onFileItem={(item) => setFiling({ id: item.id, title: item.title })}
                emptyIcon="bookmark"
                emptyTitle="No saved items"
                emptySubtitle="Bookmark items to compare them here later."
                actionLabel="Explore"
                onAction={() => router.push('/explore')}
              />
              {savedListings.length > 0 ? <ListEnd /> : null}
            </>
          )
        ) : null}

        {tab === 'about' ? <ProfileAbout user={user} variant="self" policies={publishedStorefront?.policies} /> : null}

        {tab === 'reviews' ? (
          <ProfileReadGate label="reviews" isLoading={reviewsLoading} isError={reviewsQuery.isError}
            isFetching={reviewsQuery.isFetching} hasData={(reviews?.length ?? 0) > 0}
            onRetry={() => void reviewsQuery.refetch()} skeleton={<ReviewListSkeleton />}>
            <div className="px-4 sm:px-6 lg:max-w-page">
              {(reviews ?? []).length > 0 ? (
                <>
                  {/* Same aggregate block as the public profile — one
                      reviews grammar across both surfaces. */}
                  <ReviewSummary reviews={reviews ?? []} summary={reviewSummary} />
                  <ReviewList reviews={reviews ?? []} />
                  <ListEnd />
                </>
              ) : (
                <EmptyState
                  icon="chat"
                  title="No reviews yet"
                  subtitle="Reviews from completed orders will appear here."
                  compact
                />
              )}
            </div>
          </ProfileReadGate>
        ) : null}
        </div>
      </ProfileHero>

      {/* Completion nudge sits below the tabbed content — the mobile
          CompletionGrowthPanel's position, flattened to one quiet row. */}
      {!listingsQuery.isError ? <ProfileCompletionNudge
        user={user}
        listingCount={listings.length}
        listingsLoading={listingsLoading}
      /> : null}

      <SaveToBoardSheet
        open={filing !== null}
        onClose={() => setFiling(null)}
        itemId={filing?.id ?? null}
        itemLabel={filing?.title}
      />
      <CreateBoardSheet
        open={createBoardOpen}
        onClose={() => setCreateBoardOpen(false)}
      />
    </div>
  );
}
