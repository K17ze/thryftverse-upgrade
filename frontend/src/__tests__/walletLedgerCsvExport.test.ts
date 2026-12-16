/**
 * Wallet ledger CSV export — the built `ledgerToCsv` wired to the canonical
 * Activity surface, with the honesty the Co-Own statements export established.
 *
 * What these pin:
 *
 *   1. The export COVERS the loaded rows — every page the surface holds,
 *      oldest first, including the withdrawal-linked rows whose settlement
 *      state the ledger states (the row's lifecycle rides its kind; the
 *      established export shape carries no settlement column of its own,
 *      mirroring the web HistoryView export). A row is never dropped,
 *      duplicated or re-ordered on the way out.
 *   2. Partial-range labelling — the filename carries the covered date
 *      range (the artifact states its own scope wherever it travels), and
 *      the surface says, while more pages exist, that the export covers
 *      the entries loaded so far. A paginated ledger never exports quietly
 *      as if it were the whole history.
 *   3. Failure copy — the failure rides the toast grammar the Co-Own export
 *      uses, with the wallet's own honest fallback ("Could not export your
 *      activity" — the Co-Own key's "statement" is that surface's noun).
 *   4. The sharing mechanism is the Co-Own statements grammar exactly:
 *      cache directory → UTF-8 write → share sheet, BOM + CRLF,
 *      `failOnCancel: false` (a cancelled share is not an error).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  writeAsStringAsync: vi.fn(),
  shareOpen: vi.fn(),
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

import { ledgerToCsv } from '../components/wallet/ledgerViewModels';
import {
  shareWalletLedgerCsv,
  walletLedgerCsvFilename,
} from '../services/walletLedgerExport';
import type { WalletLedgerItem } from '../services/walletApi';

const source = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

function ledgerItem(
  overrides: Partial<WalletLedgerItem> & Pick<WalletLedgerItem, 'id' | 'kind' | 'createdAt'>,
): WalletLedgerItem {
  return {
    walletId: 'wallet_1',
    txId: `tx_${overrides.id}`,
    asset: '1ZE',
    amount: 100,
    amountDisplay: 1,
    balanceAfter: 100,
    balanceAfterDisplay: 1,
    currency: '1ZE',
    refType: null,
    refId: null,
    settlementStatus: null,
    anchorValueInInr: null,
    goldRateInrPerG: null,
    metadata: null,
    ...overrides,
  };
}

// Three loaded pages' worth of rows, newest-first exactly as the keyset
// list holds them: a withdrawal reservation still settling, a sale, and an
// older fiat top-up. The settlement-bearing row is the one a reconciling
// reader cares about — it must survive the export intact.
const LOADED_ROWS: WalletLedgerItem[] = [
  ledgerItem({
    id: 3,
    kind: 'WITHDRAWAL_RESERVED',
    createdAt: '2026-12-16T10:00:00.000Z',
    amount: -4000,
    amountDisplay: -40,
    balanceAfter: 12000,
    balanceAfterDisplay: 120,
    settlementStatus: 'pending',
  }),
  ledgerItem({
    id: 2,
    kind: 'SALE',
    createdAt: '2026-06-15T12:00:00.000Z',
    amount: 16000,
    amountDisplay: 160,
    balanceAfter: 16000,
    balanceAfterDisplay: 160,
  }),
  ledgerItem({
    id: 1,
    kind: 'MINT',
    createdAt: '2026-06-14T12:00:00.000Z',
    asset: 'FIAT',
    currency: 'GBP',
    amount: 5000,
    amountDisplay: 50,
    balanceAfter: 5000,
    balanceAfterDisplay: 50,
  }),
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fileSystem.cacheDirectory = null;
});

describe('the CSV covers the loaded rows', () => {
  it('exports every loaded row, oldest first — including the settlement-bearing reservation', () => {
    const csv = ledgerToCsv(LOADED_ROWS);
    const lines = csv.split('\n');

    // Header + every loaded row. Nothing dropped, nothing duplicated.
    expect(lines).toHaveLength(1 + LOADED_ROWS.length);
    expect(lines[0]).toBe('Date,Description,Type,Asset,Amount,Balance');

    // Oldest first — the export is a record, and a record reads chronologically.
    expect(lines[1]).toContain('2026-06-14');
    expect(lines[1]).toContain('Top-up');
    expect(lines[3]).toContain('2026-12-16');
    expect(lines[3]).toContain('Withdrawal reserved');
  });

  it('keeps each row\'s kind, asset, amount and running balance intact', () => {
    const csv = ledgerToCsv(LOADED_ROWS);

    // The fiat top-up: 2dp major units, its own asset column.
    expect(csv).toContain('50.00');
    expect(csv).toContain(',FIAT,');
    // The 1ZE rows export at the ledger's 3dp precision, sign preserved.
    expect(csv).toContain('160.000');
    expect(csv).toContain('-40.000');
    // The reservation's lifecycle rides its kind — the established export
    // shape (web HistoryView parity) carries no separate settlement column,
    // and the row itself is never dropped for carrying a settlement state.
    expect(csv).toContain('WITHDRAWAL_RESERVED');
    // Running balances ride every row — a reconciling ledger without them
    // is a list, not a record.
    expect(csv).toContain(',120.000');
  });

  it('escapes commas and quotes instead of corrupting the record', () => {
    // A kind this build does not know humanizes to a label that can carry
    // punctuation — the escape gate must hold for it.
    const csv = ledgerToCsv([
      ledgerItem({ id: 4, kind: 'SOME,KIND', createdAt: '2026-06-15T12:00:00.000Z' }),
    ]);
    expect(csv).toContain('"Some,kind"');
    expect(csv).toContain('SOME,KIND');
  });
});

describe('the export file states its own covered range', () => {
  it('the filename carries the covered range, oldest day first — whatever the reader\'s clock', () => {
    const filename = walletLedgerCsvFilename(LOADED_ROWS);
    expect(filename).toMatch(/^wallet-activity-\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}\.csv$/);
    const [, from, to] = filename.match(
      /wallet-activity-(\d{4}-\d{2}-\d{2})_to_(\d{4}-\d{2}-\d{2})\.csv/,
    ) ?? [];
    // Oldest first: the reader's clock shifts every row's day together, so
    // the order of the boundary days is locale-independent even though the
    // exact days are not.
    expect((from as string) < (to as string)).toBe(true);
  });

  it('the span is stated across the loaded rows\' full extent — not one page\'s worth', () => {
    // The loaded pages span June to December; the filename must claim that
    // whole span, because the export covers every loaded row.
    const filename = walletLedgerCsvFilename(LOADED_ROWS);
    const [, from, to] = filename.match(
      /wallet-activity-(\d{4}-\d{2}-\d{2})_to_(\d{4}-\d{2}-\d{2})\.csv/,
    ) ?? [];
    const spanDays = (new Date(to as string).getTime() - new Date(from as string).getTime()) / 86_400_000;
    // 2026-06-14 → 2026-12-16 is 185 days; a timezone shift moves both
    // boundaries together, so the span is 185 ± 1 in every locale.
    expect(spanDays).toBeGreaterThanOrEqual(184);
    expect(spanDays).toBeLessThanOrEqual(186);
  });

  it('a single covered day names that day alone', () => {
    const sameDay = [
      ledgerItem({ id: 5, kind: 'SALE', createdAt: '2026-06-15T12:00:00.000Z' }),
      ledgerItem({ id: 6, kind: 'FEE', createdAt: '2026-06-15T12:30:00.000Z' }),
    ];
    expect(walletLedgerCsvFilename(sameDay)).toMatch(/^wallet-activity-\d{4}-\d{2}-\d{2}\.csv$/);
  });

  it('rows whose clock cannot be read contribute no range — the name claims none rather than a wrong one', () => {
    const undated = [
      ledgerItem({ id: 7, kind: 'SALE', createdAt: 'not-a-timestamp' }),
    ];
    expect(walletLedgerCsvFilename(undated)).toBe('wallet-activity.csv');
  });
});

describe('the share mechanism is the Co-Own statements grammar exactly', () => {
  it('writes the loaded rows to the cache and hands them to the share sheet', async () => {
    mocks.fileSystem.cacheDirectory = '/mock-cache/';
    mocks.writeAsStringAsync.mockResolvedValue(undefined);
    mocks.shareOpen.mockResolvedValue(undefined);

    await shareWalletLedgerCsv(LOADED_ROWS);

    const expectedFilename = walletLedgerCsvFilename(LOADED_ROWS);
    expect(mocks.writeAsStringAsync).toHaveBeenCalledTimes(1);
    const [path, csv, options] = mocks.writeAsStringAsync.mock.calls[0] as [
      string, string, { encoding: string },
    ];
    expect(path).toBe(`/mock-cache/${expectedFilename}`);
    // BOM so a spreadsheet detects UTF-8, CRLF per RFC 4180 — the Co-Own
    // file grammar; the rows come from ledgerToCsv, oldest first.
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('\r\n');
    expect(csv).toContain('Date,Description,Type,Asset,Amount,Balance');
    expect(options).toEqual({ encoding: 'utf8' });

    expect(mocks.shareOpen).toHaveBeenCalledTimes(1);
    expect(mocks.shareOpen).toHaveBeenCalledWith({
      url: `/mock-cache/${expectedFilename}`,
      type: 'text/csv',
      filename: expectedFilename,
      // A cancelled share is not an error — the user closing the sheet is
      // not a failed export.
      failOnCancel: false,
    });
  });

  it('refuses to write an empty export rather than shipping an empty file', async () => {
    mocks.fileSystem.cacheDirectory = '/mock-cache/';
    await expect(shareWalletLedgerCsv([])).rejects.toThrow('There is no wallet activity to export yet');
    expect(mocks.writeAsStringAsync).not.toHaveBeenCalled();
    expect(mocks.shareOpen).not.toHaveBeenCalled();
  });

  it('names the missing device storage instead of failing silently', async () => {
    mocks.fileSystem.cacheDirectory = null;
    await expect(shareWalletLedgerCsv(LOADED_ROWS)).rejects.toThrow('Device file storage is unavailable');
    expect(mocks.shareOpen).not.toHaveBeenCalled();
  });
});

describe('the export is wired to the canonical Activity surface, honestly', () => {
  it('the canonical Activity destination carries the one export action', () => {
    const screen = source('../screens/WalletHistoryScreen.tsx');
    expect(screen).toContain('exportable');
    // The wallet home's recent-activity section must not grow a second
    // export action — one canonical destination, one export.
    const activitySection = source('../components/wallet/WalletActivitySection.tsx');
    expect(activitySection).not.toContain('exportable');
  });

  it('the export covers the loaded items — not a refetch, not a claim about full history', () => {
    const text = source('../components/wallet/WalletTransactionHistory.tsx');
    // The rows handed to the share are the list's own loaded state.
    expect(text).toContain('shareWalletLedgerCsv(items)');
    // The partial-coverage note is gated on the pagination cursor — the
    // ledger's own exhausted state is the only thing that may imply
    // "everything", and a page that could not be read is not the end.
    expect(text).toContain('hasMore ? (');
    expect(text).toContain('wallet.history.exportPartial');
    expect(text).toContain('wallet.history.exportPartialNoRange');
  });

  it('the failure rides the toast grammar with the wallet\'s own honest copy', () => {
    const text = source('../components/wallet/WalletTransactionHistory.tsx');
    expect(text).toContain('parseApiError');
    expect(text).toContain('wallet.history.exportError');
    const en = JSON.parse(source('../i18n/locales/en.json'));
    const history = en.commerce.wallet.history;
    expect(history.exportError).toBeTruthy();
    expect(history.exportCsv).toBeTruthy();
    expect(history.exportPartial).toContain('{{range}}');
  });

  it('the export row is one action, not a toolbar', () => {
    const text = source('../components/wallet/WalletTransactionHistory.tsx');
    // Exactly one export control renders — the family's text-action row.
    expect(text.match(/exportRow/g)?.length ?? 0).toBeGreaterThan(0);
    expect(text.match(/onPress=\{\(\) => void handleExport\(\)\}/g) ?? []).toHaveLength(1);
  });
});