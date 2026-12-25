'use client';

/**
 * RefinedResults — the results engine for search, category and browse.
 * eBay grammar on desktop (lg+): a sticky refinement rail on the left
 * (real facet counts, collapsible groups) beside the results column.
 * Below lg the sheet is the one facet surface — the rail is hidden and
 * the sheet unmounts on desktop so the two never cover the same facets
 * in one viewport.
 *
 * Facets arrive controlled — the page owns them (persisted in the URL via
 * useFacetParams) so a refined view is shareable and back/forward replays
 * it. Sort is controlled the same way. Active facet values render as
 * removable chips with a quiet "Clear all"; populated results end with a
 * related-searches row derived from the result set itself. Full state
 * coverage: skeleton, filtered-empty, empty, populated.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { StateGate } from '@/components/flagship/StateGate';
import { MasonryGrid } from '@/components/feed/MasonryGrid';
import { EmptyState } from '@/components/ui/EmptyState';
import { NoResults } from '@/components/ui/NoResults';
import { Icon } from '@/components/ui/Icon';
import { categoryLabel } from '@/components/search/categoryDirectoryStore';
import {
  mapListingToDiscoverySummary,
  type DiscoveryFeedUnit,
  type Listing,
} from '@/lib/contracts/domain';
import {
  applyListingFilters,
  countActiveFilters,
  EMPTY_FILTERS,
  sortListings,
  type ListingFilters,
  type SortKey,
} from '@/components/filters/filterTypes';
import { FilterSheet } from '@/components/filters/FilterSheet';
import { useMediaQuery } from '@/components/filters/useMediaQuery';
import { useResultColumns } from '@/components/filters/useResultColumns';
import { useLoadMoreSentinel } from '@/lib/hooks/useLoadMoreSentinel';
import { CollapsibleChrome } from '@/components/layout/CollapsibleChrome';
import { relatedSearches } from './searchMatch';
import { ResultsPagination } from './ResultsPagination';
import { RefinementRail, type RailNavigation } from './RefinementRail';
import { Chip } from '@/components/ui/Chip';
import { SortDropdown } from './SortDropdown';
import { ActiveFilterChips } from './ActiveFilterChips';
import { useResultsChips } from './useResultsChips';
import type { StateCopyDomain } from '@/lib/state-copy';
import { useCatalogueFacets } from '@/lib/hooks/catalogue-facets';
import type { CatalogueFacetState } from './CatalogueFacetStatus';

interface RefinedResultsProps {
  listings: Listing[];
  isLoading: boolean;
  /** Keep the current grid while a new filtered count is unconfirmed. */
  countPending?: boolean;
  /** Query failure — renders an error state with retry, not "no results". */
  isError?: boolean;
  onRetry?: () => void;
  /** Registry domain for the error/offline state — the host surface names
   *  it ('search' on /search, 'listings' on category/browse). */
  stateDomain?: StateCopyDomain;
  /** Rendered in the toolbar; receives the filtered count (null while loading). */
  heading: (count: number | null) => React.ReactNode;
  /** Hide the category facet where the surface is already category-scoped. */
  hideCategoryFilter?: boolean;
  /** Single-select scope tree docked at the head of the rail — hosts
   *  whose chip rail is the scope control (e.g. /category subcategories)
   *  hand it here for lg+ while the chips stay the mobile surface. */
  railNavigation?: RailNavigation;
  /** Controlled facets — the page persists them (URL via useFacetParams). */
  filters: ListingFilters;
  requestFilters?: ListingFilters;
  onFiltersChange: (next: ListingFilters) => void;
  /** Best-match score per listing id — ranks the default relevance sort. */
  relevanceScores?: ReadonlyMap<string, number>;
  /** Live mode: the backend already filtered, ranked and counted the
   *  full catalogue. Client sorting is skipped (server order is the
   *  order); the facet pass still runs for client-only dimensions
   *  (colours) and stays idempotent for the forwarded ones. */
  serverOrdered?: boolean;
  /** Catalogue-wide match count from the backend — the heading reads it
   *  instead of the loaded-page length when present. */
  totalCount?: number | null;
  /** Infinite scroll — the host wires its query's nextCursor; the
   *  sentinel renders at the grid tail while `hasMore` is true. */
  hasMore?: boolean;
  onLoadMore?: () => void;
  isLoadingMore?: boolean;
  /** A failed append disarms the sentinel — pagination retries are
   *  manual (inline retry button) until the host clears the flag. */
  loadMoreError?: boolean;
  /** Bookmarkable `?page=N` state from the host's useResultPage — renders
   *  the eBay-grammar numbered pager under the grid and the out-of-range
   *  recovery when the anchor lands past the last page. The sentinel
   *  keeps working; the pager is the addressable layer underneath it. */
  pagination?: {
    /** Highest loaded page — what `?page` in the URL reflects. */
    currentPage: number;
    /** Pages the catalogue count implies — null when unknowable. */
    totalPages: number | null;
    /** The server reports a page beyond the loaded run. */
    hasNextPage: boolean;
    /** Deep-link builder — preserves q/facets/sort, strips `page` on 1. */
    hrefForPage: (page: number) => string;
  };
  /** The active query — excluded from the related-searches row. */
  query?: string;
  /** The surface's own server-side scope for the price-histogram facet
   *  (browse category/subcategory) — combined with `query` and the facet
   *  state (minus price bounds) into the PriceRangeField fetch. Absent →
   *  the histogram scope is just the query. */
  histogramScope?: {
    category?: string;
    subcategory?: string;
  };
  /** Controlled sort — the page persists it in the URL. */
  sort: SortKey;
  onSortChange: (next: SortKey) => void;
  /** Quiet line under the toolbar — e.g. a "did you mean" correction. */
  notice?: React.ReactNode;
  /** Content above the grid inside the results column (e.g. brand facet chips). */
  preamble?: React.ReactNode;
  afterResults?: React.ReactNode;
  resultsTail?: React.ReactNode;
  onSaveSearch?: (filters: ListingFilters) => void;
  /** True when the current query+facets are already saved — the toolbar
   *  affordance renders its filled/"Saved" state; re-pressing still runs
   *  onSaveSearch (the host's duplicate check owns the response). */
  saveSearchSaved?: boolean;
  /** Full empty surface — when the result set is empty this renders in
   *  place of both EmptyState branches, keeping the rail, toolbar and
   *  chips intact around it (eBay: a zero-hit query keeps the facets).
   *  /search passes its did-you-mean recovery; others leave it unset. */
  emptyContent?: React.ReactNode;
  /** Empty state when the unfiltered set is empty. */
  emptyTitle?: string;
  emptySubtitle?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}

export function RefinedResults({
  listings,
  isLoading,
  countPending = false,
  isError,
  onRetry,
  stateDomain = 'listings',
  heading,
  hideCategoryFilter,
  railNavigation,
  filters,
  requestFilters = filters,
  onFiltersChange,
  relevanceScores,
  serverOrdered = false,
  totalCount = null,
  hasMore = false,
  onLoadMore,
  isLoadingMore = false,
  loadMoreError = false,
  pagination,
  query,
  histogramScope,
  sort,
  onSortChange,
  notice,
  preamble,
  afterResults,
  resultsTail,
  onSaveSearch,
  saveSearchSaved = false,
  emptyContent,
  emptyTitle = 'Nothing here yet',
  emptySubtitle = 'New listings land here as members post them.',
  emptyActionLabel,
  onEmptyAction,
}: RefinedResultsProps) {
  const router = useRouter();
  const baseColumns = useResultColumns();
  const [dense, setDense] = useState(false);
  // Compact adds a column at every breakpoint — the standard cap (6) is
  // a readability ceiling, not a toggle ceiling: at 1440+ the base is
  // already 6, so dense is allowed one more before tiles read as a
  // spreadsheet (≈175px tiles inside the railed column).
  const columns = dense ? Math.min(7, baseColumns + 1) : baseColumns;
  const sentinelRef = useLoadMoreSentinel(
    hasMore && !isLoadingMore && !loadMoreError && !!onLoadMore,
    onLoadMore,
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  // One facet surface per viewport — the lg rail owns desktop; the sheet
  // only exists below lg (and auto-dismisses across a resize crossing).
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  // Focus landing when the last applied-filter chip unmounts — the
  // toolbar is the stable chrome the chips live inside.
  const toolbarRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const narrowed = applyListingFilters(listings, filters);
    // Server-ordered pages keep their rank — a client re-sort would only
    // order the loaded subset and fight pagination. Exception: discount
    // has no backend sort enum, so it is a client-only ordering (same
    // contract as the colour facet below).
    return serverOrdered && sort !== 'discount-desc' && sort !== 'delivered-asc'
      ? narrowed
      : sortListings(narrowed, sort, relevanceScores);
  }, [listings, filters, sort, relevanceScores, serverOrdered]);
  const activeCount = countActiveFilters(filters);
  // The toolbar count — the backend's catalogue total when it reports
  // one, otherwise the loaded set's length. Exception: on-sale and
  // free-delivery are client-only facets (no backend params exist), so
  // over a server-ordered set the honest count is the filtered subset the
  // grid actually shows, not the catalogue total. Colour and material
  // joined the wire with migration 418 — their filtered total IS the
  // catalogue total, so they no longer force the subset exception.
  const displayCount =
    serverOrdered &&
    (filters.onSale ||
      filters.freeDelivery)
      ? filtered.length
      : (totalCount ?? filtered.length);

  const units = useMemo<DiscoveryFeedUnit[]>(
    () =>
      filtered.map((l) => ({
        type: 'listing',
        id: `listing-${l.id}`,
        listing: mapListingToDiscoverySummary(l),
      })),
    [filtered],
  );

  // Directory-aware label — the shared store resolves live taxonomy ids
  // and display names alike (l.category is mixed-vocabulary).
  const categoryName = useCallback(
    (slug: string) => categoryLabel(slug),
    [],
  );

  // "Searches related to" — terms the result set itself surfaces.
  const related = useMemo(
    () => relatedSearches(filtered, query ?? ''),
    [filtered, query],
  );

  const chips = useResultsChips({ filters, onFiltersChange, categoryName, preserveValueCase: serverOrdered });

  // Append re-announce (wave37 T14 / F14): the toolbar heading sits in an
  // aria-live region, but it only speaks when the *total* changes — on an
  // infinite-scroll append the catalogue count is unchanged, so without a
  // dedicated status a screen reader gets no signal that more items
  // landed. This sr-only region tracks the loaded count and speaks when
  // it grows (filter resets shrink it and stay silent — the heading
  // announce already covers that change).
  const prevLoadedRef = useRef(0);
  const [appendedTo, setAppendedTo] = useState<number | null>(null);
  useEffect(() => {
    const prev = prevLoadedRef.current;
    prevLoadedRef.current = units.length;
    if (!isLoading && prev > 0 && units.length > prev) setAppendedTo(units.length);
  }, [units.length, isLoading]);

  // A deep-linked page can land past the end of the set — the anchored
  // slice comes back empty while the catalogue total proves earlier
  // pages exist. That's an out-of-range recovery, not "no results".
  const pagedOutOfRange =
    !isLoading &&
    units.length === 0 &&
    pagination != null &&
    pagination.currentPage > 1 &&
    pagination.totalPages !== null &&
    pagination.totalPages >= 1 &&
    pagination.currentPage > pagination.totalPages;

  // The price histogram's scope — the surface's own server scope plus
  // the active query. Always defined so the facet fetch is wired
  // wherever RefinedResults hosts the price field.
  const priceHistogramScope = {
    query: query || undefined,
    category: histogramScope?.category,
    subcategory: histogramScope?.subcategory,
  };
  // Text search uses exact brand/size values; queryless browse uses substrings.
  const facetMatchMode = serverOrdered && (query?.trim().length ?? 0) >= 2 ? 'exact' : 'substring';
  const catalogueQuery = useCatalogueFacets(priceHistogramScope, requestFilters, filters, serverOrdered);
  const catalogueFacets: CatalogueFacetState | undefined = serverOrdered ? {
    data: catalogueQuery.data, pending: catalogueQuery.pending, failed: catalogueQuery.isError,
    paused: catalogueQuery.fetchStatus === 'paused',
    retry: () => void catalogueQuery.refetch(),
  } : undefined;
  // freeDelivery left this list when the shipping facet went server-backed —
  // the facet endpoint and the result route now narrow on the same
  // `shipping_payer = 'seller'` predicate, so the counts are no longer
  // "before" a client-only preference. onSale remains client-only.
  const limitedCatalogueScope = filters.colours.length > 0 || filters.onSale || filters.openToOffers;

  const rail = (
    <RefinementRail
      catalogueFacets={catalogueFacets}
      limitedCatalogueScope={limitedCatalogueScope}
      countsKnown={!isLoading && !countPending && !isError}
      matchMode={facetMatchMode}
      listings={listings}
      filters={filters}
      onChange={onFiltersChange}
      hideCategory={hideCategoryFilter}
      histogramScope={priceHistogramScope}
      navigation={railNavigation}
      loading={isLoading}
      activeCount={activeCount}
      onClearAll={() => onFiltersChange(EMPTY_FILTERS)}
    />
  );

  return (
    <div className="lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-8 xl:grid-cols-[272px_minmax(0,1fr)]">
      {/* Refinement rail — desktop only; sticky under the 72px header. */}
      <aside className="hidden lg:block lg:pl-6" aria-label="Refinements">
        <div className="no-scrollbar sticky top-18 -ml-1 max-h-[calc(100vh-4.5rem)] overflow-y-auto pb-8 pl-1 pr-1">
          {rail}
        </div>
      </aside>

      <div className="min-w-0">
        {/* Sticky results toolbar — count left, sort + filters right.
            Sits directly under the header (56px below md, 72px at md+)
            and retreats on committed scroll-down like every secondary
            bar (shared chrome grammar — CollapsibleChrome). */}
        <CollapsibleChrome
          ref={toolbarRef}
          tabIndex={-1}
          className="sticky top-14 z-elevated border-b border-border-subtle bg-background md:top-18"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pb-2.5 pt-2 sm:px-6">
            {/* Live region — a chip removal or facet toggle re-announces
                the query + count so keyboard/AT users hear the change. */}
            <div className="min-w-0 flex-1" aria-live="polite">
              {heading(isLoading || countPending || isError ? null : displayCount)}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {/* Save-search entry — desktop only: below lg the same
                  action lives inside FilterSheet (one surface per
                  viewport, same rule as the rail/sheet split). */}
              {onSaveSearch ? (
                <button
                  type="button"
                  onClick={() => onSaveSearch(filters)}
                  aria-pressed={saveSearchSaved}
                  // Name from the visible label ("Save search" / "Saved") and
                  // state from aria-pressed. The aria-label this button carried
                  // — "Save this search" / "This search is saved" — was not a
                  // superstring of its own text, which WCAG 2.4.4 forbids
                  // (axe label-content-name-mismatch).
                  className={`pressable hidden h-8 items-center gap-1.5 rounded-md px-2 text-caption font-semibold lg:inline-flex ${
                    saveSearchSaved
                      ? 'text-text-primary'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <Icon name="bookmark" size={14} filled={saveSearchSaved} />
                  <span>{saveSearchSaved ? 'Saved' : 'Save search'}</span>
                </button>
              ) : null}
              <SortDropdown value={sort} onChange={onSortChange} />
              {/* Density + sheet triggers wear the same thin-outline chip
                  grammar as the sort control (Vinted filter-row parity) —
                  the toolbar reads as one stroke weight, one radius. The
                  density toggle's `hidden` gates on a wrapper: inside the
                  chip, the base `inline-flex` would outrank it. */}
              <div className="hidden shrink-0 sm:block">
                <Chip
                  selected={dense}
                  icon="dashboard"
                  onClick={() => setDense((d) => !d)}
                  // Same ruling as the save-search button beside it: the visible
                  // mode name is the accessible name, aria-pressed is the state.
                >
                  <span>{dense ? 'Compact' : 'Standard'}</span>
                </Chip>
              </div>
              <Chip
                icon="filter"
                aria-haspopup="dialog"
                aria-expanded={sheetOpen}
                onClick={() => setSheetOpen(true)}
                className="lg:hidden"
              >
                Filters{activeCount > 0 ? ` · ${activeCount}` : ''}
              </Chip>
            </div>
          </div>

          <ActiveFilterChips
            chips={chips}
            onClearAll={() => onFiltersChange(EMPTY_FILTERS)}
            onChipsEmptied={() => toolbarRef.current?.focus()}
          />
        </CollapsibleChrome>

        <div className="pt-3">
          {notice ? <div className="px-4 pb-2 sm:px-6">{notice}</div> : null}
          {preamble}
          {/* Registry error/offline via StateGate — offline resolves to
              the domain's offline copy; the empty branches below stay
              bespoke (query/facet context the registry doesn't have). */}
          <StateGate
            domain={stateDomain}
            isLoading={false}
            isError={isError === true && !isLoading && listings.length === 0}
            stale={isError === true && listings.length > 0}
            onRetry={onRetry}
          >
            {isLoading || units.length > 0 ? (
              <MasonryGrid
                units={units}
                columns={columns}
                isLoading={isLoading}
                showSeller
              />
            ) : pagedOutOfRange && pagination ? (
              <EmptyState
                icon="search"
                title="That page doesn't exist"
                subtitle="The results end before this page."
                actionLabel="Back to page 1"
                onAction={() => router.push(pagination.hrefForPage(1))}
              />
            ) : emptyContent ? (
              emptyContent
            ) : activeCount > 0 ? (
              // No-results pattern (F15): echo the narrowing cause, offer
              // the reset, leave a forward path — never a dead end.
              <NoResults
                icon="filter"
                title="No matches with these filters"
                hint="Try widening the price range or removing a filter."
                resetLabel="Clear filters"
                onReset={() => onFiltersChange(EMPTY_FILTERS)}
                alternatives={[{ label: 'Browse all', href: '/explore' }]}
                announce
              />
            ) : (
              <NoResults
                icon="search"
                query={query || undefined}
                title={emptyTitle}
                hint={emptySubtitle}
                resetLabel={emptyActionLabel}
                onReset={onEmptyAction}
                alternatives={[{ label: 'Browse all', href: '/explore' }]}
                announce
              />
            )}
          </StateGate>

          {resultsTail}

          {/* Loaded-count announce — speaks only on append growth; the
              toolbar heading owns count changes (F14). */}
          <p role="status" className="sr-only">
            {appendedTo != null
              ? displayCount > appendedTo
                ? `Showing ${appendedTo} of ${displayCount} results`
                : `Showing ${appendedTo} results`
              : ''}
          </p>

          {/* Load-more sentinel — walks the server's cursor while pages
              remain. A fetching tail reads as a quiet status, not a
              spinner storm. */}
          {hasMore ? (
            <div ref={sentinelRef} className="h-px" aria-hidden />
          ) : null}
          {isLoadingMore ? (
            <p role="status" className="px-4 pt-4 text-center text-caption text-text-muted sm:px-6">
              Loading more…
            </p>
          ) : null}
          {loadMoreError && onLoadMore ? (
            <div className="flex justify-center px-4 pt-4 sm:px-6">
              <button
                type="button"
                onClick={onLoadMore}
                className="pressable rounded-md px-3 py-2 text-caption font-semibold text-brand"
              >
                Couldn&apos;t load more — try again
              </button>
            </div>
          ) : null}

          {/* Numbered pager — every page is a real link, so a page index
              is bookmarkable and reachable without infinite scroll. The
              sentinel stays the primary forward motion; this is the
              addressable layer underneath it (and the way home from an
              out-of-range anchor). */}
          {pagination && !isLoading &&
          ((pagination.totalPages ?? 0) > 1 ||
            pagination.currentPage > 1 ||
            pagination.hasNextPage) ? (
            <ResultsPagination
              currentPage={pagination.currentPage}
              totalPages={pagination.totalPages}
              hasNextPage={pagination.hasNextPage}
              hrefForPage={pagination.hrefForPage}
            />
          ) : null}

          {afterResults}

          {/* Searches related to — trailing row on populated sets, terms
              sourced from the result set itself. */}
          {!isLoading && !isError && units.length > 0 && related.length > 0 ? (
            <nav
              aria-label="Related searches"
              className="px-4 pb-10 pt-9 sm:px-6"
            >
              <h2 className="text-label text-text-muted">
                Related searches
              </h2>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {related.map((term) => (
                  <Chip
                    key={term.toLowerCase()}
                    href={`/search?q=${encodeURIComponent(term)}`}
                  >
                    {term}
                  </Chip>
                ))}
              </div>
            </nav>
          ) : null}
        </div>
      </div>

      {isDesktop ? null : (
        <FilterSheet
          catalogueFacets={catalogueFacets}
          limitedCatalogueScope={limitedCatalogueScope}
          countsKnown={!isLoading && !countPending && !isError}
          matchMode={facetMatchMode}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          listings={listings}
          filters={filters}
          onChange={onFiltersChange}
          histogramScope={priceHistogramScope}
          // Same honesty rule as the heading — while the set is arriving
          // there is no truthful number, so the sheet CTA drops the
          // numeral ("Show results") instead of showing a stale one.
          resultCount={isLoading || countPending || isError ? null : displayCount}
          hideCategory={hideCategoryFilter}
          onSaveSearch={onSaveSearch ? () => onSaveSearch(filters) : undefined}
        />
      )}
    </div>
  );
}
