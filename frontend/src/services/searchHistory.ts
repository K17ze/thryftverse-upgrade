import AsyncStorage from '@react-native-async-storage/async-storage';

const MAX_RECENT_SEARCHES = 8;
const STORAGE_KEY = (userId: string) => `@thryftverse_recent_searches:${userId}`;

export interface RecentSearchEntry {
  query: string;
  searchedAt: number;
}

// ---------------------------------------------------------------------------
// Change notifications (R5)
// ---------------------------------------------------------------------------
// The canonical store is the only writer of the scoped AsyncStorage keys, so
// it is also the only place that knows when a mounted consumer's cached list
// went stale. Writers notify with the scope that changed; consumers
// (`subscribeRecentSearches`) reload when the scope matches their active
// identity. A listener throwing must never break the writer — persistence
// already happened.
export type RecentSearchesListener = (scope: string) => void;

const recentSearchesListeners = new Set<RecentSearchesListener>();

/**
 * Subscribe to recent-search writes. The listener receives the scope
 * (`userId` or 'guest') whose history changed. Returns an unsubscribe fn.
 */
export function subscribeRecentSearches(listener: RecentSearchesListener): () => void {
  recentSearchesListeners.add(listener);
  return () => {
    recentSearchesListeners.delete(listener);
  };
}

function notifyRecentSearchesChanged(scope: string): void {
  for (const listener of recentSearchesListeners) {
    try {
      listener(scope);
    } catch {
      // A faulty listener must not break the write path or other consumers.
    }
  }
}

/**
 * Load recent searches for a user (or guest). Returns newest-first.
 * This is the single source of truth for recent search history —
 * replaces both the AsyncStorage calls in SearchScreen/UnifiedDiscoveryScreen
 * and the in-memory store in searchAutocompleteApi.
 */
export async function loadRecentSearches(userId?: string): Promise<RecentSearchEntry[]> {
  const key = STORAGE_KEY(userId ?? 'guest');
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Support both legacy string[] and new RecentSearchEntry[] formats
    return parsed.map((item: unknown) => {
      if (typeof item === 'string') {
        return { query: item, searchedAt: 0 };
      }
      if (item && typeof item === 'object' && 'query' in item) {
        const obj = item as Record<string, unknown>;
        return { query: String(obj.query), searchedAt: Number(obj.searchedAt ?? 0) };
      }
      return null;
    }).filter((item: RecentSearchEntry | null): item is RecentSearchEntry => item !== null);
  } catch {
    return [];
  }
}

/**
 * Record a search query. Deduplicates by query text (case-insensitive —
 * "Nike" and "nike" are the same search), moves to front, trims to
 * MAX_RECENT_SEARCHES. The stored entry keeps the user's latest casing.
 * Returns the updated list.
 */
export async function recordRecentSearch(query: string, userId?: string): Promise<RecentSearchEntry[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const existing = await loadRecentSearches(userId);
  const filtered = existing.filter((s) => s.query.toLowerCase() !== trimmed.toLowerCase());
  const updated = [{ query: trimmed, searchedAt: Date.now() }, ...filtered].slice(0, MAX_RECENT_SEARCHES);
  const scope = userId ?? 'guest';
  const key = STORAGE_KEY(scope);
  try {
    await AsyncStorage.setItem(key, JSON.stringify(updated));
    notifyRecentSearchesChanged(scope);
  } catch {
    // Best-effort persistence
  }
  return updated;
}

/**
 * Clear all recent searches for a user (or guest when userId is undefined).
 * Observable result (R5): resolves `true` only when the scoped key was
 * actually removed — a rejected storage delete resolves `false` so callers
 * never announce success for history that survived. A successful clear
 * notifies mounted consumers so recents surfaces refresh without waiting
 * for a remount/refocus.
 */
export async function clearRecentSearches(userId?: string): Promise<boolean> {
  const scope = userId ?? 'guest';
  const key = STORAGE_KEY(scope);
  try {
    await AsyncStorage.removeItem(key);
    notifyRecentSearchesChanged(scope);
    return true;
  } catch {
    return false;
  }
}

/**
 * Get recent search query strings (for backward compatibility with
 * components that expect string[] instead of RecentSearchEntry[]).
 */
export async function loadRecentSearchStrings(userId?: string): Promise<string[]> {
  const entries = await loadRecentSearches(userId);
  return entries.map((e) => e.query);
}

// ---------------------------------------------------------------------------
// Auction search recents (account-scoped)
// ---------------------------------------------------------------------------
// The auction overlay keeps its own recent-search list — a separate store
// from the discovery recents so an auction query never pollutes the
// discovery history and vice versa. It follows the canonical store's
// conventions exactly: an account-scoped key (account B on a shared device
// never reads account A's auction searches), change notification through
// the same subscription channel, and an observable clear result so a
// rejected delete never announces success.

const MAX_RECENT_AUCTION_SEARCHES = 6;
const AUCTION_STORAGE_KEY = (userId: string) =>
  `@thryftverse_recent_auction_searches:${userId}`;

/**
 * Pre-scoping deployments wrote ONE unscoped `@thryftverse_recent_auction_searches`
 * key — every account on a shared device read the same list. The scoped
 * store never reads it; this removes the orphaned residue so the old
 * global list does not linger on the device as dead PII-adjacent data.
 * Best-effort and idempotent.
 */
export async function removeLegacyAuctionSearchesKey(): Promise<void> {
  try {
    await AsyncStorage.removeItem('@thryftverse_recent_auction_searches');
  } catch {
    // Best-effort cleanup — a failed removal changes nothing observable.
  }
}

/**
 * Load recent auction searches for a user (or guest). Returns newest-first.
 */
export async function loadRecentAuctionSearchStrings(userId?: string): Promise<string[]> {
  const key = AUCTION_STORAGE_KEY(userId ?? 'guest');
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

/**
 * Record an auction search query. Deduplicates case-insensitively, moves
 * to front, trims to MAX_RECENT_AUCTION_SEARCHES. Notifies subscribers
 * through the same channel as the canonical store. Returns the updated list.
 */
export async function recordRecentAuctionSearch(
  query: string,
  userId?: string,
): Promise<string[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const existing = await loadRecentAuctionSearchStrings(userId);
  const filtered = existing.filter((s) => s.toLowerCase() !== trimmed.toLowerCase());
  const updated = [trimmed, ...filtered].slice(0, MAX_RECENT_AUCTION_SEARCHES);
  const scope = userId ?? 'guest';
  try {
    await AsyncStorage.setItem(AUCTION_STORAGE_KEY(scope), JSON.stringify(updated));
    notifyRecentSearchesChanged(scope);
  } catch {
    // Best-effort persistence — same grammar as the canonical store.
  }
  return updated;
}

/**
 * Clear all recent auction searches for a user (or guest). Resolves `true`
 * only when the scoped key was actually removed — a rejected storage delete
 * resolves `false` so callers never announce success for history that
 * survived. A successful clear notifies mounted consumers.
 */
export async function clearRecentAuctionSearches(userId?: string): Promise<boolean> {
  const scope = userId ?? 'guest';
  try {
    await AsyncStorage.removeItem(AUCTION_STORAGE_KEY(scope));
    notifyRecentSearchesChanged(scope);
    return true;
  } catch {
    return false;
  }
}
