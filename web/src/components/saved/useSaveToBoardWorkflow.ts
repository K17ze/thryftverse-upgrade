'use client';

import { useMemo, useState } from 'react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import { useOwnerBoards, type OwnerBoard } from '@/components/profile/useOwnerBoards';
import { useBoardPrefs } from '@/components/profile/boardPrefs';
import { useCollectionEdits, withItemsAdded, withoutItemIds } from '@/lib/store/collectionEdits';
import { useMoodboardEdits } from '@/lib/store/moodboards';
import { useCollectionActions } from '@/lib/hooks/collections-queries';
import { useMoodboardActions } from '@/lib/hooks/moodboard-queries';
import { DATA_MODE } from '@/lib/api/client';
import { fetchMoodboard } from '@/lib/api/services/social';
import { useHydrated } from '@/lib/store/useStore';
import { useSession } from '@/lib/session/SessionProvider';
import type { UserCollection } from '@/lib/data/fixtures-collections';

const USER_COLLECTIONS_KEY = ['user-collections'] as const;
const LIVE = DATA_MODE === 'live';

export function useSaveToBoardWorkflow(
  itemId: string | null,
  onClose: () => void,
) {
  const { show } = useToast();
  const { user, isGuest } = useSession();
  const hydrated = useHydrated();
  const queryClient = useQueryClient();
  const overlays = useCollectionEdits((s) => s.boards);
  const setCollectionItems = useCollectionEdits((s) => s.setCollectionItems);
  const setBoardItems = useMoodboardEdits((s) => s.setBoardItems);
  const { createCollection, addItems, removeItems } = useCollectionActions();
  const {
    addItems: addMoodItems,
    removeItems: removeMoodItems,
  } = useMoodboardActions();
  const recents = useBoardPrefs((s) => s.recents);
  const markRecent = useBoardPrefs((s) => s.markRecent);

  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [creatingBusy, setCreatingBusy] = useState(false);
  const [pendingBoards, setPendingBoards] = useState<ReadonlySet<string>>(() => new Set());

  const boardsQuery = useOwnerBoards(user?.id ?? '', true);
  const boards = boardsQuery.boards;

  const moodboardIds = useMemo(
    () => (LIVE ? boards.filter((b) => b.kind === 'moodboard').map((b) => b.id) : []),
    [boards],
  );
  const membershipQueries = useQueries({
    queries: moodboardIds.map((id) => ({
      queryKey: ['moodboard-membership', user?.id, id],
      enabled: LIVE && itemId !== null,
      queryFn: async () => {
        const wire = await fetchMoodboard(id);
        if (!wire) throw new Error('Board unavailable');
        const listingIds: string[] = [];
        const rowIdByListingId: Record<string, string> = {};
        for (const item of wire.items) {
          if (item.listingId) {
            listingIds.push(item.listingId);
            rowIdByListingId[item.listingId] = item.id;
          }
        }
        return { listingIds, rowIdByListingId };
      },
    })),
  });
  // Stable per-board query keys retain known membership when another
  // page loads. A missing/failed read is unknown, never "not saved".
  const membershipFor = (id: string) => membershipQueries[moodboardIds.indexOf(id)];
  const retryMemberships = () => {
    for (const query of membershipQueries) {
      if (query.isError) void query.refetch();
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? boards.filter((b) => b.title.toLowerCase().includes(q)) : boards;
  }, [boards, query]);

  const recentBoards = useMemo(
    () =>
      query.trim()
        ? []
        : recents
            .map((id) => filtered.find((b) => b.id === id))
            .filter((b): b is OwnerBoard => !!b),
    [recents, filtered, query],
  );
  const restBoards = useMemo(
    () => filtered.filter((b) => !recentBoards.includes(b)),
    [filtered, recentBoards],
  );

  const collectionItems = (boardId: string, fallback: string[]): string[] => {
    const cached = queryClient
      .getQueryData<UserCollection[]>(USER_COLLECTIONS_KEY)
      ?.find((c) => c.id === boardId)?.itemIds;
    if (LIVE) return cached ?? fallback;
    return overlays[boardId]?.itemIds ?? cached ?? fallback;
  };

  const isOnBoard = (board: OwnerBoard): boolean | null => {
    if (!itemId) return false;
    if (board.kind === 'moodboard' && LIVE) {
      const membership = membershipFor(board.id);
      return membership?.data && !membership.isError && membership.fetchStatus === 'idle'
        ? membership.data.listingIds.includes(itemId)
        : null;
    }
    const current =
      board.kind === 'collection'
        ? collectionItems(board.id, board.itemIds)
        : board.itemIds;
    return current.includes(itemId);
  };

  const toggle = async (board: OwnerBoard) => {
    if (!itemId || pendingBoards.has(board.id)) return;
    const wasOn = isOnBoard(board);
    if (wasOn === null) return;
    markRecent(board.id);
    const savedLabel = `Saved to “${board.title}”`;
    const removedLabel = `Removed from “${board.title}”`;

    if (LIVE) {
      setPendingBoards((current) => new Set(current).add(board.id));
      try {
        if (board.kind === 'collection') {
          if (wasOn) await removeItems(board.id, [itemId]);
          else await addItems(board.id, [itemId]);
        } else {
          const rowId = membershipFor(board.id)?.data?.rowIdByListingId[itemId];
          if (wasOn && rowId) await removeMoodItems(board.id, [itemId], [rowId]);
          else if (!wasOn) await addMoodItems(board.id, [itemId]);
          else {
            show('Board still loading — try again in a moment', 'info');
            return;
          }
        }
        await queryClient.invalidateQueries({ queryKey: ['moodboard-membership', user?.id, board.id] });
        show(wasOn ? removedLabel : savedLabel, 'info');
      } catch {
        show(`Couldn't update “${board.title}” — try again`, 'error');
      } finally {
        setPendingBoards((current) => {
          const next = new Set(current);
          next.delete(board.id);
          return next;
        });
      }
      return;
    }

    const current =
      board.kind === 'collection'
        ? collectionItems(board.id, board.itemIds)
        : board.itemIds;
    const onBoard = current.includes(itemId);
    const next = onBoard
      ? withoutItemIds(current, new Set([itemId]))
      : withItemsAdded(current, [itemId]);

    if (board.kind === 'collection') {
      setCollectionItems(board.id, next);
      queryClient.setQueryData<UserCollection[]>(USER_COLLECTIONS_KEY, (old) =>
        old?.map((c) => (c.id === board.id ? { ...c, itemIds: [...next] } : c)),
      );
    } else {
      setBoardItems(board.id, next);
    }
    show(onBoard ? removedLabel : savedLabel, 'info');
  };

  const createBoard = async () => {
    const name = newTitle.trim();
    if (!name || creatingBusy) return;
    setCreatingBusy(true);
    try {
      const created = await createCollection({ name, isPrivate: false });
      if (itemId) {
        if (LIVE) {
          await addItems(created.id, [itemId]);
        } else {
          setCollectionItems(created.id, [itemId]);
          queryClient.setQueryData<UserCollection[]>(USER_COLLECTIONS_KEY, (old) =>
            old?.map((c) => (c.id === created.id ? { ...c, itemIds: [itemId] } : c)),
          );
        }
      }
      markRecent(created.id);
      show(`Saved to “${created.name}”`, 'success');
      setCreating(false);
      setNewTitle('');
    } catch {
      show('Could not create the board', 'error');
    } finally {
      setCreatingBusy(false);
    }
  };

  const close = () => {
    setQuery('');
    setCreating(false);
    setNewTitle('');
    onClose();
  };

  return {
    user,
    isGuest,
    hydrated,
    boardsQuery,
    query,
    setQuery,
    creating,
    setCreating,
    newTitle,
    setNewTitle,
    creatingBusy,
    filtered,
    recentBoards,
    restBoards,
    collectionItems,
    isOnBoard,
    membershipFor,
    membershipError: membershipQueries.some((query) => query.isError),
    membershipPaused: membershipQueries.some((query) => query.fetchStatus === 'paused'),
    retryMemberships,
    pendingBoards,
    toggle,
    createBoard,
    close,
  };
}
