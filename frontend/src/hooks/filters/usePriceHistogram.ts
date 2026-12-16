import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  fetchPriceHistogram,
  type PriceHistogram,
  type PriceHistogramRequest } from '../../services/priceHistogramApi';
import { queryKeys } from '../../platform/server/queryKeys';

/**
 * The price facet's distribution read — GET /search/price-histogram, the
 * web slider's histogram source consumed natively (parity with
 * web/src/lib/hooks/queries.ts `usePriceHistogram`).
 *
 * Semantics mirrored from the web hook: the request is debounced (facet
 * toggles settle before the network moves), stale for 30s, and a failed or
 * malformed read degrades to `undefined` — "no distribution to draw", the
 * same honest signal the endpoint's empty/degenerate contract emits. The
 * bars are progressive enhancement over the min/max fields: failure never
 * becomes an error surface the filter section doesn't own, and nothing is
 * ever fabricated client-side.
 *
 * The request itself omits the price bounds (the service's facet-scope
 * rule) — the histogram describes the set under the non-price facets, so
 * editing a bound never collapses the domain the bars draw against.
 */
export function usePriceHistogram(request: PriceHistogramRequest, enabled: boolean): PriceHistogram | undefined {
  const identity = JSON.stringify(request);
  const [debounced, setDebounced] = useState(() => ({ identity, request }));
  const matchesDraft = identity === debounced.identity;
  useEffect(() => {
    if (matchesDraft) return;
    const timer = setTimeout(() => setDebounced({ identity, request }), 250);
    return () => clearTimeout(timer);
  }, [identity, matchesDraft, request]);

  const query = useQuery({
    queryKey: queryKeys.listing.priceHistogram(debounced.request),
    queryFn: ({ queryKey, signal }) => fetchPriceHistogram(queryKey[2], signal),
    enabled: enabled && matchesDraft,
    staleTime: 30_000,
    retry: false,
  });

  // isError keeps `data` undefined through a failed read; a successful
  // refresh keeps the previous distribution while it lands (react-query's
  // default) — a 200ms-old distribution is still honest to draw.
  return query.isError ? undefined : query.data;
}