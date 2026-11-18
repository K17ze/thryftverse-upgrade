import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ fetchJson }));
vi.mock('expo-file-system/legacy', () => ({ cacheDirectory: null, EncodingType: { UTF8: 'utf8' } }));
vi.mock('react-native-share', () => ({ default: { open: vi.fn() } }));

import { fetchCoOwnTaxDocument } from './coOwnStatements';

const document = {
  taxYear: '2025-2026',
  startDate: '2025-04-06',
  endDate: '2026-04-06',
  timezone: 'Europe/London',
  currency: 'GBP',
  summary: {
    totalPurchasesGbpMinor: 12_345,
    totalSalesGbpMinor: 6_000,
    totalDistributionsGbpMinor: 450,
    realizedPnlGbpMinor: -250,
  },
  purchases: [{ assetId: 'asset_1', totalGbpMinor: 12_345, units: 2, executionCount: 1 }],
  sales: [],
  distributions: [],
  generatedAt: '2026-11-14T10:00:00.000Z',
};

describe('Co-Own statement response contract', () => {
  beforeEach(() => fetchJson.mockReset());

  it('accepts a valid GBP statement and preserves negative realized P&L', async () => {
    fetchJson.mockResolvedValue({ ok: true, taxDocument: document });

    await expect(fetchCoOwnTaxDocument('2025-2026')).resolves.toEqual(document);
    expect(fetchJson).toHaveBeenCalledWith('/users/me/co-own/tax-documents?taxYear=2025-2026');
  });

  it.each([
    ['non-GBP currency', { currency: 'USD' }],
    ['wrong tax-year boundaries', { startDate: '2025-04-05' }],
    ['fractional minor units', { summary: { ...document.summary, totalPurchasesGbpMinor: 12.5 } }],
    ['unsafe minor units', { summary: { ...document.summary, totalSalesGbpMinor: Number.MAX_SAFE_INTEGER + 1 } }],
    ['negative purchase totals', { summary: { ...document.summary, totalPurchasesGbpMinor: -1 } }],
    ['malformed execution rows', { purchases: [{ ...document.purchases[0], units: 1.25 }] }],
  ])('rejects %s rather than displaying or exporting it', async (_reason, override) => {
    fetchJson.mockResolvedValue({ ok: true, taxDocument: { ...document, ...override } });

    await expect(fetchCoOwnTaxDocument()).rejects.toThrow('Co-Own statement response is invalid');
  });

  it('rejects an unsuccessful envelope even when the document fields look valid', async () => {
    fetchJson.mockResolvedValue({ ok: false, taxDocument: document });

    await expect(fetchCoOwnTaxDocument()).rejects.toThrow('Co-Own statement response is invalid');
  });
});
