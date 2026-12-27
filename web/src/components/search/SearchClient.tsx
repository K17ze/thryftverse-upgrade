'use client';

/**
 * SearchClient — /search surface. Reads ?q= via useSearchParams (parent
 * wraps in Suspense). Empty query renders the discovery landing; a query
 * renders RefinedResults with save-search wired to localStorage. Sort AND
 * facets live in the URL (?sort=, facet params) so share/back replay the
 * exact refined view; facet writes push history entries so Back undoes
 * the last refinement.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import { useListings } from '@/lib/hooks/queries';
import type { Listing } from '@/lib/contracts/domain';
import { useLoadMoreSentinel } from '@/lib/hooks/useLoadMoreSentinel';
import { useSavedSearches } from '@/lib/store/savedSearches';
import { aiFeatureOn, useAIPrefs } from '@/lib/store/aiPrefs';
import { countActiveFilters } from '@/components/filters/filterTypes';
import { DATA_MODE } from '@/lib/api/client';
import {
  autocompleteQueryOptions,
  trendingSearchesQueryOptions,
} from '@/lib/hooks/search-queries';
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue';
import { SearchLanding } from './SearchLanding';
import { SearchRecovery } from './SearchRecovery';
import { categoryLabel } from './categoryDirectoryStore';
import { TRENDING_SEARCHES } from './taxonomy';
import {
  matchListings,
  normalizeTerm,
  suggestQueries,
  type QuerySuggestion,
} from './searchMatch';
import { useRecentSearches } from './searchHistory';
import { SearchGuides } from './SearchGuides';
import { isFocusRestore } from '@/lib/a11y/focus';
import { useFacetParams } from './useFacetParams';
import { useResultPage } from './useResultPage';
import { useSortParam } from './useSortParam';
import { SearchHeaderBar } from './client/SearchHeaderBar';
import { SearchResultsContainer } from './client/SearchResultsContainer';
import { PeopleSearchResults } from './PeopleSearchResults';
import { BoardsSearchResults } from './BoardsSearchResults';
import { Tabs } from '@/components/ui/Tabs';

/** Wire page size — the footer's page-count math and the fetch must
 *  agree on one number. */
const SEARCH_PAGE_SIZE = 24;

export function SearchClient() {
  const router = useRouter();
  const params = useSearchParams();
  const q = (params.get('q') ?? '').trim();
  // Pinterest's typed-result grammar: a query resolves into Items / People /
  // Boards, each a real result set behind one scope switch. The scope is
  // URL state (?scope=people|boards) so a shared/back-replayed link lands on
  // the same tab; anything else reads as the default Items scope.
  const searchScope: 'items' | 'people' | 'boards' =
    params.get('scope') === 'people' ? 'people'
    : params.get('scope') === 'boards' ? 'boards'
    : 'items';
  const setSearchScope = (next: 'items' | 'people' | 'boards') => {
    const sp = new URLSearchParams(params.toString());
    if (next === 'items') sp.delete('scope');
    else sp.set('scope', next);
    const qs = sp.toString();
    router.replace(qs ? `/search?${qs}` : '/search');
  };
  const toast = useToast();
  const savedSyncError = useSavedSearches((s) => s.syncError);
  const [sort, setSort] = useSortParam();
  // Facets are URL state — reads, share and back/forward all hit the same
  // params the rail/sheet write through setFilters.
  const [filters, setFilters] = useFacetParams();
  // `?page=N` — the run's anchor. Both live contracts are page-capable
  // (/search/listings natively, /listings via OFFSET), so a deep link
  // lands on a real slice; load-more appends still ride the cursor and
  // the hook echoes the highest loaded page back into the URL.
  const {
    anchorPage,
    currentPage,
    hrefForPage,
    syncLoadedPageCount,
  } = useResultPage();
  const hasFacets = countActiveFilters(filters) > 0;
  // The request input trails the facet state by a beat: URL, chips and
  // facet counts update instantly, but a live fetch keyed on raw filters
  // would stack one request per price keystroke (each superseded one
  // aborts, yet still leaves the client). Fixture mode needs no debounce
  // — its filtering is a local predicate, not a fetch.
  const debouncedFilters = useDebouncedValue(filters, 250);
  const queryFilters = DATA_MODE === 'live' ? debouncedFilters : filters;

  const [input, setInput] = useState(q);
  useEffect(() => setInput(q), [q]);

  // Refine-in-chat entry — hands the live query + facets to /search/chat.
  const chatHref = params.toString() ? `/search/chat?${params.toString()}` : '/search/chat';

  // Fixture mode fetches the full catalogue once — tolerant matching
  // (normalize + per-token + typo correction) lives in searchMatch.
  // Live mode is server-side end to end.
  const rawParam = DATA_MODE === 'live' ? q || undefined : undefined;
  const {
    data: fetched,
    isLoading,
    isError,
    isPlaceholderData,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useListings(undefined, rawParam, {
    limit: SEARCH_PAGE_SIZE,
    filters: queryFilters,
    sort,
    anchorPage,
  });
  const serverResults = useMemo(() => fetched?.items ?? [], [fetched]);
  const match = useMemo(
    () => matchListings(serverResults, q),
    [serverResults, q],
  );
  // Live rows surface un-re-matched — the server is the matcher.
  const primaryListings = DATA_MODE === 'live' ? serverResults : match.listings;
  const surfaceEmpty = primaryListings.length === 0;
  // Live-mode correction is the SERVER'S — the trigram-corrected canonical
  // term from the live index, emitted only when the fallback leg actually
  // served results above the server's confidence floor. The fixture
  // vocabulary never rides live mode: a suggestion the catalogue cannot
  // support is a fabricated correction. Fixture mode keeps its tolerant
  // local matcher (the corpus IS the fixture backend).
  const serverCorrection = DATA_MODE === 'live' ? fetched?.correction ?? null : null;
  const suggestion =
    DATA_MODE === 'live'
      ? serverCorrection?.term ?? null
      : match.suggestion;

  // "Did you mean" — the correction query only exists when it could
  // display: live mode, a canonical suggestion, and a zero-hit raw pass.
  const shouldCorrect =
    DATA_MODE === 'live' && !isLoading && !isError && suggestion !== null && surfaceEmpty;
  const correctionParam = shouldCorrect ? (suggestion ?? undefined) : rawParam;
  const {
    data: correctedFetched,
    isLoading: correctedLoading,
    isError: correctedError,
    isPlaceholderData: correctedIsPlaceholder,
    refetch: refetchCorrected,
    hasNextPage: correctedHasNextPage,
    fetchNextPage: fetchCorrectedNextPage,
    isFetchingNextPage: isFetchingCorrectedNextPage,
    isFetchNextPageError: isCorrectedNextPageError,
  } =
    useListings(undefined, correctionParam, {
      enabled: DATA_MODE !== 'live' || shouldCorrect,
      limit: SEARCH_PAGE_SIZE,
      filters: queryFilters,
      sort,
      anchorPage,
    });
  const relaxedMatch = useMemo(() => {
    const none = {
      listings: [] as Listing[],
      suggestion: null,
      scores: new Map<string, number>(),
    };
    if (!suggestion || !surfaceEmpty) return none;
    const correctedItems = correctedFetched?.items ?? [];
    if (DATA_MODE === 'live') return { ...none, listings: correctedItems };
    return matchListings(correctedItems, suggestion);
  }, [correctedFetched, suggestion, surfaceEmpty]);
  const relaxed = relaxedMatch.listings;

  const isRelaxed =
    suggestion !== null && surfaceEmpty && relaxed.length > 0;
  // The server-corrected case is distinct from the fixture "did you mean":
  // the surfaced results ARE the correction (the trigram leg served them),
  // so the notice states what is shown instead of asking a question the
  // server already answered.
  const weakSuggestion =
    suggestion !== null && !surfaceEmpty && serverCorrection === null
      ? suggestion
      : null;
  const surfaceListings = isRelaxed ? relaxed : primaryListings;
  const surfaceScores = isRelaxed ? relaxedMatch.scores : match.scores;
  const surfaceLoading =
    isLoading || (shouldCorrect && correctedLoading);
  const surfaceError = isError || (shouldCorrect && correctedError);
  const surfaceHasNextPage = isRelaxed ? correctedHasNextPage : hasNextPage;
  const surfaceFetchingNextPage = isRelaxed ? isFetchingCorrectedNextPage : isFetchingNextPage;
  const surfaceNextPageError = isRelaxed ? isCorrectedNextPageError : isFetchNextPageError;
  const fetchSurfaceNextPage = isRelaxed ? fetchCorrectedNextPage : fetchNextPage;
  const exhausted =
    q.length > 0 &&
    !surfaceError &&
    !surfaceLoading &&
    surfaceEmpty &&
    relaxed.length === 0;

  // Infinite scroll — the tail sentinel walks the server's nextCursor
  const loadMoreResults = useCallback(() => void fetchSurfaceNextPage(), [fetchSurfaceNextPage]);
  const resultsSentinelRef = useLoadMoreSentinel(
    DATA_MODE === 'live' &&
      surfaceHasNextPage === true &&
      !surfaceFetchingNextPage &&
      !surfaceNextPageError,
    loadMoreResults,
  );

  // The surfaced query's held-page count feeds the `?page` tail echo —
  // while a re-keyed set is still in placeholder, the new run hasn't
  // landed, so its length is 0 (the tail reads as the anchor).
  const surfacedPageCount = isRelaxed
    ? (correctedFetched?.pageCount ?? 0)
    : (fetched?.pageCount ?? 0);
  const surfacedIsPlaceholder = isRelaxed
    ? correctedIsPlaceholder
    : isPlaceholderData;
  useEffect(() => {
    syncLoadedPageCount(surfacedIsPlaceholder ? 0 : surfacedPageCount);
  }, [surfacedPageCount, surfacedIsPlaceholder, syncLoadedPageCount]);

  const countPending = DATA_MODE === 'live' && (
    surfacedIsPlaceholder || JSON.stringify(queryFilters) !== JSON.stringify(filters)
  );
  const surfaceTotal = countPending ? null : isRelaxed
    ? (correctedFetched?.total ?? null)
    : (fetched?.total ?? null);
  // Live: the backend's match total is the page count's truth. Fixture
  // mode pages opt-in slices of the corpus but matches client-side over
  // the whole set, so the matched length is the honest bound — corpus
  // pages would claim phantom result pages.
  const totalPages =
    DATA_MODE === 'live'
      ? surfaceTotal != null
        ? Math.ceil(surfaceTotal / SEARCH_PAGE_SIZE)
        : null
      : Math.ceil(surfaceListings.length / SEARCH_PAGE_SIZE);

  const { recent, add, remove, clear } = useRecentSearches();

  // Autocomplete suggestions
  const activeCategory = filters.categories[0] ?? null;
  const activeCategoryScope = useMemo(() => {
    if (!activeCategory) return undefined;
    const name = categoryLabel(activeCategory);
    return { slug: activeCategory, name };
  }, [activeCategory]);
  const isLanding = !q && !hasFacets;
  const [suggestDismissed, setSuggestDismissed] = useState(false);
  const [fieldFocused, setFieldFocused] = useState(false);
  const [activeSug, setActiveSug] = useState(-1);

  // Device AI preference (/settings/recommendations) — off keeps the
  // field a plain search box: no dropdown, no autocomplete wire call.
  const autocompleteOn = useAIPrefs((s) =>
    aiFeatureOn(s, 'searchAutocomplete'),
  );

  const debouncedInput = useDebouncedValue(input.trim(), 220);
  // One debounce, one cache — the key normalizes ("nike" / "Níke " share an
  // entry) and the 60s stale window means repeat keystrokes and revisited
  // prefixes resolve from cache, never the wire. React Query dedupes any
  // same-key in-flight call across subscribers (this field and the global
  // header's suggest layer share the key).
  const autocomplete = useQuery({
    ...autocompleteQueryOptions(debouncedInput),
    enabled:
      DATA_MODE === 'live' &&
      fieldFocused &&
      autocompleteOn &&
      debouncedInput.length >= 2,
    retry: false,
  });

  // Empty-query popular set — prefetched on input focus so the first
  // suggestions are instant. The key is the landing's own trending key,
  // so on the landing the set is already warm by the time the field is
  // focused; on a results view the first focus fires one shared request.
  // Trending is the shared popular set, not the AI autocomplete device — it
  // stays available when the preference is off, so an empty focus still shows
  // real trending queries beside the user's recents (only the wire-assist tier
  // below is gated by autocompleteOn).
  const popularSet = useQuery({
    ...trendingSearchesQueryOptions(6),
    enabled: DATA_MODE === 'live' && fieldFocused,
  });

  const rows = useMemo<(QuerySuggestion & { submit?: boolean })[]>(() => {
    const term = input.trim();
    let base: QuerySuggestion[];
    if (!term) {
      // Empty-query focus — the aggregated popular set at the entry
      // point: recent searches lead, real trending queries follow
      // (fixture mode substitutes the authored popular terms). Every row
      // submits through runSearch, so this is a deep link, not a label.
      const trending =
        DATA_MODE === 'live' ? (popularSet.data ?? []) : TRENDING_SEARCHES;
      const seen = new Set<string>();
      base = [];
      for (const r of recent) {
        const key = normalizeTerm(r);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        base.push({ term: r, icon: 'clock' });
      }
      for (const t of trending) {
        const label = typeof t === 'string' ? t : t.query;
        const key = normalizeTerm(label);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        base.push({ term: label, icon: 'trending' });
      }
      base = base.slice(0, 8);
    } else if (DATA_MODE === 'live') {
      if (autocomplete.isError) {
        // Server autocomplete failed — degrade to the user's own recent
        // terms only. Fixture-vocab suggestions would be presented as
        // live catalogue truth.
        const norm = normalizeTerm(term);
        base = recent
          .filter((r) => normalizeTerm(r).startsWith(norm))
          .slice(0, 5)
          .map((r) => ({ term: r, icon: 'clock' as const }));
      } else {
        const norm = normalizeTerm(term);
        const seen = new Set<string>([norm]);
        base = [];
        for (const s of autocomplete.data?.suggestions ?? []) {
          const key = normalizeTerm(s.text);
          if (!key || seen.has(key)) continue;
          seen.add(key);
          base.push({ term: s.text, icon: 'search', category: activeCategoryScope });
        }
        for (const r of recent) {
          const key = normalizeTerm(r);
          if (!key.startsWith(norm) || seen.has(key)) continue;
          seen.add(key);
          base.push({ term: r, icon: 'clock' });
        }
        base = base.slice(0, 7);
      }
    } else {
      base = suggestQueries(input, recent, 7, activeCategory);
    }
    return term ? [{ term, icon: 'search' as const, submit: true }, ...base] : base;
  }, [
    input,
    recent,
    activeCategory,
    activeCategoryScope,
    autocomplete.data,
    autocomplete.isError,
    popularSet.data,
  ]);

  // A live response can shorten the options while a keyboard highlight
  // is active. Keep both aria-activedescendant and Enter in range.
  useEffect(() => {
    setActiveSug((index) => Math.min(index, rows.length - 1));
  }, [rows.length]);

  useEffect(() => {
    if (!savedSyncError) return;
    toast.show(
      savedSyncError === 'save'
        ? "Couldn't save the search — it didn't sync. Try again."
        : savedSyncError === 'remove'
          ? "Couldn't remove the saved search — try again."
          : "Couldn't update alerts — try again.",
      'error',
    );
    useSavedSearches.setState({ syncError: null });
  }, [savedSyncError, toast]);

  // The panel carries recents + trending (non-AI) plus the wire-assist tier
  // when the preference allows it; the AI preference gates the assist reads,
  // never the whole panel — an empty focus still offers recents/trending.
  const suggestOpen =
    fieldFocused && !suggestDismissed && rows.length > 0;
  const SUGGEST_ID = 'search-suggestions';
  const optionId = (i: number) => `${SUGGEST_ID}-opt-${i}`;

  useEffect(() => {
    if (!suggestOpen || activeSug < 0) return;
    document
      .getElementById(optionId(activeSug))
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeSug, suggestOpen]);

  const onFieldKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setSuggestDismissed(true);
      setActiveSug(-1);
      return;
    }
    if (!suggestOpen) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSug((i) => (i + 1) % rows.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSug((i) => (i <= 0 ? rows.length - 1 : i - 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveSug(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveSug(rows.length - 1);
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      setActiveSug((i) => Math.min(rows.length - 1, (i < 0 ? -1 : i) + 10));
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      setActiveSug((i) => Math.max(0, (i < 0 ? rows.length : i) - 10));
    } else if (e.key === 'Enter' && activeSug >= 0) {
      e.preventDefault();
      const row = rows[activeSug];
      if (row) runSearch(row.term, row.category?.slug);
    }
  };

  const runSearch = (term: string, category?: string) => {
    const t = term.trim();
    if (!t) return;
    add(t);
    const sameTerm = t.toLowerCase() === q.toLowerCase();
    const sameScope = (category ?? null) === activeCategory;
    if (sameTerm && sameScope) {
      setInput(t);
      return;
    }
    const sp = new URLSearchParams({ q: t });
    if (category) sp.set('category', category);
    router.push(`/search?${sp.toString()}`);
  };

  return (
    <div className="mx-auto max-w-shell">
      <SearchHeaderBar
        input={input}
        isLanding={isLanding}
        suggestOpen={suggestOpen}
        suggestId={SUGGEST_ID}
        activeSug={activeSug}
        optionId={optionId}
        rows={rows}
        chatHref={chatHref}
        onInputChange={(v) => {
          setInput(v);
          setActiveSug(-1);
          setSuggestDismissed(false);
        }}
        onSubmit={(term) => runSearch(term)}
        onKeyDown={onFieldKeyDown}
        onFocus={() => {
          setFieldFocused(true);
          // An overlay focus restore (⌘K Esc back into the field) is not
          // the user re-entering search — keep the layer dismissed.
          if (isFocusRestore()) return;
          setSuggestDismissed(false);
          setActiveSug(-1);
        }}
        onBlurContainer={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setFieldFocused(false);
            setSuggestDismissed(true);
            setActiveSug(-1);
          }
        }}
        onSelectSuggestion={(term, category) => runSearch(term, category)}
        onHoverSuggestion={setActiveSug}
      />

      {/* Guide rail — Pinterest SearchGuide grammar: post-submit, the
          query-appending refinements sit directly under the field at the
          first position, scrolling horizontally rather than wrapping.
          Distinct from the facet chips below (those refine the current
          view) and from the trailing related-searches row (those start
          new queries). Derives from the live result set, so it renders
          nothing until real results exist. */}
      {q ? (
        <SearchGuides
          query={q}
          listings={surfaceListings}
          onSelect={(term) => runSearch(term)}
        />
      ) : null}

      {/* The scope switch — Items / People. Only a committed query resolves
          scopes; the landing state keeps its own chrome. The People set is
          the authed /users/search window (the same endpoint the mobile
          discovery People rail reads); the Items set keeps the full facet
          chrome below. */}
      {q ? (
        <div className="px-4 sm:px-6">
          <Tabs
            ariaLabel="Search result type"
            tabs={[
              { key: 'items', label: 'Items' },
              { key: 'people', label: 'People' },
              { key: 'boards', label: 'Boards' },
            ]}
            active={searchScope}
            onChange={setSearchScope}
          />
        </div>
      ) : null}

      {q && searchScope === 'people' ? (
        <PeopleSearchResults query={q} />
      ) : q && searchScope === 'boards' ? (
        <BoardsSearchResults query={q} />
      ) : q || hasFacets ? (
        <SearchResultsContainer
          query={q}
          listings={surfaceListings}
          isLoading={surfaceLoading}
          countPending={countPending}
          isError={surfaceError}
          filters={filters}
          requestFilters={queryFilters}
          onFiltersChange={setFilters}
          relevanceScores={surfaceScores}
          totalCount={DATA_MODE === 'live' ? surfaceTotal : null}
          sort={sort}
          onSortChange={setSort}
          isRelaxed={isRelaxed}
          suggestion={suggestion}
          weakSuggestion={weakSuggestion}
          serverCorrectedTerm={serverCorrection?.term ?? null}
          // Zero-hit queries keep the full results chrome — rail,
          // toolbar and applied chips — with the recovery surface
          // sitting where the grid would be (Vinted/eBay grammar:
          // facets stay interactive on an empty set).
          recovery={
            exhausted ? (
              <SearchRecovery
                query={q}
                suggestion={suggestion}
                hasActiveFilters={hasFacets}
                onSelect={(term) => runSearch(term)}
              />
            ) : undefined
          }
          hasNextPage={surfaceHasNextPage}
          isFetchingNextPage={surfaceFetchingNextPage}
          isFetchNextPageError={surfaceNextPageError}
          onFetchNextPage={loadMoreResults}
          sentinelRef={resultsSentinelRef}
          pagination={{
            currentPage,
            totalPages,
            hasNextPage: surfaceHasNextPage === true,
            hrefForPage,
          }}
          onRetry={() => {
            void refetch();
            void refetchCorrected();
          }}
        />
      ) : (
        <SearchLanding
          recent={recent}
          onSelect={(term) => runSearch(term)}
          onClearRecent={clear}
          onRemoveRecent={remove}
        />
      )}
    </div>
  );
}
