/**
 * Recently-viewed listings — shared consumer store.
 *
 * Single source of truth for the `@thryftverse_recently_viewed_listings`
 * AsyncStorage key (previously duplicated inline in the creator pickers —
 * same key and entry shape, so existing device data keeps working).
 *
 * Consumers:
 * - PDP resolve records a view (ItemDetailScreen).
 * - Home/Explore mount a "Recently viewed" rail.
 * - Creator pickers read the same entries in their "Recent" tab.
 */
import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchRecentlyViewedListings } from '../services/listingsApi';

export const RECENTLY_VIEWED_KEY = '@thryftverse_recently_viewed_listings';
const MAX_RECENT = 24;

export interface RecentListingEntry {
  id: string;
  sellerId: string;
  title: string;
  priceGbp: number;
  imageUrl: string | null;
  createdAt: string;
}

let cache: RecentListingEntry[] | null = null;
const listeners = new Set<(entries: RecentListingEntry[]) => void>();

function emit() {
  if (!cache) return;
  listeners.forEach((listener) => listener([...cache!]));
}

export async function getRecentlyViewed(): Promise<RecentListingEntry[]> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(RECENTLY_VIEWED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    cache = Array.isArray(parsed) ? parsed : [];
  } catch {
    cache = [];
  }
  return cache;
}

/**
 * Record a listing view. Dedupes by id, most-recent-first, capped.
 * Best-effort — never blocks the calling screen.
 */
export async function recordRecentlyViewed(
  entry: Omit<RecentListingEntry, 'createdAt'> & { createdAt?: string },
): Promise<void> {
  const next: RecentListingEntry = {
    id: entry.id,
    sellerId: entry.sellerId,
    title: entry.title,
    priceGbp: entry.priceGbp,
    imageUrl: entry.imageUrl,
    createdAt: entry.createdAt ?? new Date().toISOString() };
  try {
    const existing = await getRecentlyViewed();
    const filtered = existing.filter((e) => e.id !== next.id);
    cache = [next, ...filtered].slice(0, MAX_RECENT);
    await AsyncStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(cache));
    emit();
  } catch {
    // Storage failure must never break the PDP.
  }
}

export async function clearRecentlyViewed(): Promise<void> {
  cache = [];
  try {
    await AsyncStorage.removeItem(RECENTLY_VIEWED_KEY);
  } catch {
    // Best-effort.
  }
  emit();
}

/**
 * Subscribe to the recently-viewed list. Loads once on mount, then stays
 * in sync with every recorder (PDP, pickers) for the lifetime of the hook.
 */
export function useRecentlyViewedListings(): {
  entries: RecentListingEntry[];
  isLoading: boolean;
  refresh: () => void;
  clear: () => void;
} {
  const [entries, setEntries] = useState<RecentListingEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    getRecentlyViewed().then((loaded) => {
      if (!mounted) return;
      setEntries([...loaded]);
      setIsLoading(false);
    });
    const listener = (next: RecentListingEntry[]) => setEntries(next);
    listeners.add(listener);
    return () => {
      mounted = false;
      listeners.delete(listener);
    };
  }, []);

  const refresh = useCallback(() => {
    getRecentlyViewed().then((loaded) => setEntries([...loaded]));
  }, []);

  const clear = useCallback(() => {
    clearRecentlyViewed();
  }, []);

  return { entries, isLoading, refresh, clear };
}

/**
 * Seed the store from the account's cross-device history (Pinterest
 * ShoppingHistoryService / eBay account-bound recently-viewed grammar,
 * OBSERVED via REA). Server entries lead — they are ordered by the
 * account's own most recent counted view across devices — and device-only
 * entries follow. Never removes anything: a partial or failed sync
 * degrades to the local rail, it never rewrites it. Persisted, so the
 * seeded history keeps working offline and later sessions re-merge over
 * it idempotently.
 */
export async function seedRecentlyViewedFromServer(
  serverEntries: RecentListingEntry[],
): Promise<void> {
  if (!serverEntries.length) return;
  try {
    const existing = await getRecentlyViewed();
    const known = new Set(serverEntries.map((e) => e.id));
    cache = [...serverEntries, ...existing.filter((e) => !known.has(e.id))].slice(
      0,
      MAX_RECENT,
    );
    await AsyncStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(cache));
    emit();
  } catch {
    // Storage failure must never break a screen.
  }
}

/**
 * Once per signed-in session, the account's server view record seeds the
 * device rail. Keyed per user id so a sign-out/sign-in re-seeds for the
 * new account; the mark is set BEFORE the fetch so concurrent mounts
 * cannot double-fetch a failing endpoint. A failure is honest degradation
 * — the device-local rail is the floor, never a bug.
 *
 * "Clear" stays device-local by design: the interactions rows are the same
 * data seller analytics counts, so clearing removes this device's copy,
 * never the account record.
 */
const syncedForUser = new Set<string>();

export async function syncRecentlyViewedFromServer(
  userId: string,
): Promise<void> {
  if (syncedForUser.has(userId)) return;
  syncedForUser.add(userId);
  try {
    const items = await fetchRecentlyViewedListings();
    if (!items.length) return;
    await seedRecentlyViewedFromServer(
      items.map((item) => ({
        id: item.listingId,
        sellerId: item.sellerId,
        title: item.title,
        priceGbp: item.priceGbp,
        imageUrl: item.imageUrl,
        // Honest analog of the local entry timestamp: the account's most
        // recent counted view of the item, never a synthesized value.
        createdAt: item.viewedAt,
      })),
    );
  } catch {
    // Honest degradation — the device-local rail keeps working.
  }
}

/** Mount from a rail owner surface (home / PDP); the per-user session
 *  guard makes repeated mounts a no-op. The caller supplies the signed-in
 *  user id (guests pass null and pay nothing for this). */
export function useRecentlyViewedServerSync(
  userId: string | null | undefined,
): void {
  useEffect(() => {
    if (userId) void syncRecentlyViewedFromServer(userId);
  }, [userId]);
}
