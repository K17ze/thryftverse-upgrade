'use client';

/**
 * Co-Own hub — orchestrator. Market status strip, positions rail, featured
 * hero, then a Markets/Watchlist switch over a Polymarket-style list,
 * education band. All market data via the shared coown query hooks; watch
 * state is the persisted session watchlist the asset detail stars into.
 *
 * There is no first-visit tour here on purpose. The department's job is a
 * market, so the market is the first thing you see; the explainer lives at
 * /co-own/guide (in the department nav) and as the closing band on this page.
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Tabs, tabId, tabPanelId } from '@/components/ui/Tabs';
import { DATA_MODE } from '@/lib/api/client';
import { useCoOwnAssets, useCoOwnPositions, useCoOwnPortfolioMeta } from '@/lib/hooks/coown-queries';
import {
  useCoOwnMarkets,
  useCoOwnWatchlistAssets,
  useCoOwnWatchlistSync,
} from '@/lib/hooks/coown-hub-queries';
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue';
import { deriveLifecycleState } from '@/lib/contracts/coown';
import type { CoOwnAsset } from '@/lib/contracts/coown';
import { useSession } from '@/lib/session/SessionProvider';
import { useCoOwnWatchlist } from '@/lib/store/coownWatchlist';
import { useHydrated } from '@/lib/store/useStore';
import { EducationBand } from './EducationBand';
import { FeaturedHero } from './FeaturedHero';
import { useEvaluateCoOwnAlerts } from './alertStore';
import {
  ALL_SEGMENTS,
  matchesQuery,
  sortMarkets,
  type HubSortKey,
  type HubView,
} from './hub/hubTypes';
import { HubHeader } from './hub/HubHeader';
import { HubPositionsRail } from './hub/HubPositionsRail';
import { HubMarketControls } from './hub/HubMarketControls';
import { HubMarketBoard } from './hub/HubMarketBoard';

export function CoOwnHubView() {
  // The unfiltered universe read — the featured hero's editorial pick
  // and the positions rail resolve here; header counts, category chips
  // and tab counts span every loaded payload (universe + paged market
  // rows + watchlist) since no endpoint reports global totals. The
  // browsable list paginates through useCoOwnMarkets.
  const { data: assets } = useCoOwnAssets();
  const positionsQ = useCoOwnPositions();
  const portfolioMeta = useCoOwnPortfolioMeta();
  const { user } = useSession();

  // Live + signed-in: hydrate the star store off GET /co-own/watchlist
  // (once per account) and toast a failed write after its rollback.
  // Guests and fixture mode never reach the API.
  useCoOwnWatchlistSync();

  // Alert evaluation ticks anywhere market data lands — a fill elsewhere
  // in the session must still fire the viewer's triggers.
  useEvaluateCoOwnAlerts();

  const [segment, setSegment] = useState<string>(ALL_SEGMENTS);
  const [view, setView] = useState<HubView>('offerings');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<HubSortKey>('newest');
  const hydrated = useHydrated();
  const tabsId = useId();

  // Persisted watchlist — empty until hydration so SSR and first paint agree.
  const storedWatchedIds = useCoOwnWatchlist((s) => s.watchedIds);
  const toggleWatch = useCoOwnWatchlist((s) => s.toggleWatch);
  const watched = useMemo(
    () => new Set(hydrated ? storedWatchedIds : []),
    [hydrated, storedWatchedIds],
  );

  // Server-side search in live mode — the debounced term rides the query
  // key, so typing batches into one request per pause. Fixture mode
  // keeps the local match over the authored page.
  const debouncedQuery = useDebouncedValue(query, 300);
  const marketsQ = useCoOwnMarkets({
    search: debouncedQuery,
    category: segment === ALL_SEGMENTS ? undefined : segment,
    tab: view,
    sort,
    enabled: view !== 'watchlist',
  });
  const marketRows = useMemo(() => marketsQ.data ?? [], [marketsQ.data]);

  // The server watchlist — payloads for the Watchlist tab in live mode.
  // The same cache entry feeds the store's hydration; opening the tab
  // re-reads so stars written since (here or on another device)
  // reconcile on activation.
  const watchlistQ = useCoOwnWatchlistAssets();
  const refetchWatchlistRef = useRef(watchlistQ.refetch);
  useEffect(() => {
    refetchWatchlistRef.current = watchlistQ.refetch;
  }, [watchlistQ.refetch]);
  useEffect(() => {
    if (view === 'watchlist' && DATA_MODE === 'live' && user) {
      void refetchWatchlistRef.current();
    }
  }, [view, user]);

  // Every asset payload currently in hand — universe page, paged market
  // rows, server watchlist — keyed by id for the watchlist tab and the
  // positions rail (a held or watched asset isn't always on page one).
  const knownById = useMemo(() => {
    const map = new Map<string, CoOwnAsset>();
    for (const a of assets ?? []) map.set(a.id, a);
    for (const a of marketRows) map.set(a.id, a);
    for (const a of watchlistQ.data ?? []) map.set(a.id, a);
    return map;
  }, [assets, marketRows, watchlistQ.data]);
  const knownAssets = useMemo(() => [...knownById.values()], [knownById]);

  // Category chips span every loaded payload, not just the universe page
  const segments = useMemo(() => {
    const seen: string[] = [];
    for (const a of knownAssets) {
      if (a.category && !seen.includes(a.category)) seen.push(a.category);
    }
    return [ALL_SEGMENTS, ...seen];
  }, [knownAssets]);

  const inScope = useMemo(() => {
    if (DATA_MODE === 'live') return marketRows;
    return sortMarkets(marketRows.filter((asset) =>
      (view === 'offerings' ? asset.offeringStatus === 'offering' : asset.marketStatus === 'trading') &&
      (segment === ALL_SEGMENTS || asset.category === segment) && matchesQuery(asset, query)), sort);
  }, [marketRows, view, segment, query, sort]);

  // Tab counts cover every loaded payload
  const offeringCount = useMemo(
    () =>
      knownAssets.filter((a) => a.offeringStatus === 'offering')
        .length,
    [knownAssets],
  );
  const tradingCount = knownAssets.filter(asset => asset.marketStatus === 'trading').length;

  // Watched markets — the watchlist is a personal queue
  const allWatchedRows = useMemo(() => {
    if (!hydrated) return [];
    if (DATA_MODE === 'live' && user) {
      const serverRows = (watchlistQ.data ?? []).filter((a) => watched.has(a.id));
      const covered = new Set(serverRows.map((a) => a.id));
      const pending = [...storedWatchedIds].reverse().flatMap((id) => {
        if (covered.has(id)) return [];
        const asset = knownById.get(id);
        return asset ? [asset] : [];
      });
      return [...pending, ...serverRows];
    }
    return [...storedWatchedIds].reverse().flatMap((id) => {
      const asset = knownById.get(id);
      return asset ? [asset] : [];
    });
  }, [hydrated, storedWatchedIds, watchlistQ.data, knownById, user, watched]);

  const watchedRows = useMemo(() => sortMarkets(allWatchedRows.filter((asset) =>
    (segment === ALL_SEGMENTS || asset.category === segment) && matchesQuery(asset, query)), sort),
    [allWatchedRows, segment, query, sort]);

  // Editorial hero — resolved before the sort control touches anything.
  const heroAsset = useMemo(() => {
    if (view !== 'offerings' || query.trim() || segment !== ALL_SEGMENTS) return null;
    if ((positionsQ.data?.length ?? 0) > 0) return null;
    let best: CoOwnAsset | null = null;
    for (const a of assets ?? []) {
      if (!best || (a.volume24hGbp ?? -1) > (best.volume24hGbp ?? -1)) best = a;
    }
    return best;
  }, [view, assets, query, segment, positionsQ.data]);

  const pausedCount = knownAssets.filter(
    (a) => deriveLifecycleState(a) === 'tradingPaused',
  ).length;
  const exitingCount = knownAssets.filter(
    (a) => deriveLifecycleState(a) === 'exitUnderway',
  ).length;
  const openCount = knownAssets.length - pausedCount - exitingCount;

  return (
    <div className="mx-auto w-full max-w-board px-4 pb-20 pt-8 sm:px-6 md:pt-10 lg:max-w-shell">
      <HubHeader
        openCount={openCount}
        pausedCount={pausedCount}
        exitingCount={exitingCount}
        totalCount={knownAssets.length}
      />

      <nav aria-label="Co-Own tools" className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-b border-border-subtle pb-3 text-meta">
        <Link className="underline underline-offset-4" href="/co-own/portfolio">Portfolio</Link>
        <Link className="underline underline-offset-4" href="/co-own/recurring">Recurring orders</Link>
        <Link className="underline underline-offset-4" href="/co-own/statements">Annual statements</Link>
        <Link className="underline underline-offset-4" href="/co-own/distributions">Distributions</Link>
      </nav>

      <Tabs<HubView>
        className="-mx-4 mt-6 sm:-mx-6"
        railClassName="px-1 sm:px-3"
        tabs={[
          { key: 'offerings', label: 'Offerings', count: DATA_MODE === 'fixture' ? offeringCount : undefined },
          { key: 'trading', label: 'Trading', count: DATA_MODE === 'fixture' ? tradingCount : undefined },
          { key: 'watchlist', label: 'Watchlist', count: allWatchedRows.length },
        ]}
        active={view}
        onChange={(v) => {
          setView(v);
          setQuery('');
          setSegment(ALL_SEGMENTS);
        }}
        ariaLabel="Co-own sections"
        idBase={tabsId}
      />

      {/* The controls + board are the active section's panel — both swap
          with the view. */}
      <div
        role="tabpanel"
        id={tabPanelId(tabsId, view)}
        aria-labelledby={tabId(tabsId, view)}
      >
      <HubMarketControls
          view={view}
          query={query}
          onQueryChange={setQuery}
          segments={segments}
          segment={segment}
          onSegmentChange={setSegment}
          sort={sort}
          onSortChange={setSort}
          count={view === 'watchlist' ? watchedRows.length : inScope.length}
          hasMore={view !== 'watchlist' && marketsQ.hasNextPage}
          isLoading={view === 'watchlist' ? Boolean(user) && watchlistQ.isPending && DATA_MODE === 'live' : marketsQ.isPending}
          resultsUnavailable={view === 'watchlist' ? watchlistQ.isError : marketsQ.isError && marketRows.length === 0}
        />

      {view === 'offerings' && !query.trim() && segment === ALL_SEGMENTS ? (
        <>
          {user && (positionsQ.isError || portfolioMeta.data?.partial) ? (
            <div role="status" className="mt-6 flex flex-wrap items-center justify-between gap-3 border-y border-border-subtle py-3 text-meta text-text-secondary">
              <p>Your positions could not be fully refreshed. Previously loaded holdings remain visible.</p>
              <button type="button" onClick={() => void positionsQ.refetch()} disabled={positionsQ.isFetching}
                className="min-h-11 underline underline-offset-4 disabled:opacity-50">
                {positionsQ.isFetching ? 'Refreshing…' : 'Retry positions'}
              </button>
            </div>
          ) : null}
          {positionsQ.data ? <HubPositionsRail positions={positionsQ.data} assets={knownAssets} /> : null}
        </>
      ) : null}

      {heroAsset ? (
        <section className="mt-10">
          <FeaturedHero asset={heroAsset} />
        </section>
      ) : null}

      <div className="mt-2">
        <HubMarketBoard
          view={view}
          user={user}
          query={query}
          onClearQuery={() => { setQuery(''); setSegment(ALL_SEGMENTS); }}
          hasRefinements={Boolean(query.trim()) || segment !== ALL_SEGMENTS}
          onSwitchView={setView}
          inScope={inScope}
          marketRows={marketRows}
          watchedRows={watchedRows}
          watched={watched}
          onToggleWatch={toggleWatch}
          isMarketsPending={marketsQ.isPending}
          isMarketsError={marketsQ.isError}
          onRetryMarkets={() => void marketsQ.refetch()}
          hasNextPage={marketsQ.hasNextPage}
          isFetchingNextPage={marketsQ.isFetchingNextPage}
          isFetchNextPageError={marketsQ.isFetchNextPageError}
          onFetchNextPage={() => {
            if (!marketsQ.isFetchingNextPage) void marketsQ.fetchNextPage();
          }}
          isWatchlistPending={watchlistQ.isPending}
          isWatchlistError={watchlistQ.isError}
          onRetryWatchlist={() => void watchlistQ.refetch()}
        />
      </div>
      </div>

      <EducationBand />
    </div>
  );
}
