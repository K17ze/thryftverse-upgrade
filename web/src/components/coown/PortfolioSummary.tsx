'use client';

import { AllocationBar } from '@/components/charts';
import { Skeleton } from '@/components/ui/Skeleton';
import { gbp, signedGbp, signedPct, ALLOCATION_COLORS } from './format';

export interface AllocationSlice {
  id: string;
  title: string;
  value: number;
  pct: number;
}

export interface PortfolioSummaryProps {
  marketValue: number | null;
  cost: number | null;
  returnGbp: number | null;
  returnPct: number | null;
  todayMove: number | null;
  /** Realised P&L across positions — null when the backend projection
   *  doesn't report one (live read); never a fabricated zero. */
  realized: number | null;
  /** Paid income in the fixture-anchored income year. */
  incomeYtd: number | null;
  incomeYear: number;
  positions: AllocationSlice[];
  loading?: boolean;
  incomplete?: boolean;
  incomeLoading?: boolean;
  incomeError?: boolean;
  onRetryIncome?: () => void;
}

/** Portfolio summary — one dominant number, hairline stat rail, allocation strip. */
export function PortfolioSummary({
  marketValue,
  cost,
  returnGbp,
  returnPct,
  todayMove,
  realized,
  incomeYtd,
  incomeYear,
  positions,
  loading,
  incomplete,
  incomeLoading,
  incomeError,
  onRetryIncome,
}: PortfolioSummaryProps) {
  const up = returnGbp != null && returnGbp >= 0;
  const todayUp = todayMove != null && todayMove >= 0;
  const segments = positions.map((p, i) => ({
    label: p.title,
    pct: p.pct,
    color: ALLOCATION_COLORS[i % ALLOCATION_COLORS.length]!,
  }));

  return (
    <section aria-label="Portfolio summary" className="border-b border-border-subtle pb-8">
      <p className="mb-1 text-caption text-text-muted">Market value</p>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <h2 className="sr-only">Summary</h2>
        {loading ? <div role="status" aria-label="Loading portfolio value"><Skeleton className="h-9 w-44" /></div>
          : <p className="text-screen-title font-semibold text-text-primary tnum">{gbp(marketValue)}</p>}
        {returnGbp != null ? <p className={`text-body tnum ${up ? 'text-coown-up' : 'text-coown-down'}`}>
          {signedGbp(returnGbp)}{' '}
          {returnPct != null ? <span className="text-text-secondary">({signedPct(returnPct)})</span> : null}
          <span className="ml-1.5 text-meta font-normal text-text-muted">all time</span>
        </p> : null}
      </div>
      {!loading && (incomplete || marketValue == null) ? <p role="status" className="mt-2 text-caption text-text-secondary">
        {incomplete ? 'Totals await a complete holdings read.' : 'Some holdings have no reported value.'}
      </p> : null}

      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-border-subtle pt-5 sm:grid-cols-4 xl:grid-cols-2">
        <div>
          <dt className="text-caption text-text-muted">Cost basis</dt>
          <dd className="mt-1 text-body text-text-primary tnum">{gbp(cost)}</dd>
        </div>
        <div>
          <dt className="text-caption text-text-muted">24h move</dt>
          <dd className={`mt-1 text-body tnum ${todayMove == null ? 'text-text-primary' : todayUp ? 'text-coown-up' : 'text-coown-down'}`}>
            {todayMove == null ? '—' : signedGbp(todayMove)}{' '}
            {todayMove != null && marketValue != null ? <span className="text-text-secondary">
              ({signedPct((todayMove / Math.max(marketValue - todayMove, 1)) * 100)})
            </span> : null}
          </dd>
        </div>
        <div>
          <dt className="text-caption text-text-muted">Realized profit</dt>
          <dd className={`mt-1 text-body tnum ${realized != null && realized > 0 ? 'text-coown-up' : 'text-text-primary'}`}>
            {realized == null ? '—' : signedGbp(realized)}
          </dd>
        </div>
        <div>
          <dt className="text-caption text-text-muted">
            Income {incomeYear} YTD
          </dt>
          <dd className="mt-1 text-body text-text-primary tnum">
            {incomeLoading ? <div role="status" aria-label="Loading income"><Skeleton className="h-5 w-16" /></div> : gbp(incomeYtd)}
          {incomeError && onRetryIncome ? <button type="button" onClick={onRetryIncome}
            className="pressable min-h-11 text-caption text-text-secondary underline underline-offset-4"
            aria-label="Retry portfolio income">Retry income</button> : null}
          </dd>
        </div>
      </dl>

      {positions.length > 0 ? <div className="mt-6">
        <AllocationBar segments={segments} />
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
          {positions.map((p, i) => (
            <li key={p.id} className="flex items-center gap-1.5 text-caption text-text-secondary">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: ALLOCATION_COLORS[i % ALLOCATION_COLORS.length] }}
                aria-hidden="true"
              />
              <span className="clamp-1 max-w-40">{p.title}</span>
              <span className="text-text-muted tnum">{Math.round(p.pct)}%</span>
            </li>
          ))}
        </ul>
      </div> : null}
    </section>
  );
}
