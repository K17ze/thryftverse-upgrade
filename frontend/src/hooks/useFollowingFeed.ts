import React from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { useStore } from '../store/useStore';
import { fetchFollowing, type FollowListUser } from '../services/profileApi';
import { fetchFollowingListingWindow } from '../services/marketApi';
import { mapBackendListings } from '../services/listingMapper';
import type { Listing } from '../domain';

// The feed is the screen a returning user lands on, so refocus refetches are
// allowed but gated: Home stays mounted behind pushed screens, and without this
// gate every tab revisit would re-request the whole window.
const FOLLOWING_FEED_STALE_MS = 120_000;

// The same window size as the For You tab (`useForYouFeed.PAGE_SIZE`). The two
// tabs are one surface; paging them at different cadences makes the scroll
// behaviour feel like two different feeds.
const FEED_WINDOW_LIMIT = 24;

// Membership is only read to name followed sellers on cards. It is bounded
// deliberately: a follower graph larger than this still gets a feed (the server
// joins it), and cards simply carry no follow badge for the tail rather than
// the app spending unbounded requests to label every seller.
const MAX_MEMBERSHIP_PAGES = 6;

interface FollowingFeedState {
  listings: Listing[];
  followingUsers: FollowListUser[];
  /** Membership was read successfully. False means "unknown", never "none". */
  membershipKnown: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  isLoadingMore: boolean;
  error: string | null;
  /** A page failed. The loaded window stays on screen and the cursor position
   *  is held; the footer shows the retry. Passive scrolling does not re-issue
   *  a page that already failed. */
  loadMoreError: string | null;
  hasMore: boolean;
  hasFollowing: boolean;
  refresh: () => Promise<void>;
  loadNextPage: () => Promise<void>;
  /** Deliberate retry of the failed page, from the footer. */
  retryPage: () => Promise<void>;
}

/**
 * The Following feed.
 *
 * The feed itself is a window over `GET /feed/following/listings`: the server
 * joins the caller's follows to their active listings, orders them by
 * `(created_at, id)`, asks for one row beyond the window, and only hands back a
 * cursor when that row exists. One request per page, and the feed continues as
 * far as the account's history goes.
 *
 * This replaces an N+1 composition that fetched every followed seller and then
 * one listing request per seller, merged the results in the client, and could
 * never page — a user following a few hundred sellers sent a few hundred
 * requests to build a feed with a hard ceiling.
 *
 * Membership (`followingUsers`) stays a separate concern. It is not the feed's
 * data source: it exists to name which sellers the viewer follows, and it is
 * refreshed on mount, on account change, and on the app's own follow
 * mutations — not on every focus, because a follow graph only changes through
 * those actions.
 */
export function useFollowingFeed(): FollowingFeedState {
  const currentUser = useStore((s) => s.currentUser);
  const queryClient = useQueryClient();
  const [listings, setListings] = React.useState<Listing[]>([]);
  const [followingUsers, setFollowingUsers] = React.useState<FollowListUser[]>([]);
  const [membershipKnown, setMembershipKnown] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(false);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  const [loadMoreError, setLoadMoreError] = React.useState<string | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const userId = currentUser?.id ?? null;
  const [ownerId, setOwnerId] = React.useState(userId);
  const requestSequenceRef = React.useRef(0);
  const membershipSequenceRef = React.useRef(0);
  const nextCursorRef = React.useRef<string | null>(null);
  // The cursor whose page just failed. Scrolling must not keep re-issuing a
  // page that already failed — behind a feed the user is reading that becomes
  // a request loop that cannot succeed until the user taps retry.
  const failedPageCursorRef = React.useRef<string | null>(null);
  const lastLoadedAtRef = React.useRef(0);
  const hasFocusedOnceRef = React.useRef(false);

  React.useEffect(() => {
    setOwnerId(userId);
    setListings([]);
    setFollowingUsers([]);
    setMembershipKnown(false);
    setError(null);
    setLoadMoreError(null);
    setHasMore(false);
    setIsLoading(false);
    setIsRefreshing(false);
    setIsLoadingMore(false);
    nextCursorRef.current = null;
    failedPageCursorRef.current = null;
    lastLoadedAtRef.current = 0;
  }, [userId]);

  /**
   * Read the followed-seller set. Kept apart from the feed so a membership
   * failure costs a missing badge, never a missing feed.
   */
  const loadMembership = React.useCallback(
    async () => {
      const sequence = ++membershipSequenceRef.current;
      const isCurrent = () => sequence === membershipSequenceRef.current
        && (useStore.getState().currentUser?.id ?? null) === userId;

      if (!userId) {
        setFollowingUsers([]);
        setMembershipKnown(true);
        return;
      }
      try {
        const users: FollowListUser[] = [];
        let cursor: string | undefined = undefined;
        let pages = 0;
        do {
          const page = await fetchFollowing(userId, cursor);
          if (!isCurrent()) return;
          users.push(...(page.items ?? []));
          cursor = page.nextCursor ?? undefined;
          pages += 1;
        } while (cursor && pages < MAX_MEMBERSHIP_PAGES);

        setFollowingUsers(users);
        setMembershipKnown(true);
      } catch {
        // Unknown, not empty. The feed may still be full; the follow badge is
        // withheld rather than guessed, and the empty state is not allowed to
        // claim the viewer follows nobody.
        if (isCurrent()) setMembershipKnown(false);
      }
    },
    [userId]
  );

  const loadFeed = React.useCallback(
    async (intent: 'load' | 'refresh' | 'more') => {
      const sequence = ++requestSequenceRef.current;
      const isCurrent = () => sequence === requestSequenceRef.current
        && (useStore.getState().currentUser?.id ?? null) === userId;

      if (!userId) {
        setListings([]);
        setFollowingUsers([]);
        setMembershipKnown(true);
        setError(null);
        setLoadMoreError(null);
        setHasMore(false);
        setIsLoading(false);
        setIsRefreshing(false);
        setIsLoadingMore(false);
        return;
      }

      if (intent === 'refresh') {
        setIsRefreshing(true);
      } else if (intent === 'load') {
        setIsLoading(true);
      } else {
        setIsLoadingMore(true);
      }
      if (intent !== 'more') setError(null);

      const after = intent === 'more' ? nextCursorRef.current : null;

      try {
        const window = await fetchFollowingListingWindow({
          limit: FEED_WINDOW_LIMIT,
          cursor: after,
        });
        if (!isCurrent()) return;

        const page = mapBackendListings(window.items ?? []);

        if (intent === 'more') {
          // A keyset cursor can hand back a row the client already holds when
          // the source changed between requests. Appending is only correct with
          // identity dedupe, and it is done against the rows actually on screen.
          setListings((previous) => {
            const seen = new Set(previous.map((item) => item.id));
            return [...previous, ...page.filter((item) => !seen.has(item.id))];
          });
        } else {
          setListings(page);
        }

        // Only a server-issued cursor can extend the feed. A page that ends the
        // window stops the scroll affordance instead of spinning on the backend.
        nextCursorRef.current = window.hasMore && window.nextCursor ? window.nextCursor : null;
        setHasMore(window.hasMore && Boolean(window.nextCursor));
        setLoadMoreError(null);
        // A window that landed is a window that answered: no page is failed.
        failedPageCursorRef.current = null;
        lastLoadedAtRef.current = Date.now();
      } catch {
        if (!isCurrent()) return;
        // Transport diagnostics can contain URLs and identifiers. The caller
        // owns the presentation and Retry while existing content stays.
        if (intent === 'more') {
          failedPageCursorRef.current = after;
          setLoadMoreError('Could not load more from the sellers you follow. Try again.');
        } else {
          setError('Could not load your following feed. Try again.');
        }
      } finally {
        if (isCurrent()) {
          if (intent === 'refresh') setIsRefreshing(false);
          else if (intent === 'load') setIsLoading(false);
          else setIsLoadingMore(false);
        }
      }
    },
    [userId]
  );

  const requestNextPage = React.useCallback(async (explicitRetry: boolean) => {
    const cursor = nextCursorRef.current;
    if (!cursor) return;
    // The page at this position already failed. Scrolling must not turn it
    // into a request loop; the footer's retry is the deliberate way back.
    if (!explicitRetry && failedPageCursorRef.current === cursor) return;
    await loadFeed('more');
  }, [loadFeed]);

  const loadNextPage = React.useCallback(
    () => requestNextPage(false),
    [requestNextPage],
  );

  const retryPage = React.useCallback(
    () => requestNextPage(true),
    [requestNextPage],
  );

  const loadAll = React.useCallback(async (intent: 'load' | 'refresh') => {
    await Promise.all([loadFeed(intent), loadMembership()]);
  }, [loadFeed, loadMembership]);

  // Initial load + reload when the account changes.
  React.useEffect(() => {
    void loadAll('load');
    return () => {
      requestSequenceRef.current += 1;
      membershipSequenceRef.current += 1;
    };
  }, [loadAll]);

  // Follow/unfollow mutations land in the React Query mutation cache under
  // ['social', 'follow', userId] (useFollowMutation / useSellerFollow). This
  // feed does not read through a query, so cache invalidation cannot reach it.
  // Membership changed, so both lanes are re-read — one windowed request plus a
  // bounded membership walk, where the old composition refetched every seller.
  React.useEffect(() => {
    return queryClient.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action?.type !== 'success') return;
      const key = event.mutation.options.mutationKey;
      if (key?.[0] === 'social' && key?.[1] === 'follow') {
        void loadAll('refresh');
      }
    });
  }, [queryClient, loadAll]);

  // Refetch the feed on focus when it is stale — pushed screens keep Home
  // mounted, so the mount effect never refires after a seller profile visit or a
  // stock change. Membership is deliberately not re-walked here: following
  // someone is an action this app performs, and the mutation subscription above
  // is where that change arrives.
  useFocusEffect(
    React.useCallback(() => {
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }
      if (Date.now() - lastLoadedAtRef.current < FOLLOWING_FEED_STALE_MS) return;
      void loadFeed('refresh');
    }, [loadFeed])
  );

  const refresh = React.useCallback(() => loadFeed('refresh'), [loadFeed]);

  // Hide old-account data in the render that precedes effect cleanup.
  const ownsSnapshot = ownerId === userId;
  return {
    listings: ownsSnapshot ? listings : [],
    followingUsers: ownsSnapshot ? followingUsers : [],
    membershipKnown: ownsSnapshot && membershipKnown,
    isLoading: ownsSnapshot ? isLoading : Boolean(userId),
    isRefreshing: ownsSnapshot && isRefreshing,
    isLoadingMore: ownsSnapshot && isLoadingMore,
    error: ownsSnapshot ? error : null,
    loadMoreError: ownsSnapshot ? loadMoreError : null,
    hasMore: ownsSnapshot && hasMore,
    hasFollowing: ownsSnapshot && membershipKnown && followingUsers.length > 0,
    refresh,
    loadNextPage,
    retryPage,
  };
}