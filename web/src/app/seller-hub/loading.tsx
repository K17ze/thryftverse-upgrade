import { Skeleton } from '@/components/ui/Skeleton';

/** Streaming skeleton for the seller-hub segment — renders inside the
 *  SellerHubChrome content column; the dashboard's title-over-rows
 *  grammar so the rail stays put while the pane resolves. */
export default function Loading() {
  return (
    <div role="status" className="px-4 pt-5 sm:px-6" aria-busy aria-label="Loading seller hub">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="mt-2 h-4 w-64" />
      <div className="mt-6 divide-y divide-border-subtle border-y border-border-subtle">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center justify-between gap-3 py-4">
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="mt-2 h-3 w-1/4" />
            </div>
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
