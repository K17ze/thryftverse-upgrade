import { Skeleton } from '@/components/ui/Skeleton';
import { ClosetGridSkeleton } from '@/components/profile/ClosetGrid';

/** Streaming skeleton for the saved segment — screen title, the
 *  underline tab rail, then the item grid the first tab resolves to. */
export default function Loading() {
  return (
    <div role="status" className="mx-auto max-w-content lg:max-w-shell" aria-busy aria-label="Loading saved">
      <div className="px-4 pt-5 sm:px-6">
        <Skeleton className="h-8 w-24" />
      </div>
      <div className="mt-4 flex gap-5 border-b border-border-subtle px-4 pb-3 sm:px-6">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-4 w-20" />
      </div>
      <div className="py-4">
        <ClosetGridSkeleton />
      </div>
    </div>
  );
}
