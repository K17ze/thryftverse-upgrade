import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';

import { buildListingPredicate, listingCsvValues } from '../lib/listingPredicates.js';

// Category/subcategory alias resolution is the only DB read in the
// predicate builder — the filters under test never touch it, so a stub
// pool is honest.
const db = { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Pool;

const sizeAny = /l\.size ILIKE ANY\(\$\d+\)/;
const sizeScalar = /l\.size ILIKE \$\d+/;

describe('listingCsvValues', () => {
  it('splits a CSV and trims each value', () => {
    expect(listingCsvValues('M, L ,UK 9')).toEqual(['M', 'L', 'UK 9']);
  });

  it('returns undefined for absent or empty input', () => {
    expect(listingCsvValues(undefined)).toBeUndefined();
    expect(listingCsvValues('')).toBeUndefined();
    // A truthy CSV of blanks survives as an empty list — the caller's
    // `?.length` guard treats it the same as absent.
    expect(listingCsvValues(' , , ')).toEqual([]);
  });

  it('decodes URI-encoded values only under facetEncoding=uri', () => {
    expect(listingCsvValues('A%2CB,C', 'uri')).toEqual(['A,B', 'C']);
    // Legacy CSV never decodes — the percent sequence stays literal.
    expect(listingCsvValues('A%2CB,C')).toEqual(['A%2CB', 'C']);
  });
});

describe('buildListingPredicate — browse sizes', () => {
  it('applies a sizes CSV as an ILIKE ANY clause — matching /search/listings semantics', async () => {
    const { conditions, args } = await buildListingPredicate(db, 'browse', 'browse', {
      sizes: ['M', 'UK 9'],
    });
    expect(conditions.some((c) => sizeAny.test(c))).toBe(true);
    expect(conditions.some((c) => sizeScalar.test(c))).toBe(false);
    expect(args).toContainEqual(['%M%', '%UK 9%']);
  });

  it('sizes CSV takes precedence over the scalar size when both arrive', async () => {
    const { conditions, args } = await buildListingPredicate(db, 'browse', 'browse', {
      size: 'M',
      sizes: ['L', 'XL'],
    });
    expect(conditions.some((c) => sizeAny.test(c))).toBe(true);
    expect(conditions.some((c) => sizeScalar.test(c))).toBe(false);
    expect(args).toContainEqual(['%L%', '%XL%']);
    expect(args).not.toContain('%M%');
  });

  it('keeps the scalar size back-compat path when no CSV is sent', async () => {
    const { conditions, args } = await buildListingPredicate(db, 'browse', 'browse', {
      size: 'M',
    });
    expect(conditions.some((c) => sizeScalar.test(c))).toBe(true);
    expect(args).toContain('%M%');
  });

  it('honours omitDimension for per-dimension facet counting', async () => {
    const { conditions } = await buildListingPredicate(
      db, 'browse', 'browse',
      { size: 'L', sizes: ['M'] },
      'size',
    );
    expect(conditions.some((c) => c.includes('l.size'))).toBe(false);
  });

  it('omits the condition dimension for the conditions facet group, both modes', async () => {
    const browse = await buildListingPredicate(
      db, 'browse', 'browse',
      { condition: 'Good', conditions: ['Very good', 'Good'], brands: ['Nike'] },
      'condition',
    );
    // The group's own dimension is gone; every other facet still narrows.
    expect(browse.conditions.some((c) => c.includes('l.condition'))).toBe(false);
    expect(browse.conditions.some((c) => c.includes('l.brand'))).toBe(true);

    const search = await buildListingPredicate(
      db, 'search', 'primary',
      { condition: 'Good', conditions: ['Very good', 'Good'], brands: ['Nike'] },
      'condition',
    );
    expect(search.conditions.some((c) => c.includes('l.condition'))).toBe(false);
    expect(search.conditions.some((c) => c.includes('l.brand'))).toBe(true);
  });

  it('keeps the condition predicate when another dimension is omitted', async () => {
    const { conditions, args } = await buildListingPredicate(
      db, 'browse', 'browse',
      { condition: 'Good' },
      'brand',
    );
    expect(conditions.some((c) => c.includes('l.condition ILIKE'))).toBe(true);
    expect(args).toContain('%Good%');
  });

  it('search mode binds sizes as an exact ANY, not an ILIKE pattern', async () => {
    const { conditions, args } = await buildListingPredicate(db, 'search', 'primary', {
      sizes: ['M', 'L'],
    });
    expect(conditions.some((c) => /l\.size = ANY\(\$\d+\)/.test(c))).toBe(true);
    expect(args).toContainEqual(['M', 'L']);
  });
});
