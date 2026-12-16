import { beforeEach, describe, expect, it, vi } from 'vitest';
const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ fetchJson }));
import { fetchSuggestions } from '../services/conversationalSearchApi';
import { fetchAutocompleteSuggestions } from '../services/searchAutocompleteApi';
beforeEach(() => fetchJson.mockReset());
describe('native authoritative conversational search starters', () => {
  it('preserves the backend label and submitted query in server order', async () => {
    const suggestion = { id: 's', label: 'Winter bags', query: 'Designer bags for winter', category: 'designer' };
    fetchJson.mockResolvedValueOnce({ ok: true, items: [suggestion, suggestion] });
    expect(await fetchSuggestions()).toEqual([suggestion]);
    expect(fetchJson).toHaveBeenCalledWith('/search/conversational/suggestions');
  });
  it('uses curated fallback when the server returns malformed suggestions', async () => {
    fetchJson.mockResolvedValueOnce({ ok: true, items: [{ query: 'Incomplete' }] });
    expect((await fetchSuggestions()).length).toBeGreaterThan(0);
  });
});

// ── Autocomplete suggestion-shape parity (term-shaped contract) ─────────────
// The backend /search/autocomplete route serves TERM-shaped suggestions
// only — keyword terms, brands and categories corroborated by active
// listings, never a full listing title (the Meilisearch adapter derives
// them from highlight markup + matched attribute values; the in-memory
// engine from its prefix trie). This file pins the client half of that
// contract: both the backend path and the offline fallback produce the
// one suggestion shape the typeahead renders.
describe('autocomplete suggestions are term-shaped on both paths', () => {
  it('maps backend term-shaped entries preserving text, type and score', async () => {
    fetchJson.mockResolvedValueOnce({
      ok: true,
      query: 'air',
      suggestions: [
        { text: 'air max', type: 'query', score: 12 },
        { text: 'Nike', type: 'brand', score: 10 },
        { text: 'Sneakers', type: 'category', score: 8 },
      ],
    });

    const result = await fetchAutocompleteSuggestions('air', undefined, 5);

    expect(result.isDemo).toBe(false);
    expect(result.query).toBe('air');
    expect(result.suggestions.map((s) => s.query)).toEqual(['air max', 'Nike', 'Sneakers']);
    // A keyword term renders in the search-glyph bucket; brand/category keep
    // their own buckets — the landing's glyph grammar stays truthful.
    expect(result.suggestions.map((s) => s.type)).toEqual(['style', 'brand', 'category']);
    expect(result.suggestions[0].confidence).toBeCloseTo(0.12);
    expect(result.suggestions[1].confidence).toBeCloseTo(0.1);
  });

  it('requests the endpoint with the trimmed query and clamped limit', async () => {
    fetchJson.mockResolvedValueOnce({ ok: true, query: 'nik', suggestions: [] });

    await fetchAutocompleteSuggestions('  nik  ', undefined, 99);

    const url = fetchJson.mock.calls[0][0] as string;
    expect(url).toContain('/search/autocomplete?');
    expect(url).toContain('q=nik');
    expect(url).toContain('limit=20');
  });

  it('normalises the legacy string[] shape', async () => {
    fetchJson.mockResolvedValueOnce({
      ok: true,
      query: 'vintage',
      suggestions: ['vintage', 'Vintage Denim'],
    });

    const result = await fetchAutocompleteSuggestions('vintage');

    expect(result.suggestions.map((s) => s.query)).toEqual(['vintage', 'Vintage Denim']);
    expect(result.suggestions.every((s) => s.type === 'style')).toBe(true);
  });

  it('falls back to the on-device term catalogue when the endpoint fails', async () => {
    fetchJson.mockRejectedValueOnce(new Error('offline'));

    const result = await fetchAutocompleteSuggestions('nik');

    // The fallback is the curated catalogue — term-shaped rows, honestly
    // flagged as local, never a dead list.
    expect(result.isDemo).toBe(true);
    expect(result.suggestions.length).toBeGreaterThan(0);
    expect(result.suggestions.some((s) => s.query === 'Nike' && s.type === 'brand')).toBe(true);
  });
});
