import { Skeleton } from '@/components/ui/Skeleton';

/** Hub skeleton — media frames + metadata lines at the grid rhythm. */
export function AuctionBoardSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div role="status"
      className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6"
      aria-busy
      aria-label="Loading auctions"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="aspect-product w-full rounded-xl" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

/** Activity row skeleton — matches the MyBidRow rhythm. */
export function AuctionRowSkeleton() {
  return (
    <div role="status" className="flex items-center gap-3 py-3.5" aria-busy aria-label="Loading bids">
      <Skeleton className="h-16 w-16 shrink-0 rounded-md" />
      <div className="flex flex-1 flex-col gap-2">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-32" />
      </div>
      <Skeleton className="h-4 w-14" />
    </div>
  );
}

/** Detail skeleton — media stage left, transaction rail right. */
export function AuctionDetailSkeleton() {
  return (
    <div className="mx-auto w-full max-w-wide pb-16">
      <div className="flex flex-col gap-3 px-4 pt-4 sm:px-6 lg:pt-6">
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="h-10 w-48" />
      </div>
      <div className="mt-4 grid grid-cols-1 gap-8 px-4 sm:px-6 lg:mt-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10">
        <div className="flex flex-col gap-3">
          <Skeleton className="aspect-product w-full rounded-xl lg:aspect-auto lg:h-[min(720px,calc(100svh-180px))]" />
          <div className="flex gap-2">
            <Skeleton className="h-16 w-16 rounded-md" />
            <Skeleton className="h-16 w-16 rounded-md" />
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-12 w-full rounded-lg" />
          <div className="flex gap-2">
            <Skeleton className="h-9 flex-1 rounded-md" />
            <Skeleton className="h-9 flex-1 rounded-md" />
            <Skeleton className="h-9 flex-1 rounded-md" />
          </div>
          <Skeleton className="h-13 w-full rounded-md" />
        </div>
      </div>
    </div>
  );
}
