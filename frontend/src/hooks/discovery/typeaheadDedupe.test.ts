import { describe, expect, it } from 'vitest';
import { dedupeTypeaheadSuggestions, dedupeTypeaheadTerms } from './typeaheadDedupe';

describe('typeahead duplicate handling', () => {
  it('keeps the first recent/trending spelling and drops blank or repeated terms', () => {
    expect(dedupeTypeaheadTerms(['Nike', ' nike ', '', 'Vintage', 'VINTAGE']))
      .toEqual(['Nike', 'Vintage']);
  });

  it('keeps the first ranked suggestion for repeated text even when entity types differ', () => {
    const ranked = [
      { query: 'Bags', type: 'category', confidence: 0.9, source: 'curated' },
      { query: 'bags', type: 'style', confidence: 0.7, source: 'fuzzy' },
      { query: 'Shoes', type: 'category', confidence: 0.8, source: 'curated' },
    ] as const;
    expect(dedupeTypeaheadSuggestions(ranked)).toEqual([ranked[0], ranked[2]]);
  });

  it('keeps same-name category routes distinct and drops duplicate results for one route', () => {
    const ranked = [
      { query: 'Shoes', type: 'category', categoryId: 'women-shoes', confidence: 0.9, source: 'curated' },
      { query: 'Shoes', type: 'category', categoryId: 'women-shoes', confidence: 0.8, source: 'fuzzy' },
      { query: 'Shoes', type: 'category', categoryId: 'men-shoes', confidence: 0.7, source: 'curated' },
    ] as const;
    expect(dedupeTypeaheadSuggestions(ranked)).toEqual([ranked[0], ranked[2]]);
  });
});
