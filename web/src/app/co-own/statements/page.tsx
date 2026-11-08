'use client';

import { useState } from 'react';
import { fetchCoOwnTaxDocument, type CoOwnTaxDocument } from '@/lib/api/services/coown';
import { gbp, signedGbp } from '@/components/coown/format';

const INPUT_CLASS =
  'h-11 w-full rounded-md border border-border bg-input px-3.5 text-body tnum text-input-text placeholder:text-text-muted transition-colors focus:border-text-muted';
const PRIMARY_BUTTON_CLASS =
  'pressable flex h-11 items-center justify-center rounded-md bg-brand px-4 text-body font-semibold text-text-inverse hover:bg-brand-pressed disabled:opacity-40';
const SECONDARY_BUTTON_CLASS =
  'pressable flex h-11 items-center justify-center rounded-md border border-border px-4 text-body font-semibold text-text-primary hover:border-text-muted disabled:opacity-40';

function csvCell(value: string | number): string {
  const text = String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

export default function CoOwnStatementsPage() {
  const [taxYear, setTaxYear] = useState('');
  const [statement, setStatement] = useState<CoOwnTaxDocument | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    setError('');
    try {
      setStatement(await fetchCoOwnTaxDocument(taxYear || undefined));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load statement');
    } finally {
      setLoading(false);
    }
  }

  function download() {
    if (!statement) return;
    const rows: Array<Array<string | number>> = [
      ['Co-Own annual statement', statement.taxYear],
      ['Timezone',statement.timezone], ['Period starts', statement.startDate], ['Period ends (exclusive)', statement.endDate],
      ['Purchases GBP', (statement.summary.totalPurchasesGbpMinor / 100).toFixed(2)],
      ['Purchase fees GBP', ((statement.summary.totalPurchaseFeesGbpMinor ?? 0) / 100).toFixed(2)],
      ['Sales GBP', (statement.summary.totalSalesGbpMinor / 100).toFixed(2)],
      ['Sale fees GBP', ((statement.summary.totalSaleFeesGbpMinor ?? 0) / 100).toFixed(2)],
      ['Distributions GBP', (statement.summary.totalDistributionsGbpMinor / 100).toFixed(2)],
      ['Reinvest failed GBP', ((statement.summary.totalReinvestFailedGbpMinor ?? 0) / 100).toFixed(2)],
      ['Realised P&L GBP', (statement.summary.realizedPnlGbpMinor / 100).toFixed(2)],
      [], ['Type', 'Asset ID', 'Amount GBP', 'Fees GBP', 'Units', 'Count'],
      ...statement.purchases.map((row) => ['purchase', row.assetId, (row.totalGbpMinor / 100).toFixed(2), ((row.feesGbpMinor ?? 0) / 100).toFixed(2), row.units, row.executionCount]),
      ...statement.sales.map((row) => ['sale', row.assetId, (row.totalGbpMinor / 100).toFixed(2), ((row.feesGbpMinor ?? 0) / 100).toFixed(2), row.units, row.executionCount]),
      ...statement.distributions.map((row) => ['distribution', row.assetId, (row.totalGbpMinor / 100).toFixed(2), ((row.reinvestFailedGbpMinor ?? 0) / 100).toFixed(2), '', row.count]),
    ];
    const blob = new Blob(['\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `co-own-statement-${statement.taxYear}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const realizedPnl = statement?.summary.realizedPnlGbpMinor ?? 0;
  const realizedPnlClass = realizedPnl > 0 ? 'text-coown-up' : realizedPnl < 0 ? 'text-coown-down' : 'text-text-primary';

  return (
    <main className="mx-auto max-w-page px-5 py-10">
      <p className="text-meta uppercase tracking-wide text-text-muted">Co-Own</p>
      <h1 className="mt-1 text-screen-title font-semibold text-text-primary">Co-Own statements</h1>
      <p className="mt-2 text-caption text-text-secondary">Annual GBP activity for the UK tax year, 6 April through 5 April.</p>
      <div className="mt-6 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-meta text-text-secondary">Tax year (optional, e.g. 2025-2026)
          <input className={`${INPUT_CLASS} w-56`} value={taxYear} onChange={(event) => setTaxYear(event.target.value)} placeholder="Current tax year" />
        </label>
        <button className={PRIMARY_BUTTON_CLASS} disabled={loading} onClick={() => void load()}>{loading ? 'Loading…' : 'Load statement'}</button>
      </div>
      {error && <p role="alert" className="mt-4 text-meta text-danger-text">{error}</p>}
      {statement && <section className="mt-8 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div><h2 className="text-section-title font-medium text-text-primary">{statement.taxYear}</h2><p className="text-caption text-text-secondary">{statement.startDate} to {statement.endDate} (end exclusive, {statement.timezone})</p></div>
          <button className={SECONDARY_BUTTON_CLASS} onClick={download}>Download CSV</button>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-md border border-border-subtle p-3"><dt className="text-meta text-text-muted">Purchases</dt><dd className="mt-1 tnum font-medium text-text-primary">{gbp(statement.summary.totalPurchasesGbpMinor / 100)}</dd></div>
          <div className="rounded-md border border-border-subtle p-3"><dt className="text-meta text-text-muted">Sales</dt><dd className="mt-1 tnum font-medium text-text-primary">{gbp(statement.summary.totalSalesGbpMinor / 100)}</dd></div>
          <div className="rounded-md border border-border-subtle p-3"><dt className="text-meta text-text-muted">Distributions</dt><dd className="mt-1 tnum font-medium text-text-primary">{gbp(statement.summary.totalDistributionsGbpMinor / 100)}</dd></div>
          <div className="rounded-md border border-border-subtle p-3"><dt className="text-meta text-text-muted">Realised P&L</dt><dd className={`mt-1 tnum font-medium ${realizedPnlClass}`}>{signedGbp(statement.summary.realizedPnlGbpMinor / 100)}</dd></div>
        </dl>
        {(statement.summary.totalPurchaseFeesGbpMinor ?? 0) + (statement.summary.totalSaleFeesGbpMinor ?? 0) > 0 ? (
          <p className="text-meta text-text-secondary tnum">
            Trading fees — purchases {gbp((statement.summary.totalPurchaseFeesGbpMinor ?? 0) / 100)}, sales {gbp((statement.summary.totalSaleFeesGbpMinor ?? 0) / 100)} (already reflected in the totals above).
          </p>
        ) : null}
        {(statement.summary.totalReinvestFailedGbpMinor ?? 0) > 0 ? (
          <p className="text-meta text-danger-text tnum">
            Reinvest failed — {gbp((statement.summary.totalReinvestFailedGbpMinor ?? 0) / 100)} of distributions could not be reinvested and was retained as cash, not credited to a new position.
          </p>
        ) : null}
        <p className="text-meta text-text-muted">Generated {new Date(statement.generatedAt).toLocaleString('en-GB')}</p>
      </section>}
    </main>
  );
}
