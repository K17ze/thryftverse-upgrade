'use client';

/** Discovery starts with shoppable content — no eyebrow header: at
 * desktop the canvas leads (Pinterest grammar). The chrome's department
 * nav already carries the catalogue entry ("Browse everything"), so the
 * only page furniture is one composed control bar over the feed.
 * Stories and catalogue entry points punctuate the feed on every
 * viewport, after the first products. */

import { useId } from 'react';
import { StoryRail } from '@/components/feed/StoryRail';
import { FeedControlsProvider } from '@/components/feed/FeedControls';
import { HomeFeed } from '@/components/home/HomeFeed';
import { EntryBand } from '@/components/home/modules/EntryBand';
import { LeadSpotlight } from '@/components/home/modules/LeadSpotlight';
import { HomeControlBar } from '@/components/home/HomeControlBar';
import { NewDropsPill } from '@/components/home/NewDropsPill';
import { BackToTop } from '@/components/home/BackToTop';
import { useHomeFeedWorkflow } from '@/components/home/useHomeFeedWorkflow';
import { tabId, tabPanelId } from '@/components/ui/Tabs';

export default function HomePage() {
  const {
    columns,
    mode,
    setMode,
    signal,
    setSignal,
    newDrops,
    setNewDrops,
    signalChips,
    followingCount,
    feedSource,
    metaByListing,
    firstPage,
    followingLive,
    units,
    activeFeed,
    loadMore,
    isInitialLoad,
    fatalError,
    refreshFailed,
    loadMoreError,
    isRefreshing,
    emptyConfig,
  } = useHomeFeedWorkflow();

  // Tab↔panel pairing base — the feed-mode tabs own the feed below.
  const tabsId = useId();

  return (
    <div className="mx-auto max-w-shell">
      {/* The page keeps an h1 for the document outline, but nothing
          restates what the surface plainly is. */}
      <h1 className="sr-only">Discover</h1>
      <HomeControlBar
        mode={mode}
        onSelectMode={setMode}
        followingCount={followingCount}
        signalChips={signalChips}
        activeSignal={signal}
        onSelectSignal={setSignal}
        onRefresh={() => {
          setNewDrops(0);
          void activeFeed.refetch();
        }}
        isRefreshing={isRefreshing}
        newDrops={newDrops}
        onDismissNewDrops={() => setNewDrops(0)}
        idBase={tabsId}
      />

      <NewDropsPill
        newDrops={newDrops}
        onDismiss={() => setNewDrops(0)}
      />

      {/* The feed is the mode tablist's panel — For you / Following swap
          the whole region. */}
      <div
        role="tabpanel"
        id={tabPanelId(tabsId, mode)}
        aria-labelledby={tabId(tabsId, mode)}
        className="pt-4 sm:pt-5"
      >
      <FeedControlsProvider
        source={feedSource}
        metaByListing={followingLive ? {} : metaByListing}
        requestId={followingLive ? null : (firstPage?.requestId ?? null)}
        policyVersion={followingLive ? null : (firstPage?.policyVersion ?? null)}
        serveMode={followingLive ? null : (firstPage?.serveMode ?? null)}
        surface="home_feed"
      >
        <HomeFeed
          units={units}
          columns={columns}
          isLoading={isInitialLoad}
          isError={fatalError}
          onRetry={() => void activeFeed.refetch()}
          refreshError={refreshFailed}
          onRefreshRetry={() => void activeFeed.refetch()}
          hasMore={activeFeed.hasNextPage === true}
          isLoadingMore={activeFeed.isFetchingNextPage}
          loadMoreError={loadMoreError}
          onLoadMore={loadMore}
          empty={emptyConfig}
          lead={
            <>
              <LeadSpotlight />
              <EntryBand />
            </>
          }
          storyRail={<StoryRail />}
        />
      </FeedControlsProvider>
      </div>

      <BackToTop />
    </div>
  );
}
