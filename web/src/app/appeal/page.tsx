'use client';

import { Suspense } from 'react';
import { AppealView } from '@/components/appeal/AppealView';
import { Skeleton } from '@/components/ui/Skeleton';

export default function AppealPage() {
  return (
    // AppealView reads ?decision= via useSearchParams — the boundary keeps
    // the prerender bailout painting structure, not blank (same grammar
    // as /offers and /agents/ledger).
    <Suspense
      fallback={
        <div
          role="status"
          aria-busy
          aria-label="Loading appeal"
          className="mx-auto w-full max-w-column px-4 pb-16 pt-8 sm:px-5"
        >
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="mt-8 h-40 w-full rounded-lg" />
        </div>
      }
    >
      <AppealView />
    </Suspense>
  );
}
