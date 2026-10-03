'use client';

/**
 * Store→query bridges — persisted zustand stores can't reach the
 * QueryClient (they're module state, not hooks), so a store write would
 * leave the coupled query families stale until their own staleness or
 * focus path caught up. One component inside `<QueryClientProvider>`
 * subscribes once per session and invalidates the families each store
 * write couples to.
 *
 * Currently bridged: `useFollows` — a follow/unfollow changes the
 * following feed's membership, the personalized home serve, the
 * target's followers list and the viewer's following list
 * (`['connections', *]`), and the profile aggregate's follower counts.
 * Optimistic store updates still render instantly; the invalidation is
 * the server-truth re-read behind them.
 *
 * Not bridged: saved/wishlist/bag — their readers key on the id set
 * itself (`['listing-ids', ids]`, `['bag-listings', ids]`), so a
 * membership change re-keys the query and refetches without an
 * invalidation.
 */

import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useFollows } from '@/lib/store/follows';

export function StoreQueryBridges() {
  const qc = useQueryClient();
  useEffect(
    () =>
      useFollows.subscribe((state, prev) => {
        if (state.followingIds === prev.followingIds) return;
        void qc.invalidateQueries({ queryKey: ['following-feed'] });
        void qc.invalidateQueries({ queryKey: ['home-feed'] });
        void qc.invalidateQueries({ queryKey: ['connections'] });
        void qc.invalidateQueries({ queryKey: ['profile-aggregate'] });
      }),
    [qc],
  );
  return null;
}
