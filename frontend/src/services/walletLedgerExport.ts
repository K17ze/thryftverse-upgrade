import * as FileSystem from 'expo-file-system/legacy';
import Share from 'react-native-share';
import { ledgerToCsv } from '../components/wallet/ledgerViewModels';
import type { WalletLedgerItem } from './walletApi';
import { localDayKey } from '../utils/dateFormat';

/**
 * The wallet ledger CSV export — the built `ledgerToCsv` finally wired to a
 * surface, sharing the file grammar the Co-Own statements export established
 * (services/coOwnStatements.ts): cache directory → UTF-8 write → share
 * sheet with `failOnCancel: false`, BOM-prefixed and CRLF-terminated so the
 * file opens cleanly in a spreadsheet.
 *
 * Honesty boundary: this exports the rows the caller holds — the LOADED
 * ledger pages, never a claim about the full history. The filename carries
 * the covered date range so the artifact states its own scope wherever it
 * travels; the caller is responsible for saying, before the share sheet
 * opens, when the loaded pages are not the whole ledger.
 */

/** The export file's name. The covered range rides in it: the oldest and
 *  newest loaded rows' calendar days on the reader's clock
 *  (`localDayKey` — the same day authority the ledger's grouping uses), so
 *  a file re-opened next month still says what it covers. A single covered
 *  day names that day alone; rows whose clock cannot be read contribute
 *  nothing to the range (and with no readable clock at all, the name claims
 *  no range rather than a wrong one). */
export function walletLedgerCsvFilename(items: WalletLedgerItem[]): string {
  const dayKeys = items
    .map((item) => localDayKey(item.createdAt))
    .filter((key): key is string => key != null)
    .sort();
  if (dayKeys.length === 0) {
    return 'wallet-activity.csv';
  }
  const from = dayKeys[0];
  const to = dayKeys[dayKeys.length - 1];
  return from === to
    ? `wallet-activity-${from}.csv`
    : `wallet-activity-${from}_to_${to}.csv`;
}

/**
 * Write the loaded ledger rows as CSV and open the share sheet. Resolves
 * when the sheet has been handed off (a cancelled share is not an error —
 * `failOnCancel: false`); rejects when the file could not be written or
 * shared, which the caller surfaces through its own error channel.
 */
export async function shareWalletLedgerCsv(items: WalletLedgerItem[]): Promise<void> {
  if (items.length === 0) {
    // Nothing loaded, nothing to export — the caller disables the action on
    // an empty ledger; this is the second gate, not the first.
    throw new Error('There is no wallet activity to export yet');
  }
  const directory = FileSystem.cacheDirectory;
  if (!directory) throw new Error('Device file storage is unavailable');
  // The Co-Own file grammar exactly: BOM so a spreadsheet detects UTF-8,
  // CRLF per RFC 4180. The rows themselves come from ledgerToCsv — the
  // wallet's established export shape, oldest first.
  const csv = `\uFEFF${ledgerToCsv(items).split('\n').join('\r\n')}`;
  const filename = walletLedgerCsvFilename(items);
  const path = `${directory}${filename}`;
  await FileSystem.writeAsStringAsync(path, csv, { encoding: FileSystem.EncodingType.UTF8 });
  await Share.open({ url: path, type: 'text/csv', filename, failOnCancel: false });
}