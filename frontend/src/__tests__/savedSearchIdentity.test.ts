import { describe, expect, it } from 'vitest';
import {
  browseFilterSignature,
  savedSearchFilterSignature,
  savedSearchIdentityKey,
  savedSearchQueryKey,
  hasUnsupportedNativeSavedSearchFilters,
} from '../utils/savedSearchIdentity';

// ─────────────────────────────────────────────────────────────────────────────
// Saved-search identity — the store dedupe, the "is saved" checks, and the
// server matcher must all agree on what makes two searches the same. The old
// query-only dedupe collapsed facet variants: "nike"·size-M then "nike"·size-L
// overwrote the first alert while the UI still reported the variant unsaved.
// ─────────────────────────────────────────────────────────────────────────────

const baseFilters = {
  brands: ['Nike'],
  sizes: ['M'],
  condition: 'New',
  sort: 'Recommended',
  minPrice: 10,
  maxPrice: 50,
};

describe('savedSearchQueryKey', () => {
  it('trims and lowercases — case/whitespace variants are the same query', () => {
    expect(savedSearchQueryKey('  Nike Air ')).toBe('nike air');
    expect(savedSearchQueryKey('NIKE AIR')).toBe('nike air');
  });
});

describe('savedSearchFilterSignature', () => {
  it('facet array order is not identity — ["Nike","Adidas"] equals ["Adidas","Nike"]', () => {
    const a = savedSearchFilterSignature({ ...baseFilters, brands: ['Nike', 'Adidas'] });
    const b = savedSearchFilterSignature({ ...baseFilters, brands: ['Adidas', 'Nike'] });
    expect(a).toBe(b);
  });

  it('a different facet value is a different search', () => {
    const a = savedSearchFilterSignature(baseFilters);
    const b = savedSearchFilterSignature({ ...baseFilters, sizes: ['L'] });
    const c = savedSearchFilterSignature({ ...baseFilters, minPrice: 20 });
    const d = savedSearchFilterSignature({ ...baseFilters, openToOffers: true });
    const e = savedSearchFilterSignature({ ...baseFilters, minSellerRating: 4 });
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
    expect(a).not.toBe(d);
    expect(a).not.toBe(e);
  });

  it('absent facets normalize — missing keys equal explicit defaults', () => {
    const sparse = savedSearchFilterSignature({ brands: ['Nike'], sizes: ['M'] });
    const explicit = savedSearchFilterSignature({
      brands: ['Nike'],
      sizes: ['M'],
      condition: null,
      sort: null,
      minPrice: null,
      maxPrice: null,
      category: null,
      openToOffers: false,
      minSellerRating: null,
    });
    expect(sparse).toBe(explicit);
  });

  it('keeps plural and future server facets in the saved-search identity', () => {
    const base = savedSearchFilterSignature(baseFilters);
    expect(savedSearchFilterSignature({ ...baseFilters, conditions: ['Used'] })).not.toBe(base);
    expect(savedSearchFilterSignature({ ...baseFilters, categories: ['shoes'] })).not.toBe(base);
    expect(savedSearchFilterSignature({ ...baseFilters, includeSold: true })).not.toBe(base);
    expect(savedSearchFilterSignature({ ...baseFilters, custom: { colours: ['red'] } })).not.toBe(base);
    expect(savedSearchFilterSignature({ ...baseFilters, conditions: ['New', 'Used'] }))
      .toBe(savedSearchFilterSignature({ ...baseFilters, conditions: ['Used', 'New'] }));
    expect(savedSearchFilterSignature({ custom: [{ colour: 'red' }, { colour: 'blue' }] }))
      .toBe(savedSearchFilterSignature({ custom: [{ colour: 'blue' }, { colour: 'red' }] }));
  });

  it('treats either supported price-bound spelling as the same filter', () => {
    expect(savedSearchFilterSignature({ priceMin: 10, priceMax: 50 }))
      .toBe(savedSearchFilterSignature({ minPrice: 10, maxPrice: 50 }));
  });
});

describe('browseFilterSignature', () => {
  it('maps priceMin/priceMax onto the stored minPrice/maxPrice identity', () => {
    const live = browseFilterSignature({
      brands: ['Nike'],
      sizes: ['M'],
      condition: 'New',
      sort: 'Recommended',
      priceMin: 10,
      priceMax: 50,
    });
    const stored = savedSearchFilterSignature(baseFilters);
    expect(live).toBe(stored);
  });

  it('carries the route-derived category the browse save writes', () => {
    const liveBase = {
      brands: ['Nike'],
      sizes: ['M'],
      condition: 'New',
      sort: 'Recommended',
      priceMin: 10,
      priceMax: 50,
    };
    const withCategory = browseFilterSignature({ ...liveBase, category: 'sneakers' });
    const without = browseFilterSignature(liveBase);
    expect(withCategory).not.toBe(without);
  });
});

describe('savedSearchIdentityKey', () => {
  it('combines query and filters — same filters under different queries differ', () => {
    const a = savedSearchIdentityKey('nike', baseFilters);
    const b = savedSearchIdentityKey('adidas', baseFilters);
    const c = savedSearchIdentityKey('NIKE', { ...baseFilters, sizes: ['L'] });
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('native saved-search replay', () => {
  it('does not silently widen filters native Browse cannot represent', () => {
    expect(hasUnsupportedNativeSavedSearchFilters({ ...baseFilters, conditions: ['Used'] })).toBe(true);
    expect(hasUnsupportedNativeSavedSearchFilters({ ...baseFilters, categories: ['shoes'] })).toBe(true);
    expect(hasUnsupportedNativeSavedSearchFilters({ ...baseFilters, includeSold: true })).toBe(true);
    expect(hasUnsupportedNativeSavedSearchFilters({ ...baseFilters, futureFacet: 'enabled' })).toBe(true);
    expect(hasUnsupportedNativeSavedSearchFilters({ ...baseFilters, conditions: [], includeSold: false })).toBe(false);
  });
});
