'use client';

/**
 * EditProfileSkeleton — the /profile/edit route's loading state: editor
 * chrome, the media band, and field silhouettes in the page's focused
 * one-column grammar.
 */

import { Skeleton } from '@/components/ui/Skeleton';

export function EditProfileSkeleton() {
  return (
    <div role="status" className="mx-auto w-full max-w-compact lg:max-w-narrow" aria-busy aria-label="Loading profile editor">
      <div className="flex items-center justify-between px-2 pt-1 sm:px-4">
        <Skeleton className="size-11 rounded-full" />
      </div>
      <div className="px-4 pb-24 pt-4 sm:px-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="mt-5 h-28 w-full rounded-xl" />
        <div className="mt-5 flex items-center gap-4">
          <Skeleton className="size-20 rounded-full" />
          <Skeleton className="h-4 w-28" />
        </div>
        <div className="mt-8 space-y-5 border-t border-border-subtle pt-6">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-md" />
          ))}
        </div>
      </div>
    </div>
  );
}
