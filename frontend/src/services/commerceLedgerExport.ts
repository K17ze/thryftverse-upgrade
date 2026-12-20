import * as FileSystem from 'expo-file-system/legacy';
import Share from 'react-native-share';
import {
  listUserTransactions,
  type CommerceLedgerCategory,
  type UserTransaction,
  type UserTransactionFilters,
} from './commerceApi';
import { getCommerceLedgerKindMeta } from '../components/wallet/commerceLedgerViewModels';
import { localDayKey } from '../utils/dateFormat';

/**
 * The commerce ledger's full-range export — the range-parameterized leg over
 * GET /users/:userId/transactions (wave 102). Where the wallet ledger CSV
 * exports the rows the surface holds, this export walks the SERVER for the
 * complete history of the requested range: the filter is applied server-side
 * (`from`/`to`/`category`), and pagination continues past the loaded pages
 * until the range is exhausted or the disclosed cap is reached.
 *
 * Honesty boundary (the wave-68 statement grammar): the file states its own
 * coverage wherever it travels. The filename carries the covered date range;
 * when the range holds more entries than the cap, the surface says so before
 * the share sheet opens and the CSV itself carries a coverage row — a bounded
 * money record never reads as the whole history.
 */

/** The export's disclosed cap. The loop stops here even when the range holds
 *  more, and every consumer of the stop (the surface's meta line, the CSV's
 *  coverage row) discloses it. Sized like the DSAR export's wallet-ledger
 *  bound: far beyond a plausible year of activity, bounded so a decade-old
 *  account cannot spin an unbounded fetch on a phone. */
export const COMMERCE_LEDGER_EXPORT_CAP = 2000;

/** The page size the ledger read accepts (the endpoint's own max) — the
 *  export walks the range in the largest server-blessed pages. */
const EXPORT_PAGE_SIZE = 200;

export interface CommerceLedgerExportResult {
  rows: UserTransaction[];
  /** The server's row count for the same filters — the truth the cap
   *  disclosure is measured against. */
  total: number;
  /** True when the cap stopped the walk before the range was exhausted. */
  capped: boolean;
}

/**
 * Walk the complete history for one range/category from the server. Pages
 * are appended newest-first as the endpoint returns them; the caller sorts
 * for the artifact. Stops on exhaustion, an empty page (a page the count
 * promised that did not arrive — the walk reports what it holds, never
 * invents the rest), or the disclosed cap.
 */
export async function fetchCommerceLedgerExportRows(
  userId: string,
  filters: UserTransactionFilters,
): Promise<CommerceLedgerExportResult> {
  const rows: UserTransaction[] = [];
  let total = 0;
  let offset = 0;

  while (rows.length < COMMERCE_LEDGER_EXPORT_CAP) {
    const page = await listUserTransactions(userId, EXPORT_PAGE_SIZE, offset, filters);
    total = page.total;
    if (page.items.length === 0) break;
    rows.push(...page.items);
    offset += page.items.length;
    if (offset >= total) break;
  }

  return {
    rows,
    total,
    capped: rows.length >= COMMERCE_LEDGER_EXPORT_CAP && total > rows.length,
  };
}

/** RFC-4180 escaping — the wallet export's grammar (quoted when the cell
 *  carries a quote, comma or newline). */
function csvEscape(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The export file's name — the covered date range rides in it (the same
 *  grammar walletLedgerCsvFilename and the tax statement use), so a file
 *  re-opened months later still says which span it states. The range is the
 *  rows the file holds, read on the reader's clock through the ledger's own
 *  day authority. */
export function commerceLedgerCsvFilename(rows: UserTransaction[]): string {
  const dayKeys = rows
    .map((row) => localDayKey(row.createdAt))
    .filter((key): key is string => key != null)
    .sort();
  if (dayKeys.length === 0) return 'order-activity.csv';
  const from = dayKeys[0];
  const to = dayKeys[dayKeys.length - 1];
  return from === to
    ? `order-activity-${from}.csv`
    : `order-activity-${from}_to_${to}.csv`;
}

/** The CSV body — the export shape the wallet ledger's export established,
 *  minus the running balance this ledger does not state: the endpoint
 *  returns posted entries, not a balance history, and a column of invented
 *  balances would be a fabricated figure. Oldest first; when capped, the
 *  file carries its own coverage row so the bound travels with the data. */
export function commerceLedgerCsv(
  rows: UserTransaction[],
  coverage: { capped: boolean; total: number },
): string {
  const header = 'Date,Description,Type,Direction,AmountGBP';
  const body = [...rows]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id, undefined, { numeric: true }))
    .map((row) => {
      const meta = getCommerceLedgerKindMeta(row.type, row.lineType);
      return [
        row.createdAt.slice(0, 10),
        meta.label,
        row.lineType,
        row.direction,
        Math.abs(row.amount).toFixed(2),
      ].map((cell) => csvEscape(String(cell))).join(',');
    });

  const tail: string[] = [];
  if (coverage.capped) {
    tail.push(csvEscape(`Coverage: most recent ${rows.length} of ${coverage.total} entries in this range — the export is capped.`));
  }
  tail.push(csvEscape('Figures from the Thryftverse ledger.'));

  return [header, ...body, ...tail].join('\n');
}

/** Write the export and open the share sheet — the Co-Own/wallet file
 *  grammar exactly: BOM so a spreadsheet detects UTF-8, CRLF per RFC 4180,
 *  cache directory → UTF-8 write → share sheet with `failOnCancel: false`
 *  (a cancelled share is not an error). */
export async function shareCommerceLedgerCsv(result: CommerceLedgerExportResult): Promise<void> {
  if (result.rows.length === 0) {
    // The caller disables the action on an empty range; this is the second
    // gate, not the first — an export never writes an empty file.
    throw new Error('There is no commerce activity to export for this range');
  }
  const directory = FileSystem.cacheDirectory;
  if (!directory) throw new Error('Device file storage is unavailable');
  const csv = `\uFEFF${commerceLedgerCsv(result.rows, { capped: result.capped, total: result.total }).split('\n').join('\r\n')}`;
  const filename = commerceLedgerCsvFilename(result.rows);
  const path = `${directory}${filename}`;
  await FileSystem.writeAsStringAsync(path, csv, { encoding: FileSystem.EncodingType.UTF8 });
  await Share.open({ url: path, type: 'text/csv', filename, failOnCancel: false });
}