'use client';

/**
 * PdpSkeleton — loading state matching the PDP layout: breadcrumb, media
 * stage left, evidence column below it, buy panel pinned right. No
 * spinners — geometry stands in.
 */

import { Skeleton } from '@/components/ui/Skeleton';

export function PdpSkeleton() {
  return (
    <div role="status" className="mx-auto max-w-wide xl:max-w-shell" aria-busy aria-label="Loading item">
      {/* Breadcrumb — desktop only, like the populated state */}
      <div className="hidden px-4 pt-4 sm:px-6 lg:block">
        <Skeleton className="h-3 w-48" />
      </div>

      <div className="grid grid-cols-1 gap-6 px-4 py-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-10 lg:gap-y-8">
        {/* Media stage — mobile back control + column stack, desktop
            thumb rail left. Same geometry as PdpGallery: main stage is
            3:4 (DEFAULT_LISTING_MEDIA_ASPECT_RATIO 0.75), thumbs 4:5. */}
        <div className="lg:col-start-1 lg:row-start-1">
          <div className="mb-3 flex h-11 items-center lg:hidden" aria-hidden>
            <Skeleton className="h-6 w-6 rounded-md" />
          </div>
          <div className="flex flex-col gap-2 lg:flex-row lg:gap-3">
            <div className="hidden w-18 shrink-0 flex-col gap-2 lg:flex xl:w-21">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="aspect-product w-full rounded-md" />
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <Skeleton className="aspect-portrait w-full rounded-xl lg:aspect-auto lg:h-[min(720px,calc(100svh-180px))]" />
              {/* Mobile thumb rail — mirrors the below-stage strip */}
              <div className="mt-2 flex gap-2 overflow-hidden lg:hidden" aria-hidden>
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="aspect-product w-16 shrink-0 rounded-md" />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Buy column — identity, price, facts, seller, CTAs, shipping */}
        <div className="flex flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-4/5" />
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-4 w-44" />
          <div className="border-y border-border-subtle py-4">
            <div className="grid grid-cols-3 gap-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-8" />
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3 border-b border-border-subtle pb-4">
            <Skeleton className="h-11 w-11 rounded-full" />
            <div className="flex-1">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="mt-1.5 h-3 w-24" />
            </div>
            <Skeleton className="h-8 w-20 rounded-md" />
          </div>
          {/* CTA grammar — Buy now (lg), offer + bag pair (md), quiet
              message link, then the favourite/metrics action row. */}
          <div className="flex flex-col gap-2">
            <Skeleton className="h-13 rounded-md" />
            <div className="flex gap-2">
              <Skeleton className="h-11 flex-1 rounded-md" />
              <Skeleton className="h-11 w-20 rounded-md" />
            </div>
            <Skeleton className="h-4 w-28 self-center" />
          </div>
          <div className="flex items-center gap-3 border-b border-border-subtle pb-4">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="ml-auto h-3 w-20" />
          </div>
          {/* Shipping + protection — icon-led rows, matching the buy
              column's disclosure block height. */}
          <div className="flex flex-col gap-3 pt-4">
            {['w-3/4', 'w-2/5', 'w-3/5', 'w-1/2'].map((w, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-5 w-5 shrink-0 rounded-sm" />
                <Skeleton className={`h-3.5 ${w}`} />
              </div>
            ))}
          </div>
        </div>

        {/* Evidence column — specifics ledger + a review row */}
        <div className="flex flex-col gap-2.5 lg:col-start-1 lg:row-start-2">
          <Skeleton className="h-5 w-36" />
          <div className="grid grid-cols-1 gap-y-2.5 sm:grid-cols-2 sm:gap-x-10">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex justify-between border-b border-border-subtle pb-2.5">
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="h-3.5 w-24" />
              </div>
            ))}
          </div>
          <Skeleton className="mt-3 h-3.5 w-full" />
          <Skeleton className="h-3.5 w-4/5" />
        </div>
      </div>
    </div>
  );
}
