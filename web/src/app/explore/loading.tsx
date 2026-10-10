import { MasonrySkeleton, Skeleton } from '@/components/ui/Skeleton';

/** Streaming skeleton for the explore segment — the search header line
 *  over the feed's masonry rhythm. */
export default function Loading() {
  return (
    <div className="mx-auto max-w-shell">
      <div className="px-4 pb-4 pt-5 sm:px-6">
        <Skeleton className="h-8 w-36" />
        <Skeleton className="mt-3 h-12 w-full max-w-column rounded-full" />
      </div>
      {/* MasonrySkeleton carries the band padding internally — top up
          to the same edge the page's feed wrapper lands on. */}
      <div className="px-2.5 sm:px-4 lg:px-2">
        <MasonrySkeleton columns={4} />
      </div>
    </div>
  );
}
