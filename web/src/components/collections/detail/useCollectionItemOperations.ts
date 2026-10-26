import { useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import {
  withItemsAdded,
  withoutItemIds,
} from '@/lib/store/collectionEdits';
import type { UserCollection } from '@/lib/data/fixtures-collections';
import type { ApiCollection } from '@/lib/api/services/collections';
import type { Listing } from '@/lib/contracts/domain';
import { CollectionMembershipError } from '@/lib/hooks/collections-queries';
import { sessionEpoch } from '@/lib/session/identityEpoch';
import { LIVE, USER_COLLECTIONS_KEY } from './collectionDetailTypes';

export interface UseCollectionItemOperationsParams {
  id: string;
  itemIds: string[];
  queryClient: QueryClient;
  addItemsToCollection: (id: string, items: string[]) => Promise<unknown>;
  removeItemsFromCollection: (id: string, items: string[]) => Promise<unknown>;
  reorderItemsInCollection: (id: string, items: string[]) => Promise<unknown>;
  setCollectionItems: (id: string, items: string[]) => void;
  show: (
    message: string,
    tone?: 'info' | 'success' | 'error',
    action?: { label: string; onPress: () => void },
  ) => void;
  setEditing: (editing: boolean) => void;
}

export function useCollectionItemOperations({
  id,
  itemIds,
  queryClient,
  addItemsToCollection,
  removeItemsFromCollection,
  reorderItemsInCollection,
  setCollectionItems,
  show,
  setEditing,
}: UseCollectionItemOperationsParams) {
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);

  // Undo callbacks can outlive the render that removed the items. Resolve
  // membership when the action runs rather than diffing that old snapshot.
  const currentItemIds = () =>
    (LIVE ? queryClient.getQueryData<ApiCollection | null>(['collection', id])?.itemIds : undefined) ??
    queryClient.getQueryData<UserCollection[]>(USER_COLLECTIONS_KEY)?.find((c) => c.id === id)?.itemIds ??
    itemIds;

  const refreshCollection = () => Promise.allSettled([
    queryClient.invalidateQueries({ queryKey: USER_COLLECTIONS_KEY }),
    queryClient.invalidateQueries({ queryKey: ['collection', id] }),
  ]);

  const commitItems = async (next: string[]): Promise<boolean> => {
    const current = currentItemIds();
    const before = new Set(current);
    const after = new Set(next);
    const added = next.filter((x) => !before.has(x));
    const removed = current.filter((x) => !after.has(x));
    const epoch = sessionEpoch();

    // Reorder-only commits (same membership, new sequence) write positions,
    // not membership rows — POST /collections/:id/items/reorder persists
    // the whole effective order in one transaction. Optimistic cache first,
    // rollback + a refresh offer on failure; fixture mode falls through to
    // the overlay commit below.
    if (LIVE && added.length === 0 && removed.length === 0) {
      if (next.every((listingId, index) => listingId === current[index])) {
        return true;
      }
      const detailKey = ['collection', id] as const;
      const prevDetail = queryClient.getQueryData<ApiCollection | null>(detailKey);
      const prevList = queryClient.getQueryData<UserCollection[]>(USER_COLLECTIONS_KEY);
      const prevItems = queryClient.getQueryData<Listing[]>(
        ['collection-items', id, current.join(',')],
      );
      queryClient.setQueryData<ApiCollection | null>(detailKey, (cur) =>
        cur ? { ...cur, itemIds: [...next] } : cur,
      );
      queryClient.setQueryData<UserCollection[]>(USER_COLLECTIONS_KEY, (old) =>
        old?.map((c) => (c.id === id ? { ...c, itemIds: [...next] } : c)),
      );
      // The items query keys on the joined order, so it would briefly read
      // empty under the new key — pre-warm it with the same listings in
      // the new order to keep the grid from flashing empty mid-commit.
      if (prevItems) {
        const byId = new Map(prevItems.map((item) => [item.id, item]));
        const reorderedItems = next
          .map((listingId) => byId.get(listingId))
          .filter((item): item is Listing => item !== undefined);
        if (reorderedItems.length === next.length) {
          queryClient.setQueryData(
            ['collection-items', id, next.join(',')],
            reorderedItems,
          );
        }
      }
      try {
        await reorderItemsInCollection(id, next);
        if (sessionEpoch() !== epoch) return false;
        return true;
      } catch {
        if (sessionEpoch() !== epoch) return false;
        if (prevDetail) queryClient.setQueryData(detailKey, prevDetail);
        if (prevList) queryClient.setQueryData(USER_COLLECTIONS_KEY, prevList);
        show(
          "Couldn't save the new order — refresh the collection before trying again.",
          'error',
          { label: 'Refresh', onPress: () => { void refreshCollection(); } },
        );
        return false;
      } finally {
        if (sessionEpoch() === epoch) await refreshCollection();
      }
    }

    try {
      const batches: Array<{ count: number; write: Promise<unknown> }> = [];
      if (added.length > 0) batches.push({ count: new Set(added).size, write: addItemsToCollection(id, added) });
      if (removed.length > 0) batches.push({ count: new Set(removed).size, write: removeItemsFromCollection(id, removed) });
      const results = await Promise.allSettled(batches.map((batch) => batch.write));
      if (LIVE && sessionEpoch() !== epoch) return false;
      let confirmed = 0;
      let rejected = 0;
      let unknown = 0;
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') confirmed += batches[index].count;
        else if (result.reason instanceof CollectionMembershipError) {
          confirmed += result.reason.confirmedCount;
          rejected += result.reason.rejectedCount;
          unknown += result.reason.unknownCount;
        } else {
          rejected += batches[index].count;
          unknown += batches[index].count;
        }
      });
      if (rejected > 0) throw new CollectionMembershipError(confirmed, rejected, unknown);
      if (!LIVE) {
        setCollectionItems(id, next);
        queryClient.setQueryData<UserCollection[]>(USER_COLLECTIONS_KEY, (old) =>
          old?.map((c) => (c.id === id ? { ...c, itemIds: [...next] } : c)),
        );
      }
      return true;
    } catch (error) {
      if (LIVE && sessionEpoch() !== epoch) return false;
      show(
        error instanceof CollectionMembershipError ? error.message : "Couldn't confirm these changes — refresh the collection before trying again.",
        'error',
        LIVE ? { label: 'Refresh', onPress: () => { void refreshCollection(); } } : undefined,
      );
      return false;
    } finally {
      if (LIVE && sessionEpoch() === epoch && (added.length > 0 || removed.length > 0)) {
        await refreshCollection();
      }
    }
  };

  const stopEditing = () => {
    setEditing(false);
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const toggleSelect = (itemId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const removeWithUndo = (ids: string[]) => {
    if (ids.length === 0) return;
    const orderBefore = currentItemIds();
    const next = withoutItemIds(orderBefore, new Set(ids));
    setSelectedIds((prev) => {
      const cleared = new Set(prev);
      for (const x of ids) cleared.delete(x);
      return cleared;
    });
    void (async () => {
      const ok = await commitItems(next);
      if (!ok) return;
      show(
        ids.length === 1 ? 'Removed 1 item' : `Removed ${ids.length} items`,
        'info',
        { label: 'Undo', onPress: () => void commitItems(LIVE ? withItemsAdded(currentItemIds(), ids) : orderBefore) },
      );
    })();
  };

  const removeSelected = () => {
    removeWithUndo([...selectedIds]);
    setSelectMode(false);
  };

  const addItems = (ids: string[]) => {
    setImportOpen(false);
    const current = currentItemIds();
    const fresh = ids.filter((x) => !current.includes(x));
    if (fresh.length === 0) {
      show('Already in this collection', 'info');
      return;
    }
    void (async () => {
      const ok = await commitItems(withItemsAdded(current, fresh));
      if (ok) {
        show(
          fresh.length === 1 ? 'Added 1 item' : `Added ${fresh.length} items`,
          'success',
        );
      }
    })();
  };

  return {
    selectMode,
    setSelectMode,
    selectedIds,
    setSelectedIds,
    importOpen,
    setImportOpen,
    commitItems,
    stopEditing,
    toggleSelect,
    removeWithUndo,
    removeSelected,
    addItems,
  };
}
