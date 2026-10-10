'use client';

/**
 * BrandFacetChips — quiet one-line brand refinement strip derived from
 * the result set's own brand facet (the same relaxed-base tally the
 * refinement rail runs, busiest first). Each chip is a real link that
 * merges the value into the current URL's facet set — the query, sort,
 * scope and every other facet survive untouched; a selected brand's
 * chip links back to the set with that value removed (facet-toggle
 * parity with the rail's checkbox).
 *
 * The strip renders nothing while there is no result set to derive from
 * — a loading grid, an empty run and brand-less results are the same
 * silence. No panel, no header block: one labelled scan-line on the
 * flat canvas.
 */

import { useMemo } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { OutlineChip } from './OutlineChip';
import type { Listing } from '@/lib/contracts/domain';
import {
  writeFilterParams,
  type ListingFilters,
} from '@/components/filters/filterTypes';
import { toggleValue } from '@/components/filters/FilterPrimitives';
import { brandFacets } from './facetCounts';
import { useCatalogueFacets } from '@/lib/hooks/catalogue-facets';
import { catalogueFacetOptions, toggleCatalogueValue } from './catalogueFacetOptions';

interface BrandFacetChipsProps {
  catalogueScope?: { query?: string; category?: string; subcategory?: string };
  requestFilters?: ListingFilters;
  /** The surfaced result set — the only source the strip may offer from. */
  listings: Listing[];
  /** The page's facet state — the base counts relax from and the set
   *  each chip's link merges its toggle into. */
  filters: ListingFilters;
  /** Row label — the scan-line lead and the nav's accessible name. */
  label: string;
  /** Chip cap — one line, so only the busiest brands show. */
  limit?: number;
}

export function BrandFacetChips({
  listings,
  filters,
  label,
  limit = 8,
  catalogueScope,
  requestFilters = filters,
}: BrandFacetChipsProps) {
  const pathname = usePathname();
  const params = useSearchParams();
  const catalogue = useCatalogueFacets(catalogueScope ?? {}, requestFilters, filters, !!catalogueScope);
  const options = useMemo(
    () => (catalogueScope ? catalogueFacetOptions(catalogue.isError ? undefined : catalogue.data?.groups.brands, [], 'brand', !catalogue.pending).slice(0, limit) : brandFacets(listings, filters).slice(0, limit)),
    [listings, filters, limit, catalogueScope, catalogue.data, catalogue.isError, catalogue.pending],
  );
  if (options.length === 0) return null;

  const isSelected = (value: string) =>
    filters.brands.some((b) => catalogueScope ? b === value : b.trim().toLowerCase() === value);

  // The same write useFacetParams performs — read the live URL (not the
  // last-rendered params) so in-flight navigations aren't dropped, the
  // facet codec clears and rewrites every facet key while non-facet
  // params (q, sort, department, sub) ride through, and a toggled set
  // owns a new anchor — the stale ?page is dropped.
  const hrefFor = (brand: string) => {
    const sp = new URLSearchParams(
      typeof window !== 'undefined' ? window.location.search : params.toString(),
    );
    writeFilterParams(sp, {
      ...filters,
      brands: catalogueScope ? toggleCatalogueValue(filters.brands, brand) : toggleValue(filters.brands, brand),
    });
    sp.delete('page');
    const qs = sp.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };

  return (
    <div className="flex items-center px-4 pb-3 pt-2 sm:px-6">
      <span className="shrink-0 pr-2 text-caption font-medium text-text-muted">
        {label}
      </span>
      <nav
        aria-label={label}
        className="no-scrollbar flex min-w-0 flex-1 gap-1.5 overflow-x-auto"
      >
        {options.map((o) => {
          const selected = isSelected(o.value);
          return (
            <OutlineChip
              key={o.value}
              href={hrefFor(catalogueScope ? o.value : o.label)}
              selected={selected}
              // A selected chip navigates to the REMOVED set — the name
              // must still contain its visible text (WCAG 2.4.4).
              aria-label={
                selected ? `Remove ${o.label} brand filter` : undefined
              }
              className="whitespace-nowrap"
            >
              {o.label}
            </OutlineChip>
          );
        })}
      </nav>
    </div>
  );
}
