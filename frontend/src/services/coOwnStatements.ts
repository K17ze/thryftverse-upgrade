import { fetchJson } from '../lib/apiClient';
import * as FileSystem from 'expo-file-system/legacy';
import Share from 'react-native-share';

export interface CoOwnTaxDocument {
  taxYear: string;
  startDate: string;
  endDate: string;
  timezone: 'Europe/London';
  currency: 'GBP';
  // C9: fee transparency + reinvest_failed visibility. Optional so a
  // pre-migration backend payload still parses — absent reads as zero.
  summary: {
    totalPurchasesGbpMinor: number; totalSalesGbpMinor: number; totalDistributionsGbpMinor: number; realizedPnlGbpMinor: number;
    totalPurchaseFeesGbpMinor?: number; totalSaleFeesGbpMinor?: number; totalReinvestFailedGbpMinor?: number;
  };
  purchases: Array<{ assetId: string; totalGbpMinor: number; units: number; executionCount: number; feesGbpMinor?: number }>;
  sales: Array<{ assetId: string; totalGbpMinor: number; units: number; executionCount: number; feesGbpMinor?: number }>;
  distributions: Array<{ assetId: string; totalGbpMinor: number; count: number; reinvestFailedGbpMinor?: number; reinvestFailedCount?: number }>;
  /** Tax years with real settled activity, newest first. Optional so a
   *  pre-years backend payload still parses — the picker then falls back to
   *  the free-text field, exactly as before. */
  years?: string[];
  /** True when the years list was capped to the most recent years. */
  yearsTruncated?: boolean;
  generatedAt: string;
}

export async function fetchCoOwnTaxDocument(taxYear?: string): Promise<CoOwnTaxDocument> {
  const query = taxYear ? `?taxYear=${encodeURIComponent(taxYear)}` : '';
  const payload: unknown = await fetchJson<unknown>(`/users/me/co-own/tax-documents${query}`);
  if (!isRecord(payload) || payload.ok !== true || !isValidTaxDocument(payload.taxDocument)) {
    throw new Error('Co-Own statement response is invalid');
  }
  return payload.taxDocument;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeMinor(value: unknown, allowNegative = false): value is number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && (allowNegative || value >= 0);
}

function isValidTaxDocument(value: unknown): value is CoOwnTaxDocument {
  if (!isRecord(value)
    || typeof value.taxYear !== 'string'
    || !/^\d{4}-\d{4}$/.test(value.taxYear)
    || Number(value.taxYear.slice(5)) !== Number(value.taxYear.slice(0, 4)) + 1
    || value.startDate !== `${value.taxYear.slice(0, 4)}-04-06`
    || value.endDate !== `${value.taxYear.slice(5)}-04-06`
    || value.timezone !== 'Europe/London'
    || value.currency !== 'GBP'
    || typeof value.generatedAt !== 'string'
    || !Number.isFinite(Date.parse(value.generatedAt))
    || !isRecord(value.summary)
    || !Array.isArray(value.purchases)
    || !Array.isArray(value.sales)
    || !Array.isArray(value.distributions)) return false;

  const summary = value.summary;
  if (!isSafeMinor(summary.totalPurchasesGbpMinor)
    || !isSafeMinor(summary.totalSalesGbpMinor)
    || !isSafeMinor(summary.totalDistributionsGbpMinor)
    || !isSafeMinor(summary.realizedPnlGbpMinor, true)
    || (summary.totalPurchaseFeesGbpMinor !== undefined && !isSafeMinor(summary.totalPurchaseFeesGbpMinor))
    || (summary.totalSaleFeesGbpMinor !== undefined && !isSafeMinor(summary.totalSaleFeesGbpMinor))
    || (summary.totalReinvestFailedGbpMinor !== undefined && !isSafeMinor(summary.totalReinvestFailedGbpMinor))) return false;

  const validTrade = (row: unknown): boolean => isRecord(row)
    && typeof row.assetId === 'string' && row.assetId.length > 0
    && isSafeMinor(row.totalGbpMinor)
    && Number.isSafeInteger(row.units) && Number(row.units) >= 0
    && Number.isSafeInteger(row.executionCount) && Number(row.executionCount) >= 0
    && (row.feesGbpMinor === undefined || isSafeMinor(row.feesGbpMinor));
  const validDistribution = (row: unknown): boolean => isRecord(row)
    && typeof row.assetId === 'string' && row.assetId.length > 0
    && isSafeMinor(row.totalGbpMinor)
    && Number.isSafeInteger(row.count) && Number(row.count) >= 0
    && (row.reinvestFailedGbpMinor === undefined || isSafeMinor(row.reinvestFailedGbpMinor))
    && (row.reinvestFailedCount === undefined || (Number.isSafeInteger(row.reinvestFailedCount) && Number(row.reinvestFailedCount) >= 0));

  // Years-with-activity: optional (pre-years payloads parse), but when
  // present every entry must be a real tax-year label and the cap flag a
  // boolean — a malformed list must not reach the picker.
  if (value.years !== undefined) {
    if (!Array.isArray(value.years)) return false;
    const isTaxYear = (entry: unknown): boolean => typeof entry === 'string'
      && /^\d{4}-\d{4}$/.test(entry)
      && Number(entry.slice(5)) === Number(entry.slice(0, 4)) + 1;
    if (!value.years.every(isTaxYear)) return false;
  }
  if (value.yearsTruncated !== undefined && typeof value.yearsTruncated !== 'boolean') return false;

  return value.purchases.every(validTrade) && value.sales.every(validTrade) && value.distributions.every(validDistribution);
}

function cell(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

export function coOwnTaxDocumentCsv(document: CoOwnTaxDocument): string {
  const rows: Array<Array<string | number>> = [
    ['Co-Own annual statement', document.taxYear], ['Timezone',document.timezone], ['Period starts', document.startDate], ['Period ends (exclusive)', document.endDate],
    ['Purchases GBP', (document.summary.totalPurchasesGbpMinor / 100).toFixed(2)],
    ['Purchase fees GBP', ((document.summary.totalPurchaseFeesGbpMinor ?? 0) / 100).toFixed(2)],
    ['Sales GBP', (document.summary.totalSalesGbpMinor / 100).toFixed(2)],
    ['Sale fees GBP', ((document.summary.totalSaleFeesGbpMinor ?? 0) / 100).toFixed(2)],
    ['Distributions GBP', (document.summary.totalDistributionsGbpMinor / 100).toFixed(2)],
    ['Reinvest failed GBP', ((document.summary.totalReinvestFailedGbpMinor ?? 0) / 100).toFixed(2)],
    ['Realised P&L GBP', (document.summary.realizedPnlGbpMinor / 100).toFixed(2)],
    [], ['Type', 'Asset ID', 'Amount GBP', 'Fees GBP', 'Units', 'Count'],
    ...document.purchases.map((row) => ['purchase', row.assetId, (row.totalGbpMinor / 100).toFixed(2), ((row.feesGbpMinor ?? 0) / 100).toFixed(2), row.units, row.executionCount]),
    ...document.sales.map((row) => ['sale', row.assetId, (row.totalGbpMinor / 100).toFixed(2), ((row.feesGbpMinor ?? 0) / 100).toFixed(2), row.units, row.executionCount]),
    ...document.distributions.map((row) => ['distribution', row.assetId, (row.totalGbpMinor / 100).toFixed(2), ((row.reinvestFailedGbpMinor ?? 0) / 100).toFixed(2), '', row.count]),
  ];
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n');
}

export async function shareCoOwnTaxDocument(document: CoOwnTaxDocument): Promise<void> {
  const directory = FileSystem.cacheDirectory;
  if (!directory) throw new Error('Device file storage is unavailable');
  const path = `${directory}co-own-statement-${document.taxYear}.csv`;
  await FileSystem.writeAsStringAsync(path, coOwnTaxDocumentCsv(document), { encoding: FileSystem.EncodingType.UTF8 });
  await Share.open({ url: path, type: 'text/csv', filename: `co-own-statement-${document.taxYear}.csv`, failOnCancel: false });
}
