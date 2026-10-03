'use client';

import { useQuery } from '@tanstack/react-query';
import { data, DATA_MODE } from '@/lib/api/client';
import type { Listing } from '@/lib/contracts/domain';
import { LISTINGS } from '@/lib/data/fixtures';

/**
 * Comparable-pricing pool for the sell price step — live asking-price
 * evidence for the draft's category.
 *
 * Fixture mode filters the bundled catalogue (identical predicate the
 * model applied internally). Live mode fetches the category server-side
 * — the fixture pool must never reach a live render as market evidence.
 * `null` while the live read is in flight: the comp hints simply don't
 * render until real evidence exists.
 */
export function usePriceCompsPool(category: string | null | undefined) {
  const cat = category?.trim() ?? '';
  const query = useQuery<Listing[]>({
    queryKey: ['sell-comps-pool', cat, DATA_MODE],
    enabled: DATA_MODE === 'live' && cat.length > 0,
    staleTime: 60_000,
    queryFn: async ({ signal }) =>
      (await data.listings({ category: cat, limit: 100, signal })).items,
  });
  if (DATA_MODE !== 'live') {
    return cat ? LISTINGS.filter((l) => l.category === cat) : null;
  }
  return cat ? (query.data ?? null) : null;
}
