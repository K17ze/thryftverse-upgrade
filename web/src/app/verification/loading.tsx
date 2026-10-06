import { Skeleton } from '@/components/ui/Skeleton';

/** Streaming skeleton for the verification segment — the staged flow's
 *  single-column geometry (step heading, field rows, footer action). */
export default function Loading() {
  return (
    <div role="status"
      className="mx-auto w-full max-w-narrow px-4 pb-24 pt-8 sm:px-6"
      aria-busy
      aria-label="Loading verification"
    >
      <Skeleton className="h-8 w-56" />
      <Skeleton className="mt-2 h-4 w-72" />
      <div className="mt-8 flex flex-col gap-6">
        {[0, 1, 2].map((i) => (
          <div key={i}>
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-2 h-11 w-full rounded-lg" />
          </div>
        ))}
      </div>
      <Skeleton className="mt-8 h-11 w-32 rounded-md" />
    </div>
  );
}
