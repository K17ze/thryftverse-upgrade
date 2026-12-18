'use client';

/**
 * Moodboard writes — the live/fixture split for board edits.
 *
 * Fixture mode: the overlay store (lib/store/moodboards.ts) IS the
 * persistence layer — writes land there and stay for the session.
 * Live mode: the server is the truth. Every write posts to the real
 * `/moodboards/*` endpoints and the overlay write is only an optimistic
 * mirror that reverts on failure; `syncIssues` flags the failed kind so
 * the surface can disclose the failed sync instead of toasting a fake
 * success. Reads never trust the overlay in live mode —
 * `useMoodboardOverlay` scopes it to fixture, and the detail refetch
 * (invalidated here) brings the canonical row back.
 *
 * Item identity: live membership writes address board items by the item
 * ROW id from GET /moodboards/:id (`MoodboardItemApi.id`); fixture mode
 * addresses them by listing id (the overlay's key). Callers know which
 * wire they hold.
 */

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';
import type { Moodboard } from '@/lib/contracts/domain';
import { USERS } from '@/lib/data/fixtures';
import {
  PUBLIC_MOODBOARDS,
  type MoodboardItemPosition,
} from '@/lib/data/fixtures-content';
import {
  useMoodboardEdits,
  withItemsAdded,
  withoutItemIds,
  movedItem,
  type MoodboardOverlay,
} from '@/lib/store/moodboards';
import { boardsForOwner, type ProfileBoard } from '@/components/profile/fixtures';
import { useBoardPrefs } from '@/components/profile/boardPrefs';
import { useSessionIdentity } from '@/lib/session/SessionProvider';

const MOODBOARDS_KEY = ['moodboards'] as const;
const MOODBOARD_DETAIL_KEY = ['moodboard'] as const;

// ── List reads — offset pagination ────────────────────────────────────
// GET /moodboards and GET /me/moodboards answer {items, hasMore,
// nextOffset}: the route fetches limit+1 and slices so hasMore is
// truthful without a COUNT. `useInfiniteQuery` pages walk `nextOffset`;
// fixture mode slices the authored pools into the same page shape so
// both modes exercise identical UI — the fixture page is deliberately
// tighter than the wire's 24 so the demo surfaces the load-more path
// (same posture as auction-queries' FIXTURE_BOARD_PAGE_SIZE).

/** Wire page size — the route's own default. */
export const MOODBOARD_PAGE_SIZE = 24;
const FIXTURE_BOARD_PAGE_SIZE = 6;

/** Public discovery searches the complete pool before pagination in both
 *  modes, using the wire's title/description/curator fields. */
export function usePublicMoodboards(enabled = true, creatorId?: string, searchQuery?: string) {
  const q = searchQuery?.trim().toLowerCase() ?? '';
  return useInfiniteQuery({
    queryKey: ['moodboards', 'public', DATA_MODE, creatorId ?? 'all', q],
    enabled,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }): Promise<socialService.MoodboardsPage> =>
      DATA_MODE === 'live'
        ? socialService.fetchMoodboards(
            { limit: MOODBOARD_PAGE_SIZE, offset: pageParam, creatorId, q },
            signal,
          )
        : Promise.resolve(sliceFixturePage(fixturePublicBoards().filter((b) =>
            (!creatorId || b.ownerId === creatorId) &&
            (!q || [b.title, b.description, b.curator].some((value) => value?.toLowerCase().includes(q))),
          ), pageParam)),
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    staleTime: 60_000,
  });
}

/** Owned-board rows differ per mode — the wire answers Moodboard rows,
 *  the fixture pool answers ProfileBoard rows; consumers narrow by
 *  DATA_MODE (the hub's memo already maps each shape on its own terms). */
export interface MyBoardsPage {
  items: (Moodboard | ProfileBoard)[];
  hasMore: boolean;
  nextOffset: number | null;
}

/** The session member's boards — the single read both the /moodboards
 *  hub rail and the profile board grids share (one cache, one page
 *  grammar). `ownerId` only scopes the fixture pool; live mode resolves
 *  the owner from auth server-side. */
export function useMyMoodboards(opts?: { enabled?: boolean; ownerId?: string; q?: string }) {
  const ownerId = opts?.ownerId ?? 'me';
  const q = opts?.q?.trim().toLowerCase() ?? '';
  return useInfiniteQuery({
    queryKey: ['moodboards', 'mine', DATA_MODE, ownerId, q],
    enabled: opts?.enabled ?? true,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }): Promise<MyBoardsPage> =>
      DATA_MODE === 'live'
        ? socialService.fetchMyMoodboards(
            { limit: MOODBOARD_PAGE_SIZE, offset: pageParam, q },
            signal,
          )
        : Promise.resolve(sliceFixturePage(fixtureOwnedBoards(ownerId).filter((b) =>
            !q || b.title.toLowerCase().includes(q) ||
            ('description' in b && typeof b.description === 'string' && b.description.toLowerCase().includes(q)),
          ), pageParam)),
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    staleTime: 60_000,
  });
}

function sliceFixturePage<T>(
  rows: T[],
  offset: number,
): { items: T[]; hasMore: boolean; nextOffset: number | null } {
  const items = rows.slice(offset, offset + FIXTURE_BOARD_PAGE_SIZE);
  const next = offset + items.length;
  const hasMore = next < rows.length;
  return { items, hasMore, nextOffset: hasMore ? next : null };
}

/** Fixture discovery rows, normalised to the Moodboard shape — newest
 *  update first (the wire's orderBy) and the curator resolved so the
 *  full-pool search sees the same fields live rows carry. */
function fixturePublicBoards(): Moodboard[] {
  return [...PUBLIC_MOODBOARDS]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((b) => {
      const owner = USERS.find((u) => u.id === b.ownerId);
      return {
        id: b.id,
        ownerId: b.ownerId,
        title: b.title,
        description: b.description,
        coverUri: b.coverUri,
        curator: owner?.username ?? null,
        curatorAvatar: owner?.avatar ?? null,
        isPublic: true,
        aspectRatio: b.aspectRatio,
        itemCount: b.itemIds.length,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
      };
    });
}

/** Fixture "your boards" pool — the merge the hub used to run inline:
 *  owned moodboards + the session-created overlays, deduped and ordered
 *  newest-first so the sort holds across pages, not just inside one.
 *  Reads the store imperatively (persist rehydrates synchronously) so
 *  the queryFn never closes over render-time state; the create sheet's
 *  ['moodboards'] invalidation re-slices when a board lands. */
function fixtureOwnedBoards(ownerId: string): ProfileBoard[] {
  const base = boardsForOwner(ownerId, true).filter(
    (b) => b.kind === 'moodboard',
  );
  return [...base, ...useBoardPrefs.getState().createdMoodboards]
    .filter((b, i, arr) => arr.findIndex((x) => x.id === b.id) === i)
    .map((b) => ({ ...b, title: useMoodboardEdits.getState().boards[b.id]?.title ?? b.title }))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

/** Structural read of the live board detail cache (['moodboard', id, 'live']
 *  — populated by MoodboardClient). The overlay keys by listing id, same as
 *  the detail's board.itemIds. */
interface LiveBoardCache {
  board?: { itemIds?: string[] };
}

export function useMoodboardActions() {
  const queryClient = useQueryClient();
  const { user } = useSessionIdentity();

  /** The pre-write membership base for an optimistic overlay write. An
   *  absent overlay must seed from the live board's current itemIds — an
   *  empty base would render the board blank mid-flight (e.g. a remove
   *  flashing an empty canvas). */
  const baseItemIds = (boardId: string): string[] => {
    const overlaid = useMoodboardEdits.getState().boards[boardId]?.itemIds;
    if (overlaid) return overlaid;
    if (DATA_MODE === 'live') {
      return (
        queryClient.getQueryData<LiveBoardCache>(['moodboard', boardId, 'live', user?.id ?? 'guest'])?.board
          ?.itemIds ?? []
      );
    }
    return [];
  };

  const invalidateBoards = () => {
    void queryClient.invalidateQueries({ queryKey: MOODBOARDS_KEY });
    void queryClient.invalidateQueries({ queryKey: MOODBOARD_DETAIL_KEY });
    void queryClient.invalidateQueries({ queryKey: ['moodboard-membership'] });
    void queryClient.invalidateQueries({ queryKey: ['moodboard-versions'] });
    void queryClient.invalidateQueries({ queryKey: ['home', 'member-edits'] });
    void queryClient.invalidateQueries({ queryKey: ['explore', 'moodboards', 'band'] });
    void queryClient.invalidateQueries({ queryKey: ['related-moodboards'] });
  };

  /** Restore the pre-write overlay — an absent overlay is removed entirely
   *  so a failed first edit doesn't leave an empty shell behind. */
  const restoreOverlay = (boardId: string, before: MoodboardOverlay | undefined) => {
    useMoodboardEdits.setState((s) => {
      const boards = { ...s.boards };
      if (before && Object.keys(before).length > 0) boards[boardId] = before;
      else delete boards[boardId];
      return { boards };
    });
  };

  /** Optimistic mirror + live write + revert-on-failure, shared shape. */
  const writeThrough = async (
    boardId: string,
    kind: string,
    optimistic: () => void,
    live: () => Promise<void>,
  ): Promise<void> => {
    const edits = useMoodboardEdits.getState();
    const before = edits.boards[boardId];
    optimistic();
    if (DATA_MODE !== 'live') {
      invalidateBoards();
      return;
    }
    try {
      await live();
      edits.setSyncIssue(boardId, null);
      invalidateBoards();
    } catch (err) {
      restoreOverlay(boardId, before);
      edits.setSyncIssue(boardId, kind);
      throw err;
    }
  };

  return {
    restoreItems: async (boardId: string, rowIds: string[]): Promise<void> => {
      try {
        for (const rowId of rowIds) await socialService.restoreMoodboardItem(boardId, rowId);
      } finally {
        invalidateBoards();
        void queryClient.invalidateQueries({ queryKey: ['moodboard-versions', boardId] });
      }
    },
    /** Rename — PATCH /moodboards/:id {title}. */
    renameBoard: (boardId: string, title: string): Promise<void> =>
      writeThrough(
        boardId,
        'rename',
        () => useMoodboardEdits.getState().renameBoard(boardId, title),
        () => socialService.updateMoodboardMeta(boardId, { title }),
      ),

    /** Theme — PATCH /moodboards/:id {theme}. */
    setBoardTheme: (boardId: string, themeId: string): Promise<void> =>
      writeThrough(
        boardId,
        'theme',
        () => useMoodboardEdits.getState().setBoardTheme(boardId, themeId),
        () => socialService.updateMoodboardMeta(boardId, { theme: themeId }),
      ),

    /** Membership add — POST /moodboards/:id/items per listing id. */
    addItems: (boardId: string, listingIds: string[]): Promise<void> => {
      const next = withItemsAdded(baseItemIds(boardId), listingIds);
      return writeThrough(
        boardId,
        'items',
        () => useMoodboardEdits.getState().setBoardItems(boardId, next),
        () =>
          Promise.all(
            listingIds.map((listingId) =>
              socialService.addMoodboardItem(boardId, { source: 'listing', listingId }),
            ),
          ).then(() => undefined),
      );
    },

    /** Look add — POST /moodboards/:id/items with a lookId. No optimistic
     *  overlay write: the overlay keys by listing id and cannot represent
     *  a look, and live reads never trust the overlay anyway — the server
     *  row is the truth, and the invalidation below brings it back through
     *  the canonical read (the canvas renders kind:'look' with its
     *  /look/:id href). A failed add reverts nothing and flags the sync. */
    addLook: (boardId: string, lookId: string): Promise<void> =>
      writeThrough(
        boardId,
        'items',
        () => {},
        () => socialService.addMoodboardItem(boardId, { source: 'look', lookId }),
      ),

    /**
     * Membership remove — DELETE /moodboards/:id/items/:rowId. The
     * overlay keys by listing id; the live delete addresses the
     * board-item row id, so both travel: `listingIds` drive the
     * optimistic overlay write, `rowIds` the server calls.
     */
    removeItems: (boardId: string, listingIds: string[], rowIds: string[]): Promise<void> => {
      const next = withoutItemIds(baseItemIds(boardId), new Set(listingIds));
      return writeThrough(
        boardId,
        'items',
        () => useMoodboardEdits.getState().setBoardItems(boardId, next),
        () =>
          Promise.all(
            rowIds.map((rowId) =>
              socialService.removeMoodboardItem(boardId, rowId),
            ),
          ).then(() => undefined),
      );
    },

    /** Canvas placement — PATCH /moodboards/:id/items/:rowId. Overlay
     *  keys by listing id; the server call addresses the row id. */
    setItemPosition: (
      boardId: string,
      listingId: string,
      rowId: string,
      position: MoodboardItemPosition,
    ): Promise<void> =>
      writeThrough(
        boardId,
        'position',
        () => useMoodboardEdits.getState().setItemPosition(boardId, listingId, position),
        () =>
          socialService.setMoodboardItemPosition(boardId, rowId, {
            positionX: position.x,
            positionY: position.y,
            rotation: position.rotation,
            scale: position.scale,
          }),
      ),

    /** Canvas layer move — PATCH /moodboards/:id/items/:rowId/reorder. */
    reorderItem: (
      boardId: string,
      listingId: string,
      rowId: string,
      direction: 'front' | 'back',
    ): Promise<void> =>
      writeThrough(
        boardId,
        'reorder',
        () =>
          useMoodboardEdits
            .getState()
            .setBoardItems(
              boardId,
              movedItem(
                baseItemIds(boardId),
                listingId,
                direction === 'front' ? -1 : 1,
              ),
            ),
        () => socialService.reorderMoodboardItem(boardId, rowId, direction),
      ),
  };
}
