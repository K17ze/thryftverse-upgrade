import { Skeleton } from '@/components/ui/Skeleton';

/** Streaming skeleton for the support segment — the hub's title over
 *  hairline case rows. */
export default function Loading() {
  return (
    <div role="status"
      className="mx-auto w-full max-w-column px-4 pb-16 pt-8 sm:px-6"
      aria-busy
      aria-label="Loading support"
    >
      <Skeleton className="h-8 w-28" />
      <div className="mt-6 divide-y divide-border-subtle border-y border-border-subtle">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-3 py-4">
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="mt-2 h-3 w-2/5" />
            </div>
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
