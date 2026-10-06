import { Skeleton } from '@/components/ui/Skeleton';

/** Streaming skeleton for the agents segment — title over hairline
 *  ledger rows, the grammar the ledger/studio surfaces render. */
export default function Loading() {
  return (
    <div role="status"
      className="mx-auto w-full max-w-column px-4 pb-16 pt-8 sm:px-6 lg:max-w-measure"
      aria-busy
      aria-label="Loading agents"
    >
      <Skeleton className="h-8 w-40" />
      <div className="mt-6 divide-y divide-border-subtle border-y border-border-subtle">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center justify-between gap-3 py-4">
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="mt-2 h-3 w-24" />
            </div>
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
