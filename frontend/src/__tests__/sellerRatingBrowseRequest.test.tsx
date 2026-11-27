/**
 * Browse request contract — the seller-rating floor must ride the same
 * GET /listings request as every other applied facet.
 *
 * Two boundaries are asserted:
 *   1. the hook serialises the persisted floor into the request params, and
 *   2. `fetchFilteredListings` puts it on the wire as `minSellerRating=<n>`.
 *
 * `null` means "no floor": the key is omitted entirely rather than sent as 0,
 * because the server's predicate treats 0 as "rated sellers only" (unrated
 * sellers are excluded even at 0).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BROWSE_FILTERS } from '../store/browseFilterContexts';
import type { BrowseFilterState } from '../store/useStore';
import { useBrowseBackendListings } from '../hooks/browse/useBrowseBackendListings';

const mocks = vi.hoisted(() => ({
  fetchJson: vi.fn(),
  fetchFilteredListings: vi.fn(),
  state: {} as {
    browseFilters: BrowseFilterState;
    browseContextKey: string;
    updateBrowseFilters: ReturnType<typeof vi.fn>;
  },
}));

vi.mock('../lib/apiClient', () => ({
  fetchJson: (...args: unknown[]) => mocks.fetchJson(...args),
}));
vi.mock('../services/listingsApi', () => ({
  fetchFilteredListings: (...args: unknown[]) => mocks.fetchFilteredListings(...args),
}));
vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state);
  useStore.getState = () => mocks.state;
  return { useStore };
});

const timer = { current: null as ReturnType<typeof setTimeout> | null };

let current!: ReturnType<typeof useBrowseBackendListings>;
function Harness({ categoryId = 'all', searchQuery }: { categoryId?: string; searchQuery?: string } = {}) {
  current = useBrowseBackendListings({
    categoryId,
    contextKey: `browse:${categoryId}`,
    searchQuery,
    refreshTimerRef: timer,
  });
  return null;
}

const mount = async () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Harness />);
  });
  return renderer;
};

beforeEach(() => {
  mocks.fetchJson.mockReset();
  mocks.fetchFilteredListings.mockReset();
  mocks.fetchFilteredListings.mockResolvedValue({ listings: [], nextCursor: null });
  mocks.state = {
    browseFilters: { ...DEFAULT_BROWSE_FILTERS, minSellerRating: 4.8 },
    browseContextKey: 'browse:all',
    updateBrowseFilters: vi.fn(),
  };
});

describe('useBrowseBackendListings — seller-rating floor request', () => {
  it('sends the persisted floor with the rest of the backend filters', async () => {
    const renderer = await mount();
    expect(mocks.fetchFilteredListings).toHaveBeenCalledTimes(1);
    expect(mocks.fetchFilteredListings.mock.calls[0][0]).toEqual(
      expect.objectContaining({ minSellerRating: 4.8 }),
    );
    await act(async () => renderer.unmount());
  });

  it('treats a rating-only filter as a backend filter worth a request', async () => {
    mocks.state.browseFilters = { ...DEFAULT_BROWSE_FILTERS, minSellerRating: 4 };
    const renderer = await mount();
    expect(mocks.fetchFilteredListings).toHaveBeenCalledTimes(1);
    expect(mocks.fetchFilteredListings.mock.calls[0][0].minSellerRating).toBe(4);
    await act(async () => renderer.unmount());
  });

  it('omits the floor when none is selected', async () => {
    mocks.state.browseFilters = { ...DEFAULT_BROWSE_FILTERS };
    const renderer = await mount();
    // No backend-capable filter remains, so the local grid is authoritative
    // and no request is issued at all.
    expect(mocks.fetchFilteredListings).not.toHaveBeenCalled();
    expect(current.backendListings).toBeNull();
    await act(async () => renderer.unmount());
  });

  it('keeps the key absent from an otherwise-filtered request', async () => {
    mocks.state.browseFilters = { ...DEFAULT_BROWSE_FILTERS, brands: ['Nike'] };
    const renderer = await mount();
    expect(mocks.fetchFilteredListings).toHaveBeenCalledTimes(1);
    expect(mocks.fetchFilteredListings.mock.calls[0][0].minSellerRating).toBeUndefined();
    await act(async () => renderer.unmount());
  });
});

describe('useBrowseBackendListings — route-seeded search', () => {
  it('applies a new seed before requesting results and respects subsequent query clearing', async () => {
    mocks.state.browseContextKey = 'browse:search';
    mocks.state.browseFilters = { ...DEFAULT_BROWSE_FILTERS, brands: ['Nike'], query: 'stale' };
    mocks.state.updateBrowseFilters.mockImplementation((updates: Partial<BrowseFilterState>) => {
      mocks.state.browseFilters = { ...mocks.state.browseFilters, ...updates };
    });

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<Harness categoryId="search" searchQuery="  boots  " />);
    });
    await act(async () => {
      renderer.update(<Harness categoryId="search" searchQuery="  boots  " />);
    });
    expect(mocks.fetchFilteredListings).toHaveBeenCalledTimes(1);
    expect(mocks.fetchFilteredListings.mock.calls[0][0]).toMatchObject({ query: 'boots', brands: ['Nike'] });

    mocks.state.browseFilters = { ...mocks.state.browseFilters, query: '' };
    await act(async () => {
      renderer.update(<Harness categoryId="search" searchQuery="  boots  " />);
    });
    expect(mocks.state.updateBrowseFilters).toHaveBeenCalledTimes(1);
    expect(mocks.fetchFilteredListings).toHaveBeenCalledTimes(2);
    expect(mocks.fetchFilteredListings.mock.lastCall?.[0]).toMatchObject({ query: undefined, brands: ['Nike'] });

    await act(async () => {
      renderer.update(<Harness categoryId="search" searchQuery="coats" />);
    });
    await act(async () => {
      renderer.update(<Harness categoryId="search" searchQuery="coats" />);
    });
    expect(mocks.fetchFilteredListings).toHaveBeenCalledTimes(3);
    expect(mocks.fetchFilteredListings.mock.lastCall?.[0]).toMatchObject({ query: 'coats', brands: ['Nike'] });
    await act(async () => renderer.unmount());
  });
});

describe('fetchFilteredListings — minSellerRating wire serialization', () => {
  beforeEach(() => {
    mocks.fetchJson.mockResolvedValue({ items: [], nextCursor: null });
  });

  const calledParams = () => {
    const url = String(mocks.fetchJson.mock.calls[0]?.[0] ?? '');
    return new URL(`https://api.test/${url.replace(/^\//, '')}`).searchParams;
  };

  it('serializes the real numeric floor', async () => {
    const { fetchFilteredListings } = await vi.importActual<typeof import('../services/listingsApi')>(
      '../services/listingsApi',
    );
    await fetchFilteredListings({ query: 'denim', minSellerRating: 4.8 });
    expect(calledParams().get('minSellerRating')).toBe('4.8');
  });

  it('omits the key entirely when no floor is set', async () => {
    const { fetchFilteredListings } = await vi.importActual<typeof import('../services/listingsApi')>(
      '../services/listingsApi',
    );
    await fetchFilteredListings({ query: 'denim' });
    expect(calledParams().get('minSellerRating')).toBeNull();
  });
});
