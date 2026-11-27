import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isSoldBucketStatus } from '../hooks/inventory/types';

/**
 * Inventory "Sold" bucket grammar — the count/filter agreement contract.
 *
 * Defect fixed: the Sold filter tab revealed 'reserved' rows (a sale pending
 * payment files under Sold, eBay Orders grammar) while the fallback summary
 * count only tallied status === 'sold'. A seller could open "Sold (3)" and
 * see four rows. The predicate now lives in one helper both consumers share;
 * this test pins the helper's membership and fails if either consumer stops
 * routing through it.
 */
describe('isSoldBucketStatus — Sold bucket membership', () => {
  it('includes sold and reserved', () => {
    expect(isSoldBucketStatus('sold')).toBe(true);
    expect(isSoldBucketStatus('reserved')).toBe(true);
  });

  it('excludes every other lifecycle status', () => {
    for (const status of ['active', 'paused', 'draft', 'risk_pending', 'deleted', 'removed', 'ended', 'completed', '']) {
      expect(isSoldBucketStatus(status)).toBe(false);
    }
    expect(isSoldBucketStatus(null)).toBe(false);
    expect(isSoldBucketStatus(undefined)).toBe(false);
  });
});

describe('Sold bucket consumers share the predicate', () => {
  const filtersSource = readFileSync(
    new URL('../hooks/inventory/useInventoryFilters.ts', import.meta.url),
    'utf8',
  );
  const dataSource = readFileSync(
    new URL('../hooks/inventory/useInventoryData.ts', import.meta.url),
    'utf8',
  );

  it('the filter rail resolves the sold bucket through the shared predicate', () => {
    expect(filtersSource).toContain("import { isSoldBucketStatus } from './types'");
    expect(filtersSource).toContain('isSoldBucketStatus(l.status)');
  });

  it('the fallback summary count resolves the sold bucket through the shared predicate', () => {
    expect(dataSource).toContain('isSoldBucketStatus');
    // The old divergent literal must not come back.
    expect(dataSource).not.toContain("l.status === 'sold'");
  });
});
