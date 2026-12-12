/**
 * Editor-level creation identity — task T3 (R4), the dropped-response path.
 *
 * moodboardCreationSession.test.ts pins the key lifecycle in isolation; these
 * tests mount the REAL useMoodboardBoard + the REAL session service (only
 * AsyncStorage and the API boundary are faked) so the full recovery contract
 * is exercised the way the editor runs it:
 *
 *   - A create that commits but loses its response recovers through
 *     fetchMoodboardByCreationKey and adopts the orphaned board — the editor
 *     never mints a second "Untitled" (the R4 defect).
 *   - Every retry and every relaunch carries the SAME persisted creationKey
 *     until the outcome resolves — three retries land in one server-side
 *     dedupe slot.
 *   - Once resolved, the session rotates: a fresh editor mount sends a new
 *     key instead of replaying the board it already adopted.
 *   - An unresolved outcome (create fails AND the lookup finds nothing)
 *     keeps the key so the next attempt hits the same dedupe slot — and the
 *     editor reports an honest error, never a phantom board.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';

const storage = vi.hoisted(() => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: vi.fn((key: string) => Promise.resolve(map.get(key) ?? null)),
    setItem: vi.fn((key: string, value: string) => {
      map.set(key, value);
      return Promise.resolve();
    }),
    removeItem: vi.fn((key: string) => {
      map.delete(key);
      return Promise.resolve();
    }),
  };
});

const api = vi.hoisted(() => ({
  createMoodboard: vi.fn(),
  fetchMoodboardByCreationKey: vi.fn(),
  fetchMoodboardDetail: vi.fn(),
  fetchPickerItems: vi.fn(),
}));

const storeState = vi.hoisted(() => ({
  currentUser: { id: 'user-1', username: 'maker' } as { id: string; username: string } | null,
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: storage,
}));

vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({
    isOffline: false,
    isConnected: true,
    connectionType: 'wifi' }),
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(),
    medium: vi.fn(),
    heavy: vi.fn(),
    selection: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    success: vi.fn(),
    patterns: { save: vi.fn(), refresh: vi.fn() } }),
}));

vi.mock('../platform/realtime/useRealtimeEvent', () => ({
  useRealtimeEvent: () => null,
}));

vi.mock('../store/useStore', () => {
  const useStore = (selector: (s: typeof storeState) => unknown) => selector(storeState);
  (useStore as { getState?: () => typeof storeState }).getState = () => storeState;
  return { useStore };
});

vi.mock('../analytics', () => ({ track: vi.fn() }));

// No local DB in this harness — the outbox drain no-ops and the creation
// path under test is unaffected (it never flows through the outbox).
vi.mock('../storage/db', () => ({ isDbAvailable: () => false }));
vi.mock('../storage/moodboardOutbox', () => ({
  drainMoodboardOutbox: vi.fn(async () => ({ pushed: 0, conflicts: 0, forbidden: 0, errors: 0 })),
  enqueueMoodboardOperationBatch: vi.fn(),
  getMoodboardOutboxPendingCount: vi.fn(async () => 0),
}));

// Echo keys — the assertions care WHICH copy ran, not the words. The board hook
// reaches its copy through the namespaced translator, so that is what is echoed.
vi.mock('../i18n', () => ({ t: (key: string) => key }));
vi.mock('../i18n/i18n', () => ({ namespaceT: () => (key: string) => key }));

const THEME = {
  id: 'theme-linen',
  label: 'Linen',
  backgroundColor: '#f5f0e8',
  accentColor: '#333',
  fontColor: '#111',
  isDemo: false };

vi.mock('../services/moodboardApi', () => ({
  fetchMoodboardDetail: (...args: unknown[]) => api.fetchMoodboardDetail(...args),
  fetchMoodboardThemes: async () => [THEME],
  fetchPickerItems: (...args: unknown[]) => api.fetchPickerItems(...args),
  createMoodboard: (...args: unknown[]) => api.createMoodboard(...args),
  fetchMoodboardByCreationKey: (...args: unknown[]) => api.fetchMoodboardByCreationKey(...args),
  getThemeById: () => THEME,
  submitMoodboardOperation: vi.fn(),
}));
import { useMoodboardBoard } from '../components/moodboard/useMoodboardBoard';
import type { Moodboard } from '../services/moodboardApi';

const SESSION_KEY = (scope: string) => `@thryftverse_moodboard_creation:${scope}`;

function makeBoard(id: string): Moodboard {
  return {
    id,
    // A server-supplied title. Nothing here reads it; the create-request title is
    // asserted separately, from the copy the hook asked for.
    title: 'Board committed server-side',
    description: '',
    curator: 'maker',
    curatorAvatar: '',
    items: [],
    coverImage: '',
    isPublic: false,
    theme: 'theme-linen',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    creatorId: 'user-1',
    viewerRole: 'owner',
    isDemo: false,
    revision: 0,
    deletedAt: null,
  };
}

let hook!: ReturnType<typeof useMoodboardBoard>;

function Probe() {
  hook = useMoodboardBoard({ moodboardId: undefined });
  return null;
}

function PublicBoardProbe() {
  hook = useMoodboardBoard({ moodboardId: 'public-board' });
  return null;
}

/** Mount a fresh editor session (no route board id) and let loadAll settle. */
async function mountEditor() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Probe />);
  });
  await act(async () => {});
  return renderer;
}

/** The creationKey every create attempt carried, in call order. */
const sentKeys = () =>
  api.createMoodboard.mock.calls.map(
    (call) => (call[2] as { creationKey?: string } | undefined)?.creationKey,
  );

const sessionRecord = () => {
  const raw = storage.map.get(SESSION_KEY('user-1'));
  return raw ? (JSON.parse(raw) as { key: string; boardId: string | null }) : null;
};

beforeEach(() => {
  storage.map.clear();
  api.createMoodboard.mockReset();
  api.fetchMoodboardByCreationKey.mockReset();
  api.fetchMoodboardDetail.mockReset();
  api.fetchPickerItems.mockReset();
  api.fetchPickerItems.mockResolvedValue([]);
  storeState.currentUser = { id: 'user-1', username: 'maker' };
});

describe('dropped create response — orphan recovery', () => {
  it('a committed-but-lost create is adopted through the by-creation-key lookup', async () => {
    const orphan = makeBoard('board-committed');
    // The write landed server-side; only the response was lost.
    api.createMoodboard.mockRejectedValue(new Error('network timeout'));
    api.fetchMoodboardByCreationKey.mockResolvedValue(orphan);

    const renderer = await mountEditor();

    expect(api.createMoodboard).toHaveBeenCalledTimes(1);
    const [title, theme, options] = api.createMoodboard.mock.calls[0] as [
      string,
      string,
      { creationKey?: string },
    ];
    expect(title).toBe('hooks.untitled');
    expect(theme).toBe('theme-linen');
    expect(options.creationKey).toMatch(/^mbcreate_/);

    // The recovery lookup ran with the same session key — and the editor
    // adopted the orphaned board rather than surfacing a duplicate create.
    expect(api.fetchMoodboardByCreationKey).toHaveBeenCalledWith(options.creationKey);
    expect(hook.moodboard?.id).toBe('board-committed');
    expect(hook.error).toBeNull();

    // Resolved: the session record stamps the board it now owns.
    expect(sessionRecord()).toEqual({
      key: options.creationKey,
      boardId: 'board-committed',
    });
    act(() => { renderer.unmount(); });
  });

  it('create fails AND nothing committed → honest error, key stays unresolved for the retry', async () => {
    api.createMoodboard.mockRejectedValue(new Error('offline'));
    api.fetchMoodboardByCreationKey.mockResolvedValue(null);

    const renderer = await mountEditor();

    // No phantom board — the editor reports the real failure.
    expect(hook.moodboard).toBeNull();
    expect(hook.error).toBe('hooks.loadError');
    // The key is still unresolved so the next attempt lands in the same
    // server-side dedupe slot.
    expect(sessionRecord()?.boardId).toBeNull();
    act(() => { renderer.unmount(); });
  });
});

describe('public board access', () => {
  it('loads a public visitor as read-only without fetching the editing picker or queuing writes', async () => {
    storeState.currentUser = { id: 'visitor-2', username: 'visitor' };
    api.fetchMoodboardDetail.mockResolvedValue({
      ...makeBoard('public-board'),
      creatorId: 'owner-1',
      viewerRole: null,
      isPublic: true,
    });

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<PublicBoardProbe />);
    });
    await act(async () => {});

    expect(hook.permissionsReady).toBe(true);
    expect(hook.moodboard?.id).toBe('public-board');
    expect(hook.isOwner).toBe(false);
    expect(hook.canEdit).toBe(false);
    expect(hook.canComment).toBe(false);
    expect(hook.isMember).toBe(false);
    expect(hook.pickerItems).toEqual([]);
    expect(api.fetchPickerItems).not.toHaveBeenCalled();
    await expect(hook.submitBoardOps([{
      operationId: 'visitor-edit',
      operation: 'item.transform',
      payload: { itemId: 'item-1', positionX: 0.6, positionY: 0.5, rotation: 0, scale: 1 },
    }])).resolves.toBe('forbidden');
    act(() => renderer.unmount());
  });

  it('does not carry an owner role across an account switch while the next lookup is pending', async () => {
    api.fetchMoodboardDetail.mockResolvedValue({ ...makeBoard('public-board'), isPublic: true });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<PublicBoardProbe />); });
    await act(async () => {});
    expect(hook.canEdit).toBe(true);

    let resolveVisitor!: (board: Moodboard) => void;
    api.fetchMoodboardDetail.mockReturnValueOnce(new Promise<Moodboard>((resolve) => { resolveVisitor = resolve; }));
    storeState.currentUser = { id: 'visitor-2', username: 'visitor' };
    await act(async () => { renderer.update(<PublicBoardProbe />); });
    expect(hook.permissionsReady).toBe(false);
    expect(hook.canEdit).toBe(false);
    await act(async () => { resolveVisitor({ ...makeBoard('public-board'), creatorId: 'owner-1', viewerRole: null, isPublic: true }); });
    expect(hook.permissionsReady).toBe(true);
    expect(hook.canEdit).toBe(false);
    act(() => renderer.unmount());
  });
});

describe('retry and relaunch carry one dedupe slot', () => {
  it('three retries send the same creationKey — one board, resolved once', async () => {
    const committed = makeBoard('board-1');
    // Attempts 1–2: response lost, nothing committed yet (server never saw
    // it or the commit arrived after the lookup). Attempt 3: the server
    // replays the originally committed board under the same key.
    api.createMoodboard
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValue(committed);
    api.fetchMoodboardByCreationKey.mockResolvedValue(null);

    const r1 = await mountEditor();
    expect(hook.error).toBe('hooks.loadError');
    act(() => { r1.unmount(); });

    const r2 = await mountEditor();
    act(() => { r2.unmount(); });

    const r3 = await mountEditor();

    expect(api.createMoodboard).toHaveBeenCalledTimes(3);
    const keys = sentKeys();
    expect(keys[0]).toBe(keys[1]);
    expect(keys[1]).toBe(keys[2]);
    expect(keys[0]).toMatch(/^mbcreate_/);

    // One board adopted; the session resolved against it.
    expect(hook.moodboard?.id).toBe('board-1');
    expect(sessionRecord()).toEqual({ key: keys[0], boardId: 'board-1' });
    act(() => { r3.unmount(); });
  });

  it('a resolved session rotates — a fresh editor mount sends a new key', async () => {
    api.createMoodboard.mockResolvedValue(makeBoard('board-1'));

    const r1 = await mountEditor();
    expect(hook.moodboard?.id).toBe('board-1');
    const firstKey = sentKeys()[0]!;
    act(() => { r1.unmount(); });

    // A genuinely new authoring session must NOT replay the board it just
    // created — the resolved record + spent set both force rotation.
    api.createMoodboard.mockResolvedValue(makeBoard('board-2'));
    const r2 = await mountEditor();
    expect(sentKeys()[1]).not.toBe(firstKey);
    expect(hook.moodboard?.id).toBe('board-2');
    act(() => { r2.unmount(); });
  });

  it('creation identity is scoped per account — a sign-in cannot inherit a pending key', async () => {
    api.createMoodboard.mockRejectedValue(new Error('offline'));
    api.fetchMoodboardByCreationKey.mockResolvedValue(null);

    const r1 = await mountEditor();
    const guestlessKey = sentKeys()[0]!;
    act(() => { r1.unmount(); });

    // Account switch: user-2 begins with its own unresolved key — never
    // user-1's pending creation identity.
    storeState.currentUser = { id: 'user-2', username: 'other' };
    const r2 = await mountEditor();
    expect(sentKeys()[1]).not.toBe(guestlessKey);
    expect(storage.map.has(SESSION_KEY('user-2'))).toBe(true);
    act(() => { r2.unmount(); });
  });
});
