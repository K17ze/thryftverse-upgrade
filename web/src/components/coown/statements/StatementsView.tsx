'use client';

/**
 * /co-own/statements — the annual GBP tax statement. Port of the mobile
 * CoOwnStatementsScreen onto the department grammar: editorial header +
 * CoOwnNav, validated tax-year loader, a flat hairline ledger for the
 * summary (the mobile Summary-row grammar, not cards), and the per-asset
 * activity tables the CSV already exports — purchases, sales and
 * distributions with fees and reinvest failures kept visible.
 *
 * Live-only account read: fixture mode renders the honest notice,
 * guests hit the sign-in wall. The current tax year loads on mount;
 * entering a year and pressing Load switches the document.
 */

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CoOwnNav } from '@/components/coown/CoOwnNav';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { ClientTime } from '@/components/ui/ClientTime';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { Notice } from '@/components/ui/Notice';
import { SellField, INPUT_CLASS } from '@/components/sell/SellField';
import { Skeleton } from '@/components/ui/Skeleton';
import { DATA_MODE } from '@/lib/api/client';
import {
  fetchCoOwnTaxDocument,
  type CoOwnTaxDocument,
} from '@/lib/api/services/coown';
import { useCoOwnAssets } from '@/lib/hooks/coown-queries';
import { useSession } from '@/lib/session/SessionProvider';
import { formatUnits, gbp, signedGbp } from '@/components/coown/format';

const TAX_YEAR_RE = /^\d{4}-\d{4}$/;

type TradeRow = CoOwnTaxDocument['purchases'][number];
type DistributionRow = CoOwnTaxDocument['distributions'][number];

function csvCell(value: string | number): string {
  const text = String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function downloadCsv(statement: CoOwnTaxDocument) {
  const rows: Array<Array<string | number>> = [
    ['Co-Own annual statement', statement.taxYear],
    ['Timezone', statement.timezone],
    ['Period starts', statement.startDate],
    ['Period ends (exclusive)', statement.endDate],
    ['Purchases GBP', (statement.summary.totalPurchasesGbpMinor / 100).toFixed(2)],
    ['Purchase fees GBP', ((statement.summary.totalPurchaseFeesGbpMinor ?? 0) / 100).toFixed(2)],
    ['Sales GBP', (statement.summary.totalSalesGbpMinor / 100).toFixed(2)],
    ['Sale fees GBP', ((statement.summary.totalSaleFeesGbpMinor ?? 0) / 100).toFixed(2)],
    ['Distributions GBP', (statement.summary.totalDistributionsGbpMinor / 100).toFixed(2)],
    ['Reinvest failed GBP', ((statement.summary.totalReinvestFailedGbpMinor ?? 0) / 100).toFixed(2)],
    ['Realised P&L GBP', (statement.summary.realizedPnlGbpMinor / 100).toFixed(2)],
    [],
    ['Type', 'Asset ID', 'Amount GBP', 'Fees GBP', 'Units', 'Count'],
    ...statement.purchases.map((row) => [
      'purchase',
      row.assetId,
      (row.totalGbpMinor / 100).toFixed(2),
      ((row.feesGbpMinor ?? 0) / 100).toFixed(2),
      row.units,
      row.executionCount,
    ]),
    ...statement.sales.map((row) => [
      'sale',
      row.assetId,
      (row.totalGbpMinor / 100).toFixed(2),
      ((row.feesGbpMinor ?? 0) / 100).toFixed(2),
      row.units,
      row.executionCount,
    ]),
    ...statement.distributions.map((row) => [
      'distribution',
      row.assetId,
      (row.totalGbpMinor / 100).toFixed(2),
      ((row.reinvestFailedGbpMinor ?? 0) / 100).toFixed(2),
      '',
      row.count,
    ]),
  ];
  // The BOM char is the UTF-8 BOM — keeps spreadsheet apps reading the file as UTF-8.
  const blob = new Blob(['\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `co-own-statement-${statement.taxYear}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function LedgerRow({
  label,
  value,
  tone = 'primary',
}: {
  label: string;
  value: string;
  /** 'muted' for fee breakdowns, 'danger' for retained-failure amounts,
   *  'strong' emphasis is carried by the P&L row's own weight. */
  tone?: 'primary' | 'muted' | 'danger';
}) {
  const ink =
    tone === 'danger'
      ? 'text-danger-text'
      : tone === 'muted'
        ? 'text-text-secondary'
        : 'text-text-primary';
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="text-body text-text-secondary">{label}</dt>
      <dd className={`tnum text-body font-medium ${ink}`}>{value}</dd>
    </div>
  );
}

export function StatementsView() {
  const router = useRouter();
  const { isGuest, sessionLoading } = useSession();
  const live = DATA_MODE === 'live';
  const assetsQ = useCoOwnAssets();

  // `yearInput` is what the user is typing; `requestedYear` is the
  // committed query — undefined means "current tax year" (the default
  // load on mount). Separating them keeps keystrokes from firing fetches.
  const [yearInput, setYearInput] = useState('');
  const [requestedYear, setRequestedYear] = useState<string | undefined>(undefined);
  const [yearError, setYearError] = useState('');

  const statementQ = useQuery({
    queryKey: ['coown', 'tax-document', requestedYear ?? ''],
    queryFn: ({ signal }) => fetchCoOwnTaxDocument(requestedYear, signal),
    enabled: live && !sessionLoading && !isGuest,
    // Switching years keeps the previous statement on screen while the
    // new document loads — a tax record shouldn't blank to a skeleton.
    placeholderData: keepPreviousData,
  });

  const assetTitle = useMemo(() => {
    const byId = new Map((assetsQ.data ?? []).map((a) => [a.id, a.title]));
    return (assetId: string) => byId.get(assetId) ?? 'Unknown market';
  }, [assetsQ.data]);

  const statement = statementQ.data ?? null;
  const summary = statement?.summary;

  const load = (e?: FormEvent) => {
    e?.preventDefault();
    const y = yearInput.trim();
    if (y && !TAX_YEAR_RE.test(y)) {
      setYearError('Enter a UK tax year such as 2025-2026');
      return;
    }
    setYearError('');
    setRequestedYear(y || undefined);
  };

  // ── Gates ──

  if (!live) {
    return (
      <div className="mx-auto w-full max-w-page px-4 py-8 sm:px-6">
        <EmptyState
          icon="document"
          title="Statements need the live backend"
          subtitle="Tax documents are generated from your real Co-Own activity — they're available in live data mode, not in this fixture build."
          actionLabel="Back to Co-Own"
          onAction={() => router.push('/co-own')}
        />
      </div>
    );
  }

  const bootLoading =
    sessionLoading || (!isGuest && (statementQ.isPending || assetsQ.isPending));

  if (bootLoading) {
    return (
      <div className="mx-auto w-full max-w-board px-4 pb-20 pt-8 sm:px-6 md:pt-10 lg:max-w-shell">
        <Skeleton className="h-9 w-52" />
        <Skeleton className="mt-3 h-4 w-72 max-w-full" />
        <div className="mt-8 flex gap-3">
          <Skeleton className="h-11 w-52" />
          <Skeleton className="h-11 w-32" />
        </div>
        <div className="mt-10 space-y-1.5" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      </div>
    );
  }

  if (isGuest) {
    return (
      <div className="mx-auto w-full max-w-board px-4 pb-20 pt-8 sm:px-6 md:pt-10 lg:max-w-shell">
        <EmptyState
          icon="document"
          title="Sign in to view statements"
          subtitle="Annual statements are generated from your Co-Own activity."
          actionLabel="Sign in"
          onAction={() => router.push('/auth')}
        />
      </div>
    );
  }

  if (statementQ.isError && !statement) {
    return (
      <div className="mx-auto w-full max-w-page px-4 py-8 sm:px-6">
        <EmptyState
          icon="document"
          title="Statement unavailable"
          subtitle="We couldn't load your Co-Own statement. Check your connection and try again."
          actionLabel="Retry"
          onAction={() => void statementQ.refetch()}
        />
      </div>
    );
  }

  // ── Content ──

  const purchaseFees = summary?.totalPurchaseFeesGbpMinor ?? 0;
  const saleFees = summary?.totalSaleFeesGbpMinor ?? 0;
  const reinvestFailed = summary?.totalReinvestFailedGbpMinor ?? 0;
  const realizedPnl = summary?.realizedPnlGbpMinor ?? 0;
  const pnlInk =
    realizedPnl > 0 ? 'text-coown-up' : realizedPnl < 0 ? 'text-coown-down' : 'text-text-primary';
  const hasActivity =
    statement !== null &&
    (statement.purchases.length > 0 ||
      statement.sales.length > 0 ||
      statement.distributions.length > 0);

  const tradeColumns: DataTableColumn<TradeRow>[] = [
    {
      id: 'asset',
      header: 'Asset',
      rowHeader: true,
      className: 'max-w-0',
      cell: (row) => (
        <Link
          href={`/co-own/${row.assetId}`}
          className="clamp-1 font-medium text-text-primary underline-offset-4 hover:underline"
        >
          {assetTitle(row.assetId)}
        </Link>
      ),
    },
    {
      id: 'amount',
      header: 'Amount',
      numeric: true,
      cell: (row) => gbp(row.totalGbpMinor / 100),
    },
    {
      id: 'fees',
      header: 'Fees',
      numeric: true,
      hideBelow: 'md',
      cell: (row) => (row.feesGbpMinor ? gbp(row.feesGbpMinor / 100) : '—'),
    },
    {
      id: 'units',
      header: 'Units',
      numeric: true,
      hideBelow: 'sm',
      cell: (row) => formatUnits(row.units),
    },
    {
      id: 'executions',
      header: 'Executions',
      numeric: true,
      hideBelow: 'lg',
      cell: (row) => row.executionCount,
    },
  ];

  const distributionColumns: DataTableColumn<DistributionRow>[] = [
    {
      id: 'asset',
      header: 'Asset',
      rowHeader: true,
      className: 'max-w-0',
      cell: (row) => (
        <Link
          href={`/co-own/${row.assetId}`}
          className="clamp-1 font-medium text-text-primary underline-offset-4 hover:underline"
        >
          {assetTitle(row.assetId)}
        </Link>
      ),
    },
    {
      id: 'amount',
      header: 'Amount',
      numeric: true,
      cell: (row) => gbp(row.totalGbpMinor / 100),
    },
    {
      id: 'reinvest-failed',
      header: 'Reinvest failed',
      numeric: true,
      hideBelow: 'md',
      cell: (row) =>
        row.reinvestFailedGbpMinor ? gbp(row.reinvestFailedGbpMinor / 100) : '—',
    },
    {
      id: 'count',
      header: 'Payments',
      numeric: true,
      cell: (row) => row.count,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-board px-4 pb-20 pt-8 sm:px-6 md:pt-10 lg:max-w-shell">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-editorial-display text-text-primary">Statements</h1>
          <p className="mt-2 text-meta text-text-secondary">
            Annual GBP activity for the UK tax year — 6 April through 5 April
          </p>
        </div>
        <CoOwnNav />
      </header>

      <form
        onSubmit={load}
        className="mt-8 flex flex-wrap items-end gap-x-4 gap-y-3"
        noValidate
      >
        <SellField
          id="statement-tax-year"
          label="Tax year"
          optional
          error={yearError}
          hint="e.g. 2025-2026 — blank loads the current year"
        >
          <input
            id="statement-tax-year"
            className={`${INPUT_CLASS} w-44 sm:w-52`}
            value={yearInput}
            onChange={(e) => {
              setYearInput(e.target.value);
              setYearError('');
            }}
            placeholder="Current tax year"
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={yearError ? true : undefined}
            aria-describedby={yearError ? 'statement-tax-year-error' : undefined}
          />
        </SellField>
        <Button type="submit" disabled={statementQ.isFetching}>
          {statementQ.isFetching ? 'Loading…' : 'Load statement'}
        </Button>
      </form>

      {statementQ.isError ? (
        <Notice tone="warning" icon="alert" className="mt-6">
          Couldn’t load {requestedYear ? `the ${requestedYear} statement` : 'the current statement'}
          {statement ? ` — still showing ${statement.taxYear}.` : '.'}
        </Notice>
      ) : null}

      {statement && summary ? (
        <section className="mt-10" aria-labelledby="statement-heading">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div>
              <h2
                id="statement-heading"
                className="text-section-title font-semibold text-text-primary"
              >
                {statement.taxYear}
              </h2>
              <p className="mt-1 text-meta text-text-secondary">
                {statement.startDate} – {statement.endDate} (end exclusive,{' '}
                {statement.timezone})
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              icon="download"
              onClick={() => downloadCsv(statement)}
            >
              CSV
            </Button>
          </div>

          {/* Summary ledger — hairline rows, tabular values. Fees and the
              reinvest failure are their own rows so nothing hides inside
              a total. */}
          <dl className="mt-6 divide-y divide-border-subtle border-y border-border-subtle">
            <LedgerRow label="Purchases" value={gbp(summary.totalPurchasesGbpMinor / 100)} />
            {purchaseFees > 0 ? (
              <LedgerRow
                label="Purchase fees"
                value={gbp(purchaseFees / 100)}
                tone="muted"
              />
            ) : null}
            <LedgerRow label="Sales" value={gbp(summary.totalSalesGbpMinor / 100)} />
            {saleFees > 0 ? (
              <LedgerRow label="Sale fees" value={gbp(saleFees / 100)} tone="muted" />
            ) : null}
            <LedgerRow
              label="Distributions"
              value={gbp(summary.totalDistributionsGbpMinor / 100)}
            />
            {reinvestFailed > 0 ? (
              <LedgerRow
                label="Reinvest failed — retained as cash"
                value={gbp(reinvestFailed / 100)}
                tone="danger"
              />
            ) : null}
            <div className="flex items-baseline justify-between gap-4 py-3">
              <dt className="text-body font-semibold text-text-primary">Realised P&L</dt>
              <dd className={`tnum text-body font-semibold ${pnlInk}`}>
                {signedGbp(realizedPnl / 100)}
              </dd>
            </div>
          </dl>

          {!hasActivity ? (
            <p className="mt-8 text-body text-text-secondary">
              No co-own activity recorded for {statement.taxYear}.
            </p>
          ) : (
            <div className="mt-10 space-y-10">
              {statement.purchases.length > 0 ? (
                <section aria-label="Purchases">
                  <h3 className="text-body font-semibold text-text-primary">
                    Purchases{' '}
                    <span className="font-normal text-text-muted tnum">
                      · {statement.purchases.length}
                    </span>
                  </h3>
                  <DataTable
                    className="mt-3"
                    ariaLabel="Purchases by asset"
                    columns={tradeColumns}
                    rows={statement.purchases}
                    rowKey={(row, i) => `purchase-${row.assetId}-${i}`}
                  />
                </section>
              ) : null}
              {statement.sales.length > 0 ? (
                <section aria-label="Sales">
                  <h3 className="text-body font-semibold text-text-primary">
                    Sales{' '}
                    <span className="font-normal text-text-muted tnum">
                      · {statement.sales.length}
                    </span>
                  </h3>
                  <DataTable
                    className="mt-3"
                    ariaLabel="Sales by asset"
                    columns={tradeColumns}
                    rows={statement.sales}
                    rowKey={(row, i) => `sale-${row.assetId}-${i}`}
                  />
                </section>
              ) : null}
              {statement.distributions.length > 0 ? (
                <section aria-label="Distributions">
                  <h3 className="text-body font-semibold text-text-primary">
                    Distributions{' '}
                    <span className="font-normal text-text-muted tnum">
                      · {statement.distributions.length}
                    </span>
                  </h3>
                  <DataTable
                    className="mt-3"
                    ariaLabel="Distributions by asset"
                    columns={distributionColumns}
                    rows={statement.distributions}
                    rowKey={(row, i) => `distribution-${row.assetId}-${i}`}
                  />
                </section>
              ) : null}
            </div>
          )}

          <p className="mt-10 text-meta text-text-muted">
            Generated{' '}
            <ClientTime
              iso={statement.generatedAt}
              format={(iso) =>
                new Date(iso).toLocaleString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })
              }
            />
          </p>
        </section>
      ) : null}
    </div>
  );
}
