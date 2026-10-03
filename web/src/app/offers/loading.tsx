import { Skeleton } from '@/components/ui/Skeleton';
import { RowSkeleton } from '@/components/orders/RowSkeleton';

/** Streaming skeleton for the offers segment — mirrors the page's own
 *  Suspense fallback (title, tab rail, offer rows). */
export default function Loading() {
  return (
    <div
      className="mx-auto max-w-[820px] px-4 py-8 sm:px-6 lg:max-w-[1280px]"
      aria-busy
      aria-label="Loading offers"
    >
      <Skeleton className="h-8 w-32" />
      <Skeleton className="mt-4 h-10 w-72" />
      <div className="mt-5">
        <RowSkeleton />
      </div>
    </div>
  );
}
