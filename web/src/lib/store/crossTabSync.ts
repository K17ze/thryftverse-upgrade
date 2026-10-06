'use client';

/**
 * crossTabSync — one storage-event grammar for every persisted zustand
 * store, extracted from the listener useStore.ts installs. `storage`
 * events fire only in *other* documents, so a write in tab A reaches
 * tab B here; without it each tab holds its own snapshot until reload
 * (star a co-own asset or mute a thread in one tab → the other tab's
 * surfaces stayed stale).
 *
 * The handler mirrors the useStore grammar exactly:
 *   - event.key must equal the store's persist key — or null, which is
 *     what a localStorage.clear() delivers — anything else is ignored.
 *   - newValue == null means the owning tab removed the key (or storage
 *     was cleared — an account wipe): reset rather than resurrect the
 *     last snapshot — rehydrate() alone is a no-op on a missing key, so
 *     the stale in-memory copy would re-persist itself on the next write.
 *   - otherwise rehydrate(): persist re-reads the key and merges only
 *     the partialized slices, leaving runtime flags (syncError, stale,
 *     hydration guards) untouched.
 *
 * Last-writer-wins is the honest ceiling here — a rehydrate can land
 * over a sibling tab's in-flight optimistic toggle; that's the same
 * ceiling the server-write revert already accepts.
 */

import type { StoreApi } from 'zustand';

/** The shape `create<T>()(persist(...))` produces — StoreApi plus the
 *  persist mutator's rehydrate/options surface. */
type PersistedStore<S extends object> = StoreApi<S> & {
  persist: {
    getOptions: () => { name?: string };
    rehydrate: () => Promise<void> | void;
  };
};

export interface CrossTabSyncOptions<S extends object> {
  store: PersistedStore<S>;
  /** The localStorage key the storage event must match — defaults to
   *  the persist name. Override for account-scoped storage adapters
   *  whose real key is derived per session (savedSearches' scopedKey).
   *  Evaluated inside the handler so a scope that follows the session
   *  stays current. */
  key?: () => string | undefined;
  /** The key was removed or storage was cleared — default resets the
   *  store to its creation-time initial state (the same snapshot a cold
   *  load would produce). Pass a custom reset when some slices must
   *  survive an account wipe (useStore keeps hasSeenOnboarding). */
  onCleared?: () => void;
}

/** Attach the listener once — call at module scope, next to the store
 *  creation. No-ops off-window (SSR/prerender). */
export function syncStoreAcrossTabs<S extends object>({
  store,
  key,
  onCleared,
}: CrossTabSyncOptions<S>): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('storage', (event) => {
    const persistKey = key?.() ?? store.persist.getOptions().name;
    if (!persistKey) return;
    if (event.key !== persistKey && event.key !== null) return;
    if (event.newValue == null) {
      if (onCleared) {
        onCleared();
      } else {
        // Cold-load semantics — the initial state (actions included) is
        // exactly what a reload after the wipe would hydrate to.
        store.setState(store.getInitialState(), true);
      }
      return;
    }
    void store.persist.rehydrate();
  });
}
