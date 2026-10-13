'use client';

import { Skeleton } from '@/components/ui/Skeleton';
import { DATA_MODE } from '@/lib/api/client';
import { WALLET_ACTIVITY_DESKTOP_ROWS, WALLET_ACTIVITY_FILTERS } from './WalletActivityHub';

/** Balance sections use their populated text line boxes and hairline rows.
 * These are loading slots, not an asserted balance, account or portfolio. */
function BalanceSectionSkeleton({ rows }: { rows: ('amount' | 'detail' | 'credit')[] }) {
  return (
    <div className="mt-8 px-6">
      <Skeleton className="h-[1lh] w-40 text-section-title" />
      <div className="mt-2 divide-y divide-border-subtle border-y border-border-subtle">
        {rows.map((kind, i) => (
          <div key={i} className={`flex items-baseline justify-between gap-4 ${kind === 'amount' ? 'py-3' : 'py-2.5'}`}>
            <div className="min-w-0 flex-1">
              <Skeleton className="h-[1lh] w-3/4 text-body" />
              {kind !== 'amount' ? <Skeleton className="h-[1lh] w-5/6 text-meta" /> : null}
              {kind === 'credit' ? <Skeleton className="mt-1 h-[1lh] w-1/2 text-meta" /> : null}
            </div>
            <Skeleton className="h-[1lh] w-16 text-body" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function WalletSkeleton() {
  return (
    <div role="status" aria-busy aria-label="Loading wallet">
      <div className="lg:grid lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:gap-x-12 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] xl:gap-x-16">
        <div className="lg:hidden">
          <div className="px-4 pt-8 sm:px-6 md:pt-12">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="mt-4 h-12 w-56" />
            <Skeleton className="mt-4 h-5 w-72" />
            <div className="mt-6 grid grid-cols-3 gap-2">
              <Skeleton className="h-11" />
              <Skeleton className="h-11" />
              <Skeleton className="h-11" />
            </div>
          </div>
          <div className="mt-8 px-4 sm:px-6">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="mt-3 h-16 w-full" />
          </div>
          <div className="mt-8 px-4 sm:px-6">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-3 h-20 w-full" />
          </div>
        </div>
        <div className="hidden min-w-0 lg:block">
          <div className="px-6 pt-10">
            <div className="flex h-9 items-center justify-between">
              <p className="text-label text-text-muted">Available balance</p>
              <Skeleton className="h-4.5 w-4.5" />
            </div>
            <Skeleton className="mt-2 h-[1lh] w-56 text-display-large" />
            <Skeleton className="mt-2.5 h-[1lh] w-3/4 text-caption" />
            <div className="mt-3 flex items-start gap-3 px-4 py-3">
              <Skeleton className="h-3.5 w-3.5 shrink-0" />
              <div className="flex-1">
                <Skeleton className="h-[1lh] w-full text-caption" />
                <Skeleton className="h-[1lh] w-2/3 text-caption" />
              </div>
            </div>
            <div className={`mt-6 grid gap-2.5 ${DATA_MODE === 'live' ? 'grid-cols-1' : 'grid-cols-3'}`}>
              {Array.from({ length: DATA_MODE === 'live' ? 1 : 3 }, (_, i) => (
                <Skeleton key={i} className="h-11" />
              ))}
            </div>
            <div className="mt-6 divide-y divide-border-subtle border-t border-border-subtle">
              {[0, 1].map((i) => (
                <div key={i} className="flex min-h-12.5 items-center gap-3">
                  <Skeleton className="h-4.5 w-9" />
                  <Skeleton className="h-[1lh] flex-1 text-body" />
                  <Skeleton className="h-4 w-4" />
                </div>
              ))}
            </div>
          </div>
          <BalanceSectionSkeleton rows={['amount', 'detail', 'amount']} />
          <BalanceSectionSkeleton rows={['detail', 'detail']} />
          <BalanceSectionSkeleton rows={['detail', 'credit']} />
          <BalanceSectionSkeleton rows={['detail', 'detail']} />
          <div className="mt-10 border-t border-border-subtle px-6 pt-6">
            <Skeleton className="h-[1lh] w-40 text-body" />
            <div className="mt-2 space-y-1">
              {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[1lh] w-full text-caption" />)}
            </div>
            <div className="mt-4 space-y-1 border-t border-border-subtle pt-4">
              {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[1lh] w-full text-meta" />)}
            </div>
          </div>
        </div>
        <div className="mt-12 lg:mt-10">
          <div className="flex items-center justify-between px-4 sm:px-6">
            <Skeleton className="h-6 w-36 lg:hidden" />
            <h2 className="hidden text-section-title font-semibold text-text-primary lg:block">Recent activity</h2>
            <Skeleton className="h-4 w-16" />
          </div>
          <div className="mt-4 hidden px-6 lg:block">
            <Skeleton className="h-10 w-full" />
          </div>
          <div className="mt-4 flex gap-2 px-4 sm:px-6 lg:hidden">
            <Skeleton className="h-8 w-16 rounded-full" />
            <Skeleton className="h-8 w-20 rounded-full" />
            <Skeleton className="h-8 w-20 rounded-full" />
          </div>
          <div aria-hidden className="mt-3 hidden flex-wrap gap-1.5 px-6 lg:flex">
            {WALLET_ACTIVITY_FILTERS.map(({ value, label }) => (
              <div key={value} className="skeleton inline-flex h-9 items-center rounded-full border border-transparent px-4 text-body font-medium">
                <span className="invisible">{label}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 divide-y divide-border-subtle lg:border-t lg:border-border-subtle">
            {Array.from({ length: WALLET_ACTIVITY_DESKTOP_ROWS }).map((_, i) => (
              <div key={i} className={`${i >= 5 ? 'hidden lg:flex' : 'flex'} items-center gap-3.5 border-b border-border-subtle py-4 lg:border-b-0 lg:px-6 lg:py-3.5`}>
                <Skeleton className="ml-4 h-9 w-9 rounded-full sm:ml-6 lg:ml-0 lg:h-4.5 lg:w-4.5 lg:rounded-md" />
                <Skeleton className="h-4 flex-1" style={{ maxWidth: `${55 - (i % 5) * 8}%` }} />
                <div className="ml-auto mr-4 sm:mr-6 lg:mr-0">
                  <Skeleton className="h-4 w-16 lg:h-[1lh] lg:text-body" />
                  <Skeleton className="hidden h-[1lh] w-16 text-caption lg:block" />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-6 hidden border-t border-border-subtle px-6 pt-4 lg:block">
            <Skeleton className="h-[1lh] w-64 text-body" />
          </div>
        </div>
      </div>
    </div>
  );
}
