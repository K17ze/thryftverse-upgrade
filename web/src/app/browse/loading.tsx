import { ResultsSkeleton } from '@/components/search/ResultsSkeleton';

/** Streaming skeleton for the browse segment — the same rail + grid
 *  silhouette the page's own Suspense fallback paints. */
export default function Loading() {
  return <ResultsSkeleton columns={4} />;
}
