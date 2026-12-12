import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  inventoryTabLabel,
  isSoldBucketStatus,
  listingMatchesFilterTab,
} from '../hooks/inventory/types';

/**
 * Inventory bucket grammar — the count/filter agreement contract.
 *
 * Defect fixed: the Sold filter tab revealed 'reserved' rows (a sale pending
 * payment files under Sold, eBay Orders grammar) while the fallback summary
 * count only tallied status === 'sold'. A seller could open "Sold (3)" and
 * see four rows. Membership moved into one shared function,
 * `listingMatchesFilterTab`, which both the filter and every count that claims to describe a tab
 * call — so the two cannot be written differently any more. This test pins the membership rules and
 * fails if either consumer goes back to spelling a status by hand.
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

describe('listingMatchesFilterTab — one membership answer for tabs and counts', () => {
  it('files a sale pending payment in the Sold tab', () => {
    expect(listingMatchesFilterTab('reserved', 'sold')).toBe(true);
    expect(listingMatchesFilterTab('sold', 'sold')).toBe(true);
    expect(listingMatchesFilterTab('reserved', 'active')).toBe(false);
  });

  it('reveals a queued listing in the Scheduled tab and nowhere else', () => {
    expect(listingMatchesFilterTab('scheduled', 'scheduled')).toBe(true);
    expect(listingMatchesFilterTab('scheduled', 'draft')).toBe(false);
    expect(listingMatchesFilterTab('scheduled', 'active')).toBe(false);
  });

  it('a status this vocabulary does not recognise belongs to no status tab', () => {
    for (const tab of ['active', 'paused', 'draft', 'underReview', 'sold', 'scheduled'] as const) {
      expect(listingMatchesFilterTab('ended', tab)).toBe(false);
      expect(listingMatchesFilterTab(undefined, tab)).toBe(false);
    }
    // It is still the seller's row, so All holds it rather than it vanishing.
    expect(listingMatchesFilterTab('ended', 'all')).toBe(true);
  });

  it('a resolved-deleted row is in no status bucket, because inventory no longer holds it', () => {
    expect(listingMatchesFilterTab('removed', 'sold')).toBe(false);
    expect(listingMatchesFilterTab('removed', 'active')).toBe(false);
    expect(listingMatchesFilterTab('deleted', 'draft')).toBe(false);
  });
});

describe('inventoryTabLabel — a status tab borrows the status word', () => {
  it('every status tab points at the shared listing status vocabulary', () => {
    for (const [tab, statusKey] of [
      ['active', 'active'],
      ['scheduled', 'scheduled'],
      ['paused', 'paused'],
      ['draft', 'draft'],
      ['underReview', 'risk_pending'],
      ['sold', 'sold'],
    ] as const) {
      expect(inventoryTabLabel(tab)).toEqual({
        namespace: 'listing',
        key: `status.${statusKey}.label`,
      });
    }
  });

  it('only the buckets that are not statuses carry inventory-owned copy', () => {
    expect(inventoryTabLabel('all')).toEqual({ namespace: 'inventory', key: 'tabs.all' });
    expect(inventoryTabLabel('offers')).toEqual({ namespace: 'inventory', key: 'tabs.offers' });
  });
});

describe('A tab is one declared scope, asked of the server', () => {
  const filtersSource = readFileSync(
    new URL('../hooks/inventory/useInventoryFilters.ts', import.meta.url),
    'utf8',
  );
  const dataSource = readFileSync(
    new URL('../hooks/inventory/useInventoryData.ts', import.meta.url),
    'utf8',
  );

  it('the rail reads its scope from the tab table, the same declaration its count comes from', () => {
    expect(filtersSource).toContain("import {\n  inventorySortServerKey,\n  inventoryTabRequest,\n} from './types'");
    expect(filtersSource).toContain('...inventoryTabRequest(activeFilter)');
  });

  it('the data owner asks the server for that scope instead of filtering a loaded page', () => {
    expect(dataSource).toContain('...(scope.status ? { status: scope.status } : {})');
    expect(dataSource).toContain('...(scope.offers ? { offers: true } : {})');
    expect(dataSource).toContain('sort: scope.sort');
  });

  it('neither side filters or sorts rows in the client any more', () => {
    // Rows and order are the server's answer to the declared scope. The only
    // client-side counting left is the fallback summary, which asks the same
    // membership function the tabs use.
    expect(filtersSource).not.toContain('.filter(');
    expect(filtersSource).not.toContain('.sort(');
    expect(dataSource).toContain('listingMatchesFilterTab(');
  });

  it('neither side spells a status bucket by hand any more', () => {
    for (const source of [filtersSource, dataSource]) {
      for (const status of ['sold', 'paused', 'draft', 'risk_pending', 'scheduled']) {
        expect(source).not.toContain(`l.status === '${status}'`);
      }
    }
  });
});
