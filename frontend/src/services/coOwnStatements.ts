import { fetchJson } from '../lib/apiClient';
import * as FileSystem from 'expo-file-system/legacy';
import Share from 'react-native-share';

export interface CoOwnTaxDocument {
  taxYear: string;
  startDate: string;
  endDate: string;
  timezone: 'Europe/London';
  currency: 'GBP';
  summary: { totalPurchasesGbpMinor: number; totalSalesGbpMinor: number; totalDistributionsGbpMinor: number; realizedPnlGbpMinor: number };
  purchases: Array<{ assetId: string; totalGbpMinor: number; units: number; executionCount: number }>;
  sales: Array<{ assetId: string; totalGbpMinor: number; units: number; executionCount: number }>;
  distributions: Array<{ assetId: string; totalGbpMinor: number; count: number }>;
  generatedAt: string;
}

export async function fetchCoOwnTaxDocument(taxYear?: string): Promise<CoOwnTaxDocument> {
  const query = taxYear ? `?taxYear=${encodeURIComponent(taxYear)}` : '';
  const payload = await fetchJson<{ ok?: boolean; taxDocument?: CoOwnTaxDocument }>(`/users/me/co-own/tax-documents${query}`);
  if (!payload.ok || payload.taxDocument?.currency !== 'GBP' || !payload.taxDocument.taxYear || payload.taxDocument.timezone!=='Europe/London') {
    throw new Error('Co-Own statement response is invalid');
  }
  return payload.taxDocument;
}

function cell(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

export function coOwnTaxDocumentCsv(document: CoOwnTaxDocument): string {
  const rows: Array<Array<string | number>> = [
    ['Co-Own annual statement', document.taxYear], ['Timezone',document.timezone], ['Period starts', document.startDate], ['Period ends (exclusive)', document.endDate],
    ['Purchases GBP', (document.summary.totalPurchasesGbpMinor / 100).toFixed(2)],
    ['Sales GBP', (document.summary.totalSalesGbpMinor / 100).toFixed(2)],
    ['Distributions GBP', (document.summary.totalDistributionsGbpMinor / 100).toFixed(2)],
    ['Realised P&L GBP', (document.summary.realizedPnlGbpMinor / 100).toFixed(2)],
    [], ['Type', 'Asset ID', 'Amount GBP', 'Units', 'Count'],
    ...document.purchases.map((row) => ['purchase', row.assetId, (row.totalGbpMinor / 100).toFixed(2), row.units, row.executionCount]),
    ...document.sales.map((row) => ['sale', row.assetId, (row.totalGbpMinor / 100).toFixed(2), row.units, row.executionCount]),
    ...document.distributions.map((row) => ['distribution', row.assetId, (row.totalGbpMinor / 100).toFixed(2), '', row.count]),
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
