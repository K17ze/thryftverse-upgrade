/**
 * handlePublishAsPoster + handleDeleteBoard — the idempotent publish
 * contract and the board trash move (wave 87, items 1 and 3).
 *
 * What is locked here:
 *   - the publish intent carries a client-minted key from confirmation until
 *     a definitive outcome. A retry after a dropped response reuses the key
 *     — the server replays the original publish instead of minting a
 *     duplicate poster (§37.7: unknown outcome is not success, and a retry
 *     must not duplicate);
 *   - a definitive success clears the key, so a later publish is a new
 *     intent with a new key;
 *   - a definitive rejection clears the key and surfaces the server's own
 *     reason (the private-board refusal rides this path);
 *   - the offline hand-off is stated as queued — durably submitted with the
 *     key, neither a failure nor a success;
 *   - the delete is owner-only, calls the trash endpoint, and reports
 *     honestly whether the move landed.
 *
 * The mutation module imports the storage layer at module scope; the native
 * op-sqlite binding cannot load in the unit harness, so storage/db is stubbed
 * (the settings-sheet test's grammar). The API spies assert the payload.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  publish: vi.fn(),
  deleteBoard: vi.fn(),
  toastShow: vi.fn(),
  hapticError: vi.fn(),
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), selection: vi.fn(), medium: vi.fn(), success: vi.fn(),
    warning: vi.fn(), error: mocks.hapticError,
    patterns: { save: vi.fn() },
  }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: mocks.toastShow }) }));
vi.mock('../storage/db', () => ({
  isDbAvailable: () => false,
  getDb: async () => null,
}));
vi.mock('../services/moodboardApi', () => ({
  publishMoodboardAsPoster: (...args: unknown[]) => mocks.publish(...args),
  deleteMoodboard: (...args: unknown[]) => mocks.deleteBoard(...args),
}));
vi.mock('../i18n/useAppTranslation', async () => {
  const { appTranslationWithEnglish } = await import('./helpers/englishCopy');
  return appTranslationWithEnglish();
});

import { useMoodboardMutations } from '../components/moodboard/useMoodboardMutations';
import type { Moodboard } from '../services/moodboardApi';

const OWNER = 'owner-1';

function boardFixture(overrides: Partial<Moodboard> = {}): Moodboard {
  return {
    id: 'board-1',
    title: 'Summer capsule',
    description: '',
    curator: 'Owner',
    curatorAvatar: '',
    items: [],
    coverImage: '',
    coverBlurhash: null,
    coverLqip: null,
    coverFocalPoint: null,
    isPublic: true,
    theme: 'theme-linen',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    creatorId: OWNER,
    viewerRole: 'owner',
    isDemo: false,
    revision: 3,
    deletedAt: null,
    ...overrides,
  };
}

function fakeBoard(moodboard: Moodboard | null, canEdit: boolean) {
  return {
    moodboard,
    canEdit,
    isOwner: canEdit,
    setMoodboard: vi.fn(),
    setSaving: vi.fn(),
    setSyncStatus: vi.fn(),
    setConflictDetail: vi.fn(),
    setActiveThemeId: vi.fn(),
    boardRevisionRef: { current: moodboard?.revision ?? 0 },
    submitBoardOps: vi.fn(),
    loadAll: vi.fn(),
    reconcileBoard: vi.fn(),
  };
}

function mountMutations(canEdit: boolean, moodboard: Moodboard | null = boardFixture()) {
  const result = {
    current: undefined as unknown as ReturnType<typeof useMoodboardMutations>,
  };
  function Probe() {
    result.current = useMoodboardMutations({
      board: fakeBoard(moodboard, canEdit) as never,
      selection: {} as never,
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return {
    publish: () => act(async () => { await result.current.handlePublishAsPoster(); }),
    removeBoard: () => result.current.handleDeleteBoard(),
    unmount: () => act(() => renderer.unmount()),
  };
}

/** The publishKey of the nth publish call. */
const keyOfCall = (index: number): string => {
  const options = mocks.publish.mock.calls[index]?.[1] as { publishKey?: string } | undefined;
  return options?.publishKey ?? '';
};

describe('handlePublishAsPoster — one key per intent (wave 87)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('a fresh publish mints a key and sends it with the board id', async () => {
    mocks.publish.mockResolvedValue({ storyId: 'story-1' });
    const { publish, unmount } = mountMutations(true);
    await publish();
    expect(mocks.publish).toHaveBeenCalledTimes(1);
    expect(mocks.publish.mock.calls[0][0]).toBe('board-1');
    expect(keyOfCall(0)).toBeTruthy();
    expect(mocks.toastShow).toHaveBeenCalledWith('Published as poster', 'success');
    unmount();
  });

  it('an ambiguous failure keeps the key — the next tap retries with the SAME key', async () => {
    // No status: the request may have committed before the response was lost.
    mocks.publish.mockRejectedValueOnce(new Error('Network request failed'));
    const { publish, unmount } = mountMutations(true);
    await publish();
    expect(keyOfCall(0)).toBeTruthy();
    expect(mocks.toastShow).toHaveBeenCalledWith(
      "Couldn't confirm the publish. Tap Publish again to retry safely.",
      'error',
    );

    mocks.publish.mockResolvedValueOnce({ storyId: 'story-1' });
    await publish();
    expect(mocks.publish).toHaveBeenCalledTimes(2);
    expect(keyOfCall(1)).toBe(keyOfCall(0));
    expect(mocks.toastShow).toHaveBeenLastCalledWith('Published as poster', 'success');
    unmount();
  });

  it('a definitive success clears the key — a later publish is a new intent', async () => {
    mocks.publish.mockResolvedValue({ storyId: 'story-1' });
    const { publish, unmount } = mountMutations(true);
    await publish();
    await publish();
    expect(mocks.publish).toHaveBeenCalledTimes(2);
    expect(keyOfCall(1)).not.toBe(keyOfCall(0));
    unmount();
  });

  it('a definitive rejection clears the key and surfaces the server\'s own reason', async () => {
    // The private-board refusal rides this path: 422 with the server's text.
    mocks.publish.mockRejectedValueOnce(
      Object.assign(new Error('Request failed (422)'), {
        status: 422,
        details: { ok: false, code: 'BOARD_PRIVATE', error: 'This board is private — make it public.' },
      }),
    );
    const { publish, unmount } = mountMutations(true);
    await publish();
    expect(mocks.toastShow).toHaveBeenCalledWith(
      'This board is private — make it public.',
      'error',
    );

    mocks.publish.mockResolvedValueOnce({ storyId: 'story-1' });
    await publish();
    // The failed intent is done — the retry is a new intent with a new key.
    expect(keyOfCall(1)).not.toBe(keyOfCall(0));
    unmount();
  });

  it('the offline hand-off is stated as queued — not a failure, not a success', async () => {
    mocks.publish.mockRejectedValueOnce(
      Object.assign(new Error('offline'), {
        details: { code: 'OFFLINE_WRITE_QUEUED', status: 'queued' },
      }),
    );
    const { publish, unmount } = mountMutations(true);
    await publish();
    expect(mocks.toastShow).toHaveBeenCalledWith(
      "Saved offline — it will publish when you're back online.",
      'info',
    );
    // The queued intent keeps its key — a re-tap cannot queue a competing publish.
    mocks.publish.mockResolvedValueOnce({ storyId: 'story-1' });
    await publish();
    expect(keyOfCall(1)).toBe(keyOfCall(0));
    unmount();
  });

  it('a viewer without edit rights never reaches the endpoint', async () => {
    const { publish, unmount } = mountMutations(false);
    await publish();
    expect(mocks.publish).not.toHaveBeenCalled();
    unmount();
  });
});

describe('handleDeleteBoard — the owner trash move (wave 87, item 3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('the owner\'s delete trashes the board and reports landed', async () => {
    mocks.deleteBoard.mockResolvedValue(undefined);
    const { removeBoard, unmount } = mountMutations(true);
    let landed: boolean | undefined;
    await act(async () => { landed = await removeBoard(); });
    expect(mocks.deleteBoard).toHaveBeenCalledWith('board-1');
    expect(landed).toBe(true);
    unmount();
  });

  it('a non-owner cannot delete — the endpoint is never touched', async () => {
    const { removeBoard, unmount } = mountMutations(false);
    let landed: boolean | undefined;
    await act(async () => { landed = await removeBoard(); });
    expect(mocks.deleteBoard).not.toHaveBeenCalled();
    expect(landed).toBe(false);
    unmount();
  });

  it('a failed delete states itself and reports false — no fabricated success', async () => {
    mocks.deleteBoard.mockRejectedValueOnce(new Error('boom'));
    const { removeBoard, unmount } = mountMutations(true);
    let landed: boolean | undefined;
    await act(async () => { landed = await removeBoard(); });
    expect(landed).toBe(false);
    expect(mocks.toastShow).toHaveBeenCalledWith(
      "Couldn't delete the board. Try again.",
      'error',
    );
    unmount();
  });
});