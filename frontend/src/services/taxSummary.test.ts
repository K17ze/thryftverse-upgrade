import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ fetchJson }));

const writeAsStringAsync = vi.hoisted(() => vi.fn(async () => undefined));
const shareOpen = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: '/cache/',
  EncodingType: { UTF8: 'utf8' },
  writeAsStringAsync,
}));
vi.mock('react-native-share', () => ({ default: { open: shareOpen } }));

import {
  fetchSellerTaxSummary,
  sellerTaxSummaryCsv,
  sellerTaxSummaryCsvFilename,
  shareSellerTaxSummaryCsv,
  type SellerTaxSummary,
} from './taxSummary';

const summary: SellerTaxSummary = {
  taxYear: '2025-2026',
  startDate: '2025-04-06',
  endDate: '2026-04-06',
  timezone: 'Europe/London',
  currency: 'GBP',
  summary: {
    grossSaleProceedsGbpMinor: 250_000,
    refundsNetGbpMinor: 12_050,
    platformFeesGbpMinor: 7_500,
    shippingFeesCollectedGbpMinor: 3_200,
    shippingFeesPaidGbpMinor: 900,
    payoutFeesGbpMinor: 0,
    payoutFeeStatementsMissingCount: 0,
    payoutRequestsCount: 2,
    payoutsPaidGbpMinor: 180_000,
    netToWalletGbpMinor: 232_750,
  },
  years: ['2025-2026', '2024-2025'],
  yearsTruncated: false,
  generatedAt: '2026-12-20T10:00:00.000Z',
};

describe('seller tax summary response contract', () => {
  beforeEach(() => {
    fetchJson.mockReset();
    writeAsStringAsync.mockClear();
    shareOpen.mockClear();
  });

  it('accepts a valid GBP statement and requests the covered tax year', async () => {
    fetchJson.mockResolvedValue({ ok: true, taxSummary: summary });

    await expect(fetchSellerTaxSummary('2025-2026')).resolves.toEqual(summary);
    expect(fetchJson).toHaveBeenCalledWith('/users/me/tax-summary?taxYear=2025-2026');
  });

  it('accepts an unstated payout fee as null — unknown, not zero', async () => {
    const unstated = {
      ...summary,
      summary: { ...summary.summary, payoutFeesGbpMinor: null, payoutFeeStatementsMissingCount: 3 },
    };
    fetchJson.mockResolvedValue({ ok: true, taxSummary: unstated });

    await expect(fetchSellerTaxSummary()).resolves.toEqual(unstated);
    expect(fetchJson).toHaveBeenCalledWith('/users/me/tax-summary');
  });

  it('accepts an empty document — zero rows are honest zeros', async () => {
    const empty = {
      ...summary,
      years: [],
      summary: {
        grossSaleProceedsGbpMinor: 0,
        refundsNetGbpMinor: 0,
        platformFeesGbpMinor: 0,
        shippingFeesCollectedGbpMinor: 0,
        shippingFeesPaidGbpMinor: 0,
        payoutFeesGbpMinor: 0,
        payoutFeeStatementsMissingCount: 0,
        payoutRequestsCount: 0,
        payoutsPaidGbpMinor: 0,
        netToWalletGbpMinor: 0,
      },
    };
    fetchJson.mockResolvedValue({ ok: true, taxSummary: empty });

    await expect(fetchSellerTaxSummary()).resolves.toEqual(empty);
  });

  it.each([
    ['non-GBP currency', { currency: 'USD' }],
    ['wrong tax-year boundaries', { startDate: '2025-04-05' }],
    ['non-London timezone', { timezone: 'UTC' }],
    ['fractional minor units', { summary: { ...summary.summary, grossSaleProceedsGbpMinor: 12.5 } }],
    ['unsafe minor units', { summary: { ...summary.summary, netToWalletGbpMinor: Number.MAX_SAFE_INTEGER + 1 } }],
    ['negative gross (the gross is a sum of credits, never a debit)', { summary: { ...summary.summary, grossSaleProceedsGbpMinor: -1 } }],
    ['a fee rendered as a number when the backend declared it unknown', { summary: { ...summary.summary, payoutFeesGbpMinor: '0' as unknown as number } }],
    ['malformed years list', { years: ['2025-26'] }],
    ['non-boolean truncation flag', { yearsTruncated: 'false' as unknown as boolean }],
  ])('rejects %s rather than displaying or exporting it', async (_reason, override) => {
    fetchJson.mockResolvedValue({ ok: true, taxSummary: { ...summary, ...override } });

    await expect(fetchSellerTaxSummary()).rejects.toThrow('Tax summary response is invalid');
  });

  it('rejects an unsuccessful envelope even when the document fields look valid', async () => {
    fetchJson.mockResolvedValue({ ok: false, taxSummary: summary });

    await expect(fetchSellerTaxSummary()).rejects.toThrow('Tax summary response is invalid');
  });
});

describe('seller tax statement CSV export', () => {
  beforeEach(() => {
    writeAsStringAsync.mockClear();
    shareOpen.mockClear();
  });

  it('writes the BOM/CRLF file grammar with every stated figure and the period', () => {
    const csv = sellerTaxSummaryCsv(summary);

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.includes('\r\n')).toBe(true);
    // The covered range is stated inside the file.
    expect(csv).toContain('"2025-04-06"');
    expect(csv).toContain('"2026-04-06"');
    expect(csv).toContain('"Europe/London"');
    // Minor units travel as major GBP, never as raw minor counts.
    expect(csv).toContain('"2500.00"');
    expect(csv).toContain('"2327.50"');
    expect(csv).not.toContain('250000');
    // The document states figures, not advice.
    expect(csv).toContain('not tax advice');
  });

  it('an unstated payout fee travels as unstated, with the missing count disclosed', () => {
    const unstated: SellerTaxSummary = {
      ...summary,
      summary: { ...summary.summary, payoutFeesGbpMinor: null, payoutFeeStatementsMissingCount: 3 },
    };
    const csv = sellerTaxSummaryCsv(unstated);

    expect(csv).toContain('"not stated"');
    expect(csv).toContain('"Payout rows without a fee statement"');
    expect(csv).not.toContain('"Payout fees GBP","0.00"');
  });

  it('the filename carries the covered tax-year range', async () => {
    await shareSellerTaxSummaryCsv(summary);

    expect(sellerTaxSummaryCsvFilename(summary)).toBe('tax-statement-2025-2026.csv');
    expect(writeAsStringAsync).toHaveBeenCalledTimes(1);
    const [path, csv] = writeAsStringAsync.mock.calls[0] as unknown as [string, string];
    expect(path).toContain('tax-statement-2025-2026.csv');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(shareOpen).toHaveBeenCalledTimes(1);
    const opened = (shareOpen.mock.calls[0] as unknown as [{ filename: string; failOnCancel: boolean }])[0];
    expect(opened.filename).toBe('tax-statement-2025-2026.csv');
    expect(opened.failOnCancel).toBe(false);
  });
});