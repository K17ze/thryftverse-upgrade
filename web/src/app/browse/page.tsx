import { Suspense } from 'react';
import { BrowseClient } from '@/components/search/BrowseClient';
import { ResultsSkeleton } from '@/components/search/ResultsSkeleton';

export const metadata = {
  title: 'Browse',
};

export default function BrowsePage() {
  return (
    <Suspense fallback={<ResultsSkeleton columns={4} />}>
      <BrowseClient />
    </Suspense>
  );
}
