'use client';

/**
 * Auction watchlist — the persisted Watch set behind the auction detail
 * toggle. Same grammar as components/live/liveReminders.ts: a
 * localStorage-backed Set read through useSyncExternalStore. Fixture mode
 * is local-only; live mode writes through to the auctions service
 * (`/auctions/:id/watch`) and read-seeds the set once per session from
 * `/auctions/watchlist` (union merge — server-known ids land, local flags
 * are never deleted). Board and detail rows also echo a per-viewer
 * `isWatched` when authed; the fetchers union that flag in through the
 * same merge, so the local set stays the render truth in both modes —
 * the same merge the mobile app runs for reminders.
 */

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import { fetchAuctionWatchlist, setAuctionWatched } from '@/lib/api/services/auctions';
import type { AuctionMarketItem } from '@/lib/contracts/auction';
import { useSession } from '@/lib/session/SessionProvider';

const WATCH_KEY = 'thryftverse.auction.watchlist.v1';
const EMPTY: ReadonlySet<string> = new Set();

let cache: Set<string> | null = null;
const listeners = new Set<() => void>();

function readSet(): Set<string> {
  if (cache) return cache;
  if (typeof window === 'undefined') return new Set();
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(WATCH_KEY) ?? '[]',
    ) as unknown;
    cache = new Set(
      Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === 'string')
        : [],
    );
  } catch {
    cache = new Set();
  }
  return cache;
}

function writeSet(next: Set<string>) {
  cache = next;
  try {
    window.localStorage.setItem(WATCH_KEY, JSON.stringify([...next]));
  } catch {
    // best-effort — the in-memory set still drives the UI this session.
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getServerSnapshot = (): ReadonlySet<string> => EMPTY;

// ── Read-seeding (live mode) ─────────────────────────────────────────────
// Same merge grammar as liveReminders: the server list unions INTO the
// local set — local flags set this session are never deleted by a stale
// server read, and watched ids the backend already knows land locally.
// Runs once per session per client.

let seedStarted = false;

/** Union server-known watched ids into the local set — the seed path
 *  both /auctions/watchlist and per-row `isWatched` echoes funnel
 *  through. Local flags are never deleted by a stale read. */
export function mergeServerWatches(ids: string[]): void {
  if (ids.length === 0) return;
  const next = readSet();
  let changed = false;
  for (const id of ids) {
    if (!next.has(id)) {
      next.add(id);
      changed = true;
    }
  }
  if (changed) writeSet(next);
}

function ensureWatchlistSeeded(): void {
  if (seedStarted || DATA_MODE !== 'live' || typeof window === 'undefined') return;
  seedStarted = true;
  void fetchAuctionWatchlist()
    .then((items) => mergeServerWatches(items.map((item) => item.id)))
    .catch(() => {
      // A failed read never blocks the local watchlist — the toggle stays
      // session-local until a remount retries the seed.
      seedStarted = false;
    });
}

export function useAuctionWatchlist(): {
  watched: ReadonlySet<string>;
  /** Flips the flag and persists it; returns the new state for toasts.
   *  `onSyncError` fires when the live server write fails — the local
   *  flag is rolled back first (the row can't keep claiming a watch the
   *  server rejected), then the callback runs so the surface can say
   *  the write didn't land. */
  toggle: (auctionId: string, onSyncError?: () => void) => boolean;
} {
  const { isGuest } = useSession();
  const qc = useQueryClient();
  const watched = useSyncExternalStore(subscribe, readSet, getServerSnapshot);

  // Live mode: read-seed the account watchlist once — a no-op in fixture
  // mode, for guests (authed endpoint), and after the first seed of the
  // session.
  useEffect(() => {
    if (!isGuest) ensureWatchlistSeeded();
  }, [isGuest]);

  const toggle = useCallback(
    (auctionId: string, onSyncError?: () => void) => {
      const next = new Set(readSet());
      const on = !next.has(auctionId);
      if (on) next.add(auctionId);
      else next.delete(auctionId);
      writeSet(next);

      if (DATA_MODE === 'live') {
        // Server-side write with revert-on-failure — the optimistic
        // grammar every other toggle in the codebase runs: the local
        // flag and the echoed `isWatched` rows move now, and a rejected
        // write rolls both back rather than leaving the UI to diverge
        // until the next seed happens to heal it.
        const echo = (value: boolean) => {
          const mark = (item: AuctionMarketItem) =>
            item.id === auctionId ? { ...item, isWatched: value } : item;
          qc.setQueryData<AuctionMarketItem | null>(['auction', auctionId], (old) =>
            old ? mark(old) : old,
          );
          qc.setQueriesData<AuctionMarketItem[] | undefined>(
            { queryKey: ['auctions'] },
            (old) => (Array.isArray(old) ? old.map(mark) : old),
          );
          qc.setQueriesData<
            InfiniteData<{ items: AuctionMarketItem[]; nextCursor: string | null }> | undefined
          >({ queryKey: ['auctions', 'board'] }, (old) =>
            old
              ? {
                  ...old,
                  pages: old.pages.map((p) => ({ ...p, items: p.items.map(mark) })),
                }
              : old,
          );
        };
        // Cached rows' echoed `isWatched` flag follows the local write
        // so a stale echo can't contradict the toggle before the
        // watched-board re-read lands.
        echo(on);
        void setAuctionWatched(auctionId, on).catch(() => {
          // Roll the row back only while it still holds this toggle's
          // outcome — a newer toggle of the same lot is the fresher
          // intent and stands (the coownWatchlist grammar).
          const cur = readSet();
          if (cur.has(auctionId) === on) {
            const reverted = new Set(cur);
            if (on) reverted.delete(auctionId);
            else reverted.add(auctionId);
            writeSet(reverted);
            echo(!on);
          }
          onSyncError?.();
        });
        // The server-scoped watched board re-reads so the Watching tab
        // reflects the toggle's server truth (the optimistic overlay
        // already shows the row).
        void qc.invalidateQueries({ queryKey: ['auctions', 'watched'] });
      }
      return on;
    },
    [qc],
  );

  return { watched, toggle };
}

/** Account-switch reset — clears the persisted watch set (the session's
 *  server seed re-arms on the next mount). */
export function resetAuctionWatchlist(): void {
  writeSet(new Set());
}
