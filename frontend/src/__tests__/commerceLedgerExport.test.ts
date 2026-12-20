/**
 * commerceLedgerExport.test.ts
 *
 * The commerce ledger's full-range export (wave 102). What these pin:
 *
 *  1. Range filtering is SERVER-SIDE: the export walks the ledger read with
 *     the caller's from/to/category filters — never a client-side slice of
 *     whatever pages the surface has loaded.
 *  2. The walk continues past the loaded pages until the range is exhausted,
 *     and stops at the DISCLOSED cap when the range holds more — the cap
 *     constant is the single source both the stop and the disclosure read.
 *  3. Coverage disclosure (the wave-68 statement grammar): the filename
 *     carries the covered date range; the CSV itself carries a coverage row
 *     when the cap truncated the range, and always a provenance line — a
 *     bounded money record never reads as the whole history.
 *  4. The file grammar is the Co-Own/wallet export exactly: cache directory
 *     → UTF-8 write → share sheet, BOM + CRLF, failOnCancel: false.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  writeAsStringAsync: vi.fn(),
  shareOpen: vi.fn(),
  listUserTransactions: vi.fn(),
  fileSystem: { cacheDirectory: null as string | null },
}));

vi.mock('expo-file-system/legacy', () => ({
  get cacheDirectory() {
    return mocks.fileSystem.cacheDirectory;
  },
  EncodingType: { UTF8: 'utf8' },
  writeAsStringAsync: mocks.writeAsStringAsync,
}));
vi.mock('react-native-share', () => ({ default: { open: mocks.shareOpen } }));
vi.mock('../services/commerceApi', () => ({
  listUserTransactions: mocks.listUserTransactions,
}));

import {
  COMMERCE_LEDGER_EXPORT_CAP,
  commerceLedgerCsv,
  commerceLedgerCsvFilename,
  fetchCommerceLedgerExportRows,
  shareCommerceLedgerCsv,
} from '../services/commerceLedgerExport';
import type { UserTransaction } from '../services/commerceApi';

function tx(overrides: Partial<UserTransaction> & Pick<UserTransaction, 'id' | 'createdAt'>): UserTransaction {
  return {
    type: 'order_delivery',
    lineType: 'seller_payable_release',
    amount: 12.5,
    currency: 'GBP',
    direction: 'credit',
    sourceId: 'order_1',
    status: 'posted',
    description: null,
    ...overrides,
  };
}

/** A page of `count` rows with distinct ids, dated descending from `day`. */
function page(count: number, day: string, startId: number): UserTransaction[] {
  return Array.from({ length: count }, (_, i) =>
    tx({ id: String(startId + i), createdAt: `${day}T12:00:00Z`, lineType: `line_${startId + i}` }));
}

beforeEach(() => {
  mocks.writeAsStringAsync.mockReset();
  mocks.shareOpen.mockReset();
  mocks.listUserTransactions.mockReset();
  mocks.fileSystem.cacheDirectory = '/cache/';
});

describe('the export walks the SERVER for the range — beyond the loaded pages', () => {
  it('passes the caller\'s range and category filters to every page request', async () => {
    mocks.listUserTransactions
      .mockResolvedValueOnce({ ok: true, total: 3, span: { oldest: null, newest: null }, items: page(3, '2026-01-15', 1) });

    const filters = { from: '2026-01-01', to: '2026-02-01', category: 'sale' as const };
    const result = await fetchCommerceLedgerExportRows('user_1', filters);

    expect(result.rows).toHaveLength(3);
    expect(result.capped).toBe(false);
    expect(mocks.listUserTransactions).toHaveBeenCalledWith('user_1', 200, 0, filters);
  });

  it('continues past the first page until the range is exhausted', async () => {
    // A range holding 250 entries: the surface may hold one page, the export
    // must hold the range.
    mocks.listUserTransactions
      .mockResolvedValueOnce({ ok: true, total: 250, span: { oldest: null, newest: null }, items: page(200, '2026-03-10', 1) })
      .mockResolvedValueOnce({ ok: true, total: 250, span: { oldest: null, newest: null }, items: page(50, '2026-03-01', 201) });

    const result = await fetchCommerceLedgerExportRows('user_1', { from: '2026-03-01', to: '2026-03-11' });

    expect(result.rows).toHaveLength(250);
    expect(result.total).toBe(250);
    expect(result.capped).toBe(false);
    expect(mocks.listUserTransactions).toHaveBeenCalledTimes(2);
    expect(mocks.listUserTransactions).toHaveBeenLastCalledWith('user_1', 200, 200, { from: '2026-03-01', to: '2026-03-11' });
  });

  it('stops at the disclosed cap when the range holds more, and says it is capped', async () => {
    // 2500 entries in range: the walk stops at the cap constant — the same
    // constant the surface and the CSV disclose against.
    const fullPage = () => Promise.resolve({ ok: true as const, total: 2500, span: { oldest: null, newest: null }, items: [] as UserTransaction[] });
    let issued = 0;
    mocks.listUserTransactions.mockImplementation(async (_userId: string, limit: number, offset: number) => {
      issued += 1;
      const count = Math.min(limit, 2500 - offset);
      return { ...await fullPage(), items: count > 0 ? page(count, '2026-06-01', offset + 1) : [] };
    });

    const result = await fetchCommerceLedgerExportRows('user_1', { from: '2020-01-01', to: '2026-07-01' });

    expect(COMMERCE_LEDGER_EXPORT_CAP).toBe(2000);
    expect(result.rows).toHaveLength(COMMERCE_LEDGER_EXPORT_CAP);
    expect(result.total).toBe(2500);
    expect(result.capped).toBe(true);
    expect(issued).toBe(COMMERCE_LEDGER_EXPORT_CAP / 200);
  });

  it('an empty range yields no rows and is never capped', async () => {
    mocks.listUserTransactions
      .mockResolvedValueOnce({ ok: true, total: 0, span: { oldest: null, newest: null }, items: [] });

    const result = await fetchCommerceLedgerExportRows('user_1', { category: 'payout' });
    expect(result.rows).toHaveLength(0);
    expect(result.capped).toBe(false);
  });
});

describe('the artifact states its own coverage', () => {
  it('the filename carries the covered date range', () => {
    const rows = [
      tx({ id: '1', createdAt: '2026-03-02T12:00:00Z' }),
      tx({ id: '2', createdAt: '2026-01-15T12:00:00Z' }),
    ];
    expect(commerceLedgerCsvFilename(rows)).toBe('order-activity-2026-01-15_to_2026-03-02.csv');
  });

  it('a single covered day names that day; no readable clock claims no range', () => {
    const sameDay = [tx({ id: '1', createdAt: '2026-01-15T09:00:00Z' }), tx({ id: '2', createdAt: '2026-01-15T18:00:00Z' })];
    expect(commerceLedgerCsvFilename(sameDay)).toBe('order-activity-2026-01-15.csv');
    expect(commerceLedgerCsvFilename([])).toBe('order-activity.csv');
  });

  it('the CSV is oldest-first, carries no invented balance, and always closes with provenance', () => {
    const rows = [
      tx({ id: '9', createdAt: '2026-02-01T12:00:00Z', direction: 'debit', amount: 4 }),
      tx({ id: '2', createdAt: '2026-01-05T12:00:00Z', direction: 'credit', amount: 10 }),
    ];
    const csv = commerceLedgerCsv(rows, { capped: false, total: 2 });
    const lines = csv.split('\n');

    expect(lines[0]).toBe('Date,Description,Type,Direction,AmountGBP');
    // Oldest first — the ledger reads chronologically in an artifact.
    expect(lines[1].startsWith('2026-01-05,')).toBe(true);
    expect(lines[2].startsWith('2026-02-01,')).toBe(true);
    // The endpoint returns posted entries, not a balance history: no balance
    // column, never a column of invented figures.
    expect(csv).not.toMatch(/Balance/i);
    // Provenance always travels.
    expect(lines[lines.length - 1]).toContain('Thryftverse ledger');
  });

  it('a capped export carries the coverage row in the file itself', () => {
    const rows = page(2, '2026-01-15', 1);
    const capped = commerceLedgerCsv(rows, { capped: true, total: 2600 });
    expect(capped).toContain('Coverage:');
    expect(capped).toContain('2 of 2600');
    expect(capped).toContain('capped');
  });
});

describe('the share grammar is the Co-Own/wallet export exactly', () => {
  it('writes BOM+CRLF through the cache directory and shares with failOnCancel false', async () => {
    mocks.listUserTransactions
      .mockResolvedValueOnce({ ok: true, total: 1, span: { oldest: null, newest: null }, items: [tx({ id: '1', createdAt: '2026-01-15T12:00:00Z' })] });

    const result = await fetchCommerceLedgerExportRows('user_1', {});
    await shareCommerceLedgerCsv(result);

    expect(mocks.writeAsStringAsync).toHaveBeenCalledTimes(1);
    const [path, content, options] = mocks.writeAsStringAsync.mock.calls[0] as [string, string, { encoding: string }];
    expect(path).toBe('/cache/order-activity-2026-01-15.csv');
    expect(content.startsWith('﻿')).toBe(true); // BOM — a spreadsheet detects UTF-8
    expect(content).toContain('\r\n');
    expect(options.encoding).toBe('utf8');
    expect(mocks.shareOpen).toHaveBeenCalledWith(
      expect.objectContaining({ url: path, type: 'text/csv', filename: 'order-activity-2026-01-15.csv', failOnCancel: false }),
    );
  });

  it('never writes an empty file', async () => {
    await expect(shareCommerceLedgerCsv({ rows: [], total: 0, capped: false })).rejects.toThrow();
    expect(mocks.writeAsStringAsync).not.toHaveBeenCalled();
  });
});