import { beforeEach, expect, it, vi } from 'vitest';

const fetchJson = vi.hoisted(() => vi.fn());
vi.mock('../lib/apiClient', () => ({ fetchJson }));
vi.mock('./searchHistory', () => ({
  loadRecentSearchStrings: vi.fn(async () => []),
  recordRecentSearch: vi.fn(async () => []),
}));

import { fetchAutocompleteSuggestions } from './searchAutocompleteApi';

beforeEach(() => fetchJson.mockReset());

it('keeps only authoritative taxonomy ids on category autocomplete results', async () => {
  fetchJson.mockResolvedValue({ suggestions: [
    { text: 'Women', type: 'category', categoryId: 'women', score: 90 },
    { text: 'Bags', type: 'category', categoryId: 'women-bags', score: 80 },
    { text: 'Shoes', type: 'category', categoryId: 'not-a-taxonomy-route', score: 70 },
    { text: 'Nike', type: 'brand', categoryId: 'women', score: 60 },
  ] });

  const result = await fetchAutocompleteSuggestions('ba');
  expect(result.suggestions[0]).toMatchObject({ query: 'Women', type: 'category', categoryId: 'women' });
  expect(result.suggestions[1]).toMatchObject({ query: 'Bags', type: 'category' });
  expect(result.suggestions[1]).not.toHaveProperty('categoryId');
  expect(result.suggestions[2]).toMatchObject({ query: 'Shoes', type: 'category' });
  expect(result.suggestions[2]).not.toHaveProperty('categoryId');
  expect(result.suggestions[3]).toMatchObject({ query: 'Nike', type: 'brand' });
  expect(result.suggestions[3]).not.toHaveProperty('categoryId');
});
