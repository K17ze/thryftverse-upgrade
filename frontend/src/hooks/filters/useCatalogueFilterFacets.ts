import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCatalogueFacets, type CatalogueFacetRequest } from '../../services/catalogueFacetsApi';
import { queryKeys } from '../../platform/server/queryKeys';

function sameCatalogueScope(first: CatalogueFacetRequest | undefined, second: CatalogueFacetRequest): boolean {
  return !!first && first.query === second.query && first.category === second.category && first.subcategory === second.subcategory;
}

export function useCatalogueFilterFacets(request: CatalogueFacetRequest, enabled: boolean) {
  const identity = JSON.stringify(request);
  const [debounced, setDebounced] = useState(() => ({ identity, request }));
  const matchesDraft = identity === debounced.identity;
  useEffect(() => {
    if (matchesDraft) return;
    const timer = setTimeout(() => setDebounced({ identity, request }), 180);
    return () => clearTimeout(timer);
  }, [identity, matchesDraft, request]);

  const query = useQuery({
    queryKey: queryKeys.listing.catalogueFacets(debounced.request),
    queryFn: ({ queryKey, signal }) => fetchCatalogueFacets(queryKey[2], signal),
    enabled: enabled && matchesDraft,
    placeholderData: (previous, previousQuery) =>
      sameCatalogueScope(previousQuery?.queryKey[2], debounced.request) ? previous : undefined,
    staleTime: 30_000,
    retry: false,
  });

  // Stale counts must not appear under an edited draft, including during
  // debounce or when a background request failed and left cached data.
  const ready = enabled && matchesDraft && query.isSuccess && query.fetchStatus === 'idle' && !query.isPlaceholderData;
  return {
    data: ready ? query.data : undefined,
    // Preserve option positions during a refresh of the same search. The
    // consumer reads counts only from the ready response above.
    groups: enabled && sameCatalogueScope(debounced.request, request) ? query.data?.groups : undefined,
    failed: enabled && matchesDraft && (query.isError || query.fetchStatus === 'paused'),
    loading: enabled && (!matchesDraft || query.isFetching || (query.isPending && query.fetchStatus !== 'paused')),
    retry: query.refetch,
  };
}
