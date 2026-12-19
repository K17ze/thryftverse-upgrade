import { beforeEach, expect, it, vi } from 'vitest';

const fetchJson = vi.hoisted(() => vi.fn());
vi.mock('../lib/apiClient', () => ({ fetchJson }));
vi.mock('./searchHistory', () => ({
  loadRecentSearchStrings: vi.fn(async () => []),
  recordRecentSearch: vi.fn(async () => []),
}));

import { fetchAutocomplete, fetchAutocompleteSuggestions } from './searchAutocompleteApi';
import { TAXONOMY_SEED } from '../contracts/taxonomy';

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

// ── Wave 81 — the fallback catalogue's brand vocabulary ────────────────────
// The offline resilience catalogue used to hand-copy 18 brands; it now
// derives them from the taxonomy seed, so a brand the composer/import can
// pick is also a term the typeahead can suggest — and the suggestion can
// never be a spelling the write path would have to renormalise.

it('suggests taxonomy brands the old hand-copied list never carried', async () => {
  // 'Celine' and 'Fendi' are migration-413 brands — absent from the old
  // hardcoded 18. A prefix query must reach them as brand terms.
  const celine = await fetchAutocomplete('cel');
  expect(celine.suggestions.some((s) => s.query === 'Celine' && s.type === 'brand')).toBe(true);

  const fendi = await fetchAutocomplete('fen');
  expect(fendi.suggestions.some((s) => s.query === 'Fendi' && s.type === 'brand')).toBe(true);
});

it('keeps every canonical brand reachable and the picker tail out', async () => {
  // The whole vocabulary is offered (each brand's first letters resolve),
  // and 'Other' — the picker's tail row, not a brand buyers search for —
  // is not a suggestion term.
  const everyBrand = TAXONOMY_SEED.brands.filter((b) => b.id !== 'brand-other');
  for (const brand of everyBrand) {
    const result = await fetchAutocomplete(brand.name.slice(0, 3));
    expect(
      result.suggestions.some((s) => s.query === brand.name && s.type === 'brand'),
      `${brand.name} should be suggestable from its own prefix`,
    ).toBe(true);
  }
  const other = await fetchAutocomplete('other');
  expect(other.suggestions.some((s) => s.query === 'Other' && s.type === 'brand')).toBe(false);
});
