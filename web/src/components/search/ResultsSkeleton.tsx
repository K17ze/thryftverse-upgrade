/**
 * ResultsSkeleton — the SRP-shaped loading silhouette for surfaces that
 * hydrate into RefinedResults (/browse, /category/[slug]): the
 * refinement rail's group skeleton on the left, the results toolbar
 * bar, then the masonry grid skeleton in the results column. The
 * segment/Suspense fallback lands on the same composition the page
 * keeps, so nothing re-flows when the client mounts.
 */

import { MasonrySkeleton, Skeleton } from '@/components/ui/Skeleton';

export function ResultsSkeleton({ columns = 4 }: { columns?: number }) {
  return (
    <div className="mx-auto max-w-shell lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-8 xl:grid-cols-[272px_minmax(0,1fr)]">
      {/* Rail silhouette — group headers, option rows under the first,
          then the price band. Mirrors RefinementRail's cold-load
          skeleton so the swap is silhouette-for-silhouette. */}
      <div className="hidden lg:block lg:pl-6" aria-hidden>
        <ul className="divide-y divide-border-subtle border-b border-border-subtle pt-2">
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className="py-1.5">
              <div className="flex h-10 items-center">
                <Skeleton className="h-4 w-24" />
              </div>
              {i === 0 ? (
                <ul className="mt-0.5">
                  {[0, 1, 2].map((r) => (
                    <li key={r} className="flex h-11 items-center gap-2.5">
                      <Skeleton className="h-4.5 w-4.5 shrink-0 rounded-sm" />
                      <Skeleton className="h-4 w-3/5" />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="pt-3">
          <Skeleton className="h-4 w-16" />
          <div className="flex items-center gap-2 pt-2.5">
            <Skeleton className="h-10 flex-1 rounded-lg" />
            <Skeleton className="h-10 flex-1 rounded-lg" />
          </div>
        </div>
      </div>

      <div className="min-w-0">
        {/* Toolbar silhouette — heading + sort control row. */}
        <div
          className="flex items-center justify-between border-b border-border-subtle px-4 pb-2.5 pt-2 sm:px-6"
          aria-hidden
        >
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-9 w-28 rounded-md" />
        </div>
        <div className="pt-3">
          <MasonrySkeleton columns={columns} />
        </div>
      </div>
    </div>
  );
}
