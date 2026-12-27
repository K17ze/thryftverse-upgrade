'use client';

/**
 * Saved searches — persisted query + filter sets with an alert toggle.
 * Mirrors the mobile saved_searches contract: a saved search is the render
 * cache; the alert flag is what the backend matcher uses to emit
 * saved_search_match notifications when new listings activate.
 *
 * Live mode is honest about where the truth lives: every write is an
 * optimistic local mirror of `/users/me/saved-searches` (POST upsert /
 * PATCH alerts / DELETE) with revert-on-failure — a failed write snaps
 * back and raises `syncError` so a surface can say the sync failed.
 * `hydrateSavedSearches` replaces the local list with server truth when
 * the session resolves; fixture mode stays localStorage-only.
 * Separate store from useStore so persisted slices stay composable.
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  coerceFilters,
  writeFilterParams,
  type ListingFilters,
} from '@/components/filters/filterTypes';
import { DATA_MODE } from '@/lib/api/client';
import * as savedService from '@/lib/api/services/saved';
import {
  persistedSessionUserId,
  sessionEpoch,
  sessionIdentityIsCurrent,
  sessionUserId,
} from '@/lib/session/identityEpoch';
import { syncStoreAcrossTabs } from './crossTabSync';

export type SavedSearchKind = 'text' | 'visual';
export type SavedSearchReadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface SavedSearch {
  id: string;
  /** The user's query text — may be empty for a pure-filter save. For
   *  visual saves this is the extracted-attribute summary, not the image. */
  query: string;
  filters: ListingFilters;
  alertsOn: boolean;
  createdAt: string;
  /** 'text' when omitted — older persisted entries are text searches.
   *  'visual' means the entry was saved from a visual-search result set;
   *  only the derived text/facet representation persists, never the image. */
  kind?: SavedSearchKind;
  /** Correlation id of the visual-search query this was saved from. */
  queryId?: string;
  /** Result count at save time — honest context, not a live count. */
  resultCount?: number;
  /** Server-stamped last-match timestamp (live rows only) — rendered as
   *  "Last match …"; never fabricated for fixture/local entries. */
  lastNotifiedAt?: string | null;
  /** Server-computed "N new" match count (live rows only) — the persisted
   *  badge evidence for rows without unread alert events; absent on
   *  fixture/local entries, which render no badge from it. */
  newItemCount?: number;
  /** The server pin stamp (migration 432 — non-null IS the pin state and the
   *  list-ordering key: most recently pinned first). Null/absent = unpinned;
   *  fixture/local entries carry the stamp the user set, and a live hydrate
   *  replaces it with the server's truth. */
  pinnedAt?: string | null;
}

export interface SaveSearchOptions {
  kind?: SavedSearchKind;
  queryId?: string;
  resultCount?: number;
  /** Override the alert default — visual saves start off because only
   *  text/facets persist; the image itself is not a durable matcher. */
  alertsOn?: boolean;
  /** Called after persistence succeeds, with the authoritative alert state. */
  onSaved?: (search: SavedSearch) => void;
  /** Called after a live write fails and the optimistic row is rolled back —
   *  surfaces without a syncError consumer still owe the user the truth. */
  onError?: () => void;
}

interface SavedSearchesState {
  searches: SavedSearch[];
  saveSearch: (
    query: string,
    filters: ListingFilters,
    opts?: SaveSearchOptions,
  ) => SavedSearch;
  removeSearch: (id: string) => void;
  toggleAlert: (id: string) => void;
  /** Pin/unpin a saved search — the eBay PinSearchMutation grammar (round 5).
   *  Same offline discipline as the alert toggle: optimistic flip, server
   *  stamp wins, revert-on-failure, one pending write per row at a time. */
  togglePin: (id: string) => void;

  // Live-mode honesty channels (runtime state — never persisted):
  /** Set when a live write-through failed after rollback; cleared on the
   *  next successful write or hydrate. */
  syncError: string | null;
  /** True until the first live hydrate lands (or after a failed one) —
   *  the persisted list may be stale relative to the server. */
  stale: boolean;
  /** Live reads distinguish not-yet-loaded from a known empty list. */
  readStatus: SavedSearchReadStatus;
  /** In-flight live alert/delete writes; runtime only. */
  pendingIds: ReadonlySet<string>;
}

let counter = 0;
let hydrateRequest = 0;
let hydrateRevision = 0;
let mutationRevision = 0;
const pendingWrites = new Map<string, symbol>();
let deferredHydrate: { userId: string; epoch: number } | null = null;
const nextId = () =>
  `ss-${Date.now().toString(36)}-${(counter++).toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;

/** Human-readable summary of the active filters — for list rows.
 *  coerceFilters absorbs the pre-multi-select persisted shape, so a
 *  search saved before the facet upgrade still describes cleanly. */
export function describeFilters(raw: ListingFilters): string {
  const f = coerceFilters(raw);
  const parts: string[] = [];
  parts.push(...f.categories);
  parts.push(...f.brands.map((b) => b.trim()).filter(Boolean));
  if (f.conditions.length > 0) parts.push(f.conditions.join(', '));
  parts.push(
    ...f.sizes.map((s) => `Size ${s.trim()}`).filter((s) => s !== 'Size '),
  );
  parts.push(...f.colours);
  if (f.priceMin != null || f.priceMax != null) {
    const lo = f.priceMin != null ? `£${f.priceMin}` : '£0';
    const hi = f.priceMax != null ? `£${f.priceMax}` : 'Any';
    parts.push(`${lo}–${hi}`);
  }
  if (f.includeSold) parts.push('Sold items');
  if (f.onSale) parts.push('On sale');
  return parts.join(' · ');
}

/** Build the /search href that replays this saved search — same facet
 *  codec the surfaces read, so replay is exact. */
export function searchHref(s: SavedSearch): string {
  const params = new URLSearchParams();
  if (s.query) params.set('q', s.query);
  writeFilterParams(params, coerceFilters(s.filters));
  const qs = params.toString();
  return `/search${qs ? `?${qs}` : ''}`;
}

const LIVE = DATA_MODE === 'live';

/**
 * Identity namespace for the persisted list — saved searches are
 * account-owned truth, so the storage bucket follows the session
 * identity: the resolved user id, else the last resolved account across
 * reloads (the identity marker — written before hydration, so a reload
 * rehydrates the same account's rows), else 'guest'. A guest bucket
 * starts empty and can never surface a previous account's searches.
 */
function scopedKey(name: string): string {
  const scope = sessionUserId() ?? persistedSessionUserId() ?? 'guest';
  return `${name}.${scope}`;
}

const accountStorage = {
  getItem: (name: string) =>
    typeof window === 'undefined'
      ? null
      : window.localStorage.getItem(scopedKey(name)),
  setItem: (name: string, value: string) => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(scopedKey(name), value);
  },
  removeItem: (name: string) => {
    if (typeof window === 'undefined') return;
    window.localStorage.removeItem(scopedKey(name));
  },
};

/**
 * Normalized dedupe key — the backend upserts on (user, normalized
 * query+filters); the client mirrors that so a repeat save of the same
 * normalized intent returns the existing row instead of inserting a
 * duplicate optimistic copy.
 */
export function savedSearchKey(query: string, filters: ListingFilters): string {
  const f = coerceFilters(filters);
  const list = (xs: string[]) => xs.map((x) => x.trim().toLowerCase()).sort();
  return JSON.stringify([
    query.trim().toLowerCase(),
    list(f.categories),
    list(f.brands),
    list(f.sizes),
    list(f.colours),
    list(f.conditions),
    f.priceMin,
    f.priceMax,
    f.includeSold,
    f.onSale,
  ]);
}

/** Server row → local render cache shape. */
function mapRemoteSearch(row: savedService.SavedSearch): SavedSearch {
  return {
    id: row.id,
    query: row.query ?? '',
    filters: coerceFilters(row.filters ?? {}),
    alertsOn: row.alertsEnabled ?? true,
    createdAt: row.createdAt ?? new Date().toISOString(),
    kind: 'text',
    lastNotifiedAt: row.lastNotifiedAt ?? null,
    newItemCount: row.newItemCount ?? 0,
    // The server's pin stamp is the ordering key — carried verbatim so the
    // hydrated list keeps the server's pinned-first order.
    pinnedAt: row.pinnedAt ?? null,
  };
}

export const useSavedSearches = create<SavedSearchesState>()(
  persist(
    (set, get) => ({
      searches: [],
      syncError: null,
      stale: LIVE,
      readStatus: LIVE ? 'idle' : 'ready',
      pendingIds: new Set<string>(),

      saveSearch: (query, filters, opts) => {
        // Same normalized (query + filters) is already saved — return it
        // rather than inserting a duplicate (the server would upsert to
        // the same row anyway).
        const key = savedSearchKey(query, filters);
        const existing = get().searches.find(
          (s) => savedSearchKey(s.query, s.filters) === key,
        );
        if (existing) return existing;
        const search: SavedSearch = {
          id: nextId(),
          query,
          filters,
          alertsOn: opts?.alertsOn ?? true,
          createdAt: new Date().toISOString(),
          ...(opts?.kind ? { kind: opts.kind } : {}),
          ...(opts?.queryId ? { queryId: opts.queryId } : {}),
          ...(opts?.resultCount !== undefined
            ? { resultCount: opts.resultCount }
            : {}),
        };
        const write = Symbol();
        if (LIVE) {
          mutationRevision += 1;
          pendingWrites.set(search.id, write);
        }
        set((s) => ({
          searches: [search, ...s.searches],
          ...(LIVE ? { pendingIds: new Set(s.pendingIds).add(search.id) } : {}),
        }));
        if (LIVE) {
          const userId = sessionUserId();
          const epoch = sessionEpoch();
          const stillCurrent = () =>
            !!userId && sessionIdentityIsCurrent(userId, epoch) && pendingWrites.get(search.id) === write;
          void savedService
            .createSavedSearch({
              query,
              filters: filters as unknown as Record<string, unknown>,
              alertsEnabled: search.alertsOn,
            })
            .then((remote) => {
              if (!stillCurrent()) return;
              mutationRevision += 1;
              const confirmed = {
                ...mapRemoteSearch(remote),
                kind: search.kind,
                queryId: search.queryId,
                resultCount: search.resultCount,
              };
              // Adopt the canonical server row — the backend dedupes on
              // (user, normalized query+filters), so the returned id can
              // differ from the optimistic local one.
              set((s) => ({
                syncError: null,
                searches: [confirmed, ...s.searches.filter((x) =>
                  x.id !== search.id && x.id !== confirmed.id,
                )],
              }));
              opts?.onSaved?.(confirmed);
            })
            .catch(() => {
              if (!stillCurrent()) return;
              mutationRevision += 1;
              // Rollback — a failed save drops the optimistic row and
              // flags the failure instead of pretending it persisted.
              set((s) => ({
                searches: s.searches.filter((x) => x.id !== search.id),
                syncError: 'save',
              }));
              opts?.onError?.();
            })
            .finally(() => {
              if (pendingWrites.get(search.id) !== write) return;
              pendingWrites.delete(search.id);
              if (sessionUserId() !== userId) return;
              set((s) => {
                const pendingIds = new Set(s.pendingIds);
                pendingIds.delete(search.id);
                return { pendingIds };
              });
              resumeSavedSearchHydrate();
            });
        } else {
          opts?.onSaved?.(search);
        }
        return search;
      },

      removeSearch: (id) => {
        if (get().pendingIds.has(id)) return;
        const userId = sessionUserId();
        const epoch = sessionEpoch();
        if (LIVE && (!userId || get().stale || get().readStatus !== 'ready')) return;
        const before = get().searches;
        const index = before.findIndex((x) => x.id === id);
        if (index < 0) return;
        const write = Symbol();
        if (LIVE) {
          mutationRevision += 1;
          pendingWrites.set(id, write);
        }
        const stillCurrent = () =>
          !!userId && sessionIdentityIsCurrent(userId, epoch) && pendingWrites.get(id) === write;
        const revision = hydrateRevision;
        set((s) => ({
          searches: s.searches.filter((x) => x.id !== id),
          ...(LIVE ? { pendingIds: new Set(s.pendingIds).add(id) } : {}),
        }));
        if (LIVE) {
          void savedService
            .deleteSavedSearch(id)
            .then(() => {
              if (!stillCurrent()) return;
              mutationRevision += 1;
              set((s) => ({
                searches: s.searches.filter((x) => x.id !== id),
                syncError: null,
              }));
            })
            .catch(() => {
              if (!stillCurrent()) return;
              mutationRevision += 1;
              set((s) => ({
                // A newer authoritative read or cross-tab row owns its
                // state; an old failure must not resurrect or duplicate it.
                searches: hydrateRevision !== revision || s.searches.some((x) => x.id === id)
                  ? s.searches
                  : [
                      ...s.searches.slice(0, index),
                      before[index],
                      ...s.searches.slice(index),
                    ],
                syncError: 'remove',
              }));
            })
            .finally(() => {
              if (pendingWrites.get(id) !== write) return;
              pendingWrites.delete(id);
              if (sessionUserId() !== userId) return;
              set((s) => {
                const pendingIds = new Set(s.pendingIds);
                pendingIds.delete(id);
                return { pendingIds };
              });
              resumeSavedSearchHydrate();
            });
        }
      },

      toggleAlert: (id) => {
        if (get().pendingIds.has(id)) return;
        const userId = sessionUserId();
        const epoch = sessionEpoch();
        if (LIVE && (!userId || get().stale || get().readStatus !== 'ready')) return;
        const before = get().searches;
        const target = before.find((x) => x.id === id);
        if (!target) return;
        const write = Symbol();
        if (LIVE) {
          mutationRevision += 1;
          pendingWrites.set(id, write);
        }
        const stillCurrent = () =>
          !!userId && sessionIdentityIsCurrent(userId, epoch) && pendingWrites.get(id) === write;
        const next = !target.alertsOn;
        const optimistic = { ...target, alertsOn: next };
        set((s) => ({
          searches: s.searches.map((x) =>
            x.id === id ? optimistic : x,
          ),
          ...(LIVE ? { pendingIds: new Set(s.pendingIds).add(id) } : {}),
        }));
        if (LIVE) {
          void savedService
            .setSavedSearchAlerts(id, next)
            .then((remote) => {
              if (!stillCurrent()) return;
              mutationRevision += 1;
              set((s) => ({
                searches: s.searches.map((x) =>
                  x.id === id ? { ...x, alertsOn: remote.alertsEnabled ?? next } : x,
                ),
                syncError: null,
              }));
            })
            .catch(() => {
              if (!stillCurrent()) return;
              mutationRevision += 1;
              set((s) => ({
                searches: s.searches.map((x) =>
                  x === optimistic ? target : x,
                ),
                syncError: 'alert',
              }));
            })
            .finally(() => {
              if (pendingWrites.get(id) !== write) return;
              pendingWrites.delete(id);
              if (sessionUserId() !== userId) return;
              set((s) => {
                const pendingIds = new Set(s.pendingIds);
                pendingIds.delete(id);
                return { pendingIds };
              });
              resumeSavedSearchHydrate();
            });
        }
      },

      togglePin: (id) => {
        if (get().pendingIds.has(id)) return;
        const userId = sessionUserId();
        const epoch = sessionEpoch();
        if (LIVE && (!userId || get().stale || get().readStatus !== 'ready')) return;
        const target = get().searches.find((x) => x.id === id);
        if (!target) return;
        const write = Symbol();
        if (LIVE) {
          mutationRevision += 1;
          pendingWrites.set(id, write);
        }
        const stillCurrent = () =>
          !!userId &&
          sessionIdentityIsCurrent(userId, epoch) &&
          pendingWrites.get(id) === write;
        const next = target.pinnedAt == null;
        // The server's ordering rule applied locally, so an optimistic pin
        // re-orders immediately and an unpin drops the row out of the pinned
        // group without disturbing anything else: pinned first (most recently
        // pinned first), then creation order. Array#sort is stable, so the
        // rest of the list keeps its exact relative order.
        const resort = (list: SavedSearch[]) =>
          [...list].sort((a, b) => {
            const aPinned = a.pinnedAt != null ? 0 : 1;
            const bPinned = b.pinnedAt != null ? 0 : 1;
            if (aPinned !== bPinned) return aPinned - bPinned;
            if (a.pinnedAt != null && b.pinnedAt != null && a.pinnedAt !== b.pinnedAt) {
              return a.pinnedAt < b.pinnedAt ? 1 : -1;
            }
            if (a.createdAt !== b.createdAt) {
              return a.createdAt < b.createdAt ? 1 : -1;
            }
            return 0;
          });
        const optimistic = {
          ...target,
          pinnedAt: next ? new Date().toISOString() : null,
        };
        set((s) => ({
          searches: resort(
            s.searches.map((x) => (x.id === id ? optimistic : x)),
          ),
          ...(LIVE ? { pendingIds: new Set(s.pendingIds).add(id) } : {}),
        }));
        if (LIVE) {
          void savedService
            .setSavedSearchPin(id, next)
            .then((remote) => {
              if (!stillCurrent()) return;
              mutationRevision += 1;
              set((s) => ({
                // The server's stamp wins — it is the ordering key, and a
                // clock-skewed optimistic stamp must not out-rank it.
                searches: resort(
                  s.searches.map((x) =>
                    x.id === id
                      ? { ...x, pinnedAt: remote.pinnedAt ?? optimistic.pinnedAt }
                      : x,
                  ),
                ),
                syncError: null,
              }));
            })
            .catch(() => {
              if (!stillCurrent()) return;
              mutationRevision += 1;
              set((s) => ({
                searches: resort(
                  s.searches.map((x) => (x.id === id ? target : x)),
                ),
                syncError: 'pin',
              }));
            })
            .finally(() => {
              if (pendingWrites.get(id) !== write) return;
              pendingWrites.delete(id);
              if (sessionUserId() !== userId) return;
              set((s) => {
                const pendingIds = new Set(s.pendingIds);
                pendingIds.delete(id);
                return { pendingIds };
              });
              resumeSavedSearchHydrate();
            });
        }
      },

    }),
    {
      name: 'thryftverse.web.saved-searches',
      storage: createJSONStorage(() => accountStorage),
      partialize: (s) => ({ searches: s.searches }),
    },
  ),
);

// Cross-tab sync — a search saved/removed/alert-toggled in one tab
// reflects in the other tabs' saved-searches surfaces. The storage key
// is account-scoped (scopedKey), so it must be resolved at event time —
// two tabs on the same account share it; a tab on a different account
// correctly never sees the event. A wipe resets to the cold-load
// initial; the live hydrate re-arms stale/syncError on its own.
syncStoreAcrossTabs({
  store: useSavedSearches,
  key: () => {
    const name = useSavedSearches.persist.getOptions().name;
    return name ? scopedKey(name) : undefined;
  },
});

/** A read requested mid-write resumes once the current account is idle. */
function resumeSavedSearchHydrate(): void {
  if (!deferredHydrate || useSavedSearches.getState().pendingIds.size > 0) return;
  const pending = deferredHydrate;
  deferredHydrate = null;
  if (sessionIdentityIsCurrent(pending.userId, pending.epoch)) {
    void hydrateSavedSearches(pending.userId);
  }
}

/**
 * Live mode: replace the local list with the server-authoritative saved
 * searches once the session resolves. Called from the session provider —
 * no-ops in fixture mode. The write is sequenced by the session epoch so
 * a late resolution never lands on the next account; a failed read flags
 * the store stale rather than silently keeping the old list.
 */
export async function hydrateSavedSearches(forUserId: string): Promise<void> {
  if (!LIVE) return;
  const epoch = sessionEpoch();
  if (!sessionIdentityIsCurrent(forUserId, epoch)) return;
  const request = ++hydrateRequest;
  const stillCurrent = () =>
    request === hydrateRequest && sessionIdentityIsCurrent(forUserId, epoch);
  useSavedSearches.setState({ readStatus: 'loading', stale: true });
  if (useSavedSearches.getState().pendingIds.size > 0) {
    deferredHydrate = { userId: forUserId, epoch };
    return;
  }
  deferredHydrate = null;
  const revision = mutationRevision;
  try {
    const rows = await savedService.fetchSavedSearches();
    if (!stillCurrent()) return;
    if (revision !== mutationRevision) {
      await hydrateSavedSearches(forUserId);
      return;
    }
    hydrateRevision += 1;
    useSavedSearches.setState({
      searches: rows.map(mapRemoteSearch),
      stale: false,
      syncError: null,
      readStatus: 'ready',
    });
  } catch {
    if (stillCurrent()) useSavedSearches.setState({ stale: true, readStatus: 'error' });
  }
}
