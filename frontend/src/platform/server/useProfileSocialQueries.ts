import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  followUser,
  unfollowUser,
  blockUser,
  unblockUser,
  muteUser,
  unmuteUser,
  restrictUser,
  unrestrictUser,
  reportUser,
  fetchFollowers,
  fetchFollowing,
  ReportReason,
} from '../../services/profileApi';
import { fetchUserListingsFromApi, type UserListingBrowseOptions } from '../../services/listingsApi';
import { fetchLooksFromApi } from '../../services/looksApi';
import { fetchSellerReviews } from '../../services/sellerReviewsApi';
import { useStore } from '../../store/useStore';
import { getAccountScope, isAccountScopeCurrent, type AccountScope } from '../../lib/accountScope';
import { queryKeys } from './queryKeys';

type FollowWriteChain = { nextId: number; latestId: number; active: number; confirmed: unknown };
type FollowMutationRequest = { shouldFollow: boolean; accountScope: AccountScope };
type FollowMutationContext = { chainKey: string; operationId: number; accountScope: AccountScope; stale?: boolean };
const followWriteChains = new WeakMap<object, Map<string, FollowWriteChain>>();

function projectFollowState(value: unknown, isFollowing: boolean): unknown {
  if (!value || typeof value !== 'object') return value;
  const aggregate = value as Record<string, unknown>;
  const stats = aggregate.stats as Record<string, unknown> | undefined;
  const viewer = aggregate.viewer as Record<string, unknown> | undefined;
  const wasFollowing = viewer?.isFollowing;
  const followerCount = stats?.followerCount;
  const delta = typeof wasFollowing === 'boolean' && wasFollowing !== isFollowing
    ? (isFollowing ? 1 : -1)
    : 0;
  return {
    ...aggregate,
    ...(stats ? { stats: {
      ...stats,
      ...(typeof followerCount === 'number' ? { followerCount: Math.max(0, followerCount + delta) } : {}),
    } } : {}),
    viewer: { ...viewer, isFollowing },
  };
}

function getFollowWriteChains(client: object): Map<string, FollowWriteChain> {
  let chains = followWriteChains.get(client);
  if (!chains) {
    chains = new Map();
    followWriteChains.set(client, chains);
  }
  return chains;
}

/** Keep a concurrent seller-detail receipt in step with an optimistic profile
 * mutation's rollback baseline, while each surface retains its own cache. */
export function recordConfirmedFollow(
  client: object,
  userId: string,
  accountScope: AccountScope,
  isFollowing: boolean,
): void {
  if (!isAccountScopeCurrent(accountScope)) return;
  const chainKey = `${accountScope.ownerId ?? 'anonymous'}:${accountScope.generation}:${userId}`;
  const chain = getFollowWriteChains(client).get(chainKey);
  if (chain) chain.confirmed = projectFollowState(chain.confirmed, isFollowing);
}

// ── User listings (infinite, status-filtered) ───────────────────────

export function useUserListingsInfinite(userId: string | null | undefined, status: 'active' | 'sold', browse: UserListingBrowseOptions = {}) {
  return useInfiniteQuery({
    queryKey: userId ? queryKeys.user.listings(userId, status, browse) : ['user', 'listings', null],
    queryFn: ({ pageParam, signal }) =>
      fetchUserListingsFromApi(userId!, { ...browse, status, limit: 20, cursor: pageParam as string | undefined, signal }),
    enabled: Boolean(userId),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 1000 * 60 * 2,
  });
}

// ── User looks (infinite, published only) ───────────────────────────

export function useUserLooksInfinite(userId: string | null | undefined) {
  return useInfiniteQuery({
    queryKey: userId ? queryKeys.user.looks(userId) : ['user', 'looks', null],
    queryFn: ({ pageParam }) =>
      fetchLooksFromApi({ creatorId: userId!, status: 'published', sort: 'recent', limit: 24, cursor: pageParam as string | undefined }),
    enabled: Boolean(userId),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 1000 * 60 * 2,
  });
}

// ── Seller reviews (infinite) ───────────────────────────────────────

export function useSellerReviewsInfinite(userId: string | null | undefined) {
  return useInfiniteQuery({
    queryKey: userId ? queryKeys.user.reviews(userId) : ['user', 'reviews', null],
    queryFn: ({ pageParam }) =>
      fetchSellerReviews(userId!, { limit: 20, cursor: pageParam as string | undefined }),
    enabled: Boolean(userId),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 1000 * 60 * 5,
  });
}

// ── Followers / following lists ─────────────────────────────────────

export function useFollowersInfinite(userId: string | null | undefined) {
  return useInfiniteQuery({
    queryKey: userId ? queryKeys.user.followers(userId) : ['user', 'followers', null],
    queryFn: ({ pageParam }) => fetchFollowers(userId!, pageParam as string | undefined),
    enabled: Boolean(userId),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 1000 * 60 * 2,
  });
}

export function useFollowingInfinite(userId: string | null | undefined) {
  return useInfiniteQuery({
    queryKey: userId ? queryKeys.user.following(userId) : ['user', 'following', null],
    queryFn: ({ pageParam }) => fetchFollowing(userId!, pageParam as string | undefined),
    enabled: Boolean(userId),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 1000 * 60 * 2,
  });
}

// ── Follow / unfollow mutation (optimistic) ─────────────────────────

export function useFollowMutation(userId: string) {
  const queryClient = useQueryClient();
  const profileKey = queryKeys.user.profile(userId);
  const mutation = useMutation<{ isFollowing: boolean }, Error, FollowMutationRequest, FollowMutationContext>({
    // Keyed so non-RQ surfaces (the composed Following feed on Home) can
    // observe successful follow/unfollow mutations via the mutation cache —
    // query invalidation alone cannot reach direct-fetch surfaces.
    mutationKey: ['social', 'follow', userId],
    // Different profile surfaces can issue follow intents for the same
    // target. Keep their network writes in user-intent order so a late earlier
    // request cannot become the server's final relationship state.
    scope: { id: `social-follow:${getAccountScope().generation}:${userId}` },
    mutationFn: async ({ shouldFollow, accountScope }) => {
      if (!isAccountScopeCurrent(accountScope)) throw new Error('Follow request belongs to an expired account session');
      if (shouldFollow) {
        return followUser(userId, accountScope);
      }
      return unfollowUser(userId, accountScope);
    },
    onMutate: async ({ shouldFollow, accountScope }) => {
      await queryClient.cancelQueries({ queryKey: profileKey });
      const previous = queryClient.getQueryData(profileKey);
      const chainKey = `${accountScope.ownerId ?? 'anonymous'}:${accountScope.generation}:${userId}`;
      if (!isAccountScopeCurrent(accountScope)) {
        return { chainKey, operationId: 0, accountScope, stale: true };
      }
      const chains = getFollowWriteChains(queryClient);
      let chain = chains.get(chainKey);
      if (!chain) {
        chain = { nextId: 0, latestId: 0, active: 0, confirmed: previous };
        chains.set(chainKey, chain);
      }
      if (chain.active === 0) chain.confirmed = previous;
      const operationId = ++chain.nextId;
      chain.latestId = operationId;
      chain.active += 1;
      queryClient.setQueryData(profileKey, (old: unknown) => {
        if (!old || typeof old !== 'object') return old;
        const agg = old as Record<string, unknown>;
        const oldStats = (agg.stats as Record<string, unknown> | undefined) ?? {};
        const oldViewer = (agg.viewer as Record<string, unknown> | undefined) ?? {};
        // The server treats follow edges idempotently. Mirror that contract in
        // the optimistic projection: only a known relationship transition
        // changes the count. In particular, don't invent a count when the
        // viewer projection has not resolved yet.
        const wasFollowing = oldViewer.isFollowing;
        const followerDelta = typeof wasFollowing === 'boolean' && wasFollowing !== shouldFollow
          ? (shouldFollow ? 1 : -1)
          : 0;
        return {
          ...agg,
          stats: {
            ...oldStats,
            ...(typeof oldStats.followerCount === 'number'
              ? { followerCount: Math.max(0, oldStats.followerCount + followerDelta) }
              : {}),
          },
          viewer: {
            ...oldViewer,
            isFollowing: shouldFollow,
          },
        };
      });
      return { chainKey, operationId, accountScope };
    },
    onSuccess: (result, _request, context) => {
      if (!context || context.stale || !isAccountScopeCurrent(context.accountScope)) return;
      const chain = getFollowWriteChains(queryClient).get(context.chainKey);
      if (chain) chain.confirmed = projectFollowState(chain.confirmed, result.isFollowing);
    },
    onError: (_err, _request, context) => {
      if (context && !context.stale && isAccountScopeCurrent(context.accountScope)) {
        // Only the latest intent may roll back. Its baseline includes any
        // earlier successful writes, while a queued earlier failure cannot
        // erase the newer optimistic relationship.
        const chain = getFollowWriteChains(queryClient).get(context.chainKey);
        if (chain?.latestId === context.operationId) queryClient.setQueryData(profileKey, chain.confirmed);
      }
    },
    onSettled: (_data, _error, _request, context) => {
      if (!context || context.stale) return;
      const chains = getFollowWriteChains(queryClient);
      const chain = chains.get(context.chainKey);
      if (chain) chain.active = Math.max(0, chain.active - 1);
      if (chain?.active === 0) chains.delete(context.chainKey);
      // Session purge clears query and mutation caches. A request from the old
      // account may finish afterwards; it must not invalidate the new account's
      // viewer-dependent profile projection.
      if (!isAccountScopeCurrent(context.accountScope)) return;
      queryClient.invalidateQueries({ queryKey: profileKey });
      // The target's followers list gained/lost the viewer, and the
      // viewer's own following list changed — invalidate both so
      // connection lists and the following feed don't serve stale rows.
      // Scope the following invalidation to the viewer's own list rather
      // than the whole ['user','following'] prefix, which would refetch
      // every user's following list currently mounted.
      queryClient.invalidateQueries({ queryKey: queryKeys.user.followers(userId) });
      const viewerId = useStore.getState().currentUser?.id;
      if (viewerId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.user.following(viewerId) });
      }
    },
  });

  // Capture account generation at the user action, not when a queued request
  // eventually starts. This keeps an old account's queued intent from being
  // sent with a newly active session's credentials.
  return {
    ...mutation,
    mutate: (shouldFollow: boolean, options?: Parameters<typeof mutation.mutate>[1]) =>
      mutation.mutate({ shouldFollow, accountScope: getAccountScope() }, options),
    mutateAsync: (shouldFollow: boolean, options?: Parameters<typeof mutation.mutateAsync>[1]) =>
      mutation.mutateAsync({ shouldFollow, accountScope: getAccountScope() }, options),
  };
}

// ── Block / unblock mutation ────────────────────────────────────────

export function useBlockMutation(userId: string) {
  const queryClient = useQueryClient();
  const profileKey = queryKeys.user.profile(userId);

  return useMutation({
    mutationFn: async (shouldBlock: boolean) => {
      if (shouldBlock) {
        return blockUser(userId);
      }
      return unblockUser(userId);
    },
    onSuccess: (_data, shouldBlock) => {
      import('../../store/useStore').then(({ useStore }) => {
        if (shouldBlock) {
          useStore.getState().addBlockedUser(userId);
        } else {
          useStore.getState().removeBlockedUser(userId);
          useStore.getState().hydrateBlockedUsers().catch(() => undefined);
        }
        useStore.getState().setUserModerationInConversations(userId, { isBlocked: shouldBlock });
      }).catch(() => undefined);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: profileKey });
      // listingsAll is the 3-segment prefix — `listings(userId)` produces
      // a 4-segment key that would not match the 'active'/'sold' variants.
      queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(userId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.user.looks(userId) });
    },
  });
}

// ── Mute / unmute mutation ──────────────────────────────────────────
// Mute is the silent rung of the moderation ladder — no notification to
// the target; suppresses their-message notifications for the viewer.

export function useMuteMutation(userId: string) {
  const queryClient = useQueryClient();
  const profileKey = queryKeys.user.profile(userId);

  return useMutation({
    mutationFn: async (shouldMute: boolean) => {
      if (shouldMute) {
        return muteUser(userId);
      }
      return unmuteUser(userId);
    },
    onSuccess: (_data, shouldMute) => {
      import('../../store/useStore').then(({ useStore }) => {
        if (shouldMute) {
          useStore.getState().addMutedUser(userId);
        } else {
          useStore.getState().removeMutedUser(userId);
          useStore.getState().hydrateMutedUsers().catch(() => undefined);
        }
        useStore.getState().setUserModerationInConversations(userId, { isAuthorMuted: shouldMute });
      }).catch(() => undefined);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: profileKey });
    },
  });
}

// ── Restrict / unrestrict mutation ──────────────────────────────────
// Restrict is invisible to the target — their DMs land in the viewer's
// message requests and read receipts / typing stop flowing back.

export function useRestrictMutation(userId: string) {
  const queryClient = useQueryClient();
  const profileKey = queryKeys.user.profile(userId);

  return useMutation({
    mutationFn: async (shouldRestrict: boolean) => {
      if (shouldRestrict) {
        return restrictUser(userId);
      }
      return unrestrictUser(userId);
    },
    onSuccess: (_data, shouldRestrict) => {
      import('../../store/useStore').then(({ useStore }) => {
        if (shouldRestrict) {
          useStore.getState().addRestrictedUser(userId);
        } else {
          useStore.getState().removeRestrictedUser(userId);
          useStore.getState().hydrateRestrictedUsers().catch(() => undefined);
        }
        useStore.getState().setUserModerationInConversations(userId, { isRestricted: shouldRestrict });
      }).catch(() => undefined);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: profileKey });
    },
  });
}

// ── Report user mutation ────────────────────────────────────────────

export function useReportUserMutation(userId: string) {
  return useMutation({
    mutationFn: async (input: { reason: ReportReason; details?: string }) =>
      reportUser(userId, input.reason, input.details),
  });
}
