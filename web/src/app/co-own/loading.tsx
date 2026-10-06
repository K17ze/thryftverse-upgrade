import { Skeleton } from '@/components/ui/Skeleton';

/** Streaming skeleton for the co-own segment — the hub/detail grammar:
 *  title + meta line over hairline rows of unit/ledger data. */
export default function Loading() {
  return (
    <div role="status"
      className="mx-auto w-full max-w-measure px-4 pb-16 pt-8 sm:px-6"
      aria-busy
      aria-label="Loading co-own"
    >
      <Skeleton className="h-8 w-56" />
      <Skeleton className="mt-2 h-4 w-72" />
      <div className="mt-6 divide-y divide-border-subtle border-y border-border-subtle">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center justify-between gap-3 py-4">
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="mt-2 h-3 w-1/4" />
            </div>
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}
