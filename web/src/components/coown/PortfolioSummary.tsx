'use client';

import { AllocationBar } from '@/components/charts';
import { FigureRow } from '@/components/ui/FigureRow';
import { Skeleton } from '@/components/ui/Skeleton';
import { gbp, signedGbp, signedPct, allocationRampColor } from './format';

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
  const ranked = [...positions].sort((a, b) => b.pct - a.pct);
  // One hue, ordered by size: the deepest tone is the biggest holding, so the
  // colour carries the same information as the bar. Cycling four brand colours
  // made the reader match a dot to a slice to learn nothing new.
  const segments = ranked.map((p, i) => ({
    id: p.id,
    label: p.title,
    pct: p.pct,
    valueGbp: p.value,
    color: allocationRampColor(i, ranked.length),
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

      <FigureRow
        className="mt-6"
        columns={2}
        ariaLabel="Portfolio figures"
        figures={[
          {
            label: 'Cost basis',
            note: '· what you paid',
            value: gbp(cost),
          },
          {
            label: '24h move',
            value: todayMove == null ? '—' : signedGbp(todayMove),
            // The amount and the ratio are separate lines because they answer
            // different questions: how much changed, and how much that is.
            detail: todayMove != null && marketValue != null ? (
              <span className={`text-meta tnum ${todayUp ? 'text-coown-up' : 'text-coown-down'}`}>
                {signedPct((todayMove / Math.max(marketValue - todayMove, 1)) * 100)}
                <span className="ml-1 text-text-muted">vs last valuation</span>
              </span>
            ) : null,
          },
          {
            label: 'Realized profit',
            note: '· from settled sales',
            value: realized == null ? '—' : signedGbp(realized),
          },
          {
            label: `Income ${incomeYear} YTD`,
            note: '· paid to you',
            value: incomeLoading ? (
              <span role="status" aria-label="Loading income"><Skeleton className="h-5 w-16" /></span>
            ) : gbp(incomeYtd),
            detail: incomeError && onRetryIncome ? (
              <button type="button" onClick={onRetryIncome}
                className="pressable min-h-11 text-caption text-text-secondary underline underline-offset-4"
                aria-label="Retry portfolio income">Retry income</button>
            ) : null,
          },
        ]}
      />

      {positions.length > 0 ? <div className="mt-8">
        <AllocationBar
          segments={segments}
          basisLabel={
            marketValue != null
              ? `Share of ${gbp(marketValue)} across ${positions.length} holdings`
              : `Share of your reported holdings, across ${positions.length} holdings`
          }
          formatValue={gbp}
        />
      </div> : null}
    </section>
  );
}
