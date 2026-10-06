'use client';

/**
 * NotificationsSkeleton — row shapes matching the final layout:
 * leading visual, text line, right-aligned time. At lg the lines resolve
 * into the feed's column tracks (accent glyph | copy | entity thumb |
 * time + actions) — the same grid NotificationRow renders.
 */

import { Skeleton } from '@/components/ui/Skeleton';

export function NotificationsSkeleton() {
  return (
    <div role="status" className="mt-6" aria-busy aria-label="Loading notifications">
      <Skeleton className="h-3 w-16" />
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="mt-1 flex items-start gap-3 px-2 py-3 lg:grid lg:grid-cols-[2.25rem_minmax(0,1fr)_2.75rem_minmax(0,10rem)] lg:items-center lg:gap-x-4 lg:py-2.5"
        >
          <Skeleton
            className={`h-11 w-11 shrink-0 lg:h-9 lg:w-9 ${
              i === 2 || i === 4 ? 'rounded-full' : 'rounded-md'
            }`}
          />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-3.5 w-4/5" />
            <Skeleton className="mt-1.5 h-3 w-1/2" />
          </div>
          {/* Entity thumb column — desktop only, mirrors the row's own
              trailing media cell. */}
          <Skeleton className="hidden h-11 w-11 rounded-md lg:block lg:justify-self-end" />
          <Skeleton className="h-3 w-8 shrink-0 lg:justify-self-end" />
        </div>
      ))}
    </div>
  );
}
