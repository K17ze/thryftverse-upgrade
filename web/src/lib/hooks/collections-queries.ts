'use client';

/**
 * Collections session state — the react-query cache doubles as the session
 * collection store in fixture mode, mirroring the mobile store's collections
 * slice. Live mode reads/writes `/collections` on the shared backend.
 *
 * Membership writes commit independently per item. Batches wait for every
 * response, mirror acknowledged changes and reconcile server truth even
 * after a partial failure; they never restore an obsolete list snapshot.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ensureCollectionResolvable,
  USER_COLLECTION_SEED,
  type UserCollection,
} from '@/lib/data/fixtures-collections';
import { patchCollectionFixture } from '@/components/profile/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import * as collectionsService from '@/lib/api/services/collections';
import { useCollectionEdits, withItemsAdded, withoutItemIds } from '@/lib/store/collectionEdits';
import { ApiRequestError } from '@/lib/api/http';
import { sessionEpoch } from '@/lib/session/identityEpoch';

const COLLECTIONS_KEY = ['user-collections'] as const;

const tick = (ms = 360) => new Promise((r) => setTimeout(r, ms));

function mapApiCollection(c: collectionsService.ApiCollection): UserCollection {
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    isPrivate: c.isPrivate,
    itemIds: c.itemIds,
    // The server's archive stamp is the archive truth — carried verbatim so
    // both lanes read it the same way.
    archivedAt: c.archivedAt ?? null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

async function fetchCollections(
  opts?: { archived?: boolean },
): Promise<UserCollection[]> {
  if (DATA_MODE === 'live') {
    const collections = await collectionsService.listCollections(
      opts?.archived ? { archived: true } : undefined,
    );
    return collections.map(mapApiCollection);
  }
  await tick();
  return USER_COLLECTION_SEED.map((c) => ({ ...c, itemIds: [...c.itemIds] }));
}

/** The archive lane is a SEPARATE query key — a failed archive read never
 *  raises the active grid's error state, and the two lanes never merge into
 *  one cache entry (the server keeps them disjoint: archived rows never mix
 *  into the default list). */
const COLLECTIONS_ARCHIVED_KEY = ['user-collections', 'archived'] as const;

/** Session-scoped collection list — create/update persists until reload
 *  (fixture) or until the backend row changes (live). */
export function useUserCollections(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: COLLECTIONS_KEY,
    // Wrapped: the default lane never requests the archive view — the
    // archive lane (useArchivedCollections) owns that query shape.
    queryFn: () => fetchCollections(),
    enabled: opts?.enabled,
    staleTime: DATA_MODE === 'live' ? undefined : Infinity,
    gcTime: DATA_MODE === 'live' ? undefined : Infinity,
  });
}

/** The archive view — `GET /collections?archived=true`, most recently
 *  archived first. Live-only by construction: fixture boards archive through
 *  the local board-prefs flag, so the lane would always be empty. */
export function useArchivedCollections(opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: COLLECTIONS_ARCHIVED_KEY,
    queryFn: () => fetchCollections({ archived: true }),
    enabled: opts?.enabled && DATA_MODE === 'live',
    staleTime: DATA_MODE === 'live' ? undefined : Infinity,
    gcTime: DATA_MODE === 'live' ? undefined : Infinity,
  });
}

export interface NewCollectionInput {
  name: string;
  isPrivate: boolean;
}

export interface CollectionPatch {
  name?: string;
  description?: string | null;
  isPrivate?: boolean;
  /** Archive/restore (migration 434) — the server stamps archived_at itself;
   *  a field the PATCH omits is never touched (the route's independence
   *  discipline). */
  archived?: boolean;
}

export class CollectionMembershipError extends Error {
  constructor(
    readonly confirmedCount: number,
    readonly rejectedCount: number,
    readonly unknownCount: number,
  ) {
    const message = unknownCount > 0
      ? confirmedCount > 0
        ? "Some items were updated. Couldn't confirm the remaining changes — refresh the collection before trying again."
        : "Couldn't confirm these changes — refresh the collection before trying again."
      : confirmedCount > 0
        ? "Some items were updated; the rest couldn't be changed — try again."
        : "Couldn't update these items — try again.";
    super(message);
    this.name = 'CollectionMembershipError';
  }
}

function membershipOutcomeUnknown(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) return true;
  const details = error.details;
  if (typeof details === 'object' && details !== null &&
      'code' in details && details.code === 'OFFLINE_WRITE_NOT_SUBMITTED') return false;
  return error.status === undefined || error.status >= 500 || error.status === 408;
}

/** Collection mutations — metadata uses optimistic rollback; independent
 *  membership writes mirror acknowledged results. Fixture mode mutates
 *  the cache, matching the mobile store API. */
export function useCollectionActions() {
  const queryClient = useQueryClient();

  const update = (fn: (collections: UserCollection[]) => UserCollection[]) => {
    queryClient.setQueryData<UserCollection[]>(COLLECTIONS_KEY, (old) =>
      old ? fn(old) : old,
    );
  };

  const writeMembership = async (
    collectionId: string,
    listingIds: string[],
    operation: 'add' | 'remove',
  ): Promise<void> => {
    const ids = [...new Set(listingIds)];
    if (ids.length === 0) return;
    const epoch = sessionEpoch();
    const results = await Promise.allSettled(ids.map((listingId) =>
      operation === 'add'
        ? collectionsService.addToCollection(collectionId, listingId)
        : collectionsService.removeFromCollection(collectionId, listingId),
    ));
    const confirmed = ids.filter((_, index) => results[index].status === 'fulfilled');
    const rejected = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');

    // A session switch clears the account cache. Late mutation results must
    // never populate the next account's unscoped collection queries.
    if (sessionEpoch() === epoch) {
      const apply = (items: string[]) => operation === 'add'
        ? withItemsAdded(items, confirmed)
        : withoutItemIds(items, new Set(confirmed));
      if (confirmed.length > 0) {
        update((collections) => collections.map((c) =>
          c.id === collectionId ? { ...c, itemIds: apply(c.itemIds) } : c,
        ));
        queryClient.setQueryData<collectionsService.ApiCollection | null>(
          ['collection', collectionId],
          (current) => current ? { ...current, itemIds: apply(current.itemIds) } : current,
        );
      }
      // Await the full batch before reading: an early rejection must not
      // trigger a refresh while sibling requests are still committing.
      await Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: COLLECTIONS_KEY }),
        queryClient.invalidateQueries({ queryKey: ['collection', collectionId] }),
      ]);
    }
    if (rejected.length > 0) {
      throw new CollectionMembershipError(
        confirmed.length,
        rejected.length,
        rejected.filter((result) => membershipOutcomeUnknown(result.reason)).length,
      );
    }
  };

  return {
    /** Create a board and return it so callers can navigate to the detail. */
    createCollection: (input: NewCollectionInput): Promise<UserCollection> | UserCollection => {
      if (DATA_MODE === 'live') {
        return collectionsService
          .createCollection({ name: input.name.trim(), isPrivate: input.isPrivate })
          .then((created) => {
            void queryClient.invalidateQueries({ queryKey: COLLECTIONS_KEY });
            return mapApiCollection(created);
          });
      }
      const now = new Date().toISOString();
      const collection: UserCollection = {
        id: `col-${Date.now().toString(36)}`,
        name: input.name.trim(),
        description: null,
        isPrivate: input.isPrivate,
        itemIds: [],
        createdAt: now,
        updatedAt: now,
      };
      update((collections) => [collection, ...collections]);
      // Keep /collection/[id] + the saved boards grid able to resolve it.
      ensureCollectionResolvable(collection);
      return collection;
    },

    /** PATCH /collections/:id — name/description/isPrivate are the writable
     *  fields. Optimistic mirror first; a failed PATCH reverts the cache and
     *  rethrows so the caller toasts the failure (never a fake success). The
     *  wire acknowledges with {ok, collectionId} — no row comes back — so
     *  the invalidated list query owns the post-write truth. */
    updateCollection: (id: string, patch: CollectionPatch): Promise<void> | void => {
      const apply = (c: UserCollection): UserCollection => ({
        ...c,
        name: patch.name !== undefined ? patch.name.trim() : c.name,
        description: patch.description !== undefined ? patch.description : c.description,
        isPrivate: patch.isPrivate !== undefined ? patch.isPrivate : c.isPrivate,
        updatedAt: new Date().toISOString(),
      });
      if (DATA_MODE === 'live') {
        const prev = queryClient.getQueryData<UserCollection[]>(COLLECTIONS_KEY);
        if (prev) {
          queryClient.setQueryData<UserCollection[]>(
            COLLECTIONS_KEY,
            prev.map((c) => (c.id === id ? apply(c) : c)),
          );
        }
        return collectionsService
          .updateCollection(id, patch)
          .then(() => {
            void queryClient.invalidateQueries({ queryKey: COLLECTIONS_KEY });
          })
          .catch((err) => {
            if (prev) queryClient.setQueryData(COLLECTIONS_KEY, prev);
            throw err;
          });
      }
      update((collections) => collections.map((c) => (c.id === id ? apply(c) : c)));
      const seed = USER_COLLECTION_SEED.find((c) => c.id === id);
      if (seed) Object.assign(seed, apply(seed));
      // The detail route + profile boards resolve through the identity
      // fixture arrays — keep them in step (same posture as delete).
      patchCollectionFixture(id, {
        title: patch.name?.trim(),
        isPrivate: patch.isPrivate,
      });
    },

    /** PATCH /collections/:id { archived } — archive/restore (migration 434,
     *  the Pinterest archive_board grammar, mobile round 7). The server stamps
     *  archived_at itself (NOW for archive, null for restore) and the wire
     *  acknowledges with {ok, collectionId} — no row comes back — so BOTH list
     *  lanes re-read their own truth after the write: the default lane drops
     *  the row when archived, the archive lane picks it up. The server owns
     *  the move between the lanes; the client never copies a row across caches
     *  or fabricates the stamp. Fixture mode is a no-op here — fixture boards
     *  have no server row and the local board-prefs flag owns their archive
     *  (the caller branches on the mode). */
    setCollectionArchived: (id: string, archived: boolean): Promise<void> => {
      if (DATA_MODE !== 'live') return Promise.resolve();
      return collectionsService
        .updateCollection(id, { archived })
        .then(async () => {
          await Promise.allSettled([
            queryClient.invalidateQueries({ queryKey: COLLECTIONS_KEY }),
            queryClient.invalidateQueries({ queryKey: COLLECTIONS_ARCHIVED_KEY }),
            queryClient.invalidateQueries({ queryKey: ['collection', id] }),
          ]);
        });
    },

    /** POST /collections/:id/items — settle and reconcile independent writes.
     *  Fixture mode retains its overlay + cache persistence. */
    addItems: (collectionId: string, listingIds: string[]): Promise<void> => {
      const applyAdd = (cols: UserCollection[]): UserCollection[] =>
        cols.map((c) =>
          c.id === collectionId
            ? { ...c, itemIds: withItemsAdded(c.itemIds, listingIds) }
            : c,
        );
      if (DATA_MODE === 'live') {
        return writeMembership(collectionId, listingIds, 'add');
      }
      const edits = useCollectionEdits.getState();
      const current =
        queryClient.getQueryData<UserCollection[]>(COLLECTIONS_KEY)?.find(
          (c) => c.id === collectionId,
        )?.itemIds ?? edits.boards[collectionId]?.itemIds ?? [];
      edits.setCollectionItems(collectionId, withItemsAdded(current, listingIds));
      update(applyAdd);
      return Promise.resolve();
    },

    /** DELETE /collections/:id/items/:listingId — same settlement as addItems. */
    removeItems: (collectionId: string, listingIds: string[]): Promise<void> => {
      const drop = new Set(listingIds);
      const applyRemove = (cols: UserCollection[]): UserCollection[] =>
        cols.map((c) =>
          c.id === collectionId
            ? { ...c, itemIds: withoutItemIds(c.itemIds, drop) }
            : c,
        );
      if (DATA_MODE === 'live') {
        return writeMembership(collectionId, listingIds, 'remove');
      }
      const edits = useCollectionEdits.getState();
      const current =
        queryClient.getQueryData<UserCollection[]>(COLLECTIONS_KEY)?.find(
          (c) => c.id === collectionId,
        )?.itemIds ?? edits.boards[collectionId]?.itemIds ?? [];
      edits.setCollectionItems(collectionId, withoutItemIds(current, drop));
      update(applyRemove);
      return Promise.resolve();
    },

    /** POST /collections/:id/items/reorder — membership is untouched, only
     *  the effective order changes. Live mode is a passthrough: the caller
     *  (commitItems) owns the optimistic write + rollback so the error UX
     *  stays in one place. Fixture mode commits through the overlay. */
    reorderItems: (collectionId: string, orderedListingIds: string[]): Promise<void> => {
      const nextIds = [...orderedListingIds];
      if (DATA_MODE === 'live') {
        return collectionsService.reorderCollectionItems(collectionId, nextIds);
      }
      const edits = useCollectionEdits.getState();
      edits.setCollectionItems(collectionId, nextIds);
      update((collections) =>
        collections.map((c) =>
          c.id === collectionId ? { ...c, itemIds: nextIds } : c,
        ),
      );
      return Promise.resolve();
    },

    /** DELETE /collections/:id — the cache drops the row optimistically; a
     *  failed DELETE restores it and rethrows so the caller toasts instead
     *  of faking a deletion. */
    deleteCollection: (id: string): Promise<void> => {
      if (DATA_MODE === 'live') {
        const prev = queryClient.getQueryData<UserCollection[]>(COLLECTIONS_KEY);
        if (prev) {
          queryClient.setQueryData<UserCollection[]>(
            COLLECTIONS_KEY,
            prev.filter((c) => c.id !== id),
          );
        }
        return collectionsService
          .deleteCollection(id)
          .then(() => {
            void queryClient.invalidateQueries({ queryKey: COLLECTIONS_KEY });
          })
          .catch((err) => {
            if (prev) queryClient.setQueryData(COLLECTIONS_KEY, prev);
            throw err;
          });
      }
      update((collections) => collections.filter((c) => c.id !== id));
      return Promise.resolve();
    },
  };
}
