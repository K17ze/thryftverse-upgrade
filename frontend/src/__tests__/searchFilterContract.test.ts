import { describe, it, expect, vi, beforeEach } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * Search + filter contract tests — the serialized request is the contract,
 * so these assert the exact query string each surface sends and the exact
 * comparison a saved-search badge performs. A regression here is a control
 * that looks applied while the backend never sees it.
 */

// ── apiClient boundary ─────────────────────────────────────────────────────
const fetchJson = vi.fn();
vi.mock('../lib/apiClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('../lib/apiClient')>(),
  fetchJson: (...args: unknown[]) => fetchJson(...args),
}));

// ── useBrowseSavedSearch dependencies ──────────────────────────────────────
// Selector-driven store fake — the hook reads browseFilters, addSavedSearch
// and savedSearches through selectors, so a mutable state object answers
// each call the way the real store would.
const h = vi.hoisted(() => {
  const show = vi.fn();
  const addSavedSearch = vi.fn();
  const storeState: {
    browseFilters: Record<string, unknown>;
    savedSearches: Array<Record<string, any>>;
    addSavedSearch: typeof addSavedSearch;
    currentUser: { id: string } | null;
  } = {
    browseFilters: {},
    savedSearches: [],
    addSavedSearch,
    currentUser: { id: 'user-1' },
  };
  return { show, addSavedSearch, storeState };
});

vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (s: typeof h.storeState) => unknown) => selector(h.storeState);
  useStore.getState = () => h.storeState;
  return { useStore };
});

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: h.show }),
}));

import { searchListingsFromApi } from '../services/feedApi';
import { fetchFilteredListings } from '../services/listingsApi';
import {
  recordRecentSearch,
  loadRecentSearches,
  clearRecentSearches,
} from '../services/searchHistory';
import {
  contextualSortValues,
  isAuctionSortContext,
  isSortValueAllowedInContext,
} from '../components/filters/filterTypes';
import { useBrowseSavedSearch } from '../hooks/browse/useBrowseSavedSearch';
import { useBrowseListings } from '../hooks/browse/useBrowseListings';
import type { Listing } from '../domain/listing';
import type { BrowseFilterState } from '../store/useStore';
import { DEFAULT_BROWSE_FILTERS } from '../store/browseFilterContexts';
import type { DynamicSignalChip } from '../services/algorithmicSignalsService';

// ── AsyncStorage — in-memory backing over the setup mock ───────────────────
const storage = new Map<string, string>();
const mockGet = vi.mocked(AsyncStorage.getItem);
const mockSet = vi.mocked(AsyncStorage.setItem);
const mockRemove = vi.mocked(AsyncStorage.removeItem);

beforeEach(() => {
  storage.clear();
  fetchJson.mockReset();
  h.show.mockReset();
  h.addSavedSearch.mockReset().mockResolvedValue({ status: 'confirmed' });
  h.storeState.browseFilters = {
    sort: 'Recommended',
    brands: [],
    sizes: [],
    condition: 'Any',
    priceMin: null,
    priceMax: null,
    query: '',
  };
  h.storeState.savedSearches = [];
  mockGet.mockImplementation((key: string) => Promise.resolve(storage.get(key) ?? null));
  mockSet.mockImplementation((key: string, value: string) => {
    storage.set(key, value);
    return Promise.resolve();
  });
  mockRemove.mockImplementation((key: string) => {
    storage.delete(key);
    return Promise.resolve();
  });
});

const calledPath = () => String(fetchJson.mock.calls[0]?.[0] ?? '');
const calledParams = () => new URL(`https://api.test/${calledPath().replace(/^\//, '')}`).searchParams;

// ============================================================================
// GET /search/listings serialization (feedApi.searchListingsFromApi)
// ============================================================================
describe('searchListingsFromApi — request serialization', () => {
  beforeEach(() => {
    fetchJson.mockResolvedValue({ ok: true, items: [] });
  });

  it('serializes every supported filter into the query string', async () => {
    await searchListingsFromApi('vintage tee', {
      category: 'streetwear',
      condition: 'Like new',
      brands: ['Nike', 'Carhartt'],
      sizes: ['M', 'L'],
      priceMin: 10,
      priceMax: 80,
      sort: 'price_asc',
      page: 2,
      limit: 50 });

    const params = calledParams();
    expect(calledPath()).toMatch(/^\/search\/listings\?/);
    expect(params.get('q')).toBe('vintage tee');
    expect(params.get('brands')).toBe('Nike,Carhartt');
    expect(params.get('sizes')).toBe('M,L');
    expect(params.get('condition')).toBe('Like new');
    expect(params.get('priceMin')).toBe('10');
    expect(params.get('priceMax')).toBe('80');
    expect(params.get('sort')).toBe('price_asc');
    expect(params.get('page')).toBe('2');
    expect(params.get('limit')).toBe('50');
    expect(params.get('category')).toBe('streetwear');
  });

  it('honours ending_soon verbatim — auction-context sort reaches the backend', async () => {
    await searchListingsFromApi('watch', { sort: 'ending_soon' });
    expect(calledParams().get('sort')).toBe('ending_soon');
  });

  it('omits sort when it is the default and page when it is the first page', async () => {
    await searchListingsFromApi('jacket', { sort: 'relevance', page: 1 });
    const params = calledParams();
    expect(params.get('sort')).toBeNull();
    expect(params.get('page')).toBeNull();
  });

  it('returns an error result rather than throwing on transport failure', async () => {
    fetchJson.mockRejectedValue(new Error('network down'));
    const result = await searchListingsFromApi('boots', {});
    expect(result.items).toEqual([]);
    expect(result.error).toBeTruthy();
  });
});

// ============================================================================
// GET /listings serialization (listingsApi.fetchFilteredListings)
// ============================================================================
describe('fetchFilteredListings — request serialization', () => {
  beforeEach(() => {
    fetchJson.mockResolvedValue({ ok: true, listings: [], items: [] });
  });

  it('serializes query, category, price bounds, sort and cursor', async () => {
    await fetchFilteredListings({
      query: 'denim',
      category: 'men',
      subcategory: 'jackets',
      brands: ['Levis', 'Wrangler'],
      condition: 'Good',
      minPrice: 5,
      maxPrice: 60,
      sort: 'recommended',
      limit: 40,
      cursor: 'cur_9' });

    const params = calledParams();
    expect(calledPath()).toMatch(/^\/listings\?/);
    expect(params.get('q')).toBe('denim');
    expect(params.get('category')).toBe('men');
    expect(params.get('subcategory')).toBe('jackets');
    expect(params.get('brands')).toBe('Levis,Wrangler');
    expect(params.get('condition')).toBe('Good');
    expect(params.get('minPrice')).toBe('5');
    expect(params.get('maxPrice')).toBe('60');
    expect(params.get('sort')).toBe('recommended');
    expect(params.get('cursor')).toBe('cur_9');
  });

  it('passes ending_soon through to the backend sort param', async () => {
    await fetchFilteredListings({ sort: 'ending_soon' });
    expect(calledParams().get('sort')).toBe('ending_soon');
  });

  it('omits unset dimensions entirely', async () => {
    await fetchFilteredListings({ query: 'tee' });
    const params = calledParams();
    for (const key of ['category', 'brands', 'brand', 'size', 'sizes', 'condition', 'minPrice', 'maxPrice', 'sort', 'cursor']) {
      expect(params.get(key)).toBeNull();
    }
  });

  it('serializes multi-select sizes as encoded CSV for browse', async () => {
    await fetchFilteredListings({ sizes: ['M', 'UK 9'] });
    const params = calledParams();
    expect(params.get('facetEncoding')).toBe('uri');
    expect(params.get('sizes')?.split(',').map(decodeURIComponent)).toEqual(['M', 'UK 9']);
    expect(params.get('size')).toBeNull();
  });

  it('prefers the sizes CSV over the scalar size when both are passed', async () => {
    await fetchFilteredListings({ size: 'M', sizes: ['L', 'XL'] });
    const params = calledParams();
    expect(params.get('sizes')).toBe('L,XL');
    expect(params.get('size')).toBeNull();
  });
});

// ============================================================================
// Sort option vocabulary (filterTypes)
// ============================================================================
describe('contextual sort options', () => {
  it('hides Ending soon outside auction contexts', () => {
    expect(isAuctionSortContext('sneakers')).toBe(false);
    expect(contextualSortValues('sneakers')).not.toContain('Ending soon');
  });

  it('offers Ending soon for an auction category OR an auction query', () => {
    expect(isAuctionSortContext('auction-watches')).toBe(true);
    expect(isAuctionSortContext('search', 'auction watch')).toBe(true);
    expect(contextualSortValues('auction-watches')).toContain('Ending soon');
    expect(contextualSortValues('search', 'auction watch')).toContain('Ending soon');
  });

  // BrowseScreen and the stored sort preference both honour a persisted sort
  // only when the current context offers it. A sort saved from an auction
  // category must not survive into a fixed-price browse.
  it('rejects a context-invalid sort and accepts a context-valid one', () => {
    expect(isSortValueAllowedInContext('Price: Low to High', 'sneakers')).toBe(true);
    expect(isSortValueAllowedInContext('Ending soon', 'sneakers')).toBe(false);
    expect(isSortValueAllowedInContext('Ending soon', 'auction-watches')).toBe(true);
    expect(isSortValueAllowedInContext('Newest', 'search', 'auction watch')).toBe(true);
    expect(isSortValueAllowedInContext('Price: Newest first', 'sneakers')).toBe(false);
  });
});

// ============================================================================
// Recent searches (searchHistory)
// ============================================================================
describe('recordRecentSearch — persistence contract', () => {
  it('deduplicates case-insensitively and keeps the newest casing', async () => {
    await recordRecentSearch('nike dunks', 'u1');
    const updated = await recordRecentSearch('Nike Dunks', 'u1');
    expect(updated.map((e) => e.query)).toEqual(['Nike Dunks']);
  });

  it('keeps newest first and caps the list at eight', async () => {
    for (let i = 0; i < 10; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await recordRecentSearch(`query-${i}`, 'u1');
    }
    const entries = await loadRecentSearches('u1');
    expect(entries).toHaveLength(8);
    expect(entries[0].query).toBe('query-9');
    expect(entries[entries.length - 1].query).toBe('query-2');
  });

  it('scopes history per user — a guest never sees a user\'s searches', async () => {
    await recordRecentSearch('private find', 'u1');
    expect(await loadRecentSearches('u1')).toHaveLength(1);
    expect(await loadRecentSearches()).toHaveLength(0);
  });

  it('reads legacy string[] entries without crashing', async () => {
    storage.set('@thryftverse_recent_searches:u1', JSON.stringify(['old search']));
    const entries = await loadRecentSearches('u1');
    expect(entries).toEqual([{ query: 'old search', searchedAt: 0 }]);
  });

  it('clears only the owning user\'s bucket', async () => {
    await recordRecentSearch('mine', 'u1');
    await recordRecentSearch('guest search');
    await clearRecentSearches('u1');
    expect(await loadRecentSearches('u1')).toHaveLength(0);
    expect(await loadRecentSearches()).toHaveLength(1);
  });
});

// ============================================================================
// Saved-search completeness (useBrowseSavedSearch)
// ============================================================================
function renderSavedSearchHook(options: { searchQuery?: string; categoryId: string; subcategory?: string }) {
  let captured: ReturnType<typeof useBrowseSavedSearch> | undefined;
  function Probe() {
    captured = useBrowseSavedSearch({
      ...options,
      searchQuery: options.searchQuery ?? '',
      browseFilters: { ...DEFAULT_BROWSE_FILTERS, ...h.storeState.browseFilters } as BrowseFilterState,
    });
    return null;
  }
  act(() => {
    TestRenderer.create(React.createElement(Probe));
  });
  return () => captured!;
}

const BASE_FILTERS = {
  sort: 'Newest',
  brands: ['Nike'],
  sizes: ['UK 9'],
  condition: 'Like new',
  priceMin: 20,
  priceMax: 100,
  query: '',
};

const matchingSaved = {
  query: '',
  filters: {
    brands: ['Nike'],
    sizes: ['UK 9'],
    condition: 'Like new',
    sort: 'Newest',
    minPrice: 20,
    maxPrice: 100,
    category: 'sneakers' },
  alertsEnabled: true,
  syncStatus: 'confirmed' };

describe('useBrowseSavedSearch — truthful saved state', () => {
  it('reports saved only when every dimension matches, including price', () => {
    h.storeState.browseFilters = { ...BASE_FILTERS };
    h.storeState.savedSearches = [{ id: 's1', createdAt: '', ...matchingSaved }];
    const read = renderSavedSearchHook({ categoryId: 'sneakers' });
    expect(read().isCurrentSaved).toBe(true);
  });

  it('is not saved when a stored search drops the price bounds', () => {
    h.storeState.browseFilters = { ...BASE_FILTERS };
    h.storeState.savedSearches = [{
      id: 's1', createdAt: '',
      ...matchingSaved,
      filters: { ...matchingSaved.filters, minPrice: undefined, maxPrice: undefined } }];
    const read = renderSavedSearchHook({ categoryId: 'sneakers' });
    expect(read().isCurrentSaved).toBe(false);
  });

  it('is not saved when only the sort differs', () => {
    h.storeState.browseFilters = { ...BASE_FILTERS, sort: 'Price: Low to High' };
    h.storeState.savedSearches = [{ id: 's1', createdAt: '', ...matchingSaved }];
    const read = renderSavedSearchHook({ categoryId: 'sneakers' });
    expect(read().isCurrentSaved).toBe(false);
  });

  it('persists the full selection — query, facets, sort, price and category', async () => {
    h.storeState.browseFilters = { ...BASE_FILTERS };
    const read = renderSavedSearchHook({ categoryId: 'sneakers' });
    await act(async () => {
      await read().handleSaveSearch();
    });
    expect(h.addSavedSearch).toHaveBeenCalledWith({
      query: '',
      filters: {
        brands: ['Nike'],
        sizes: ['UK 9'],
        condition: 'Like new',
        sort: 'Newest',
        minPrice: 20,
        maxPrice: 100,
        category: 'sneakers' },
      alertsEnabled: true });
    expect(h.show).toHaveBeenCalled();
  });

  it('saves Explore facets without introducing the page title as search text', async () => {
    h.storeState.browseFilters = { ...BASE_FILTERS };
    const read = renderSavedSearchHook({ categoryId: 'all' });
    expect(read().canSaveSearch).toBe(true);
    await act(async () => { await read().handleSaveSearch(); });
    expect(h.addSavedSearch).toHaveBeenCalledWith(expect.objectContaining({
      query: '',
      filters: expect.objectContaining({ brands: ['Nike'], category: undefined }),
    }));
  });

  it('declines a subcategory save that the alert matcher cannot replay', () => {
    h.storeState.browseFilters = { ...BASE_FILTERS };
    const read = renderSavedSearchHook({ categoryId: 'shoes', subcategory: 'sneakers' });
    expect(read().canSaveSearch).toBe(false);
  });

  it('keeps the unscoped category out of the payload', () => {
    h.storeState.browseFilters = { ...BASE_FILTERS };
    const read = renderSavedSearchHook({ searchQuery: 'boots', categoryId: 'search' });
    act(() => {
      read().handleSaveSearch();
    });
    expect(h.addSavedSearch.mock.calls[0][0].filters.category).toBeUndefined();
    expect(h.addSavedSearch.mock.calls[0][0].query).toBe('boots');
  });

  it('persists the offer and seller-rating facets', () => {
    h.storeState.browseFilters = { ...BASE_FILTERS, openToOffers: true, minSellerRating: 4.8 };
    const read = renderSavedSearchHook({ categoryId: 'sneakers' });
    act(() => {
      read().handleSaveSearch();
    });
    expect(h.addSavedSearch).toHaveBeenCalledWith({
      query: '',
      filters: {
        brands: ['Nike'],
        sizes: ['UK 9'],
        condition: 'Like new',
        sort: 'Newest',
        minPrice: 20,
        maxPrice: 100,
        openToOffers: true,
        minSellerRating: 4.8,
        category: 'sneakers' },
      alertsEnabled: true });
  });

  it('is not saved when the stored search carries a rating floor the current filters dropped', () => {
    h.storeState.browseFilters = { ...BASE_FILTERS };
    h.storeState.savedSearches = [{
      id: 's1', createdAt: '',
      ...matchingSaved,
      filters: { ...matchingSaved.filters, minSellerRating: 4.8 } }];
    const read = renderSavedSearchHook({ categoryId: 'sneakers' });
    expect(read().isCurrentSaved).toBe(false);
  });

  it('is saved when the stored search and current filters share the same rating floor', () => {
    h.storeState.browseFilters = { ...BASE_FILTERS, minSellerRating: 4.8 };
    h.storeState.savedSearches = [{
      id: 's1', createdAt: '',
      ...matchingSaved,
      filters: { ...matchingSaved.filters, minSellerRating: 4.8 } }];
    const read = renderSavedSearchHook({ categoryId: 'sneakers' });
    expect(read().isCurrentSaved).toBe(true);
  });

  it('is not saved when the offers facet differs', () => {
    h.storeState.browseFilters = { ...BASE_FILTERS, openToOffers: true };
    h.storeState.savedSearches = [{ id: 's1', createdAt: '', ...matchingSaved }];
    const read = renderSavedSearchHook({ categoryId: 'sneakers' });
    expect(read().isCurrentSaved).toBe(false);
  });
});

// ============================================================================
// Server-filtered pages (useBrowseListings)
// ============================================================================
const ALL_SIGNAL: DynamicSignalChip = {
  id: 'all', label: 'All', filterKey: 'all', kind: 'all', score: 0, isPersonalized: false };

const browseListing = (id: string, size: string | null): Listing => ({
  id,
  title: `Listing ${id}`,
  brand: 'Nike',
  size,
  condition: 'Good',
  price: 10,
  images: [],
  likes: 0,
  sellerId: 's1',
  category: 'men',
  description: '' });

const BROWSE_FILTERS = {
  query: '',
  sort: 'Recommended' as const,
  brands: [] as string[],
  sizes: [] as string[],
  // Declared colour/material (migration 418) — part of the complete
  // BrowseFilterState shape; empty = no constraint.
  colours: [] as string[],
  materials: [] as string[],
  condition: 'Any' as const,
  priceMin: null,
  priceMax: null,
  openToOffers: false,
  freeDelivery: false,
  minSellerRating: null,
};

function renderBrowseListingsHook(options: Parameters<typeof useBrowseListings>[0]) {
  let captured: ReturnType<typeof useBrowseListings> | undefined;
  function Probe() {
    captured = useBrowseListings(options);
    return null;
  }
  act(() => {
    TestRenderer.create(React.createElement(Probe));
  });
  return () => captured!;
}

describe('useBrowseListings — server-filtered pages', () => {
  it('never re-narrows a backend page on multi-select sizes', () => {
    // GET /listings now applies `sizes` as a CSV ANY-match before
    // pagination — a server-returned row outside the client's exact set
    // (e.g. an ILIKE-matched variant) is the server's truth and must not be
    // silently dropped, or every page after the first looks sparse.
    const read = renderBrowseListingsHook({
      listings: [],
      backendListings: [browseListing('l1', 'M'), browseListing('l2', 'XXL')],
      browseFilters: { ...BROWSE_FILTERS, sizes: ['M', 'L'] },
      categoryId: 'all',
      title: 'All',
      activeSignal: ALL_SIGNAL });

    expect(read().displayListings.map((l) => l.id)).toEqual(['l1', 'l2']);
  });

  it('still narrows the local fallback list — those rows were never server-filtered', () => {
    const read = renderBrowseListingsHook({
      listings: [browseListing('l1', 'M'), browseListing('l2', 'XXL')],
      backendListings: null,
      browseFilters: { ...BROWSE_FILTERS, sizes: ['M', 'L'] },
      categoryId: 'all',
      title: 'All',
      activeSignal: ALL_SIGNAL });

    expect(read().displayListings.map((l) => l.id)).toEqual(['l1']);
  });
});
