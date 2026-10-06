import { Skeleton } from '@/components/ui/Skeleton';
import { RowSkeleton } from '@/components/orders/RowSkeleton';

/** Streaming skeleton for the orders segment — mirrors the page's
 *  composition (title + actions, search field, tab rail, then the
 *  board rows the loaded list renders). */
export default function Loading() {
  return (
    <div role="status"
      className="mx-auto max-w-205 px-4 py-8 sm:px-6 lg:max-w-shell"
      aria-busy
      aria-label="Loading orders"
    >
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-8 w-28" />
        <Skeleton className="h-11 w-11 rounded-full" />
      </div>
      <Skeleton className="mt-4 h-11 w-full rounded-lg lg:max-w-dialog" />
      <div className="mt-4 flex gap-5 border-b border-border-subtle pb-3">
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-4 w-20" />
      </div>
      <div className="mt-5">
        <RowSkeleton />
      </div>
    </div>
  );
}
