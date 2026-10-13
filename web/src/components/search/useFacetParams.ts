'use client';

/**
 * useFacetParams — facet state persisted in the URL, so a refined result
 * set is shareable and back/forward replays it exactly (eBay/Vinted
 * grammar: the filter state IS the address). Reads through
 * filtersFromParams (the same codec saved searches and the conv-search
 * hand-off write); writes merge onto the current params so q/sort/sub
 * survive untouched.
 *
 * Discrete changes (toggling a facet value, clearing a chip) push a
 * history entry — Back undoes the last refinement. Continuous edits
 * (price digits landing live in the sheet) replace instead, so typing a
 * price doesn't mint one history entry per keystroke.
 */

import { useCallback, useMemo } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  filtersFromParams,
  writeFilterParams,
  type ListingFilters,
} from '@/components/filters/filterTypes';

/** Do two filter sets differ only on the price bounds? */
function onlyPriceChanged(a: ListingFilters, b: ListingFilters): boolean {
  return (
    (a.priceMin !== b.priceMin || a.priceMax !== b.priceMax) &&
    JSON.stringify(a.conditions) === JSON.stringify(b.conditions) &&
    JSON.stringify(a.categories) === JSON.stringify(b.categories) &&
    JSON.stringify(a.brands) === JSON.stringify(b.brands) &&
    JSON.stringify(a.sizes) === JSON.stringify(b.sizes) &&
    JSON.stringify(a.colours) === JSON.stringify(b.colours) &&
    a.includeSold === b.includeSold &&
    a.onSale === b.onSale &&
    a.openToOffers === b.openToOffers &&
    a.freeDelivery === b.freeDelivery
  );
}

export function useFacetParams(): [
  ListingFilters,
  (next: ListingFilters) => void,
] {
  const pathname = usePathname();
  const params = useSearchParams();

  const filters = useMemo(() => filtersFromParams(params), [params]);

  const setFilters = useCallback(
    (next: ListingFilters) => {
      if (typeof window === 'undefined') return;
      // Merge onto the freshest params — window.location wins over the
      // React snapshot so rapid consecutive toggles can't clobber an
      // in-flight write.
      const sp = new URLSearchParams(
        window.location.search,
      );
      const previous = filtersFromParams(sp);
      writeFilterParams(sp, next);
      const qs = sp.toString();
      const href = qs ? `${pathname}?${qs}` : pathname;
      // Native history integrates with Next's useSearchParams. These
      // client-owned filters retain the mounted page while offline;
      // the query layer resumes data retrieval on reconnect.
      if (onlyPriceChanged(previous, next)) {
        window.history.replaceState(null, '', href);
      } else {
        window.history.pushState(null, '', href);
      }
    },
    [pathname],
  );

  return [filters, setFilters];
}
