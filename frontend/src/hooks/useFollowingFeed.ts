import React from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { useStore } from '../store/useStore';
import { fetchFollowing, type FollowListUser } from '../services/profileApi';
import { fetchUserListingsFromApi } from '../services/listingsApi';
import { mapBackendListings } from '../services/listingMapper';
import type { Listing } from '../domain';

// The N+1 composition (paginated following list + per-seller listings) is
// too heavy to run on every focus — gate refocus refetches at 2 minutes.
const FOLLOWING_FEED_STALE_MS = 120_000;

interface FollowingFeedState {
  listings: Listing[];
  followingUsers: FollowListUser[];
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  hasFollowing: boolean;
  refresh: () => Promise<void>;
}

/**
 * Composes a "Following" feed client-side by:
 * 1. Fetching the current user's followed users
 * 2. Fetching each followed seller's active listings
 * 3. Merging and sorting by createdAt (newest first)
 *
 * This legacy composition is parallelised and rate-limited. Moving to the
 * joined /feed/following/listings endpoint also requires preserving membership
 * context and wiring its cursor through the native feed's pagination.
 */
export function useFollowingFeed(): FollowingFeedState {
  const currentUser = useStore((s) => s.currentUser);
  const queryClient = useQueryClient();
  const [listings, setListings] = React.useState<Listing[]>([]);
  const [followingUsers, setFollowingUsers] = React.useState<FollowListUser[]>([]);
  const [isLoading, setIsLoading] = React.useState(false);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const userId = currentUser?.id ?? null;
  const [ownerId, setOwnerId] = React.useState(userId);
  const requestSequenceRef = React.useRef(0);
  const lastLoadedAtRef = React.useRef(0);

  React.useEffect(() => {
    setOwnerId(userId);
    setListings([]);
    setFollowingUsers([]);
    setError(null);
    setIsLoading(false);
    setIsRefreshing(false);
    lastLoadedAtRef.current = 0;
  }, [userId]);

  const loadFollowingFeed = React.useCallback(
    async (isRefresh: boolean) => {
      const sequence = ++requestSequenceRef.current;
      const isCurrent = () => sequence === requestSequenceRef.current
        && (useStore.getState().currentUser?.id ?? null) === userId;
      if (!userId) {
        setListings([]);
        setFollowingUsers([]);
        setError(null);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      if (isRefresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setError(null);

      try {
        // 1. Fetch all followed users (paginate through all cursors)
        const allFollowing: FollowListUser[] = [];
        let cursor: string | undefined = undefined;
        let pages = 0;
        const MAX_FOLLOWING_PAGES = 10;

        do {
          const page = await fetchFollowing(userId, cursor);
          if (!isCurrent()) return;
          allFollowing.push(...page.items);
          cursor = page.nextCursor ?? undefined;
          pages++;
        } while (cursor && pages < MAX_FOLLOWING_PAGES);

        if (allFollowing.length === 0) {
          setFollowingUsers([]);
          setListings([]);
          lastLoadedAtRef.current = Date.now();
          return;
        }

        // 2. Fetch listings for each followed seller in parallel
        // Limit concurrency to avoid overwhelming the API
        const BATCH_SIZE = 5;
        const allListings: Listing[] = [];
        const failedSellerIds = new Set<string>();

        for (let i = 0; i < allFollowing.length; i += BATCH_SIZE) {
          const batch = allFollowing.slice(i, i + BATCH_SIZE);
          const results = await Promise.allSettled(
            batch.map((user) =>
              fetchUserListingsFromApi(user.id, { status: 'active', limit: 20 })
            )
          );
          if (!isCurrent()) return;

          for (const [index, result] of results.entries()) {
            if (result.status === 'fulfilled' && result.value.items) {
              const mapped = mapBackendListings(result.value.items);
              allListings.push(...mapped);
            } else {
              failedSellerIds.add(batch[index]!.id);
            }
          }
        }

        setFollowingUsers(allFollowing);
        // A failed seller fetch is unknown inventory, not an empty shop.
        // Retain only that seller's previous rows; successful empty responses
        // and sellers no longer followed must still remove stale listings.
        setListings((previous) => {
          const merged = [...allListings, ...previous.filter((item) => failedSellerIds.has(item.sellerId))];
          return merged.sort((a, b) => {
            const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return bTime - aTime;
          });
        });
        if (failedSellerIds.size > 0) {
          setError('Some sellers could not be refreshed. Try again.');
        } else {
          lastLoadedAtRef.current = Date.now();
        }
      } catch {
        if (!isCurrent()) return;
        // Transport diagnostics can contain URLs and identifiers. The caller
        // owns the error presentation and Retry while existing content stays.
        setError('Could not refresh your following feed. Try again.');
      } finally {
        if (isCurrent()) {
          setIsRefreshing(false);
          setIsLoading(false);
        }
      }
    },
    [userId]
  );

  // Initial load + reload when user changes
  React.useEffect(() => {
    void loadFollowingFeed(false);
    return () => { requestSequenceRef.current += 1; };
  }, [loadFollowingFeed]);

  // Follow/unfollow mutations land in the React Query mutation cache under
  // ['social', 'follow', userId] (useFollowMutation / useSellerFollow).
  // This feed composes the following list directly — no RQ query — so
  // cache invalidation alone cannot reach it. Subscribe to successful
  // follow mutations and reload so the feed and followed-seller rows never
  // serve a stale membership set for the rest of the session.
  React.useEffect(() => {
    return queryClient.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action?.type !== 'success') return;
      const key = event.mutation.options.mutationKey;
      if (key?.[0] === 'social' && key?.[1] === 'follow') {
        void loadFollowingFeed(true);
      }
    });
  }, [queryClient, loadFollowingFeed]);

  // Refetch on screen focus when the feed is stale — pushed screens keep
  // Home mounted, so the mount effect never refires after the user
  // browses a seller profile or their inventory changes. The first focus
  // is owned by the mount effect; the stale gate keeps the N+1 fetch from
  // firing on every tab revisit.
  const hasFocusedOnceRef = React.useRef(false);
  useFocusEffect(
    React.useCallback(() => {
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }
      if (Date.now() - lastLoadedAtRef.current < FOLLOWING_FEED_STALE_MS) return;
      void loadFollowingFeed(true);
    }, [loadFollowingFeed])
  );

  const refresh = React.useCallback(() => loadFollowingFeed(true), [loadFollowingFeed]);

  // Hide old-account data in the render that precedes effect cleanup.
  const ownsSnapshot = ownerId === userId;
  return {
    listings: ownsSnapshot ? listings : [],
    followingUsers: ownsSnapshot ? followingUsers : [],
    isLoading: ownsSnapshot ? isLoading : Boolean(userId),
    isRefreshing: ownsSnapshot && isRefreshing,
    error: ownsSnapshot ? error : null,
    hasFollowing: ownsSnapshot && followingUsers.length > 0,
    refresh,
  };
}
