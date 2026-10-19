/**
 * Moodboard creation-session identity — task T3 (R4), client half.
 *
 * The editor's retry story lives or dies on key stability: every retry and
 * every relaunch must land in the same server-side dedupe slot until the
 * creation outcome is confirmed, and a confirmed session must rotate so
 * the next board doesn't replay the previous one.
 *
 *   - beginMoodboardCreation reuses the persisted unresolved key across
 *     calls (the relaunch-recovery path: process death between commit and
 *     resolution still replays to the same board).
 *   - markMoodboardCreationResolved stamps the resolved board id so the
 *     NEXT begin rotates — each authoring session maps to one board.
 *   - A resolved key is spent even if its stamp write failed (in-memory
 *     guard) — a remount can never replay a board it already adopted.
 *   - Keys are scoped per identity and corrupt records rotate rather than
 *     resurrect a stale key.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: vi.fn((key: string) => Promise.resolve(map.get(key) ?? null)),
    setItem: vi.fn((key: string, value: string) => {
      map.set(key, value);
      return Promise.resolve();
    }),
  };
});

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: storage,
}));

import {
  beginMoodboardCreation,
  markMoodboardCreationResolved,
} from '../services/moodboardCreationSession';

const KEY = (scope: string) => `@thryftverse_moodboard_creation:${scope}`;

beforeEach(() => {
  storage.map.clear();
  storage.getItem.mockClear();
  storage.setItem.mockClear();
  storage.setItem.mockImplementation((key: string, value: string) => {
    storage.map.set(key, value);
    return Promise.resolve();
  });
});

describe('key stability across retries and relaunches', () => {
  it('returns the same unresolved key on every begin — the retry slot', async () => {
    const first = await beginMoodboardCreation('user-a');
    // Simulated retry and simulated relaunch (fresh module state shares the
    // same persisted record) must resolve the identical key.
    expect(await beginMoodboardCreation('user-a')).toBe(first);
    expect(await beginMoodboardCreation('user-a')).toBe(first);
    expect(first).toMatch(/^mbcreate_/);
  });

  it('persists the unresolved record under the identity scope', async () => {
    const key = await beginMoodboardCreation('user-a');
    const raw = storage.map.get(KEY('user-a'));
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!)).toEqual({ key, boardId: null });
  });
});

describe('resolution rotates the key', () => {
  it('a resolved session mints a fresh key on the next begin', async () => {
    const first = await beginMoodboardCreation('user-a');
    await markMoodboardCreationResolved('user-a', first, 'board-1');

    // The stamp keeps the key + boardId so a later failure cannot
    // silently resurrect it as unresolved.
    expect(JSON.parse(storage.map.get(KEY('user-a'))!)).toEqual({
      key: first,
      boardId: 'board-1',
    });

    const second = await beginMoodboardCreation('user-a');
    expect(second).not.toBe(first);
  });

  it('a failed resolution-stamp write still rotates via the in-memory spent set', async () => {
    const first = await beginMoodboardCreation('user-a');
    storage.setItem.mockRejectedValueOnce(new Error('disk full'));
    await markMoodboardCreationResolved('user-a', first, 'board-1');

    const second = await beginMoodboardCreation('user-a');
    expect(second).not.toBe(first);
  });
});

describe('identity scoping and corrupt records', () => {
  it('account B never inherits account A pending key', async () => {
    const a = await beginMoodboardCreation('user-a');
    const b = await beginMoodboardCreation('user-b');
    expect(b).not.toBe(a);
    expect(JSON.parse(storage.map.get(KEY('user-b'))!).key).toBe(b);
  });

  it('a corrupt stored record rotates instead of trusting it', async () => {
    storage.map.set(KEY('user-a'), 'not-json{{{');
    const key = await beginMoodboardCreation('user-a');
    expect(key).toMatch(/^mbcreate_/);
    expect(JSON.parse(storage.map.get(KEY('user-a'))!).key).toBe(key);
  });
});
