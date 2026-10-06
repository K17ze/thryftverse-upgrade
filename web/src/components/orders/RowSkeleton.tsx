'use client';

/**
 * Shared list-row skeleton — orders and offers load against the same
 * geometry: thumb, title, meta + caption lines, then status badge, price
 * and chevron on the right, separated by the hairlines the real list uses.
 * At lg the lines resolve into the same column tracks the board rows use
 * (OrderRow/OfferRow grid grammar) — a table skeleton, not grey cards.
 */

import { Skeleton } from '@/components/ui/Skeleton';
import { ORDER_ROW_GRID } from './OrderRow';
import { OFFER_ROW_GRID } from './OfferRow';

export function RowSkeleton({
  count = 5,
  variant = 'order',
}: {
  count?: number;
  /** 'order' mirrors the order board (member | order | status | total |
   *  chevron); 'offer' mirrors the offer board (counterparty | amount |
   *  status | action cluster). */
  variant?: 'order' | 'offer';
}) {
  const cols = variant === 'offer' ? OFFER_ROW_GRID : ORDER_ROW_GRID;
  return (
    <ul role="status"
      className="divide-y divide-border-subtle border-y border-border-subtle"
      aria-busy
      aria-label="Loading"
    >
      {Array.from({ length: count }).map((_, i) => (
        <li
          key={i}
          className={`flex items-center gap-3 py-[calc(var(--density-row-py)+4px)] sm:gap-4 lg:grid ${cols} lg:items-center lg:gap-x-5 lg:py-[var(--density-row-py)]`}
        >
          <Skeleton className="h-17.5 w-14 shrink-0 rounded-md" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="mt-2 h-3 w-1/3" />
            <Skeleton className="mt-1.5 h-3 w-24" />
          </div>
          {variant === 'offer' ? (
            <>
              {/* Counterparty + amount + status + action cluster cells. */}
              <Skeleton className="hidden h-3.5 w-24 lg:block" />
              <div className="shrink-0 lg:justify-self-end">
                <Skeleton className="ml-auto h-4 w-16" />
                <Skeleton className="ml-auto mt-1.5 h-3 w-12" />
              </div>
              <Skeleton className="hidden h-5 w-20 rounded-md sm:block lg:justify-self-end" />
              <div className="hidden lg:flex lg:items-center lg:justify-end lg:gap-2">
                <Skeleton className="h-8 w-24 rounded-md" />
                <Skeleton className="h-8 w-20 rounded-md" />
              </div>
            </>
          ) : (
            <>
              {/* Member + order/date + status + total + chevron cells. */}
              <Skeleton className="hidden h-3.5 w-24 lg:block" />
              <div className="hidden lg:block">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="mt-1.5 h-3 w-14" />
              </div>
              <Skeleton className="h-5 w-20 shrink-0 rounded-md lg:justify-self-end" />
              <Skeleton className="h-4 w-12 shrink-0 lg:justify-self-end" />
              <Skeleton className="h-4 w-4 shrink-0 rounded-sm lg:justify-self-end" />
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
