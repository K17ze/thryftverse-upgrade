/**
 * Discovery request contract — the seller-rating floor must ride the same
 * GET /search/listings request as every other applied facet.
 *
 * This is the path where the backend capability is fully live today: the
 * request schema accepts `minSellerRating` (0–5, empty = no floor), the SQL
 * predicate excludes unrated sellers even at 0, and the response carries the
 * seller standing. The hook, the active-filter badge and clear-all must all
 * agree that the floor is one applied dimension.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BROWSE_FILTERS } from '../store/browseFilterContexts';
import { useDiscoverySearch } from '../hooks/discovery/useDiscoverySearch';

const mocks = vi.hoisted(() => ({
  fetchJson: vi.fn(),
  searchListings: vi.fn(),
  updateBrowseFilters: vi.fn(),
  activateBrowseContext: vi.fn(),
  state: {} as {
    currentUser: { id: string } | null;
    browseContextKey: string;
    browseFiltersByContext: Record<string, typeof DEFAULT_BROWSE_FILTERS>;
    browseFilters: typeof DEFAULT_BROWSE_FILTERS;
    updateBrowseFiltersForContext: ReturnType<typeof vi.fn>;
    activateBrowseContext: ReturnType<typeof vi.fn>;
  },
}));

vi.mock('../lib/apiClient', () => ({
  fetchJson: (...args: unknown[]) => mocks.fetchJson(...args),
}));
vi.mock('../services/feedApi', () => ({
  searchListingsFromApi: (...args: unknown[]) => mocks.searchListings(...args),
}));
vi.mock('../services/profileApi', () => ({
  searchUsers: vi.fn(async () => []),
  searchUsersPage: vi.fn(async () => ({ items: [], nextCursor: null })),
  USER_SEARCH_PAGE_LIMIT: 20,
}));
vi.mock('../services/searchHistory', () => ({
  recordRecentSearch: vi.fn(async () => undefined),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), selection: vi.fn(), success: vi.fn() }),
}));
vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state);
  useStore.getState = () => mocks.state;
  return { useStore };
});

const DEBOUNCE_MS = 180;

let latest!: ReturnType<typeof useDiscoverySearch>;
function Probe() {
  latest = useDiscoverySearch();
  return null;
}

const mount = async () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Probe />);
  });
  return renderer;
};

beforeEach(() => {
  vi.useFakeTimers();
  mocks.fetchJson.mockReset();
  mocks.searchListings.mockReset();
  mocks.searchListings.mockResolvedValue({ items: [] });
  mocks.updateBrowseFilters.mockReset();
  mocks.activateBrowseContext.mockReset();
  mocks.state = {
    currentUser: { id: 'user-1' },
    browseContextKey: 'discovery',
    browseFiltersByContext: {},
    browseFilters: { ...DEFAULT_BROWSE_FILTERS, minSellerRating: 4.8 },
    updateBrowseFiltersForContext: mocks.updateBrowseFilters,
    activateBrowseContext: mocks.activateBrowseContext,
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useDiscoverySearch — seller-rating floor request', () => {
  it('sends the floor on the item search request', async () => {
    const renderer = await mount();
    act(() => latest.setQuery('boots'));
    await act(async () => {
      vi.advanceTimersByTime(DEBOUNCE_MS + 20);
    });

    expect(mocks.searchListings).toHaveBeenCalledTimes(1);
    expect(mocks.searchListings.mock.calls[0][0]).toBe('boots');
    expect(mocks.searchListings.mock.calls[0][1]).toEqual(
      expect.objectContaining({ minSellerRating: 4.8 }),
    );
    await act(async () => renderer.unmount());
  });

  it('counts the floor as one applied filter and clears it with the rest', async () => {
    const renderer = await mount();
    expect(latest.activeSearchFilterCount).toBe(1);

    act(() => latest.clearSearchFilters());
    expect(mocks.updateBrowseFilters).toHaveBeenCalledWith(
      'discovery',
      expect.objectContaining({ minSellerRating: null }),
    );

    act(() => latest.removeSearchFilter('rating'));
    expect(mocks.updateBrowseFilters).toHaveBeenLastCalledWith('discovery', { minSellerRating: null });
    await act(async () => renderer.unmount());
  });
});

describe('searchListingsFromApi — minSellerRating wire serialization', () => {
  const calledParams = () => {
    const url = String(mocks.fetchJson.mock.calls[0]?.[0] ?? '');
    return new URL(`https://api.test/${url.replace(/^\//, '')}`).searchParams;
  };

  it('serializes the real numeric floor', async () => {
    mocks.fetchJson.mockResolvedValue({ ok: true, items: [] });
    const { searchListingsFromApi } = await vi.importActual<typeof import('../services/feedApi')>(
      '../services/feedApi',
    );
    await searchListingsFromApi('boots', { minSellerRating: 4.8 });
    expect(calledParams().get('minSellerRating')).toBe('4.8');
  });

  it('omits the key entirely when no floor is set', async () => {
    mocks.fetchJson.mockResolvedValue({ ok: true, items: [] });
    const { searchListingsFromApi } = await vi.importActual<typeof import('../services/feedApi')>(
      '../services/feedApi',
    );
    await searchListingsFromApi('boots', {});
    expect(calledParams().get('minSellerRating')).toBeNull();
  });
});
