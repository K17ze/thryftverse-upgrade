import { describe, expect, it } from 'vitest';

import type { TaxonomyNode } from '../contracts/taxonomy';
import { buildCategoryIndex, categoryDisplayName } from '../utils/categoryTree';

/**
 * What a seller is told their own item is filed under.
 *
 * The category index and the seller's analytics both label a listing by the row it was filed
 * under. The row is stored as an id; the name the seller picked is what they remember choosing.
 * Display names are not unique in this taxonomy — "Shoes" and "Clothing" exist under Women, Men
 * and Kids — and rows written before the taxonomy was addressable carry the name itself rather
 * than an id. Those three cases decide whether a seller reads "Women" or "women-shoes" or a name
 * that belongs to somebody else's section, so they are pinned here rather than left to whichever
 * caller noticed the problem first.
 */
const ROWS: TaxonomyNode[] = [
  { id: 'women', name: 'Women', displayKey: 'women', type: 'category', parentId: null, sortOrder: 0 },
  { id: 'women-shoes', name: 'Shoes', displayKey: 'women-shoes', type: 'category', parentId: 'women', sortOrder: 1 },
  { id: 'women-tops', name: 'Tops', displayKey: 'women-tops', type: 'category', parentId: 'women', sortOrder: 2 },
  { id: 'men', name: 'Men', displayKey: 'men', type: 'category', parentId: null, sortOrder: 3 },
  { id: 'men-shoes', name: 'Shoes', displayKey: 'men-shoes', type: 'category', parentId: 'men', sortOrder: 1 },
];
const index = buildCategoryIndex(ROWS);

describe('categoryDisplayName', () => {
  it('names a listing by the row its category id points at', () => {
    expect(categoryDisplayName(index, 'women')).toBe('Women');
    expect(categoryDisplayName(index, 'women-tops')).toBe('Tops');
  });

  it('qualifies a name the taxonomy shares, so two filings never read alike', () => {
    // "Shoes" under Women and "Shoes" under Men are both correct names and both wrong answers on
    // their own: in one seller's portfolio they are different sections.
    expect(categoryDisplayName(index, 'women-shoes')).toBe('Women · Shoes');
    expect(categoryDisplayName(index, 'men-shoes')).toBe('Men · Shoes');
  });

  it('resolves a row stored as a display name to the same label its id gives', () => {
    expect(categoryDisplayName(index, 'Tops')).toBe('Tops');
    expect(categoryDisplayName(index, 'Shoes')).toBe('Women · Shoes');
  });

  it('shows a token the taxonomy does not carry exactly as it was stored', () => {
    // A renamed or retired section is still the row the listing says it is. Inventing a name for it
    // would be the same lie as inventing a category.
    expect(categoryDisplayName(index, 'vintage-archives')).toBe('vintage-archives');
  });

  it('names nothing for a listing that has no category', () => {
    expect(categoryDisplayName(index, null)).toBeNull();
    expect(categoryDisplayName(index, '   ')).toBeNull();
    expect(categoryDisplayName(index, undefined, undefined)).toBeNull();
  });

  it('reads the filing from whichever column carries it', () => {
    // `category` and `subcategory` are both possible homes, and which one holds a row depends on
    // how deep the item was filed.
    expect(categoryDisplayName(index, 'retired-root-id', 'men-shoes')).toBe('Men · Shoes');
  });
});
