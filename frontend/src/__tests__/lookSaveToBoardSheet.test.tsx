/**
 * LookSaveToBoardSheet — the compact board picker behind "Save to board"
 * (wave 87, item 4).
 *
 * Before this surface, a saved look reached a moodboard only by entering the
 * board editor's picker Saved lane. What is locked here:
 *   - the picker lists the user's boards on open, with the create-new path;
 *   - tapping a board writes through the CANONICAL op path — one `item.add`
 *     operation with a client operation id, baseRevision and the look's
 *     source key (wave 83's unification); the payload's display fields are
 *     hints, the server re-resolves the look;
 *   - a conflict re-reads the board's revision and retries ONCE with the
 *     SAME operation id — the endpoint's idempotency makes the retry safe
 *     whether the first attempt rolled back or committed;
 *   - forbidden and failure outcomes state themselves; the sheet stays open;
 *   - New board creates through the creation-key grammar, then saves;
 *   - the saved confirmation carries a "View board" action that opens the
 *     board that was saved (wave 91 — the confirmation is the entry into the
 *     board; the action carries the board, the screen owns the navigation).
 *
 * FormSheet/CachedImage/AppIcon/AnimatedPressable are stubbed: the contract
 * is the op payload and the honest outcomes — not the sheet chrome.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchBoards: vi.fn(),
  submitOp: vi.fn(),
  createBoard: vi.fn(),
  fetchDetail: vi.fn(),
  fetchByKey: vi.fn(),
  toastShow: vi.fn(),
  formSheetProps: [] as Array<Record<string, any>>,
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), selection: vi.fn(), medium: vi.fn(), success: vi.fn(),
    warning: vi.fn(), error: vi.fn(), patterns: { save: vi.fn() },
  }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: mocks.toastShow }) }));
vi.mock('../components/sheets/FormSheet', () => ({
  FormSheet: (props: Record<string, any>) => {
    mocks.formSheetProps.push(props);
    return <>{props.visible ? props.children : null}</>;
  },
}));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/AnimatedPressable', () => ({
  // The component instance carries the press contract (onPress,
  // accessibilityLabel, disabled) for the tree assertions; the
  // worklet runtime is not what these sheets are about.
  AnimatedPressable: (props: Record<string, any>) => <>{props.children}</>,
}));
vi.mock('../services/moodboardApi', () => ({
  fetchMoodboards: (...args: unknown[]) => mocks.fetchBoards(...args),
  submitMoodboardOperation: (...args: unknown[]) => mocks.submitOp(...args),
  createMoodboard: (...args: unknown[]) => mocks.createBoard(...args),
  fetchMoodboardDetail: (...args: unknown[]) => mocks.fetchDetail(...args),
  fetchMoodboardByCreationKey: (...args: unknown[]) => mocks.fetchByKey(...args),
}));
vi.mock('../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('./helpers/englishCopy');
  return appTranslationWithEnglish();
});

import { LookSaveToBoardSheet } from '../components/look/LookSaveToBoardSheet';
import type { Moodboard } from '../services/moodboardApi';
import type { LookApiItem } from '../services/looksApi';

const LOOK: LookApiItem = {
  id: 'look-1',
  creatorId: 'creator-1',
  creator: { id: 'creator-1', username: 'curator', displayName: 'Curator', avatar: '' } as LookApiItem['creator'],
  title: 'Movement study',
  caption: '',
  mediaUrl: 'https://cdn.example.com/clip.mp4',
  posterUrl: 'https://cdn.example.com/poster.jpg',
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
};

function boardFixture(id: string, overrides: Partial<Moodboard> = {}): Moodboard {
  return {
    id,
    title: `Board ${id}`,
    description: '',
    curator: 'Owner',
    curatorAvatar: '',
    items: [],
    coverImage: '',
    coverBlurhash: null,
    coverLqip: null,
    coverFocalPoint: null,
    isPublic: false,
    theme: 'theme-linen',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    creatorId: 'owner-1',
    viewerRole: 'owner',
    isDemo: false,
    revision: 7,
    deletedAt: null,
    ...overrides,
  };
}

function renderSheet(onDismiss = vi.fn(), onViewBoard = vi.fn()) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <LookSaveToBoardSheet visible onDismiss={onDismiss} look={LOOK} onViewBoard={onViewBoard} />,
    );
  });
  return { tree, onDismiss, onViewBoard };
}

const isTextHost = (node: TestRenderer.ReactTestInstance) =>
  (node.type as unknown as string) === 'Text';

const textOf = (tree: TestRenderer.ReactTestRenderer): string[] => {
  const out: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
  };
  for (const node of tree.root.findAll(isTextHost)) collect(node.props.children);
  return out;
};

const pressableFor = (tree: TestRenderer.ReactTestRenderer, label: string) =>
  tree.root
    .findAll((node) => node.props?.accessibilityLabel === label)
    .find((node) => typeof node.props?.onPress === 'function');

describe('LookSaveToBoardSheet — the canonical op path (wave 87)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.formSheetProps = [];
    mocks.fetchBoards.mockResolvedValue([boardFixture('b1'), boardFixture('b2')]);
  });

  it('lists the user\'s boards on open', async () => {
    const { tree } = renderSheet();
    await act(async () => { await Promise.resolve(); });
    expect(mocks.fetchBoards).toHaveBeenCalledTimes(1);
    const text = textOf(tree).join(' ');
    expect(text).toContain('Board b1');
    expect(text).toContain('Board b2');
    expect(text).toContain('New board');
  });

  it('tapping a board writes one item.add op through the canonical endpoint', async () => {
    mocks.submitOp.mockResolvedValue({ outcome: 'applied', operationId: 'op-1', revision: 8, canonicalPatch: {} });
    const { tree, onDismiss } = renderSheet();
    await act(async () => { await Promise.resolve(); });

    const row = pressableFor(tree, 'Save to Board b1');
    expect(row).toBeTruthy();
    await act(async () => { row!.props.onPress(); await Promise.resolve(); });

    expect(mocks.submitOp).toHaveBeenCalledTimes(1);
    const [boardId, operation] = mocks.submitOp.mock.calls[0];
    expect(boardId).toBe('b1');
    expect(operation.type).toBe('item.add');
    expect(operation.baseRevision).toBe(7);
    expect(operation.clientOperationId).toBeTruthy();
    // The look's source key rides the payload; the server re-resolves it.
    expect(operation.payload.lookId).toBe('look-1');
    expect(operation.payload.mediaType).toBe('video');
    // The saved confirmation carries the board as its one action (wave 91 —
    // the confirmation is the entry into the board, not a passive toast).
    expect(mocks.toastShow).toHaveBeenCalledWith('Saved to Board b1', 'success', {
      action: { label: 'View board', onPress: expect.any(Function) },
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('the saved confirmation\'s View board action opens the board that was saved', async () => {
    mocks.submitOp.mockResolvedValue({ outcome: 'applied', operationId: 'op-1', revision: 8, canonicalPatch: {} });
    const { tree, onViewBoard } = renderSheet();
    await act(async () => { await Promise.resolve(); });

    const row = pressableFor(tree, 'Save to Board b1');
    await act(async () => { row!.props.onPress(); await Promise.resolve(); });

    const [, , options] = mocks.toastShow.mock.calls[0];
    expect(options.action.label).toBe('View board');
    options.action.onPress();
    expect(onViewBoard).toHaveBeenCalledTimes(1);
    // The action carries the saved board itself — the screen navigates to the
    // board editor at its id; the sheet owns no router.
    expect(onViewBoard.mock.calls[0][0].id).toBe('b1');
    expect(onViewBoard.mock.calls[0][0].title).toBe('Board b1');
  });

  it('a conflict re-reads the revision and retries once with the SAME operation id', async () => {
    mocks.submitOp
      .mockResolvedValueOnce({ outcome: 'conflict', currentRevision: 9, operationsSinceBase: [] })
      .mockResolvedValueOnce({ outcome: 'applied', operationId: 'op-2', revision: 10, canonicalPatch: {} });
    mocks.fetchDetail.mockResolvedValue(boardFixture('b1', { revision: 9 }));
    const { tree } = renderSheet();
    await act(async () => { await Promise.resolve(); });

    const row = pressableFor(tree, 'Save to Board b1');
    await act(async () => { row!.props.onPress(); await Promise.resolve(); });

    expect(mocks.submitOp).toHaveBeenCalledTimes(2);
    const firstKey = mocks.submitOp.mock.calls[0][1].clientOperationId;
    const secondKey = mocks.submitOp.mock.calls[1][1].clientOperationId;
    expect(secondKey).toBe(firstKey);
    expect(mocks.submitOp.mock.calls[1][1].baseRevision).toBe(9);
    expect(mocks.fetchDetail).toHaveBeenCalledWith('b1');
    expect(mocks.toastShow).toHaveBeenCalledWith('Saved to Board b1', 'success', {
      action: { label: 'View board', onPress: expect.any(Function) },
    });
  });

  it('forbidden states itself and keeps the sheet open', async () => {
    mocks.submitOp.mockResolvedValue({ outcome: 'forbidden', recoverLocalCopy: true });
    const { tree, onDismiss } = renderSheet();
    await act(async () => { await Promise.resolve(); });

    const row = pressableFor(tree, 'Save to Board b1');
    await act(async () => { row!.props.onPress(); await Promise.resolve(); });

    expect(mocks.toastShow).toHaveBeenCalledWith("You can't save to this board.", 'error');
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('a network failure keeps the operation key — a re-tap retries safely', async () => {
    mocks.submitOp.mockRejectedValueOnce(new Error('Network request failed'));
    const { tree } = renderSheet();
    await act(async () => { await Promise.resolve(); });

    const row = pressableFor(tree, 'Save to Board b1');
    await act(async () => { row!.props.onPress(); await Promise.resolve(); });
    expect(mocks.toastShow).toHaveBeenCalledWith("Couldn't save to this board.", 'error');

    mocks.submitOp.mockResolvedValueOnce({ outcome: 'applied', operationId: 'op-3', revision: 8, canonicalPatch: {} });
    await act(async () => { row!.props.onPress(); await Promise.resolve(); });
    expect(mocks.submitOp).toHaveBeenCalledTimes(2);
    expect(mocks.submitOp.mock.calls[1][1].clientOperationId)
      .toBe(mocks.submitOp.mock.calls[0][1].clientOperationId);
  });

  it('New board creates through the creation-key grammar, then saves the look into it', async () => {
    const newBoard = boardFixture('b-new', { title: 'Untitled moodboard', revision: 0 });
    mocks.createBoard.mockResolvedValue(newBoard);
    mocks.submitOp.mockResolvedValue({ outcome: 'applied', operationId: 'op-4', revision: 1, canonicalPatch: {} });
    const { tree, onDismiss } = renderSheet();
    await act(async () => { await Promise.resolve(); });

    const createRow = pressableFor(tree, 'New board');
    expect(createRow).toBeTruthy();
    await act(async () => { createRow!.props.onPress(); await Promise.resolve(); });

    expect(mocks.createBoard).toHaveBeenCalledTimes(1);
    const [title, theme, options] = mocks.createBoard.mock.calls[0];
    expect(title).toBe('Untitled moodboard');
    expect(theme).toBe('theme-linen');
    expect(options.creationKey).toBeTruthy();
    // The look landed on the new board through the same op path.
    expect(mocks.submitOp).toHaveBeenCalledTimes(1);
    expect(mocks.submitOp.mock.calls[0][0]).toBe('b-new');
    expect(mocks.submitOp.mock.calls[0][1].payload.lookId).toBe('look-1');
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('an empty picker states emptily and still offers the create path', async () => {
    mocks.fetchBoards.mockResolvedValue([]);
    const { tree } = renderSheet();
    await act(async () => { await Promise.resolve(); });
    const text = textOf(tree).join(' ');
    expect(text).toContain('No boards yet');
    expect(pressableFor(tree, 'New board')).toBeTruthy();
  });

  it('a load failure offers a retry', async () => {
    mocks.fetchBoards.mockRejectedValue(new Error('boom'));
    const { tree } = renderSheet();
    await act(async () => { await Promise.resolve(); });
    expect(textOf(tree).join(' ')).toContain("Couldn't load your boards.");
    const retry = pressableFor(tree, 'Retry');
    expect(retry).toBeTruthy();
  });
});