'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/ui/Icon';
import { FeedControlsProvider } from '@/components/feed/FeedControls';
import { RefinedResults } from '@/components/search/RefinedResults';
import { MemberResults } from '../MemberResults';
import { SearchAuctionRail } from '../SearchAuctionRail';
import { BrandFacetChips } from '../BrandFacetChips';
import { useSaveSearch } from '../useSaveSearch';
import { DATA_MODE } from '@/lib/api/client';
import type { Listing } from '@/lib/contracts/domain';
import type { ListingFilters, SortKey } from '@/components/filters/filterTypes';

interface SearchResultsContainerProps {
  query: string;
  listings: Listing[];
  isLoading: boolean;
  countPending?: boolean;
  isError: boolean;
  filters: ListingFilters;
  requestFilters?: ListingFilters;
  onFiltersChange: (f: ListingFilters) => void;
  relevanceScores?: ReadonlyMap<string, number>;
  totalCount: number | null;
  sort: SortKey;
  onSortChange: (s: SortKey) => void;
  isRelaxed: boolean;
  suggestion: string | null;
  weakSuggestion: string | null;
  /** The server's live-index correction term — present when the trigram
   *  fallback leg served the results above the server's confidence floor.
   *  The surfaced results ARE this correction, so the notice states what is
   *  shown instead of asking a question the server already answered. */
  serverCorrectedTerm?: string | null;
  /** Zero-result recovery surface — rendered inside the results column
   *  (rail, toolbar and applied-filter chips stay in place around it). */
  recovery?: React.ReactNode;
  hasNextPage?: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  onFetchNextPage: () => void;
  sentinelRef: React.RefObject<HTMLDivElement | null>;
  /** Bookmarkable `?page=N` state — rendered as the numbered pager
   *  under the grid. */
  pagination?: {
    currentPage: number;
    totalPages: number | null;
    hasNextPage: boolean;
    hrefForPage: (page: number) => string;
  };
  onRetry: () => void;
}

export function SearchResultsContainer({
  query: q,
  listings,
  isLoading,
  countPending = false,
  isError,
  filters,
  requestFilters,
  onFiltersChange,
  relevanceScores,
  totalCount,
  sort,
  onSortChange,
  isRelaxed,
  suggestion,
  weakSuggestion,
  serverCorrectedTerm,
  recovery,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  onFetchNextPage,
  sentinelRef,
  pagination,
  onRetry,
}: SearchResultsContainerProps) {
  const router = useRouter();
  const { save: saveSearchFor, isSaved } = useSaveSearch(q);
  const isCurrentSaved = isSaved(filters);

  return (
    <div className="pt-4">
      {/* Search results carry the feed's exact feedback grammar — one
          control system, not a second (native 486bafc77): the same tile
          overflow menu and reason sheet, the write attributed to
          surface:'search' with no fabricated serve requestId, and no
          "Why am I seeing this?" — a query match has no personalised
          signals to explain. The hide lands on the interaction + intent
          legs the backend's exclusion resolver reads (0932e5f87 binds
          /search/listings), so future serves exclude it; this result set
          keeps showing the match until the next search (native S20-05). */}
      <FeedControlsProvider source="search" surface="search">
        <RefinedResults
          key={q.toLowerCase()}
          listings={listings}
          isLoading={isLoading}
          countPending={countPending}
          isError={isError}
          stateDomain="search"
          onRetry={onRetry}
          filters={filters}
          requestFilters={requestFilters}
          onFiltersChange={onFiltersChange}
          relevanceScores={relevanceScores}
          serverOrdered={DATA_MODE === 'live'}
          totalCount={totalCount}
          pagination={pagination}
          query={isRelaxed && suggestion ? suggestion : q}
          sort={sort}
          onSortChange={onSortChange}
          // Auctions rail + member matches sit below the listing grid —
          // the rail runs on its own non-blocking query, so a slow or
          // failed auctions read never holds results (and renders nothing).
          // The brand strip leads the block under the query header: it
          // derives from the surfaced result set's own brand facet, so an
          // empty or still-loading run renders it as nothing.
          preamble={
            <BrandFacetChips
              catalogueScope={DATA_MODE === 'live' ? { query: isRelaxed && suggestion ? suggestion : q } : undefined}
              requestFilters={requestFilters}
              listings={listings}
              filters={filters}
              label="Brands"
            />
          }
          afterResults={
            q ? (
              <>
                <SearchAuctionRail query={q} />
                <MemberResults query={q} />
              </>
            ) : null
          }
          notice={
            isRelaxed && suggestion ? (
              <p className="text-caption text-text-muted">
                No results for “{q}” — showing{' '}
                <Link
                  href={`/search?q=${encodeURIComponent(suggestion)}`}
                  className="font-medium text-text-secondary underline underline-offset-2 hover:text-text-primary"
                >
                  {suggestion}
                </Link>
              </p>
            ) : serverCorrectedTerm ? (
              // The server corrected the query and served the corrected set
              // — state what is shown. No "did you mean" link: a literal
              // re-search of the raw query rides the same fallback and would
              // show this same set, so a link would promise nothing new.
              <p className="text-caption text-text-muted">
                Showing results for “{serverCorrectedTerm}”
              </p>
            ) : weakSuggestion ? (
              <p className="text-caption text-text-muted">
                Showing results for “{q}” — did you mean{' '}
                <Link
                  href={`/search?q=${encodeURIComponent(weakSuggestion)}`}
                  className="font-medium text-text-secondary underline underline-offset-2 hover:text-text-primary"
                >
                  {weakSuggestion}
                </Link>
                ?
              </p>
            ) : undefined
          }
          heading={(n) => (
            <h1 className="flex flex-wrap items-baseline gap-x-2">
              <span className="break-words text-screen-title font-semibold text-text-primary">
                {q ? `“${isRelaxed && suggestion ? suggestion : q}”` : 'Results'}
              </span>
              {countPending && !isError ? <span role="status" className="text-body text-text-secondary">Updating…</span> : n != null ? (
                <span className="tnum text-body text-text-muted">
                  ({n} {n === 1 ? 'result' : 'results'})
                </span>
              ) : null}
            </h1>
          )}
          onSaveSearch={q.trim().length >= 2 ? saveSearchFor : undefined}
          saveSearchSaved={isCurrentSaved}
          emptyContent={recovery}
          emptyTitle={q ? `No results for “${q}”` : 'No matches with these filters'}
          emptySubtitle={
            q
              ? 'Check the spelling or try a more general term.'
              : 'Try widening the price range or removing a filter.'
          }
          emptyActionLabel="Clear search"
          onEmptyAction={() => router.push('/search')}
          resultsTail={
            hasNextPage ? (
              <>
                {/* Tail sentinel — fetches next page while server has nextCursor */}
                <div ref={sentinelRef} className="h-px" aria-hidden />
                <div className="flex flex-col items-center gap-2 px-4 py-8">
                  {isFetchingNextPage ? (
                    <>
                      <Icon name="refresh" size={18} className="animate-spin text-text-muted" />
                      <p className="sr-only" role="status">
                        Loading more results
                      </p>
                    </>
                  ) : null}
                  {isFetchNextPageError ? (
                    <button
                      type="button"
                      onClick={onFetchNextPage}
                      className="pressable rounded-md px-3 py-2 text-caption font-semibold text-brand"
                    >
                      Couldn&apos;t load more — try again
                    </button>
                  ) : null}
                </div>
              </>
            ) : null
          }
        />
      </FeedControlsProvider>
    </div>
  );
}
