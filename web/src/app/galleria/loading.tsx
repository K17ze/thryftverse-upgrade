import { MasonrySkeleton, Skeleton } from '@/components/ui/Skeleton';

/** Streaming skeleton for the galleria segment — the editorial index's
 *  heading over the masonry tile rhythm. */
export default function Loading() {
  return (
    <div role="status" className="mx-auto max-w-shell" aria-busy aria-label="Loading galleria">
      <div className="px-4 pb-4 pt-5 sm:px-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="mt-3 h-4 w-72 max-w-full" />
      </div>
      <div className="px-2.5 sm:px-4 lg:px-2">
        <MasonrySkeleton columns={4} />
      </div>
    </div>
  );
}
