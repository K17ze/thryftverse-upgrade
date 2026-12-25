import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { fetchCatalogueFacets } from '../services/catalogueFacetsApi';
import { searchListingsFromApi } from '../services/feedApi';
import { useCatalogueFilterFacets } from '../hooks/filters/useCatalogueFilterFacets';

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ fetchJson: api.fetchJson }));

const facetResponse = (brand: string, count: number) => ({
  ok: true,
  scope: 'filtered_catalogue',
  countMeaning: 'all_other_supported_filters',
  groups: {
    // The COMPLETE six-group shape the server states (migration 418 added
    // colours/materials; the category wave added the department group) —
    // the schema parses what the server states, so a stale fixture fails
    // the parse instead of silently dropping a group.
    category: { options: [], matchLeg: 'primary', truncated: false },
    brands: { options: [{ value: brand, label: brand.trim(), count }], matchLeg: 'primary', truncated: false },
    sizes: { options: [], matchLeg: 'primary', truncated: false },
    conditions: { options: [{ value: 'good', label: 'good', count: 53 }], matchLeg: 'primary', truncated: false },
    colours: { options: [], matchLeg: 'primary', truncated: false },
    materials: { options: [], matchLeg: 'primary', truncated: false },
  },
});

describe('native catalogue refinements', () => {
  it('sends the same exact facet values and constraints as the item search', async () => {
    api.fetchJson.mockReset();
    api.fetchJson.mockResolvedValueOnce(facetResponse(' Levi, Strauss ', 12))
      .mockResolvedValueOnce({ ok: true, items: [], total: 53 });
    const filters = {
      brands: [' Levi, Strauss ', 'A% Brand'],
      sizes: ['Small, Tall'],
      condition: 'good',
      priceMin: 0,
      priceMax: 100,
      acceptsOffers: true,
      minSellerRating: 0,
    };
    const controller = new AbortController();
    const catalogue = await fetchCatalogueFacets({ query: 'coats', ...filters }, controller.signal);
    const search = await searchListingsFromApi('coats', filters);
    const [facetsUrl, searchUrl] = api.fetchJson.mock.calls.map(([path]) => new URL(String(path), 'https://api.test'));
    expect(facetsUrl.pathname).toBe('/search/facets');
    expect(searchUrl.pathname).toBe('/search/listings');
    for (const key of ['q', 'condition', 'priceMin', 'priceMax', 'acceptsOffers', 'minSellerRating', 'facetEncoding', 'brands', 'sizes']) {
      expect(facetsUrl.searchParams.get(key), key).toBe(searchUrl.searchParams.get(key));
    }
    expect(facetsUrl.searchParams.get('brands')?.split(',').map(decodeURIComponent)).toEqual(filters.brands);
    expect(facetsUrl.searchParams.get('sizes')?.split(',').map(decodeURIComponent)).toEqual(filters.sizes);
    expect(api.fetchJson.mock.calls[0][2]).toEqual({ signal: controller.signal });
    expect(catalogue.groups.brands.options[0]).toEqual({ value: filters.brands[0], label: 'Levi, Strauss', count: 12 });
    // The conditions group rides the same schema — the live condition counts
    // the filter sheet's Condition section reads in live search mode.
    expect(catalogue.groups.conditions.options[0]).toEqual({ value: 'good', label: 'good', count: 53 });
    expect(search.total).toBe(53);
  });

  it('rejects a malformed count instead of showing an available option as zero', async () => {
    api.fetchJson.mockReset();
    api.fetchJson.mockResolvedValueOnce(facetResponse('Test', -1));
    await expect(fetchCatalogueFacets({ query: 'coats' })).rejects.toThrow();
  });

  it('discards previous counts immediately when the draft changes', async () => {
    api.fetchJson.mockReset();
    api.fetchJson.mockResolvedValueOnce(facetResponse('First', 9));
    let complete!: (value: ReturnType<typeof facetResponse>) => void;
    api.fetchJson.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    vi.useFakeTimers();
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    let state!: ReturnType<typeof useCatalogueFilterFacets>;
    function Probe({ brands }: { brands: string[] }) {
      state = useCatalogueFilterFacets({ query: 'coats', brands }, true);
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    const render = (brands: string[]) => (
      <QueryClientProvider client={client}><Probe brands={brands} /></QueryClientProvider>
    );
    try {
      await act(async () => { renderer = TestRenderer.create(render([])); });
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      expect(state.data?.groups.brands.options[0].count).toBe(9);
      expect(state.data?.groups.conditions.options[0].count).toBe(53);
      await act(async () => renderer.update(render(['Other'])));
      expect(state.data).toBeUndefined();
      expect(state.loading).toBe(true);
      expect(state.groups?.brands.options[0].value).toBe('First');
      expect(api.fetchJson).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(190); });
      expect(api.fetchJson).toHaveBeenCalledTimes(2);
      expect(state.data).toBeUndefined();
      expect(state.groups?.brands.options[0].value).toBe('First');
      await act(async () => complete(facetResponse('Other', 4)));
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      expect(state.data?.groups.brands.options[0].count).toBe(4);
    } finally {
      if (renderer) await act(async () => renderer.unmount());
      client.clear();
      vi.useRealTimers();
    }
  });
});
