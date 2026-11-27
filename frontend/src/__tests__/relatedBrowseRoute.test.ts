/**
 * PDP "More like this" deep link (buildRelatedBrowseParams).
 *
 * The grid shows a bounded preview (>=3 items, capped) because the PDP is a
 * single ScrollView; the reference pattern pairs that with a deep link into a
 * real, filter-matched browse. The link must carry the SAME scope the previewed
 * items came from — the backend builds `similar_style` from the listing's
 * category and `same_brand` from its brand — or "See all" would land on an
 * unrelated, unfiltered surface. These lock the scope contract.
 */
import { describe, it, expect } from 'vitest';
import { buildRelatedBrowseParams } from '../components/itemdetail/relatedBrowseRoute';

describe('buildRelatedBrowseParams — same-scope deep link', () => {
  it('scopes to the item category when one exists (matches similar_style)', () => {
    const params = buildRelatedBrowseParams({
      category: 'dresses',
      brand: 'Reformation',
      title: 'Similar in style',
    });
    expect(params).toEqual({ categoryId: 'dresses', title: 'Similar in style' });
  });

  it('falls back to a brand-faceted search only when there is no category (matches same_brand)', () => {
    const params = buildRelatedBrowseParams({
      category: null,
      brand: 'Nike',
      title: 'More from Nike',
    });
    expect(params).toEqual({
      categoryId: 'search',
      title: 'More from Nike',
      initialFilters: { brands: ['Nike'] },
    });
  });

  it('treats blank category/brand as absent and returns no destination', () => {
    expect(buildRelatedBrowseParams({ category: '  ', brand: '', title: 'x' })).toBeNull();
  });

  it('returns null when there is no honest scope to browse', () => {
    expect(buildRelatedBrowseParams({ category: null, brand: null, title: 'x' })).toBeNull();
  });

  it('never emits a blank Browse title', () => {
    const params = buildRelatedBrowseParams({ category: 'shoes', brand: null, title: '   ' });
    expect(params?.title).toBe('More like this');
  });
});
