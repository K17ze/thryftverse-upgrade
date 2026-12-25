'use client';

/**
 * Recently viewed — listing ids the session has opened on the PDP,
 * persisted, most-recent-first, capped at 20. Powers the "Recently
 * viewed" home module; consumers gate persisted reads behind
 * useHydrated like every other persisted store.
 */

import { useEffect } from 'react';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { DATA_MODE } from '@/lib/api/client';
import {
  fetchRecentlyViewedListingIds,
  trackListingView,
} from '@/lib/api/services/listings';
import { useSession } from '@/lib/session/SessionProvider';
import { syncStoreAcrossTabs } from './crossTabSync';

const RECENTLY_VIEWED_CAP = 20;

interface RecentlyViewedState {
  /** Listing ids, most-recent-first. */
  listingIds: string[];
  /** Record a PDP view — re-viewed ids move back to the front. */
  record: (listingId: string) => void;
  /**
   * Seed from the account's cross-device history (GET /me/recently-viewed).
   * Server order leads (it is ordered by the account's own most recent
   * counted view across devices); ids only on this device follow. Never
   * removes anything — a failed/partial sync degrades to the local rail,
   * it never rewrites it.
   */
  seedFromServer: (serverIds: string[]) => void;
  clear: () => void;
}

export const useRecentlyViewed = create<RecentlyViewedState>()(
  persist(
    (set) => ({
      listingIds: [],
      record: (listingId) =>
        set((s) => ({
          listingIds: [
            listingId,
            ...s.listingIds.filter((id) => id !== listingId),
          ].slice(0, RECENTLY_VIEWED_CAP),
        })),
      seedFromServer: (serverIds) =>
        set((s) => {
          if (!serverIds.length) return s;
          const known = new Set(serverIds);
          return {
            listingIds: [
              ...serverIds,
              ...s.listingIds.filter((id) => !known.has(id)),
            ].slice(0, RECENTLY_VIEWED_CAP),
          };
        }),
      clear: () => set({ listingIds: [] }),
    }),
    {
      name: 'thryftverse.web.recently-viewed',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ listingIds: s.listingIds }),
    },
  ),
);

// Cross-tab sync — PDP views recorded in one tab flow into the "Recently
// viewed" module on every other open tab.
syncStoreAcrossTabs({ store: useRecentlyViewed });

/** Session dedupe — a listing earns one server view per session, the
 *  same contract native trackListingView applies on item resolve. */
const viewTracked = new Set<string>();

/**
 * PDP wiring — the item page calls this with the resolved listing id.
 * Recording waits for a real listing (never the raw route param), so a
 * deleted/unknown id can't enter the history. Live mode also fires the
 * qualified-detail-view write that feeds seller analytics — without it
 * web PDP traffic is invisible to view counters.
 */
export function useRecordListingView(listingId: string | null | undefined): void {
  useEffect(() => {
    if (!listingId) return;
    useRecentlyViewed.getState().record(listingId);
    if (DATA_MODE === 'live' && !viewTracked.has(listingId)) {
      viewTracked.add(listingId);
      void trackListingView(listingId, { qualified: true });
    }
  }, [listingId]);
}

/**
 * Cross-device history sync — once per signed-in session, the account's
 * server-side view record seeds the device-local rail (Pinterest
 * ShoppingHistoryService / eBay account-bound recently-viewed grammar,
 * OBSERVED via REA). Keyed per user id so a sign-out/sign-in re-seeds for
 * the new account. A failure is honest degradation: the local-only rail
 * keeps working and nothing is fabricated. The mark is set BEFORE the
 * fetch so concurrent mounts cannot double-fetch a failing endpoint.
 *
 * "Clear" stays device-local by design — the interactions rows are the
 * same data seller analytics counts, so clearing must never delete them.
 */
const syncedForUser = new Set<string>();

export async function syncRecentlyViewedFromServer(
  userId: string,
): Promise<void> {
  if (syncedForUser.has(userId)) return;
  syncedForUser.add(userId);
  try {
    const ids = await fetchRecentlyViewedListingIds();
    useRecentlyViewed.getState().seedFromServer(ids);
  } catch {
    // Honest degradation — the device-local rail is the floor, not a bug.
  }
}

/** Mount once from a rail owner surface (home feed / PDP); the per-user
 *  session guard makes repeated mounts a no-op. */
export function useRecentlyViewedServerSync(): void {
  const { user } = useSession();
  const userId = user?.id;
  useEffect(() => {
    if (userId) void syncRecentlyViewedFromServer(userId);
  }, [userId]);
}
