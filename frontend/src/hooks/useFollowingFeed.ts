import React from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { useStore } from '../store/useStore';
import { fetchFollowing, type FollowListUser } from '../services/profileApi';
import { fetchFollowingListingWindow } from '../services/marketApi';
import { fetchLooksFromApi, type LookApiItem } from '../services/looksApi';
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
  /** Published looks from followed creators (GET /looks?sort=following) —
   *  the Following tab's union lane, interleaved with `listings` by the
   *  screen's recency merge. */
  looks: LookApiItem[];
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
  /** True while EITHER lane has ground to cover — the feed continues past
   *  the listings window as long as the looks lane (or vice versa) does. */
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
 * The feed is a window over TWO sources — the account's union, not a listings
 * list with extras:
 *
 *  1. `GET /feed/following/listings` — the server joins the caller's follows
 *     to their active listings, orders them by `(created_at, id)`, asks for
 *     one row beyond the window, and only hands back a cursor when that row
 *     exists. One request per page, and the feed continues as far as the
 *     account's history goes.
 *  2. `GET /looks?sort=following` — the followed creators' published looks
 *     through the same visibility gate. The lane pages on its own cursor and
 *     its own cadence; the screen interleaves the two by recency (the
 *     `/feed/following` union contract, feed.ts).
 *
 * The two lanes page independently: `hasMore` is true while EITHER has ground
 * to cover, so the feed continues past the listings window as long as looks
 * remain. A failed looks page is swallowed — the lane's cursor is held and the
 * next page re-reads it — so a looks outage never blanks or errors the
 * listings feed, the same enrichment posture the home feed's looks rail takes.
 * A failed LISTINGS page keeps its existing semantics: the loaded window stays
 * on screen and the footer owns the retry.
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
  const [looks, setLooks] = React.useState<LookApiItem[]>([]);
  const [followingUsers, setFollowingUsers] = React.useState<FollowListUser[]>([]);
  const [membershipKnown, setMembershipKnown] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(false);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  const [loadMoreError, setLoadMoreError] = React.useState<string | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const [looksHasMore, setLooksHasMore] = React.useState(false);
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
  // The looks lane's pagination. `looksDoneRef` is the server's answer that
  // the lane ended (no cursor offered) — distinct from a failed read, which
  // leaves it false so the next page re-reads the lane.
  const looksCursorRef = React.useRef<string | null>(null);
  const looksDoneRef = React.useRef(false);

  React.useEffect(() => {
    setOwnerId(userId);
    setListings([]);
    setLooks([]);
    setFollowingUsers([]);
    setMembershipKnown(false);
    setError(null);
    setLoadMoreError(null);
    setHasMore(false);
    setLooksHasMore(false);
    setIsLoading(false);
    setIsRefreshing(false);
    setIsLoadingMore(false);
    nextCursorRef.current = null;
    failedPageCursorRef.current = null;
    lastLoadedAtRef.current = 0;
    looksCursorRef.current = null;
    looksDoneRef.current = false;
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
        setLooks([]);
        setFollowingUsers([]);
        setMembershipKnown(true);
        setError(null);
        setLoadMoreError(null);
        setHasMore(false);
        setLooksHasMore(false);
        setIsLoading(false);
        setIsRefreshing(false);
        setIsLoadingMore(false);
        looksCursorRef.current = null;
        looksDoneRef.current = false;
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
      const looksAfter = intent === 'more' ? looksCursorRef.current : null;
      // Each lane is only read while it has ground to cover. On 'more', a lane
      // whose cursor is exhausted (or whose read already ended) is skipped —
      // re-reading it with a null cursor would reset it to its first page.
      const wantsListingsPage = intent !== 'more' || Boolean(after);
      const wantsLooksPage = intent !== 'more' || !looksDoneRef.current;

      try {
        const [window, looksPage] = await Promise.all([
          wantsListingsPage
            ? fetchFollowingListingWindow({
              limit: FEED_WINDOW_LIMIT,
              cursor: after,
            })
            : Promise.resolve(null),
          // The looks lane pages on its own cursor. A failed looks page is
          // swallowed here: the lane's cursor is held and the next page
          // re-reads it, so a looks outage never blanks or errors the listings
          // feed — the same enrichment posture the home feed's looks rail takes.
          wantsLooksPage
            ? fetchLooksFromApi({
              sort: 'following',
              limit: FEED_WINDOW_LIMIT,
              cursor: looksAfter ?? undefined,
            }).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (!isCurrent()) return;

        if (window) {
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
        }

        if (looksPage) {
          const looksItems = looksPage.items ?? [];
          if (intent === 'more') {
            setLooks((previous) => {
              const seen = new Set(previous.map((item) => item.id));
              return [...previous, ...looksItems.filter((item) => !seen.has(item.id))];
            });
          } else {
            setLooks(looksItems);
          }
          looksCursorRef.current = looksPage.nextCursor ?? null;
          looksDoneRef.current = !looksPage.nextCursor;
          setLooksHasMore(Boolean(looksPage.nextCursor));
        }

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
    // The feed continues while EITHER lane has ground to cover — the listings
    // window ending is not the feed ending while looks remain.
    const looksPending = !looksDoneRef.current;
    if (!cursor && !looksPending) return;
    // The page at this position already failed. Scrolling must not turn it
    // into a request loop; the footer's retry is the deliberate way back.
    // (A null listings cursor with a pending looks lane is not a failed page —
    // the guard only pins the cursor that actually failed.)
    if (cursor !== null && !explicitRetry && failedPageCursorRef.current === cursor) return;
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
    looks: ownsSnapshot ? looks : [],
    followingUsers: ownsSnapshot ? followingUsers : [],
    membershipKnown: ownsSnapshot && membershipKnown,
    isLoading: ownsSnapshot ? isLoading : Boolean(userId),
    isRefreshing: ownsSnapshot && isRefreshing,
    isLoadingMore: ownsSnapshot && isLoadingMore,
    error: ownsSnapshot ? error : null,
    loadMoreError: ownsSnapshot ? loadMoreError : null,
    // The feed continues while either lane does — the listings window ending
    // is not the feed ending while the looks lane has ground to cover.
    hasMore: ownsSnapshot && (hasMore || looksHasMore),
    hasFollowing: ownsSnapshot && membershipKnown && followingUsers.length > 0,
    refresh,
    loadNextPage,
    retryPage,
  };
}