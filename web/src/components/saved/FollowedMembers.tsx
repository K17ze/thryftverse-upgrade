'use client';

/**
 * FollowedMembers — the /saved "Members" segment: the sellers and
 * curators the session follows (eBay saved-seller primitive). Fixture
 * mode resolves the persisted follow set against the catalogue (rows
 * carry the seller's real item count); live mode walks the
 * GET /users/:id/following pages — the same endpoint, cursor and row
 * grammar as the profile connections list. Wire `isFollowing` edges
 * union-seed the persisted store so rows render "Following" even before
 * hydrateFollows lands.
 */

import { useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListEnd } from '@/components/ui/ListEnd';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { FollowButton } from '@/components/profile/FollowButton';
import { useFollows } from '@/lib/store/follows';
import { useHydrated } from '@/lib/store/useStore';
import { DATA_MODE } from '@/lib/api/client';
import { fetchFollowingList } from '@/lib/api/services/users';
import { useSession } from '@/lib/session/SessionProvider';
import { CURRENT_USER, USERS, listingsBySeller } from '@/lib/data/fixtures';

const LIVE = DATA_MODE === 'live';

/** Normalized row — fixture User and live FollowListUser share a card. */
interface MemberRow {
  id: string;
  username: string;
  avatar: string | null;
  isVerified: boolean;
  /** "Display name · N items" — empty when neither side has real data. */
  meta: string;
}

/** Row-grammar skeleton — avatar, name line, meta line, action block. */
function MembersSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div role="status" className="px-4 sm:px-6" aria-busy aria-label="Loading members">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 border-b border-border-subtle py-3 last:border-0"
        >
          <Skeleton className="size-11 shrink-0 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-48" />
          </div>
          <Skeleton className="h-8 w-24 rounded-md" />
        </div>
      ))}
    </div>
  );
}

export function FollowedMembers() {
  const router = useRouter();
  const { user, isGuest } = useSession();
  const hydrated = useHydrated();
  const followingIds = useFollows((s) => s.followingIds);
  const seedFollowing = useFollows((s) => s.seedFollowing);

  // Live: the backend's own following list — no fabricated pool. Pages
  // walk the service's nextCursor (40-row pages) so deep follow graphs
  // paginate instead of truncating at page one.
  const liveQuery = useInfiniteQuery({
    queryKey: ['saved', 'following', user?.id ?? ''],
    queryFn: ({ pageParam, signal }) =>
      fetchFollowingList(user?.id ?? '', pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: LIVE && !isGuest && Boolean(user?.id),
    staleTime: 60_000,
  });
  const liveItems = useMemo(
    () => liveQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [liveQuery.data],
  );

  // Wire follow state is server truth — union-seed the persisted set so a
  // stale local copy can't render "Follow" on a member the session follows.
  useEffect(() => {
    if (!LIVE) return;
    seedFollowing(
      liveItems.filter((u) => u.isFollowing === true).map((u) => u.id),
    );
  }, [liveItems, seedFollowing]);

  const rows: MemberRow[] = useMemo(() => {
    if (LIVE) {
      return liveItems.map((u) => ({
        id: u.id,
        username: u.username,
        avatar: u.avatar,
        // Fail-closed — the wire doesn't emit verification on follow rows
        // yet, so no badge until it does.
        isVerified: u.isVerified === true,
        meta: u.displayName ?? '',
      }));
    }
    // Persisted follows land on hydrate — before that there are no honest
    // rows, and a guest has no account-scoped follow set at all.
    if (!hydrated || isGuest) return [];
    return USERS.filter((u) => followingIds.includes(u.id)).map((u) => {
      const items = listingsBySeller(u.id).length;
      return {
        id: u.id,
        username: u.username,
        avatar: u.avatar,
        isVerified: u.isVerified,
        meta: [
          u.displayName,
          items > 0 ? `${items} ${items === 1 ? 'item' : 'items'}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      };
    });
  }, [liveItems, hydrated, isGuest, followingIds]);

  if (isGuest) {
    return (
      <EmptyState
        compact
        icon="lock"
        title="Sign in to see members you follow"
        subtitle="Followed sellers and curators are tied to your account."
        actionLabel="Sign in"
        actionVariant="primary"
        onAction={() => router.push('/auth')}
      />
    );
  }

  const pending = LIVE ? liveQuery.isLoading : !hydrated;
  if (pending) return <MembersSkeleton />;

  if (LIVE && liveQuery.isError) {
    return (
      <EmptyState
        compact
        icon="alert"
        title="Couldn't load followed members"
        subtitle="Check your connection and try again."
        actionLabel="Try again"
        actionVariant="primary"
        onAction={() => void liveQuery.refetch()}
      />
    );
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        compact
        icon="follow"
        title="No followed members yet"
        subtitle="Follow sellers and curators — they'll wait here and their new items surface in your feed."
        actionLabel="Explore"
        actionVariant="primary"
        onAction={() => router.push('/explore')}
      />
    );
  }

  return (
    <>
      <ul className="divide-y divide-border-subtle px-4 sm:px-6">
        {rows.map((u) => (
          // Render bound for the accumulated list — Load-more appends with
          // no other ceiling; off-screen rows skip layout/paint while
          // staying in the a11y tree and find-in-page, the same grammar as
          // the inbox rail, notification and order rows. The hint is the
          // 44px avatar row's best-known height.
          <li
            key={u.id}
            className="flex items-center gap-3 py-3"
            style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 72px' }}
          >
            <Link
              href={`/u/${u.username}`}
              className="pressable flex min-w-0 flex-1 items-center gap-3 rounded-md"
              aria-label={`Open @${u.username}'s profile`}
            >
              <Avatar src={u.avatar} name={u.username} size={44} />
              <span className="min-w-0">
                <span className="flex min-w-0 items-center gap-1">
                  <span className="truncate text-body font-semibold text-text-primary">
                    {u.username}
                  </span>
                  {u.isVerified ? (
                    <Icon
                      name="verified"
                      filled
                      size={14}
                      className="shrink-0 text-commerce-trust"
                      aria-label="Verified member"
                    />
                  ) : null}
                </span>
                {u.meta ? (
                  <span className="clamp-1 block min-w-0 text-meta text-text-muted">
                    {u.meta}
                  </span>
                ) : null}
              </span>
            </Link>
            {u.id !== (LIVE ? user?.id : CURRENT_USER.id) ? (
              <FollowButton userId={u.id} size="sm" className="shrink-0" />
            ) : null}
          </li>
        ))}
      </ul>

      {/* List pagination — the service's nextCursor drives Load more; a
          failed page gets an honest retry, an exhausted list ends quietly.
          Fixture pools return their full set, so this stays live-only in
          practice. */}
      {liveQuery.hasNextPage ||
      liveQuery.isFetchingNextPage ||
      liveQuery.isFetchNextPageError ? (
        <div className="mt-4 flex justify-center px-4 sm:px-6">
          <Button
            variant="outline"
            size="sm"
            disabled={liveQuery.isFetchingNextPage}
            onClick={() => void liveQuery.fetchNextPage()}
          >
            {liveQuery.isFetchingNextPage
              ? 'Loading…'
              : liveQuery.isFetchNextPageError
                ? 'Couldn’t load more — try again'
                : 'Load more'}
          </Button>
        </div>
      ) : (
        <ListEnd />
      )}
    </>
  );
}
