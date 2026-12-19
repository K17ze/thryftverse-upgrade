/**
 * MoodboardEditorScreen mutations — every item edit routes through the
 * canonical operation endpoint (wave 83, item 2).
 *
 * Before this wave the editor's add/delete/reorder used the legacy per-item
 * REST routes (POST/DELETE/PATCH /moodboards/:id/items…). Those routes wrote
 * no op-log row and emitted no realtime event, so collaborators never saw
 * editor edits, offline edits did not queue, and the op log — the
 * conflict-catch-up and version primitives' source — missed them.
 *
 * What is locked here:
 *   - add (listing picker and look pin) submits ONE `item.add` op carrying
 *     the item payload the REST route wrote (source key + display hints +
 *     the client-minted item id the server inserts under);
 *   - delete submits `item.remove` with the item id; the batch delete and
 *     bring-all-to-front submit ONE batch — atomic offline, sequential
 *     online;
 *   - reorder submits `item.reorder` with the item id and direction;
 *   - the optimistic mirror lands so the canvas responds immediately;
 *   - the outcome rule: a non-persisted outcome (forbidden/failed) leaves
 *     the optimistic state reconciled against server truth — the canvas
 *     never keeps claiming an edit the server did not accept; a conflict
 *     is reconciled inside submitBoardOps and not re-fetched here;
 *   - the permission gate: a viewer without edit rights never touches the
 *     op path.
 *
 * The op payloads are asserted through the injected submitBoardOps spy —
 * the same boundary moodboardSettingsSheet.test.tsx uses; the outbox and
 * drain internals are moodboardAtomicBatch.test.tsx's scope.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  submitBoardOps: vi.fn(),
  reconcileBoard: vi.fn(),
  setMoodboard: vi.fn(),
  setSelectedItemId: vi.fn(),
  setSelectedItemIds: vi.fn(),
  setMultiSelectMode: vi.fn(),
  hapticError: vi.fn(),
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), selection: vi.fn(), medium: vi.fn(), success: vi.fn(),
    warning: vi.fn(), error: mocks.hapticError,
  }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
// The mutation module imports the storage layer at module scope; the native
// op-sqlite binding cannot load in the unit harness. This file asserts the op
// PAYLOAD through the injected submitBoardOps spy, so the outbox internals
// are out of scope here (moodboardAtomicBatch covers them against a fake DB).
vi.mock('../storage/db', () => ({
  isDbAvailable: () => false,
  getDb: async () => null,
}));

import { useMoodboardMutations } from '../components/moodboard/useMoodboardMutations';
import type { SubmitBoardOpsOutcome } from '../components/moodboard/useMoodboardBoard';
import type { Moodboard, MoodboardItem } from '../services/moodboardApi';
import type { LookApiItem } from '../services/looksApi';

const POS = { x: 0.5, y: 0.5, scale: 1, rotation: 0 };

function itemFixture(id: string, overrides: Partial<MoodboardItem> = {}): MoodboardItem {
  return {
    id,
    sourceType: 'listing',
    listingId: `listing-${id}`,
    sourceLookId: null,
    mediaAssetId: null,
    imageUri: `https://img/${id}.jpg`,
    videoUri: '',
    mediaType: 'image',
    title: `Item ${id}`,
    caption: '',
    price: 10,
    aspectRatio: 1,
    position: POS,
    addedAt: '2026-01-01T00:00:00.000Z',
    isDemo: false,
    revision: 1,
    ...overrides,
  };
}

function boardFixture(items: MoodboardItem[]): Moodboard {
  return {
    id: 'board-1',
    title: 'Board',
    description: '',
    curator: 'curator',
    curatorAvatar: '',
    items,
    coverImage: '',
    isPublic: false,
    theme: 'theme-linen',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    creatorId: 'user-1',
    viewerRole: 'owner',
    isDemo: false,
    revision: 3,
    deletedAt: null,
  };
}

const lookFixture = (overrides: Partial<LookApiItem> = {}): LookApiItem => ({
  id: 'look-1',
  creatorId: 'user-1',
  creator: { id: 'user-1', username: null, avatar: null },
  title: 'Motion Fit',
  caption: '',
  mediaUrl: 'https://cdn.example.com/look.m3u8',
  posterUrl: 'https://cdn.example.com/look-poster.jpg',
  mediaType: 'video',
  visibility: 'public',
  status: 'published',
  createdAt: '2026-01-01T00:00:00.000Z',
  tags: [],
  likeCount: 0,
  commentCount: 0,
  saveCount: 0,
  likedByViewer: false,
  savedByViewer: false,
  ...overrides,
} as LookApiItem);

// ── Stateful fake board — setMoodboard applies the updater so the
//    optimistic mirror is observable after each handler runs. ──

let boardState: Moodboard | null;
let selectionState: { selectedItemId: string | null; selectedItemIds: Set<string> };

function fakeBoard(moodboard: Moodboard | null, canEdit: boolean) {
  return {
    get moodboard() {
      return boardState;
    },
    canEdit,
    isOwner: canEdit,
    setMoodboard: (updater: Moodboard | null | ((prev: Moodboard | null) => Moodboard | null)) => {
      boardState = typeof updater === 'function' ? updater(boardState) : updater;
    },
    setSyncStatus: vi.fn(),
    setConflictDetail: vi.fn(),
    setActiveThemeId: vi.fn(),
    boardRevisionRef: { current: moodboard?.revision ?? 0 },
    submitBoardOps: mocks.submitBoardOps,
    loadAll: vi.fn(),
    reconcileBoard: mocks.reconcileBoard,
  };
}

function fakeSelection() {
  return {
    get selectedItemId() {
      return selectionState.selectedItemId;
    },
    get selectedItemIds() {
      return selectionState.selectedItemIds;
    },
    setSelectedItemId: mocks.setSelectedItemId,
    setSelectedItemIds: mocks.setSelectedItemIds,
    setMultiSelectMode: mocks.setMultiSelectMode,
  };
}

function mountMutations(moodboard: Moodboard | null, canEdit: boolean) {
  const result = {
    current: undefined as unknown as ReturnType<typeof useMoodboardMutations>,
  };
  function Probe() {
    result.current = useMoodboardMutations({
      board: fakeBoard(moodboard, canEdit) as never,
      selection: fakeSelection() as never,
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return {
    mutations: result,
    unmount: () => act(() => { renderer.unmount(); }),
  };
}

const opsOf = (callIndex = 0) => mocks.submitBoardOps.mock.calls[callIndex][0];

beforeEach(() => {
  vi.clearAllMocks();
  boardState = boardFixture([itemFixture('a'), itemFixture('b'), itemFixture('c')]);
  selectionState = { selectedItemId: null, selectedItemIds: new Set<string>() };
  mocks.submitBoardOps.mockResolvedValue('applied');
  mocks.reconcileBoard.mockResolvedValue(true);
});

// ── Add ───────────────────────────────────────────────────────────────

describe('item add — one item.add op carrying the picker source', () => {
  it('a listing-picker add submits item.add with the source key and display fields', async () => {
    const { mutations, unmount } = mountMutations(boardState, true);
    let added: MoodboardItem | null = null;
    await act(async () => { added = await mutations.current.handleAddItem(itemFixture('picker')); });

    expect(mocks.submitBoardOps).toHaveBeenCalledTimes(1);
    const ops = opsOf();
    expect(ops).toHaveLength(1);
    expect(ops[0].operation).toBe('item.add');
    expect(ops[0].operationId).toBeTruthy();
    const payload = ops[0].payload;
    // The client-minted id the server inserts under — the op log, the
    // canvas and the undo inverse all name this item.
    expect(typeof payload.itemId).toBe('string');
    expect(payload.listingId).toBe('listing-picker');
    expect(payload.mediaUrl).toBe('https://img/picker.jpg');
    expect(payload.title).toBe('Item picker');
    expect(payload.priceGbp).toBe(10);
    expect(payload.positionX).toBe(0.5);
    expect(payload.positionY).toBe(0.5);
    // The optimistic mirror landed and the new item is selected.
    expect(boardState?.items.map((it) => it.id)).toContain(payload.itemId as string);
    expect(mocks.setSelectedItemId).toHaveBeenCalledWith(payload.itemId);
    expect(added).not.toBeNull();
    unmount();
  });

  it('a look-pin add submits item.add with the look source key', async () => {
    const { mutations, unmount } = mountMutations(boardState, true);
    await act(async () => { await mutations.current.handleAddLookItem(lookFixture()); });

    expect(mocks.submitBoardOps).toHaveBeenCalledTimes(1);
    const ops = opsOf();
    expect(ops[0].operation).toBe('item.add');
    expect(ops[0].payload.lookId).toBe('look-1');
    expect(ops[0].payload.listingId).toBeUndefined();
    unmount();
  });

  it('a failed add reconciles the optimistic mirror — the canvas never keeps a phantom', async () => {
    mocks.submitBoardOps.mockResolvedValue('failed');
    const { mutations, unmount } = mountMutations(boardState, true);
    let added: MoodboardItem | null = itemFixture('x');
    await act(async () => { added = await mutations.current.handleAddItem(itemFixture('picker')); });
    expect(added).toBeNull();
    expect(mocks.reconcileBoard).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('a conflicted add is not re-fetched here — submitBoardOps already reconciled', async () => {
    mocks.submitBoardOps.mockResolvedValue('conflict');
    const { mutations, unmount } = mountMutations(boardState, true);
    await act(async () => { await mutations.current.handleAddItem(itemFixture('picker')); });
    expect(mocks.reconcileBoard).not.toHaveBeenCalled();
    unmount();
  });
});

// ── Delete ────────────────────────────────────────────────────────────

describe('item delete — item.remove with the item id', () => {
  it('a single delete submits one item.remove op and mirrors it optimistically', async () => {
    const { mutations, unmount } = mountMutations(boardState, true);
    let outcome: SubmitBoardOpsOutcome | undefined;
    await act(async () => { outcome = await mutations.current.handleDeleteItem('b'); });

    expect(outcome).toBe('applied');
    expect(mocks.submitBoardOps).toHaveBeenCalledTimes(1);
    const ops = opsOf();
    expect(ops).toHaveLength(1);
    expect(ops[0].operation).toBe('item.remove');
    expect(ops[0].payload).toEqual({ itemId: 'b' });
    expect(boardState?.items.map((it) => it.id)).toEqual(['a', 'c']);
    unmount();
  });

  it('the batch delete submits ONE batch of item.remove ops', async () => {
    selectionState.selectedItemIds = new Set(['a', 'c']);
    const { mutations, unmount } = mountMutations(boardState, true);
    await act(async () => { await mutations.current.handleDeleteSelected(); });

    expect(mocks.submitBoardOps).toHaveBeenCalledTimes(1);
    const ops = opsOf();
    expect(ops).toHaveLength(2);
    expect(ops.map((op: { operation: string }) => op.operation)).toEqual(['item.remove', 'item.remove']);
    expect(ops.map((op: { payload: Record<string, unknown> }) => op.payload.itemId)).toEqual(['a', 'c']);
    expect(boardState?.items.map((it) => it.id)).toEqual(['b']);
    unmount();
  });

  it('a failed delete reconciles — the removed item comes back from server truth', async () => {
    mocks.submitBoardOps.mockResolvedValue('failed');
    const { mutations, unmount } = mountMutations(boardState, true);
    await act(async () => { await mutations.current.handleDeleteItem('b'); });
    expect(mocks.reconcileBoard).toHaveBeenCalledTimes(1);
    unmount();
  });
});

// ── Reorder ───────────────────────────────────────────────────────────

describe('item reorder — item.reorder with the direction', () => {
  it('a front reorder submits item.reorder front and moves the item to the top', async () => {
    const { mutations, unmount } = mountMutations(boardState, true);
    let outcome: SubmitBoardOpsOutcome | undefined;
    await act(async () => { outcome = await mutations.current.handleReorder('a', 'front'); });

    expect(outcome).toBe('applied');
    const ops = opsOf();
    expect(ops).toHaveLength(1);
    expect(ops[0].operation).toBe('item.reorder');
    expect(ops[0].payload).toEqual({ itemId: 'a', direction: 'front' });
    // Front = end of the back→front array (the server's max+1 arithmetic).
    expect(boardState?.items.map((it) => it.id)).toEqual(['b', 'c', 'a']);
    unmount();
  });

  it('a back reorder submits item.reorder back and moves the item to the bottom', async () => {
    const { mutations, unmount } = mountMutations(boardState, true);
    await act(async () => { await mutations.current.handleReorder('c', 'back'); });
    const ops = opsOf();
    expect(ops[0].payload).toEqual({ itemId: 'c', direction: 'back' });
    expect(boardState?.items.map((it) => it.id)).toEqual(['c', 'a', 'b']);
    unmount();
  });

  it('bring-all-to-front submits the selected ids in back→front order as front moves', async () => {
    selectionState.selectedItemIds = new Set(['a', 'c']);
    const { mutations, unmount } = mountMutations(boardState, true);
    await act(async () => { await mutations.current.handleBringAllToFront(); });

    const ops = opsOf();
    expect(ops).toHaveLength(2);
    expect(ops.map((op: { operation: string }) => op.operation)).toEqual(['item.reorder', 'item.reorder']);
    // Back→front order preserved: 'a' then 'c', each to the front.
    expect(ops.map((op: { payload: Record<string, unknown> }) => op.payload.itemId)).toEqual(['a', 'c']);
    expect(ops.every((op: { payload: Record<string, unknown> }) => op.payload.direction === 'front')).toBe(true);
    expect(boardState?.items.map((it) => it.id)).toEqual(['b', 'a', 'c']);
    unmount();
  });
});

// ── Gates ─────────────────────────────────────────────────────────────

describe('permission gate', () => {
  it('a viewer without edit rights is refused without touching the op path', async () => {
    const { mutations, unmount } = mountMutations(boardState, false);
    let outcome: SubmitBoardOpsOutcome | undefined;
    await act(async () => { outcome = await mutations.current.handleDeleteItem('a'); });
    expect(outcome).toBe('forbidden');
    expect(mocks.submitBoardOps).not.toHaveBeenCalled();
    unmount();
  });

  it('a missing board fails without touching the op path', async () => {
    boardState = null;
    const { mutations, unmount } = mountMutations(null, true);
    let outcome: SubmitBoardOpsOutcome | undefined;
    await act(async () => { outcome = await mutations.current.handleDeleteItem('a'); });
    expect(outcome).toBe('failed');
    expect(mocks.submitBoardOps).not.toHaveBeenCalled();
    unmount();
  });
});
