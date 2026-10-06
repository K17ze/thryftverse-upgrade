import { Skeleton } from '@/components/ui/Skeleton';

/** Streaming skeleton for the settings segment — renders inside the
 *  layout's content column; mirrors the settings-list fallback
 *  (title over hairline rows) the index page already uses. */
export default function Loading() {
  return (
    <div role="status" className="pt-4 md:pt-8" aria-busy aria-label="Loading settings">
      <Skeleton className="mx-4 h-8 w-32 sm:mx-5" />
      <div className="mt-4 px-4 sm:px-5">
        <div className="divide-y divide-border-subtle">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 py-3.5">
              <Skeleton className="h-5 w-5 rounded-md" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-4 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
