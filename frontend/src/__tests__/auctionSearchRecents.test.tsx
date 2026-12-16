/**
 * Auction search recents — account scoping, live invalidation and the
 * recording policy (search-department wave, item 3).
 *
 * The defect this pins: the auction overlay's recents lived under ONE
 * global AsyncStorage key, so account B on a shared device read account
 * A's auction searches, a Settings clear never touched them, and a mounted
 * overlay never learned about a clear until it remounted. The hook now
 * reads/writes through the canonical scoped searchHistory store, subscribes
 * to its invalidation channel, removes the orphaned pre-scoping key, and
 * records settled queries the way the canonical store does — zero-result
 * searches included (a failed request records nothing).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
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

const h = vi.hoisted(() => ({
  listAuctions: vi.fn(),
}));
vi.mock('../services/marketApi', () => ({
  listAuctions: (...args: unknown[]) => h.listAuctions(...args),
}));

import { useAuctionSearch } from '../hooks/auction/useAuctionSearch';
import {
  recordRecentAuctionSearch,
  clearRecentAuctionSearches,
} from '../services/searchHistory';
import { useStore } from '../store/useStore';
import { DEFAULT_BROWSE_STATE } from '../utils/auctionHomeLogic';

const AUCTION_KEY = (scope: string) => `@thryftverse_recent_auction_searches:${scope}`;
const LEGACY_KEY = '@thryftverse_recent_auction_searches';

const hookRef: { current: ReturnType<typeof useAuctionSearch> | null } = { current: null };
function Probe() {
  hookRef.current = useAuctionSearch({ browseState: DEFAULT_BROWSE_STATE });
  return null;
}

function mountProbe() {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<Probe />);
  });
  return { ref: hookRef, renderer };
}

/** Let mount effects (scoped load + subscription) and pending promises settle. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

beforeEach(() => {
  storage.map.clear();
  storage.getItem.mockClear();
  storage.setItem.mockClear();
  storage.removeItem.mockClear();
  storage.removeItem.mockImplementation((key: string) => {
    storage.map.delete(key);
    return Promise.resolve();
  });
  h.listAuctions.mockReset();
  h.listAuctions.mockResolvedValue({ items: [], nextCursor: null, serverNow: new Date().toISOString() });
  useStore.setState({ currentUser: null });
});

describe('auction recents are account-scoped', () => {
  it("loads the signed-in identity's recents — never another account's", async () => {
    await recordRecentAuctionSearch('air max', 'user-a');
    await recordRecentAuctionSearch('jordan 4', 'user-b');

    useStore.setState({ currentUser: { id: 'user-a' } as never });
    const { ref, renderer } = mountProbe();
    await settle();
    expect(ref.current!.recentSearches).toEqual(['air max']);

    // Account switch: the overlay re-reads under the new identity — A's
    // searches are never shown to B on a shared device.
    useStore.setState({ currentUser: { id: 'user-b' } as never });
    await act(async () => {
      renderer.update(<Probe />);
    });
    await settle();
    expect(ref.current!.recentSearches).toEqual(['jordan 4']);

    act(() => renderer.unmount());
  });

  it('a guest session reads the guest scope', async () => {
    await recordRecentAuctionSearch('dunks', undefined);

    const { ref, renderer } = mountProbe();
    await settle();
    expect(ref.current!.recentSearches).toEqual(['dunks']);

    act(() => renderer.unmount());
  });

  it('removes the orphaned pre-scoping global key on first scoped read', async () => {
    storage.map.set(LEGACY_KEY, JSON.stringify(['legacy leak']));
    useStore.setState({ currentUser: { id: 'user-a' } as never });

    const { ref, renderer } = mountProbe();
    await settle();

    expect(storage.removeItem).toHaveBeenCalledWith(LEGACY_KEY);
    expect(storage.map.has(LEGACY_KEY)).toBe(false);
    // The scoped read is unaffected by the cleanup.
    expect(ref.current!.recentSearches).toEqual([]);

    act(() => renderer.unmount());
  });
});

describe('auction recents update live (subscription invalidation)', () => {
  it('a clear from another surface (Settings) empties the mounted overlay', async () => {
    await recordRecentAuctionSearch('air max', 'user-a');
    useStore.setState({ currentUser: { id: 'user-a' } as never });
    const { ref, renderer } = mountProbe();
    await settle();
    expect(ref.current!.recentSearches).toEqual(['air max']);

    // The Settings action's store call — the mounted hook must reflect it
    // without a remount.
    await act(async () => {
      await clearRecentAuctionSearches('user-a');
    });
    await settle();
    expect(ref.current!.recentSearches).toEqual([]);

    act(() => renderer.unmount());
  });

  it('a write from another surface appears in the mounted overlay', async () => {
    useStore.setState({ currentUser: { id: 'user-a' } as never });
    const { ref, renderer } = mountProbe();
    await settle();

    await act(async () => {
      await recordRecentAuctionSearch('cortez', 'user-a');
    });
    await settle();
    expect(ref.current!.recentSearches).toEqual(['cortez']);

    act(() => renderer.unmount());
  });

  it("the overlay's own clear empties the scoped store and the list", async () => {
    await recordRecentAuctionSearch('air max', 'user-a');
    useStore.setState({ currentUser: { id: 'user-a' } as never });
    const { ref, renderer } = mountProbe();
    await settle();

    await act(async () => {
      ref.current!.clearRecentSearches();
    });
    await settle();
    expect(ref.current!.recentSearches).toEqual([]);
    expect(storage.map.has(AUCTION_KEY('user-a'))).toBe(false);

    act(() => renderer.unmount());
  });
});

describe('auction recents recording policy', () => {
  it('records a settled query that returned zero results', async () => {
    useStore.setState({ currentUser: { id: 'user-a' } as never });
    const { ref, renderer } = mountProbe();
    await settle();

    act(() => {
      ref.current!.handleSearchChange('nonexistent sneaker');
    });
    // Past the 400ms trailing-edge debounce the fetch resolves with an
    // empty window (the default mock) — the query still records.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });

    expect(h.listAuctions).toHaveBeenCalled();
    expect(ref.current!.searchState.status).toBe('empty');
    // The canonical policy records a committed query regardless of
    // outcome — a zero-result search is still a search the user made.
    expect(ref.current!.recentSearches).toEqual(['nonexistent sneaker']);
    expect(storage.map.has(AUCTION_KEY('user-a'))).toBe(true);

    act(() => renderer.unmount());
  });

  it('records a settled query that returned results', async () => {
    h.listAuctions.mockResolvedValue({
      items: [
        {
          id: 'auc_1',
          listingId: 'lst_1',
          title: 'Air Max 90',
          currentBidGbp: 40,
          bidCount: 2,
          endsAt: new Date(Date.now() + 3600_000).toISOString(),
          seller: { id: 'usr_1', username: 'sellerone' },
        },
      ],
      nextCursor: null,
      serverNow: new Date().toISOString(),
    });
    useStore.setState({ currentUser: { id: 'user-a' } as never });
    const { ref, renderer } = mountProbe();
    await settle();

    act(() => {
      ref.current!.handleSearchChange('air max');
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });

    expect(ref.current!.searchState.status).toBe('ready');
    expect(ref.current!.recentSearches).toEqual(['air max']);

    act(() => renderer.unmount());
  });

  it('a failed request records nothing — it never answered', async () => {
    h.listAuctions.mockRejectedValue(new Error('offline'));
    useStore.setState({ currentUser: { id: 'user-a' } as never });
    const { ref, renderer } = mountProbe();
    await settle();

    act(() => {
      ref.current!.handleSearchChange('air max');
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });

    expect(ref.current!.searchState.status).toBe('error');
    expect(ref.current!.recentSearches).toEqual([]);
    expect(storage.map.has(AUCTION_KEY('user-a'))).toBe(false);

    act(() => renderer.unmount());
  });
});