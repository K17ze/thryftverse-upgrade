import { describe, expect, it, vi } from 'vitest';
import {
  loadPublishedSellerPolicies,
  loadPublishedSellerPolicySnapshot,
  normalizeStorefrontPolicies,
  sellerPolicySnapshotFromMetadata,
  sellerPolicySnapshotFromOrderSnapshot,
} from '../lib/storefrontPolicies.js';

describe('normalizeStorefrontPolicies', () => {
  it('returns only the fixed keys and trims authored strings', () => {
    expect(normalizeStorefrontPolicies({
      shipping: '  Ships on Fridays  ',
      returns: '  ',
      additional: 'Contact us',
      unknown: 'must not escape',
    })).toEqual({ shipping: 'Ships on Fridays', returns: null, additional: 'Contact us' });
  });

  it.each([null, undefined, 'shipping text', 42, ['shipping'], { shipping: 12 }])(
    'handles malformed policy value %j safely',
    (raw) => {
      expect(normalizeStorefrontPolicies(raw)).toEqual({ shipping: null, returns: null, additional: null });
    }
  );
});

describe('loadPublishedSellerPolicies', () => {
  function reader(rows: { policies: unknown }[]) {
    const query = vi.fn(async () => ({ rows }));
    return { db: { query } as never, query };
  }

  it('binds seller id and selects only published storefronts', async () => {
    const { db, query } = reader([{ policies: { shipping: ' Dispatches Monday ' } }]);
    await expect(loadPublishedSellerPolicies(db, 'seller-123')).resolves.toEqual({
      shipping: 'Dispatches Monday', returns: null, additional: null,
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringMatching(/seller_id\s*=\s*\$1\s+AND\s+status\s*=\s*'published'\s+LIMIT\s+1/i),
      ['seller-123']
    );
  });

  it.each([
    ['missing storefront', []],
    ['empty policies', [{ policies: {} }]],
    ['malformed policies', [{ policies: ['Shipping'] }]],
    ['null policies', [{ policies: null }]],
    ['paused storefront excluded by published query', []],
  ])('returns null for %s', async (_label, rows) => {
    const { db } = reader(rows as { policies: unknown }[]);
    await expect(loadPublishedSellerPolicies(db, 'seller-123')).resolves.toBeNull();
  });
});

describe('seller policy snapshots', () => {
  const policies = { shipping: 'Dispatches Monday', returns: null, additional: null };
  const storedSnapshot = {
    storefrontId: 'shop-123',
    revision: 7,
    capturedAt: '2026-10-19T12:30:00.000Z',
    policies,
  };

  function snapshotReader(rows: { id: string; revision: number; policies: unknown }[]) {
    const query = vi.fn(async () => ({ rows }));
    return { db: { query } as never, query };
  }

  it('captures provenance and authored text from a published storefront row', async () => {
    const { db, query } = snapshotReader([{ id: 'shop-123', revision: 7, policies: { shipping: ' Dispatches Monday ' } }]);
    const before = Date.now();
    const result = await loadPublishedSellerPolicySnapshot(db, 'seller-123');
    const after = Date.now();

    expect(result).toMatchObject({ storefrontId: 'shop-123', revision: 7, policies });
    expect(Date.parse(result!.capturedAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(result!.capturedAt)).toBeLessThanOrEqual(after);
    expect(query).toHaveBeenCalledWith(
      expect.stringMatching(/SELECT\s+id,\s*revision,\s*policies[\s\S]*seller_id\s*=\s*\$1\s+AND\s+status\s*=\s*'published'\s+LIMIT\s+1/i),
      ['seller-123']
    );
  });

  it.each([
    ['missing row', []],
    ['empty authored text', [{ id: 'shop-123', revision: 7, policies: { shipping: '  ' } }]],
    ['empty policies', [{ id: 'shop-123', revision: 7, policies: null }]],
    ['missing storefront id', [{ id: ' ', revision: 7, policies }]],
    ['negative revision', [{ id: 'shop-123', revision: -1, policies }]],
    ['fractional revision', [{ id: 'shop-123', revision: 1.5, policies }]],
  ])('fails closed for %s', async (_label, rows) => {
    const { db } = snapshotReader(rows as { id: string; revision: number; policies: unknown }[]);
    await expect(loadPublishedSellerPolicySnapshot(db, 'seller-123')).resolves.toBeNull();
  });

  it('parses only the metadata snapshot and preserves its capture time through quote and order envelopes', () => {
    const quoteMetadata = { sellerPolicySnapshot: storedSnapshot, unrelated: 'ignored' };
    const fromQuote = sellerPolicySnapshotFromMetadata(quoteMetadata);
    expect(fromQuote).toEqual(storedSnapshot);
    expect(sellerPolicySnapshotFromOrderSnapshot({ sellerPolicySnapshot: fromQuote })).toEqual(storedSnapshot);
    expect(sellerPolicySnapshotFromMetadata({ policies })).toBeNull();
  });

  it.each([
    ['missing snapshot', {}],
    ['null snapshot', { sellerPolicySnapshot: null }],
    ['array snapshot', { sellerPolicySnapshot: [] }],
    ['empty storefront id', { sellerPolicySnapshot: { ...storedSnapshot, storefrontId: ' ' } }],
    ['invalid revision', { sellerPolicySnapshot: { ...storedSnapshot, revision: -1 } }],
    ['invalid time', { sellerPolicySnapshot: { ...storedSnapshot, capturedAt: 'yesterday' } }],
    ['extra policy key', { sellerPolicySnapshot: { ...storedSnapshot, policies: { ...policies, fraud: 'x' } } }],
    ['untrimmed policy text', { sellerPolicySnapshot: { ...storedSnapshot, policies: { shipping: ' Ships ', returns: null, additional: null } } }],
    ['empty policy text', { sellerPolicySnapshot: { ...storedSnapshot, policies: { shipping: ' ', returns: null, additional: null } } }],
    ['legacy metadata', { policyText: 'Ships Monday' }],
  ])('rejects %s snapshot metadata', (_label, raw) => {
    expect(sellerPolicySnapshotFromMetadata(raw)).toBeNull();
  });
});
