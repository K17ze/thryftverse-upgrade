/**
 * Settings "Clear search history" — task T3 (R5), action-level truth.
 *
 * The defect this pins: the action used to delete the WRONG AsyncStorage
 * key and always announce success while the scoped history survived. Now:
 *
 *   - The clear runs through the canonical service resolved on the
 *     call-time identity (`useStore.getState()`, not a captured render
 *     value) — the same scope searchHistory's readers use.
 *   - The success toast is gated on the observable storage result: a
 *     rejected delete shows the failure toast and never claims the
 *     history is gone.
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

const toast = vi.hoisted(() => ({ show: vi.fn() }));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: storage,
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => toast,
}));

// The contract under test is WHICH key reaches the toast, not the copy —
// echo the key so the assertion reads straight.
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key, i18n: {} }),
}));

vi.mock('../i18n', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  t: (key: string) => key,
}));

vi.mock('../services/authApi', () => ({
  logoutFromSession: vi.fn(() => Promise.resolve()),
}));
import { useSettingsActions, type UseSettingsActionsResult } from '../hooks/settings/useSettingsActions';
import {
  recordRecentSearch,
  loadRecentSearchStrings,
  recordRecentAuctionSearch,
  loadRecentAuctionSearchStrings,
} from '../services/searchHistory';
import { useStore } from '../store/useStore';

const KEY = (scope: string) => `@thryftverse_recent_searches:${scope}`;
const AUCTION_KEY = (scope: string) => `@thryftverse_recent_auction_searches:${scope}`;

function mountProbe() {
  const ref: { current: UseSettingsActionsResult | null } = { current: null };
  function Probe() {
    ref.current = useSettingsActions();
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<Probe />);
  });
  return { ref, renderer };
}

beforeEach(() => {
  storage.map.clear();
  storage.removeItem.mockClear();
  storage.removeItem.mockImplementation((key: string) => {
    storage.map.delete(key);
    return Promise.resolve();
  });
  toast.show.mockClear();
  useStore.setState({ currentUser: null });
});

describe('handleClearSearchHistory', () => {
  it('clears the signed-in identity scope and announces success', async () => {
    useStore.setState({ currentUser: { id: 'user-a' } as never });
    await recordRecentSearch('nike', 'user-a');
    await recordRecentSearch('vintage', 'user-b');

    const { ref, renderer } = mountProbe();
    await act(async () => {
      await ref.current!.handleClearSearchHistory();
    });

    expect(storage.removeItem).toHaveBeenCalledWith(KEY('user-a'));
    expect(await loadRecentSearchStrings('user-a')).toEqual([]);
    expect(await loadRecentSearchStrings('user-b')).toEqual(['vintage']);
    expect(toast.show).toHaveBeenCalledWith('toast.searchHistoryCleared', 'success');
    renderer.unmount();
  });

  it('a rejected storage delete reports failure — never success — and keeps the history', async () => {
    useStore.setState({ currentUser: { id: 'user-a' } as never });
    await recordRecentSearch('nike', 'user-a');

    const { ref, renderer } = mountProbe();
    storage.removeItem.mockRejectedValueOnce(new Error('storage unavailable'));
    await act(async () => {
      await ref.current!.handleClearSearchHistory();
    });

    expect(toast.show).toHaveBeenCalledWith('toast.searchHistoryClearFailed', 'error');
    expect(toast.show).not.toHaveBeenCalledWith('toast.searchHistoryCleared', 'success');
    // The stored list survived the failed delete.
    expect(await loadRecentSearchStrings('user-a')).toEqual(['nike']);
    renderer.unmount();
  });

  it('resolves the identity at call time, not at render time', async () => {
    const { ref, renderer } = mountProbe();
    // The account under the tap wins — not whoever was signed in when the
    // screen rendered.
    useStore.setState({ currentUser: { id: 'user-b' } as never });
    await act(async () => {
      await ref.current!.handleClearSearchHistory();
    });
    expect(storage.removeItem).toHaveBeenCalledWith(KEY('user-b'));
    renderer.unmount();
  });

  it('a signed-out session clears the guest scope', async () => {
    useStore.setState({ currentUser: null });
    const { ref, renderer } = mountProbe();
    await act(async () => {
      await ref.current!.handleClearSearchHistory();
    });
    expect(storage.removeItem).toHaveBeenCalledWith(KEY('guest'));
    renderer.unmount();
  });

  // The auction overlay keeps its own account-scoped recents store —
  // "clear search history" covers both, scoped to the same identity.
  it('empties the auction recents for the active identity too', async () => {
    useStore.setState({ currentUser: { id: 'user-a' } as never });
    await recordRecentSearch('nike', 'user-a');
    await recordRecentAuctionSearch('air max', 'user-a');
    await recordRecentAuctionSearch('jordan 4', 'user-b');

    const { ref, renderer } = mountProbe();
    await act(async () => {
      await ref.current!.handleClearSearchHistory();
    });

    expect(storage.removeItem).toHaveBeenCalledWith(KEY('user-a'));
    expect(storage.removeItem).toHaveBeenCalledWith(AUCTION_KEY('user-a'));
    expect(await loadRecentSearchStrings('user-a')).toEqual([]);
    expect(await loadRecentAuctionSearchStrings('user-a')).toEqual([]);
    // Account B's auction history survives — the clear is identity-scoped.
    expect(await loadRecentAuctionSearchStrings('user-b')).toEqual(['jordan 4']);
    expect(toast.show).toHaveBeenCalledWith('toast.searchHistoryCleared', 'success');
    renderer.unmount();
  });

  it('a failed auction-store delete reports failure — the history survives', async () => {
    useStore.setState({ currentUser: { id: 'user-a' } as never });
    await recordRecentAuctionSearch('air max', 'user-a');

    const { ref, renderer } = mountProbe();
    // The canonical delete succeeds; the auction delete is rejected.
    storage.removeItem.mockImplementationOnce((key: string) => {
      storage.map.delete(key);
      return Promise.resolve();
    });
    storage.removeItem.mockRejectedValueOnce(new Error('storage unavailable'));
    await act(async () => {
      await ref.current!.handleClearSearchHistory();
    });

    expect(toast.show).toHaveBeenCalledWith('toast.searchHistoryClearFailed', 'error');
    expect(toast.show).not.toHaveBeenCalledWith('toast.searchHistoryCleared', 'success');
    expect(await loadRecentAuctionSearchStrings('user-a')).toEqual(['air max']);
    renderer.unmount();
  });
});
