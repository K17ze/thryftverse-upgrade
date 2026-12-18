import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useMasonryColumns } from '@/components/feed/MasonryGrid';
import { useToast } from '@/components/ui/Toast';
import { useMoodboardActions } from '@/lib/hooks/moodboard-queries';
import { useShare } from '@/components/profile/useShare';
import {
  listingsForIds,
  MOODBOARD_ITEM_IDS,
} from '@/components/profile/fixtures';
import { useBoardPrefs } from '@/components/profile/boardPrefs';
import {
  mapListingToDiscoverySummary,
  type DiscoveryFeedUnit,
  type DiscoveryListingSummary,
} from '@/lib/contracts/domain';
import { MOODBOARDS } from '@/lib/data/fixtures';
import {
  DEFAULT_MOODBOARD_THEME_ID,
  MOODBOARD_CANVAS,
  moodboardThemeById,
  publicMoodboardById,
  type MoodboardVersionRow,
} from '@/lib/data/fixtures-content';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';
import { useUser } from '@/lib/hooks/queries';
import { useListingIds } from '@/lib/hooks/listing-resolution';
import { useSession } from '@/lib/session/SessionProvider';
import {
  useMoodboardEdits,
  useMoodboardOverlay,
  type MoodboardOverlay,
  itemToLayer,
} from '@/lib/store/moodboards';
import { useHydrated, useStore } from '@/lib/store/useStore';
import { useMoodboardLiveQuery } from './useMoodboardLiveQuery';
import { useMoodboardInvite } from './useMoodboardInvite';
import { useMoodboardItemActions } from './useMoodboardItemActions';
import { useMoodboardCanvasActions } from './useMoodboardCanvasActions';

interface VisibilityChange {
  boardId: string;
  targetPrivate: boolean;
  status: 'pending' | 'unconfirmed' | 'retry';
}

export function useMoodboardDetailWorkflow() {
  const params = useParams();
  const router = useRouter();
  const { show } = useToast();
  const share = useShare();
  const { user: me, sessionLoading } = useSession();
  const queryClient = useQueryClient();
  const columns = useMasonryColumns();
  const hydrated = useHydrated();

  const id = String(params.id ?? '');

  const liveBoardQuery = useMoodboardLiveQuery(id);
  const liveBoard = DATA_MODE === 'live' ? liveBoardQuery.data : undefined;
  const createdBoards = useBoardPrefs((s) => s.createdMoodboards);
  const setBoardPrivate = useBoardPrefs((s) => s.setPrivate);
  const privacyPref = useBoardPrefs((s) => s.boards[id]?.isPrivate);

  const board =
    DATA_MODE === 'live'
      ? liveBoard?.board
      : (MOODBOARDS.find((b) => b.id === id) ??
        (hydrated ? createdBoards.find((b) => b.id === id) : undefined) ??
        publicMoodboardById(id));

  const { data: owner } = useUser(board?.ownerId ?? '');

  const overlay = useMoodboardOverlay(id);
  const [liveOverlay, setLiveOverlay] = useState<MoodboardOverlay | undefined>();
  const setBoardItems = useMoodboardEdits((s) => s.setBoardItems);
  const setBoardTheme = useMoodboardEdits((s) => s.setBoardTheme);
  const setItemPosition = useMoodboardEdits((s) => s.setItemPosition);
  const restoreBoardSnapshot = useMoodboardEdits((s) => s.restoreBoardSnapshot);
  const syncIssue = useMoodboardEdits((s) => (id ? s.syncIssues[id] : undefined));
  const boardActions = useMoodboardActions();

  const rowIdByListing = useMemo(
    () => liveBoard?.rowIdByListing ?? {},
    [liveBoard?.rowIdByListing],
  );

  const listingIdByRowId = useMemo(() => {
    const m: Record<string, string> = {};
    for (const [listingId, rowId] of Object.entries(rowIdByListing)) {
      m[rowId] = listingId;
    }
    return m;
  }, [rowIdByListing]);

  const edits = hydrated ? (DATA_MODE === 'live' ? liveOverlay : overlay) : undefined;

  const trackLive = (promise: Promise<void>): Promise<void> => {
    if (DATA_MODE !== 'live') return promise;
    setLiveOverlay(useMoodboardEdits.getState().boards[id]);
    return promise.finally(() => setLiveOverlay(undefined));
  };

  const title = edits?.title ?? board?.title ?? '';
  const isPrivate = DATA_MODE === 'live'
    ? liveBoard?.board.isPrivate ?? true
    : (hydrated ? privacyPref : undefined) ??
      (board && 'isPrivate' in board ? board.isPrivate : undefined) ?? false;
  const [visibilityChange, setVisibilityChange] = useState<VisibilityChange | null>(null);
  const visibilityRequest = useRef(false);
  const visibility = visibilityChange?.boardId === id ? visibilityChange : null;
  const visibilityPending = visibility?.status === 'pending';
  const visibilityUnconfirmed = visibility?.status === 'unconfirmed';
  const canShareBoard = !isPrivate && !visibilityPending && !visibilityUnconfirmed;

  const itemIds = useMemo(
    () =>
      edits?.itemIds ??
      (board
        ? (DATA_MODE === 'live'
            ? undefined
            : MOODBOARD_ITEM_IDS[board.id]) ?? ('itemIds' in board ? board.itemIds : [])
        : []),
    [edits?.itemIds, board],
  );

  const liveItems = liveBoard?.items;
  const items = useMemo(
    () => (DATA_MODE === 'live' ? (liveItems ?? []) : listingsForIds(itemIds)),
    [liveItems, itemIds],
  );

  const themeId =
    edits?.themeId ??
    (board && 'themeId' in board ? board.themeId : undefined) ??
    (DATA_MODE === 'live' ? undefined : DEFAULT_MOODBOARD_THEME_ID[id]) ??
    'theme-linen';
  const theme = moodboardThemeById(themeId);

  const canvasPositions = useMemo(
    () =>
      DATA_MODE === 'live'
        ? { ...liveBoard?.positions, ...edits?.positions }
        : { ...MOODBOARD_CANVAS[id], ...liveBoard?.positions, ...edits?.positions },
    [id, liveBoard?.positions, edits?.positions],
  );

  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [focusTitle, setFocusTitle] = useState(false);
  const [view, setView] = useState<'canvas' | 'items'>('canvas');
  const [canvasSelectedId, setCanvasSelectedId] = useState<string | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentAnchor, setCommentAnchor] = useState<string | null>(null);
  const [collabOpen, setCollabOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [compareVersion, setCompareVersion] = useState<MoodboardVersionRow | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const summaries = useMemo<DiscoveryListingSummary[]>(
    () => items.map(mapListingToDiscoverySummary),
    [items],
  );
  const units = useMemo<DiscoveryFeedUnit[]>(
    () =>
      summaries.map((l) => ({
        type: 'listing',
        id: `mb-${id}-${l.id}`,
        listing: l,
      })),
    [summaries, id],
  );

  const wishlist = useStore((s) => s.wishlist);
  const saved = useStore((s) => s.saved);
  const candidateIds = useMemo(() => {
    const onBoard = new Set(itemIds);
    return [...new Set([...saved, ...wishlist])].filter((x) => !onBoard.has(x));
  }, [saved, wishlist, itemIds]);
  // Resolve through the shared id-resolution hook — fixture ids map
  // against the catalogue, live ids fetch per-id. `listingsForIds` here
  // would silently empty the pool in live mode (it only knows fixture
  // listings), which used to make the import sheet look empty.
  const { items: candidateListings } = useListingIds(candidateIds);
  const candidates = useMemo<DiscoveryListingSummary[]>(
    () => candidateListings.map(mapListingToDiscoverySummary),
    [candidateListings],
  );

  useEffect(() => {
    if (!editing || !focusTitle) return;
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
    setFocusTitle(false);
  }, [editing, focusTitle]);

  const { invitePending } = useMoodboardInvite({
    id,
    me,
    sessionLoading,
    router,
    queryClient,
    show,
  });

  const viewerRole = liveBoard?.board.viewerRole ?? null;
  const isOwner = me?.id === board?.ownerId || viewerRole === 'owner';
  const canEditItems = isOwner || viewerRole === 'editor';
  const canComment = isOwner || viewerRole === 'editor' || viewerRole === 'commenter';
  const isEditing = canEditItems && editing;
  const canvasObjects = liveBoard?.canvasObjects;
  const canvasActions = useMoodboardCanvasActions({
    boardId: id, viewerId: me?.id, objects: canvasObjects ?? [], show,
  });
  const canvasItemById = useMemo(() => Object.fromEntries(
    (canvasObjects ?? []).map((object) => [object.id, object]),
  ), [canvasObjects]);
  const positionCanvasItem = (itemId: string, pos: import('@/lib/data/fixtures-content').MoodboardItemPosition) => {
    if (!canEditItems) return;
    if (DATA_MODE === 'live') canvasActions.position(itemId, pos);
    else setItemPosition(id, itemId, pos);
  };
  const layerCanvasItem = (itemId: string, layer: 'front' | 'back') => {
    if (!canEditItems) return;
    if (DATA_MODE === 'live') canvasActions.layer(itemId, layer);
    else setBoardItems(id, itemToLayer(itemIds, itemId, layer));
  };

  const {
    selectMode,
    setSelectMode,
    selectedIds,
    setSelectedIds,
    importOpen,
    setImportOpen,
    toggleSelect,
    removeWithUndo,
    removeSelected,
    addItems,
    addLook,
  } = useMoodboardItemActions({
    board,
    itemIds,
    rowIdByListing,
    onRemoveLive: (ids) => { if (canEditItems) canvasActions.remove(ids); },
    trackLive,
    boardActions,
    setBoardItems,
    show,
  });

  const shareBoard = () => {
    if (!board || !canShareBoard || visibilityRequest.current) return;
    return share({
      url: `${window.location.origin}/moodboard/${board.id}`,
      title,
      copiedLabel: 'Board link copied',
    });
  };

  const startEditing = () => {
    setTitleDraft(title);
    setEditing(true);
  };

  const startRename = () => {
    setFocusTitle(true);
    startEditing();
  };

  const stopEditing = () => {
    setEditing(false);
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const commitTitle = () => {
    if (!board) return;
    const next = titleDraft.trim();
    if (next && next !== title) {
      void trackLive(boardActions.renameBoard(board.id, next)).catch(() =>
        show("Couldn't rename the board — try again", 'error'),
      );
    } else {
      setTitleDraft(title);
    }
  };

  const invalidateVisibilitySurfaces = () => {
    for (const queryKey of [
      ['moodboards'],
      ['home', 'member-edits'],
      ['explore', 'moodboards', 'band'],
      ['related-moodboards'],
      ['home-feed'],
      ['explore-feed'],
      ['feed'],
    ]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };

  const confirmVisibility = async (change: VisibilityChange) => {
    try {
      const result = await liveBoardQuery.refetch();
      if (
        result.isError || !result.data || result.data.board.id !== change.boardId ||
        typeof result.data.board.isPrivate !== 'boolean'
      ) {
        setVisibilityChange({ ...change, status: 'unconfirmed' });
        return;
      }
      invalidateVisibilitySurfaces();
      if (result.data.board.isPrivate === change.targetPrivate) {
        setVisibilityChange(null);
        show(change.targetPrivate ? 'Board is now private' : 'Board is now public', 'info');
      } else {
        setVisibilityChange({ ...change, status: 'retry' });
      }
    } catch {
      setVisibilityChange({ ...change, status: 'unconfirmed' });
    }
  };

  const changeVisibility = async (targetPrivate: boolean) => {
    if (!board || !isOwner || visibilityRequest.current || visibilityUnconfirmed) return;
    const change: VisibilityChange = { boardId: board.id, targetPrivate, status: 'pending' };
    visibilityRequest.current = true;
    setVisibilityChange(change);
    try {
      await socialService.updateMoodboard(board.id, {
        visibility: targetPrivate ? 'private' : 'public',
      });
      invalidateVisibilitySurfaces();
      await confirmVisibility(change);
    } catch {
      // A lost response can follow a committed write. Read back before retrying.
      setVisibilityChange({ ...change, status: 'unconfirmed' });
    } finally {
      visibilityRequest.current = false;
    }
  };

  const checkVisibility = async () => {
    if (!visibility || visibilityRequest.current) return;
    visibilityRequest.current = true;
    setVisibilityChange({ ...visibility, status: 'pending' });
    try {
      await confirmVisibility(visibility);
    } finally {
      visibilityRequest.current = false;
    }
  };

  const togglePrivacy = () => {
    if (!board || !isOwner || visibilityRequest.current || visibilityUnconfirmed) return;
    setOptionsOpen(false);
    if (DATA_MODE === 'live') {
      void changeVisibility(visibility?.targetPrivate ?? !isPrivate);
      return;
    }
    const next = !isPrivate;
    setBoardPrivate(board.id, next);
    show(next ? 'Board is now private' : 'Board is now public', 'info');
  };

  return {
    id,
    sessionLoading,
    me,
    liveBoardQuery,
    invitePending,
    hydrated,
    board,
    owner,
    title,
    isPrivate,
    canShareBoard,
    visibilityPending,
    visibilityUnconfirmed,
    visibilityRetry: visibility?.status === 'retry',
    checkVisibility,
    itemIds,
    items,
    summaries,
    units,
    themeId,
    theme,
    canvasPositions,
    canvasObjects,
    canvasActions,
    canvasItemById,
    positionCanvasItem,
    layerCanvasItem,
    editing,
    isEditing,
    selectMode,
    setSelectMode,
    selectedIds,
    setSelectedIds,
    importOpen,
    setImportOpen,
    candidates,
    titleDraft,
    setTitleDraft,
    titleInputRef,
    optionsOpen,
    setOptionsOpen,
    view,
    setView,
    canvasSelectedId,
    setCanvasSelectedId,
    commentsOpen,
    setCommentsOpen,
    commentAnchor,
    setCommentAnchor,
    collabOpen,
    setCollabOpen,
    versionsOpen,
    setVersionsOpen,
    compareVersion,
    setCompareVersion,
    viewerRole,
    isOwner,
    canEditItems,
    canComment,
    syncIssue,
    shareBoard,
    startEditing,
    startRename,
    stopEditing,
    commitTitle,
    togglePrivacy,
    toggleSelect,
    removeWithUndo,
    removeSelected,
    addItems,
    addLook,
    setBoardTheme,
    setItemPosition,
    setBoardItems,
    restoreBoardSnapshot,
    boardActions,
    trackLive,
    rowIdByListing,
    listingIdByRowId,
    columns,
    show,
  };
}
