'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/ui/Icon';
import { RefinedResults } from '@/components/search/RefinedResults';
import { MemberResults } from '../MemberResults';
import { SearchAuctionRail } from '../SearchAuctionRail';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { savedSearchKey, useSavedSearches } from '@/lib/store/savedSearches';
import { DATA_MODE } from '@/lib/api/client';
import type { Listing } from '@/lib/contracts/domain';
import type { ListingFilters, SortKey } from '@/components/filters/filterTypes';

interface SearchResultsContainerProps {
  query: string;
  listings: Listing[];
  isLoading: boolean;
  isError: boolean;
  filters: ListingFilters;
  onFiltersChange: (f: ListingFilters) => void;
  relevanceScores?: ReadonlyMap<string, number>;
  totalCount: number | null;
  sort: SortKey;
  onSortChange: (s: SortKey) => void;
  isRelaxed: boolean;
  suggestion: string | null;
  weakSuggestion: string | null;
  /** Zero-result recovery surface — rendered inside the results column
   *  (rail, toolbar and applied-filter chips stay in place around it). */
  recovery?: React.ReactNode;
  hasNextPage?: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  onFetchNextPage: () => void;
  sentinelRef: React.RefObject<HTMLDivElement | null>;
  onRetry: () => void;
}

export function SearchResultsContainer({
  query: q,
  listings,
  isLoading,
  isError,
  filters,
  onFiltersChange,
  relevanceScores,
  totalCount,
  sort,
  onSortChange,
  isRelaxed,
  suggestion,
  weakSuggestion,
  recovery,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  onFetchNextPage,
  sentinelRef,
  onRetry,
}: SearchResultsContainerProps) {
  const router = useRouter();
  const toast = useToast();
  const { requireAuth } = useSignupWall();
  const saveSearch = useSavedSearches((s) => s.saveSearch);
  const searches = useSavedSearches((s) => s.searches);
  // Reflects the persisted list against the live URL criteria — the
  // same normalized key the save path dedupes on, so the toolbar chip
  // and the "Already saved" guard can never disagree.
  const isCurrentSaved = searches.some(
    (s) =>
      savedSearchKey(s.query, s.filters) === savedSearchKey(q, filters),
  );

  return (
    <div className="pt-4">
      <RefinedResults
        key={q.toLowerCase()}
        listings={listings}
        isLoading={isLoading}
        isError={isError}
        stateDomain="search"
        onRetry={onRetry}
        filters={filters}
        onFiltersChange={onFiltersChange}
        relevanceScores={relevanceScores}
        serverOrdered={DATA_MODE === 'live'}
        totalCount={totalCount}
        query={q}
        sort={sort}
        onSortChange={onSortChange}
        // Auctions rail + member matches sit above the listing grid —
        // the rail runs on its own non-blocking query, so a slow or
        // failed auctions read never holds results (and renders nothing).
        preamble={
          q ? (
            <>
              <SearchAuctionRail query={q} />
              <MemberResults query={q} />
            </>
          ) : undefined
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
            {n != null ? (
              <span className="tnum text-body text-text-muted">
                ({n} {n === 1 ? 'result' : 'results'})
              </span>
            ) : null}
          </h1>
        )}
        onSaveSearch={
          q.trim().length >= 2
            ? (f) => {
                if (!requireAuth('save_item')) return;
                const duplicate = useSavedSearches
                  .getState()
                  .searches.find(
                    (s) =>
                      savedSearchKey(s.query, s.filters) ===
                      savedSearchKey(q, f),
                  );
                if (duplicate) {
                  toast.show('Already saved — find it under Saved', 'info');
                  return;
                }
                if (DATA_MODE === 'live') toast.show('Saving search…', 'info');
                saveSearch(q, f, {
                  onSaved: (saved) => toast.show(
                    DATA_MODE !== 'live'
                      ? 'Search saved on this device'
                      : saved.alertsOn
                        ? 'Search saved — alerts on, find it under Saved'
                        : 'Search saved — find it under Saved',
                    'success',
                  ),
                });
              }
            : undefined
        }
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
      />
      {/* Tail sentinel — fetches next page while server has nextCursor */}
      {hasNextPage ? (
        <>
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
      ) : null}
    </div>
  );
}
