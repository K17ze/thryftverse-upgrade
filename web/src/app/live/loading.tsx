import { Skeleton } from '@/components/ui/Skeleton';

/** Streaming skeleton for the live segment — the schedule/replay
 *  grammar: title over wide media rows. */
export default function Loading() {
  return (
    <div role="status"
      className="mx-auto w-full max-w-content px-4 pb-16 pt-8 sm:px-6"
      aria-busy
      aria-label="Loading live"
    >
      <Skeleton className="h-8 w-32" />
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i}>
            <Skeleton className="aspect-video w-full rounded-lg" />
            <Skeleton className="mt-2 h-4 w-4/5" />
            <Skeleton className="mt-1.5 h-3 w-2/5" />
          </div>
        ))}
      </div>
    </div>
  );
}
