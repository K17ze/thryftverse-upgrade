'use client';

/**
 * Follows — who the session follows, persisted. The Follow button is a
 * real toggle again: profile pages read this store, guest attempts get
 * the signup wall upstream. Live mode posts the follow edge to
 * /users/:id/follow as an optimistic write (revert on failure) and
 * hydrates the server list when the session resolves; the fixture seed
 * belongs to the demo account only — a real account never inherits it.
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { DATA_MODE } from '@/lib/api/client';
import { fetchFollowingIds, followUser, unfollowUser } from '@/lib/api/services/users';
import { sessionEpoch, sessionIdentityIsCurrent } from '@/lib/session/identityEpoch';
import { syncStoreAcrossTabs } from './crossTabSync';

/** Demo-session seed — fixture mode only. Seeding a live account with
 *  fixture ids would mark strangers "followed" who the member never
 *  chose, so live sessions start empty and hydrate server truth. */
const FIXTURE_SEED = ['u3', 'u5'];

interface FollowsState {
  /** User ids the session follows. */
  followingIds: string[];
  /** Optimistic toggle — resolves true once the state is durable
   *  (fixture: immediately; live: after the write lands). False means
   *  the write failed and the local change was rolled back, so callers
   *  can toast the real outcome instead of silence. */
  toggleFollow: (userId: string) => Promise<boolean>;
  isFollowing: (userId: string) => boolean;
  /** Live-mode seed — union server-observed "viewer follows" edges into
   *  the persisted set (follow lists carry per-row isFollowing). Union-
   *  only: a wire `false` can't outrank an optimistic toggle already
   *  applied locally, and hydrateFollows remains the wholesale
   *  reconciliation on session resolve. */
  seedFollowing: (userIds: string[]) => void;
}

export const useFollows = create<FollowsState>()(
  persist(
    (set, get) => ({
      followingIds: DATA_MODE === 'live' ? [] : FIXTURE_SEED,
      toggleFollow: (userId) => {
        const nowFollowing = !get().followingIds.includes(userId);
        set((s) => ({
          followingIds: nowFollowing
            ? [...s.followingIds, userId]
            : s.followingIds.filter((id) => id !== userId),
        }));
        if (DATA_MODE !== 'live') return Promise.resolve(true);
        // Optimistic mirror — a failed write rolls the row back only
        // while it still holds this toggle's outcome; a newer toggle of
        // the same user is the fresher intent and stands (the
        // coownWatchlist grammar — never a whole-list snapshot, which
        // would stomp concurrent toggles of other users).
        return (nowFollowing ? followUser(userId) : unfollowUser(userId))
          .then(() => true)
          .catch(() => {
            set((s) => ({
              followingIds:
                s.followingIds.includes(userId) === nowFollowing
                  ? nowFollowing
                    ? s.followingIds.filter((id) => id !== userId)
                    : [...s.followingIds, userId]
                  : s.followingIds,
            }));
            return false;
          });
      },
      isFollowing: (userId) => get().followingIds.includes(userId),
      seedFollowing: (userIds) => {
        if (userIds.length === 0) return;
        const before = get().followingIds;
        const next = new Set(before);
        for (const id of userIds) next.add(id);
        if (next.size === before.length) return;
        set({ followingIds: [...next] });
      },
    }),
    {
      name: 'thryftverse.web.follows',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ followingIds: s.followingIds }),
    },
  ),
);

// Cross-tab sync — a follow toggled in one tab reflects in every other
// tab's Follow buttons; a storage wipe resets to the cold-load initial
// (the fixture seed in fixture mode, empty in live, where
// hydrateFollows re-arms the server read anyway).
syncStoreAcrossTabs({ store: useFollows });

/**
 * Live mode: pull the server-authoritative following list once the session
 * resolves. Called from the session provider next to hydrateSavedLists —
 * no-ops in fixture mode; a failed read keeps the local set.
 *
 * The write is sequenced by the session epoch: if the identity changed
 * (logout, expiry, another account) while the read was in flight, the
 * resolved ids are dropped rather than written onto the new session.
 */
export async function hydrateFollows(userId: string): Promise<void> {
  if (DATA_MODE !== 'live') return;
  const epoch = sessionEpoch();
  try {
    const ids = await fetchFollowingIds(userId);
    if (!sessionIdentityIsCurrent(userId, epoch)) return;
    useFollows.setState({ followingIds: ids });
  } catch {
    // Guest or offline — keep the local list.
  }
}
