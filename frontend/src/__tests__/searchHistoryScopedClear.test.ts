/**
 * Scoped recent-search clearing — task T3 (R5).
 *
 * Pins the contract the Settings "Clear search history" action and mounted
 * recents consumers rely on:
 *
 *   - clearRecentSearches is identity-scoped: account A's key is removed
 *     while account B's — and the guest key — stay untouched.
 *   - The result is observable: a rejected storage delete resolves `false`
 *     (never `true`), so callers cannot announce success for surviving
 *     history — and the failed delete emits NO change notification.
 *   - subscribeRecentSearches delivers the changed scope to mounted
 *     consumers on successful writes (record + clear), supports
 *     unsubscribe, and isolates a throwing listener from the rest.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory AsyncStorage: setItem/getItem/removeItem backed by one Map so
// the scoped-key behaviour under test is real, not asserted against mocks.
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

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: storage,
}));

import {
  clearRecentSearches,
  loadRecentSearchStrings,
  recordRecentSearch,
  subscribeRecentSearches,
} from '../services/searchHistory';

const KEY = (scope: string) => `@thryftverse_recent_searches:${scope}`;

beforeEach(() => {
  storage.map.clear();
  storage.getItem.mockClear();
  storage.setItem.mockClear();
  storage.removeItem.mockClear();
  storage.removeItem.mockImplementation((key: string) => {
    storage.map.delete(key);
    return Promise.resolve();
  });
});

describe('scoped clearing', () => {
  it('clears only the active identity — account B and guest are untouched', async () => {
    await recordRecentSearch('nike', 'user-a');
    await recordRecentSearch('vintage', 'user-b');
    await recordRecentSearch('guest-query', undefined);

    const cleared = await clearRecentSearches('user-a');

    expect(cleared).toBe(true);
    expect(storage.removeItem).toHaveBeenCalledWith(KEY('user-a'));
    // A is empty; B and guest survive verbatim.
    expect(await loadRecentSearchStrings('user-a')).toEqual([]);
    expect(await loadRecentSearchStrings('user-b')).toEqual(['vintage']);
    expect(await loadRecentSearchStrings(undefined)).toEqual(['guest-query']);
  });

  it('resolves the guest scope when no user id is given', async () => {
    await recordRecentSearch('anon', undefined);
    const cleared = await clearRecentSearches(undefined);
    expect(cleared).toBe(true);
    expect(storage.removeItem).toHaveBeenCalledWith(KEY('guest'));
    expect(await loadRecentSearchStrings(undefined)).toEqual([]);
  });
});

describe('observable result', () => {
  it('a rejected storage delete resolves false and notifies nothing', async () => {
    await recordRecentSearch('nike', 'user-a');
    const listener = vi.fn();
    const unsubscribe = subscribeRecentSearches(listener);
    listener.mockClear();

    storage.removeItem.mockRejectedValueOnce(new Error('storage unavailable'));
    const cleared = await clearRecentSearches('user-a');

    expect(cleared).toBe(false);
    // The stored list survived — and no consumer was told otherwise.
    expect(await loadRecentSearchStrings('user-a')).toEqual(['nike']);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('a successful clear resolves true and notifies the cleared scope', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRecentSearches(listener);

    await clearRecentSearches('user-a');

    expect(listener).toHaveBeenCalledWith('user-a');
    unsubscribe();
  });
});

describe('change notifications', () => {
  it('record and clear notify subscribers with the written scope', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRecentSearches(listener);

    await recordRecentSearch('nike', 'user-a');
    expect(listener).toHaveBeenLastCalledWith('user-a');

    await recordRecentSearch('anon');
    expect(listener).toHaveBeenLastCalledWith('guest');

    await clearRecentSearches('user-b');
    expect(listener).toHaveBeenLastCalledWith('user-b');
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
  });

  it('unsubscribe stops delivery', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRecentSearches(listener);
    unsubscribe();

    await recordRecentSearch('nike', 'user-a');
    expect(listener).not.toHaveBeenCalled();
  });

  it('a throwing listener cannot break the write or other consumers', async () => {
    const bad = vi.fn(() => {
      throw new Error('consumer crash');
    });
    const good = vi.fn();
    const unBad = subscribeRecentSearches(bad);
    const unGood = subscribeRecentSearches(good);

    // Must not reject even though a subscriber threw.
    await expect(recordRecentSearch('nike', 'user-a')).resolves.toHaveLength(1);
    expect(good).toHaveBeenCalledWith('user-a');

    unBad();
    unGood();
  });
});
