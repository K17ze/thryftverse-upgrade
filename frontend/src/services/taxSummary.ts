import { fetchJson } from '../lib/apiClient';
import * as FileSystem from 'expo-file-system/legacy';
import Share from 'react-native-share';

/**
 * The seller's annual tax-year money statement (commerce leg).
 *
 * Contract mirror of GET /users/me/tax-summary. The document states figures
 * from the seller's own ledger tape — it never folds in co-own legs (co-own
 * has its own statement), never carries a buyer-side figure, and never
 * states a fee the backend could not evidence: `payoutFeesGbpMinor` is null
 * when this year's payout rows carry no persisted fee statement (unknown,
 * fail-closed — the surface renders no fee line, never a fabricated £0.00).
 *
 * GBP minor units throughout; the period is the ukTaxYearPeriod half-open
 * London interval the backend binds.
 */
export interface SellerTaxSummary {
  taxYear: string;
  startDate: string;
  endDate: string;
  timezone: 'Europe/London';
  currency: 'GBP';
  summary: {
    grossSaleProceedsGbpMinor: number;
    refundsNetGbpMinor: number;
    platformFeesGbpMinor: number;
    shippingFeesCollectedGbpMinor: number;
    shippingFeesPaidGbpMinor: number;
    /** null = no persisted fee statement for this year's payouts: unknown. */
    payoutFeesGbpMinor: number | null;
    payoutFeeStatementsMissingCount: number;
    payoutRequestsCount: number;
    payoutsPaidGbpMinor: number;
    netToWalletGbpMinor: number;
  };
  /** Tax years with real posted activity, newest first. Empty = none. */
  years: string[];
  /** True when the years list was capped to the most recent TAX_STATEMENT_YEAR_CAP years. */
  yearsTruncated: boolean;
  generatedAt: string;
}

export async function fetchSellerTaxSummary(taxYear?: string): Promise<SellerTaxSummary> {
  const query = taxYear ? `?taxYear=${encodeURIComponent(taxYear)}` : '';
  const payload: unknown = await fetchJson<unknown>(`/users/me/tax-summary${query}`);
  if (!isRecord(payload) || payload.ok !== true || !isValidTaxSummary(payload.taxSummary)) {
    throw new Error('Tax summary response is invalid');
  }
  return payload.taxSummary;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeMinor(value: unknown, allowNegative = false): value is number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && (allowNegative || value >= 0);
}

function isTaxYearLabel(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{4}$/.test(value)
    && Number(value.slice(5)) === Number(value.slice(0, 4)) + 1;
}

function isValidTaxSummary(value: unknown): value is SellerTaxSummary {
  if (!isRecord(value)
    || !isTaxYearLabel(value.taxYear)
    || value.startDate !== `${value.taxYear.slice(0, 4)}-04-06`
    || value.endDate !== `${value.taxYear.slice(5)}-04-06`
    || value.timezone !== 'Europe/London'
    || value.currency !== 'GBP'
    || typeof value.generatedAt !== 'string'
    || !Number.isFinite(Date.parse(value.generatedAt))
    || !Array.isArray(value.years)
    || !value.years.every(isTaxYearLabel)
    || typeof value.yearsTruncated !== 'boolean'
    || !isRecord(value.summary)) return false;

  const summary = value.summary;
  return isSafeMinor(summary.grossSaleProceedsGbpMinor)
    && isSafeMinor(summary.refundsNetGbpMinor)
    && isSafeMinor(summary.platformFeesGbpMinor)
    && isSafeMinor(summary.shippingFeesCollectedGbpMinor)
    && isSafeMinor(summary.shippingFeesPaidGbpMinor)
    && (summary.payoutFeesGbpMinor === null || isSafeMinor(summary.payoutFeesGbpMinor))
    && isSafeMinor(summary.payoutFeeStatementsMissingCount)
    && isSafeMinor(summary.payoutRequestsCount)
    && isSafeMinor(summary.payoutsPaidGbpMinor)
    // Net is the stated trading identity — it can be negative when refunds
    // and fees exceed gross, and must never be clamped by the contract.
    && isSafeMinor(summary.netToWalletGbpMinor, true);
}

// ── CSV export ─────────────────────────────────────────────────────────────
// The Co-Own statements file grammar exactly (services/coOwnStatements.ts):
// BOM so a spreadsheet detects UTF-8, CRLF per RFC 4180, quoted cells,
// cache directory → UTF-8 write → share sheet with failOnCancel: false.

function cell(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function gbp(minor: number): string {
  return (minor / 100).toFixed(2);
}

export function sellerTaxSummaryCsv(summary: SellerTaxSummary): string {
  const s = summary.summary;
  const rows: Array<Array<string | number>> = [
    ['Thryftverse seller tax statement', summary.taxYear],
    ['Timezone', summary.timezone],
    ['Period starts', summary.startDate],
    ['Period ends (exclusive)', summary.endDate],
    ['Currency', summary.currency],
    ['Gross sale proceeds GBP', gbp(s.grossSaleProceedsGbpMinor)],
    ['Refunds GBP', gbp(s.refundsNetGbpMinor)],
    ['Platform fees GBP', gbp(s.platformFeesGbpMinor)],
    ['Shipping fees collected GBP', gbp(s.shippingFeesCollectedGbpMinor)],
    ['Shipping fees paid GBP', gbp(s.shippingFeesPaidGbpMinor)],
    // An unstated fee travels as unstated — the file never invents a zero
    // the backend declared unknown.
    ['Payout fees GBP', s.payoutFeesGbpMinor === null ? 'not stated' : gbp(s.payoutFeesGbpMinor)],
    ...(s.payoutFeeStatementsMissingCount > 0
      ? [['Payout rows without a fee statement', s.payoutFeeStatementsMissingCount]]
      : []),
    ['Payouts paid GBP', gbp(s.payoutsPaidGbpMinor)],
    ['Net trading proceeds GBP', gbp(s.netToWalletGbpMinor)],
    [],
    ['This statement reports figures from the Thryftverse ledger. It is not tax advice.'],
  ];
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n');
}

/** The export file's name — the covered tax year rides in it, so a file
 *  re-opened next year still says which period it states. */
export function sellerTaxSummaryCsvFilename(summary: SellerTaxSummary): string {
  return `tax-statement-${summary.taxYear}.csv`;
}

export async function shareSellerTaxSummaryCsv(summary: SellerTaxSummary): Promise<void> {
  const directory = FileSystem.cacheDirectory;
  if (!directory) throw new Error('Device file storage is unavailable');
  const filename = sellerTaxSummaryCsvFilename(summary);
  const path = `${directory}${filename}`;
  await FileSystem.writeAsStringAsync(path, sellerTaxSummaryCsv(summary), { encoding: FileSystem.EncodingType.UTF8 });
  await Share.open({ url: path, type: 'text/csv', filename, failOnCancel: false });
}