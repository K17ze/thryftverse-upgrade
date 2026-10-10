'use client';

/**
 * CategoryClient — /category/[slug] landing: header, subcategory pill
 * rail (deep-linked via ?sub=), and RefinedResults scoped to the
 * category. Sort persists in the URL (?sort=) and survives sub switches.
 * Unknown slugs get a designed empty state, not a 404.
 */

import { useCallback, useEffect, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { EmptyState } from '@/components/ui/EmptyState';
import { OutlineChip } from './OutlineChip';
import { RefinedResults } from './RefinedResults';
import { useFacetParams } from './useFacetParams';
import { BROWSE_PAGE_SIZE, useResultPage } from './useResultPage';
import { useSortParam } from './useSortParam';
import { DATA_MODE } from '@/lib/api/client';
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue';
import { useListings } from '@/lib/hooks/queries';
import { useCategoryDirectory } from './useCategoryDirectory';
import { useSaveSearch } from './useSaveSearch';

export function CategoryClient({ slug }: { slug: string }) {
  const router = useRouter();
  const params = useSearchParams();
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
  const { bySlug } = useCategoryDirectory();
  const category = bySlug(slug);
  const subs = category?.subcategories ?? [];

  // ?sub= carries the sub id (fixture: the sub name — fixture ids ARE
  // display names; live: the taxonomy node id). Match either spelling so
  // hand-shared URLs keep working.
  const subParam = params.get('sub');
  const activeSub =
    subs.find(
      (s) =>
        s.id.toLowerCase() === subParam?.toLowerCase() ||
        s.name.toLowerCase() === subParam?.toLowerCase(),
    ) ?? null;

  // The page IS the category scope — a stray ?category= facet param would
  // only intersect to empty, so it's stripped before the request (and
  // its group is hidden from the rail/sheet regardless).
  const effectiveFilters = useMemo(
    () =>
      filters.categories.length > 0
        ? { ...filters, categories: [] }
        : filters,
    [filters],
  );

  // Live mode debounces facets into the request — a price keystroke
  // would otherwise mint a fetch per digit (the superseded ones abort,
  // but still leave the client). URL/chips stay instant; fixture mode
  // filters client-side so it keeps the live set.
  const debouncedFilters = useDebouncedValue(effectiveFilters, 250);
  const queryFilters = DATA_MODE === 'live' ? debouncedFilters : effectiveFilters;

  // Sub-scope, facets and sort ride the wire in live mode — the server
  // owns the set, the order and the count.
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
    category ? slug : undefined,
    undefined,
    {
      filters: queryFilters,
      sort,
      limit: BROWSE_PAGE_SIZE,
      anchorPage,
      // A sub param that isn't a direct child (a grandchild node id like
      // 'women-knitwear', or a display name from an old link) still goes
      // to the server — the backend alias map resolves every spelling.
      subcategory: activeSub?.id ?? subParam ?? undefined,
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

  // Save-search (native BrowseScreen parity) — the category is the saved
  // scope, carried as a canonical category facet slug so the saved row
  // replays to /search?category=… with the identical result set. Gated
  // while a sub is active: the saved-search model can't represent
  // sub-scope, so offering it there would silently widen the replay.
  const { save: saveSearch, isSaved } = useSaveSearch('');
  const savedScope = (f: typeof effectiveFilters) => ({
    ...f,
    categories: [slug],
  });

  const listings = useMemo(() => {
    const all = data?.items ?? [];
    // Idempotent — live mode already scoped server-side; kept so fixture
    // and any partial rows still land on the right sub. Mixed storage
    // means a row can carry the id or the name — match either.
    if (!activeSub) return all;
    const want = [activeSub.id.toLowerCase(), activeSub.name.toLowerCase()];
    return all.filter(
      (l) => l.subcategory != null && want.includes(l.subcategory.toLowerCase()),
    );
  }, [data, activeSub]);

  const selectSub = (id: string | null) => {
    // Preserve the persisted sort across sub navigation.
    const sp = new URLSearchParams(params.toString());
    if (id) sp.set('sub', id);
    else sp.delete('sub');
    // A scope change is a new result set — the ?page anchor belongs to
    // the old one (page 3 of "Women" is not page 3 of "Shoes"), so it
    // drops here exactly like runSearch drops it on a new query. Compared
    // against the effective scope (resolved id, else the raw param the
    // server still honours), so re-selecting the same scope keeps its page.
    const scope = activeSub?.id ?? subParam ?? null;
    if ((id ?? null) !== scope) sp.delete('page');
    const qs = sp.toString();
    router.replace(`/category/${slug}${qs ? `?${qs}` : ''}`, { scroll: false });
  };

  // Desktop scope tree — the same sub list the chip rail carries, docked
  // into the refinement rail on lg+ (eBay grammar: the department tree
  // lives in the left column). Single-select: one scope, not a union.
  // Built inline, not memoized — the callbacks must close over the live
  // `params` snapshot so a rail click preserves an in-URL sort.
  const railNavigation =
    category && subs.length > 0
      ? {
          title: category.name,
          options: [
            {
              key: '__all__',
              label: `All ${category.name}`,
              count: category.count,
              active: activeSub === null,
              onSelect: () => selectSub(null),
            },
            ...subs.map((s) => ({
              key: s.id,
              label: s.name,
              count: s.count,
              active: activeSub?.id === s.id,
              onSelect: () => selectSub(s.id),
            })),
          ],
        }
      : undefined;

  if (!category) {
    return (
      <div className="mx-auto max-w-shell">
        <EmptyState
          icon="folder"
          title="Category not found"
          subtitle="This category may have moved or been renamed."
          actionLabel="Browse categories"
          onAction={() => router.push('/categories')}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-shell">
      <header className="px-4 pb-1 pt-6 sm:px-6">
        <h1 className="text-screen-title text-text-primary">
          {category.name}
        </h1>
      </header>

      {/* Sub rail — the scope control below lg; on desktop the rail's
          navigation tree is the one input for this dimension. */}
      {subs.length > 0 ? (
        <nav
          className="no-scrollbar -mx-0 flex gap-1.5 overflow-x-auto px-4 py-3 sm:px-6 lg:hidden"
          aria-label={`${category.name} subcategories`}
        >
          <OutlineChip selected={activeSub === null} onClick={() => selectSub(null)}>
            All
          </OutlineChip>
          {subs.map((s) => (
            <OutlineChip
              key={s.id}
              selected={activeSub?.id === s.id}
              onClick={() => selectSub(s.id)}
            >
              {s.name}
            </OutlineChip>
          ))}
        </nav>
      ) : (
        <div className="pt-3" />
      )}

      <RefinedResults
        key={slug}
        listings={listings}
        isLoading={isLoading}
        countPending={countPending}
        isError={isError}
        onRetry={() => void refetch()}
        filters={effectiveFilters}
        requestFilters={queryFilters}
        onFiltersChange={setFilters}
        hideCategoryFilter
        // The price histogram rides the same server scope the listing
        // request runs under — the category slug plus the active sub.
        histogramScope={{
          category: slug,
          subcategory: activeSub?.id ?? subParam ?? undefined,
        }}
        railNavigation={railNavigation}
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
        sort={sort}
        onSortChange={setSort}
        onSaveSearch={
          activeSub === null ? (f) => saveSearch(savedScope(f)) : undefined
        }
        saveSearchSaved={activeSub === null && isSaved(savedScope(effectiveFilters))}
        heading={(n) =>
          n === null ? (
            <span className="skeleton block h-6 w-32 rounded-md" />
          ) : (
            <p className="text-item-title font-semibold text-text-primary">
              <span className="tnum">{n.toLocaleString('en-GB')}</span>{' '}
              item{n === 1 ? '' : 's'}
              {activeSub ? ` in ${activeSub.name}` : ''}
            </p>
          )
        }
        emptyTitle={
          activeSub
            ? `No ${activeSub.name.toLowerCase()} yet`
            : `Nothing in ${category.name} yet`
        }
        emptySubtitle={
          activeSub
            ? 'Try another subcategory.'
            : 'New listings land here as members post them.'
        }
        emptyActionLabel={activeSub ? `All ${category.name}` : 'Browse everything'}
        onEmptyAction={
          activeSub ? () => selectSub(null) : () => router.push('/browse')
        }
      />
    </div>
  );
}
