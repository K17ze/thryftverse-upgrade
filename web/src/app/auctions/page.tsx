'use client';

/**
 * /auctions — the auction hall. One canonical scope rail matching the
 * mobile hub: Live | Upcoming | Results | Watching. Below lg the scope
 * tabs + chip strips stay in charge; at lg the board recomposes as a
 * two-pane catalogue — a sticky left rail carries the scope radiogroup
 * and the honest facet groups (AuctionsBoardRail) while the right pane
 * holds the attention strip, board header (search + sort) and the grid.
 * Both control surfaces drive the same workflow state, never a fork.
 * Live gets the editorial composition (runway + supporting tiles +
 * continuation grid), upcoming is a scheduled programme, results a
 * settled ledger, watching the viewer's compact grid. A personal
 * attention strip surfaces the one auction that needs the viewer most
 * (outbid > won > leading into the close). Countdowns tick on the
 * board's shared now-clock.
 */

import Link from 'next/link';
import { useId } from 'react';
import { Tabs, tabId, tabPanelId } from '@/components/ui/Tabs';
import { Icon } from '@/components/ui/Icon';
import { AuctionAttentionStrip } from '@/components/auctions';
import { FeaturedLot } from '@/components/auctions/FeaturedLot';
import { AUCTION_SCOPES } from '@/components/auctions/hub/AuctionsHubPrimitives';
import { useAuctionBoard } from '@/lib/hooks/auction-queries';
import { useAuctionsHubWorkflow } from '@/components/auctions/hub/useAuctionsHubWorkflow';
import { AuctionsBoardRail } from '@/components/auctions/hub/AuctionsBoardRail';
import { AuctionsBoardToolbar } from '@/components/auctions/hub/AuctionsBoardToolbar';
import { AuctionsFilterSortBar } from '@/components/auctions/hub/AuctionsFilterSortBar';
import { AuctionsContentArea } from '@/components/auctions/hub/AuctionsContentArea';
import { AuctionsDiscoveryTail } from '@/components/auctions/hub/AuctionsDiscoveryTail';

export default function AuctionsPage() {
  const {
    router,
    isGuest,
    hydrated,
    scope,
    setScope,
    selectedCategories,
    toggleCategory,
    facets,
    liveSort,
    setLiveSort,
    queryInput,
    setQueryInput,
    priceBand,
    setPriceBand,
    filtersActive,
    clearFilters,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    loadMore,
    watchedBoard,
    viewerStatus,
    scoped,
    counts,
    attention,
    categoryWorlds,
    discoveryResults,
  } = useAuctionsHubWorkflow();
  const tabsId = useId();

  // The live scope's lead — the soonest-ending lot fronts the board as
  // a composed hero. It reads the unfiltered endingSoon board (never
  // the viewer's sort/facets) and is enabled only while the lockup can
  // render — a scoped-out or filtered board is a task surface, so the
  // merchandising lead suppresses under the same isBrowsing gate the
  // discovery tail follows. Its id dedupes the lot out of the grid
  // below, so the featured lot never sells from two surfaces at once.
  const leadBoard = useAuctionBoard('live', {
    sort: 'endingSoon',
    enabled: scope === 'live' && !filtersActive,
  });
  const featuredId =
    scope === 'live' && !filtersActive
      ? (leadBoard.auctions.find((a) => a.lifecycle === 'live')?.id ?? null)
      : null;
  // The count the sort toggles gate on — lots actually on the board,
  // so a featured lot never inflates "more than one to order".
  const boardCount = featuredId
    ? scoped.filter((a) => a.id !== featuredId).length
    : scoped.length;

  return (
    <div className="mx-auto w-full max-w-wide px-4 pb-16 pt-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-screen-title text-text-primary">Auctions</h1>
          <p className="mt-1 text-body text-text-secondary">
            3–24h windows · proxy bidding · anti-snipe in the last two minutes
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/auctions/my-bids"
            className="pressable inline-flex h-11 select-none items-center justify-center gap-2 rounded-md bg-transparent px-5 text-body-emphasis font-medium text-text-primary hover:bg-surface-alt"
          >
            My bids
          </Link>
          <Link
            href="/auctions/create"
            className="pressable inline-flex h-11 select-none items-center justify-center gap-2 rounded-md bg-brand px-5 text-body-emphasis font-semibold text-text-inverse hover:bg-brand-pressed"
          >
            <Icon name="plus" size={18} />
            Create
          </Link>
        </div>
      </header>

      {/* Scope tabs — the mobile/tablet grammar. At lg the rail's
          radiogroup is the scope control, but the tablist stays mounted
          (hidden) so the panel's aria-labelledby still resolves. */}
      <Tabs
        className="-mx-4 mt-5 sm:-mx-6 lg:hidden"
        railClassName="px-1 sm:px-3"
        tabs={AUCTION_SCOPES.map((s) => ({
          key: s.value,
          label: s.label,
          count: counts[s.value],
        }))}
        active={scope}
        onChange={setScope}
        ariaLabel="Auction scopes"
        idBase={tabsId}
      />

      {/* Two-pane board at lg+ — sticky facet rail beside the results
          pane (eBay SRP grammar); below lg it collapses to the single
          column and the tab/chip controls above. */}
      <div className="lg:mt-8 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10 xl:gap-12">
        <AuctionsBoardRail
          scope={scope}
          counts={counts}
          onSelectScope={setScope}
          panelId={tabPanelId(tabsId, scope)}
          facets={facets}
          selectedCategories={selectedCategories}
          onToggleCategory={toggleCategory}
          priceBand={priceBand}
          onSelectPrice={setPriceBand}
          filtersActive={filtersActive}
          onClearFilters={clearFilters}
        />

        <div className="min-w-0">
          {/* Personal strip — the single auction asking for the viewer
              now. At lg it owns the gap to the board header beneath. */}
          {attention ? (
            <div className="mt-5 lg:mb-5 lg:mt-0">
              <AuctionAttentionStrip
                kind={attention.kind}
                auction={attention.auction}
                myBid={attention.myBid}
              />
            </div>
          ) : null}

          {/* Scope-swapped region — the panel for the scope tablist
              (and the rail's checked radio, via aria-controls). The
              controls are scope-swapped too: categories and live sort
              change with the scope. */}
          <div
            role="tabpanel"
            id={tabPanelId(tabsId, scope)}
            aria-labelledby={tabId(tabsId, scope)}
          >
            {/* Featured lead — the live scope's dominant object ahead of
                the board controls; a filter turns the pane into a task
                surface and the merchandising lockup steps out. */}
            {scope === 'live' && !filtersActive ? (
              <FeaturedLot
                auctions={leadBoard.auctions}
                isLoading={leadBoard.isLoading}
              />
            ) : null}

            {/* Search, category & price filters + live sort — the mobile
                chip grammar; the rail + board toolbar own these at lg. */}
            <div className="lg:hidden">
              <AuctionsFilterSortBar
                scope={scope}
                facets={facets}
                selectedCategories={selectedCategories}
                onToggleCategory={toggleCategory}
                queryInput={queryInput}
                onQueryChange={setQueryInput}
                priceBand={priceBand}
                onSelectPrice={setPriceBand}
                isLoading={isLoading}
                isError={isError}
                scopedLength={boardCount}
                liveSort={liveSort}
                onSelectLiveSort={setLiveSort}
              />
            </div>

            {/* Desktop board header — search field + live sort. */}
            <AuctionsBoardToolbar
              scope={scope}
              queryInput={queryInput}
              onQueryChange={setQueryInput}
              isLoading={isLoading}
              isError={isError}
              scopedLength={boardCount}
              liveSort={liveSort}
              onSelectLiveSort={setLiveSort}
            />

            {/* Main content area */}
            <AuctionsContentArea
              isLoading={isLoading}
              isError={isError}
              refetch={() => void refetch()}
              scope={scope}
              isGuest={isGuest}
              hydrated={hydrated}
              watchedBoard={watchedBoard}
              scoped={scoped}
              featuredId={featuredId}
              viewerStatus={viewerStatus}
              filtersActive={filtersActive}
              onClearFilters={clearFilters}
              hasNextPage={hasNextPage}
              isFetchingNextPage={isFetchingNextPage}
              isFetchNextPageError={isFetchNextPageError}
              onLoadMore={loadMore}
              onNavigateAuth={() => router.push('/auth')}
              onSwitchScope={setScope}
            />

            {/* Discovery tail — the feed's authored sections ride under
                the board, suppressed while a filter is live (the native
                isBrowsing gate). Results hide on the ended scope — that
                tab IS the results board. The watching tab is a personal
                board, so the whole tail stays out of it. */}
            {scope !== 'watching' && !filtersActive ? (
              <AuctionsDiscoveryTail
                worlds={categoryWorlds}
                onSelectCategory={toggleCategory}
                results={scope === 'ended' ? [] : discoveryResults}
                viewerStatus={viewerStatus}
                onShowAllResults={() => setScope('ended')}
              />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
