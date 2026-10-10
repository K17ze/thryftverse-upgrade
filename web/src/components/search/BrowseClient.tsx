'use client';

/**
 * BrowseClient — /browse body: category rail + full-catalogue
 * RefinedResults (refinement rail on desktop, sheet on mobile). Sort and
 * facets persist in the URL (?sort= + facet params), so a refined browse
 * is shareable; department scope persists as ?department=.
 */

import { useCallback, useEffect, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { EmptyState } from '@/components/ui/EmptyState';
import { OutlineChip } from './OutlineChip';
import { BrandFacetChips } from './BrandFacetChips';
import { BrowseCategoryRail } from './BrowseCategoryRail';
import { RefinedResults } from './RefinedResults';
import { useFacetParams } from './useFacetParams';
import { BROWSE_PAGE_SIZE, useResultPage } from './useResultPage';
import { useSortParam } from './useSortParam';
import { useCategoryDirectory } from './useCategoryDirectory';
import { useSaveSearch } from './useSaveSearch';
import { countActiveFilters } from '@/components/filters/filterTypes';
import { DATA_MODE } from '@/lib/api/client';
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue';
import { useListings } from '@/lib/hooks/queries';

export function BrowseClient() {
  const router = useRouter();
  const params = useSearchParams();
  const category = params.get('department') || null;
  const [sort, setSort] = useSortParam();
  const [filters, setFilters] = useFacetParams();
  // `?page=N` — the run's anchor; /listings reads it as an OFFSET so a
  // deep link lands on a real slice. Load-more still rides the cursor
  // and the hook echoes the highest loaded page back into the URL.
  const {
    anchorPage,
    currentPage,
    hrefForPage,
    syncLoadedPageCount,
  } = useResultPage();
  const { categories, bySlug, isResolved: directoryResolved } = useCategoryDirectory();
  const unknownDepartment = category !== null && directoryResolved && !bySlug(category);

  // When the chip rail scopes the set, a category facet stacked on top
  // would only ever produce empty intersections — strip it (the group is
  // hidden anyway, so no URL param can set it here deliberately).
  const effectiveFilters = useMemo(
    () =>
      category !== null && filters.categories.length > 0
        ? { ...filters, categories: [] }
        : filters,
    [category, filters],
  );

  // The scope write shared by the chip rail, the category-tiles rail
  // and this dispatcher: one param math so every scope control produces
  // the same address. The rail scope overrides any ?category= facet —
  // without clearing it here, the dormant param would silently revive
  // the moment the rail returned to "All" (a filter the user never saw
  // applied).
  const scopeSearchParams = (slug: string | null) => {
    // window.location wins over the React snapshot (same rule as
    // useFacetParams) so a tile href can't carry a stale param set.
    const next = new URLSearchParams(
      typeof window !== 'undefined'
        ? window.location.search
        : params.toString(),
    );
    if (slug === null) next.delete('department');
    else next.set('department', slug);
    // Scope and its conflicting facet change atomically; two router
    // writes can race and restore the filter the user just replaced.
    if (slug !== null || category !== null) next.delete('category');
    // A scope change is a new result set — the ?page anchor belongs to
    // the old one (page 3 of "all" is not page 3 of "Women"), so it
    // drops here exactly like runSearch drops it on a new query.
    if (slug !== category) next.delete('page');
    return next;
  };

  const selectCategory = (slug: string | null) => {
    const query = scopeSearchParams(slug).toString();
    router.push(query ? `/browse?${query}` : '/browse', { scroll: false });
  };

  const hrefForScope = (slug: string | null) => {
    const query = scopeSearchParams(slug).toString();
    return query ? `/browse?${query}` : '/browse';
  };

  // Desktop scope tree — the chip rail's department list docked into the
  // refinement rail on lg+ (eBay grammar: the category tree heads the
  // left column). Same single-scope semantics as the chips, so a scope
  // picked on mobile stays visible — and changeable — after a resize
  // (the checkbox facet stays hidden; the tree is the one input).
  const railNavigation = {
    title: 'Category',
    options: [
      {
        key: '__all__',
        label: 'All categories',
        count: categories.reduce((n, c) => n + c.count, 0),
        active: category === null,
        onSelect: () => selectCategory(null),
      },
      ...categories.map((c) => ({
        key: c.slug,
        label: c.name,
        count: c.count,
        active: category === c.slug,
        onSelect: () => selectCategory(c.slug),
      })),
    ],
  };

  // Live mode debounces facets into the request — a price keystroke
  // would otherwise mint a fetch per digit (the superseded ones abort,
  // but still leave the client). URL/chips stay instant; fixture mode
  // filters client-side so it keeps the live set.
  const debouncedFilters = useDebouncedValue(effectiveFilters, 250);
  const queryFilters = DATA_MODE === 'live' ? debouncedFilters : effectiveFilters;

  // Facets + sort ride the wire in live mode — the server owns the set,
  // the order and the count.
  const {
    data,
    isLoading,
    isError,
    isPlaceholderData,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useListings(
    category ?? undefined,
    undefined,
    {
      filters: queryFilters,
      sort,
      limit: BROWSE_PAGE_SIZE,
      anchorPage,
    },
  );
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage]);
  // While a re-keyed set is in placeholder the new run hasn't landed —
  // its held-page count is 0, so the tail reads as the anchor.
  useEffect(() => {
    syncLoadedPageCount(isPlaceholderData ? 0 : (data?.pageCount ?? 0));
  }, [data?.pageCount, isPlaceholderData, syncLoadedPageCount]);
  const countPending = DATA_MODE === 'live' && (isPlaceholderData || JSON.stringify(queryFilters) !== JSON.stringify(effectiveFilters));
  const surfaceTotal = countPending || isError ? null : data?.total ?? null;
  const totalPages = surfaceTotal != null ? Math.ceil(surfaceTotal / BROWSE_PAGE_SIZE) : null;

  // Save-search (native BrowseScreen parity) — the chip-rail category is
  // the saved scope, carried as a canonical facet slug so the saved row
  // replays to /search?category=… identically. A scope of pure facets is
  // saveable too; a completely unscoped "all items" save is not offered
  // (nothing distinguishes it — the alert would fire on every listing).
  const { save: saveSearch, isSaved } = useSaveSearch('');
  const savedScope = (f: typeof effectiveFilters) =>
    category ? { ...f, categories: [category] } : f;
  const saveable = !unknownDepartment && (category !== null || countActiveFilters(effectiveFilters) > 0);

  return (
    <div className="mx-auto max-w-shell">
      <div className="px-4 pt-6 sm:px-6">
        <h1 className="text-screen-title text-text-primary">
          Browse
        </h1>
      </div>

      {/* Category rail — quick scoping below lg. On desktop the rail's
          Category facet group is the one department input (multi-select
          superset of the single-scope chips), so the strip hides rather
          than running a second control over the same dimension. */}
      <nav
        className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 py-3 sm:px-6 lg:hidden"
        aria-label="Categories"
      >
        <OutlineChip selected={category === null} onClick={() => selectCategory(null)}>
          All
        </OutlineChip>
        {categories.map((cat) => (
          <OutlineChip
            key={cat.slug}
            selected={category === cat.slug}
            onClick={() => selectCategory(cat.slug)}
          >
            {cat.name}
          </OutlineChip>
        ))}
      </nav>

      <RefinedResults
        listings={data?.items ?? []}
        isLoading={isLoading}
        countPending={countPending}
        isError={isError}
        onRetry={() => void refetch()}
        serverOrdered={DATA_MODE === 'live'}
        // Fixture mode counts the filtered set itself — the fixture
        // total skips the client-only colour facet, so it could exceed
        // what the grid shows. Same honesty rule as /search.
        totalCount={DATA_MODE === 'live' ? surfaceTotal : null}
        hasMore={DATA_MODE === 'live' && hasNextPage === true}
        onLoadMore={loadMore}
        isLoadingMore={isFetchingNextPage}
        loadMoreError={isFetchNextPageError}
        pagination={{
          currentPage,
          totalPages,
          hasNextPage: hasNextPage === true,
          hrefForPage,
        }}
        filters={effectiveFilters}
        requestFilters={queryFilters}
        onFiltersChange={setFilters}
        sort={sort}
        onSortChange={setSort}
        // The price histogram rides the same server scope — the
        // department rail's category, or the whole catalogue on "All".
        histogramScope={{ category: category ?? undefined }}
        railNavigation={railNavigation}
        // The scope tree in the rail (desktop) and the chip strip
        // (mobile) own the department dimension — a checkbox facet would
        // be a second input over the same scope.
        hideCategoryFilter
        onSaveSearch={saveable ? (f) => saveSearch(savedScope(f)) : undefined}
        saveSearchSaved={saveable && isSaved(savedScope(effectiveFilters))}
        // The desktop category tree already owns department navigation.
        // Keep merchandise first there; smaller viewports retain covers.
        preamble={
          <>
            <div className="lg:hidden">
              <BrowseCategoryRail
                categories={categories}
                activeSlug={category}
                hrefForScope={hrefForScope}
              />
            </div>
            <BrandFacetChips
              catalogueScope={DATA_MODE === 'live' ? { category: category ?? undefined } : undefined}
              requestFilters={queryFilters}
              listings={data?.items ?? []}
              filters={effectiveFilters}
              label="Brands"
            />
          </>
        }
        heading={(n) =>
          n === null ? (
            <span className="skeleton block h-6 w-32 rounded-md" />
          ) : (
            <p className="text-item-title font-semibold text-text-primary">
              <span className="tnum">{n.toLocaleString('en-GB')}</span>{' '}
              item{n === 1 ? '' : 's'}
              {category
                ? ` in ${bySlug(category)?.name ?? 'this department'}`
                : ''}
            </p>
          )
        }
        emptyContent={unknownDepartment ? (
          <EmptyState
            icon="search"
            title="Department not found"
            subtitle="Choose another department to continue browsing."
            actionLabel="All departments"
            onAction={() => selectCategory(null)}
          />
        ) : undefined}
        emptyTitle={category ? 'Nothing in this department yet' : 'Nothing listed yet'}
        emptySubtitle={
          category
            ? 'Try another department or browse all items.'
            : 'New listings land here as members post them.'
        }
        emptyActionLabel={category ? 'All departments' : 'List an item'}
        onEmptyAction={category ? () => selectCategory(null) : () => router.push('/sell')}
      />
    </div>
  );
}
