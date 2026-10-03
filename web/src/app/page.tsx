'use client';

/** Discovery starts with shoppable content. Stories and catalogue entry
 * points punctuate the feed on every viewport, after the first products. */

import { useId } from 'react';
import Link from 'next/link';
import { StoryRail } from '@/components/feed/StoryRail';
import { FeedControlsProvider } from '@/components/feed/FeedControls';
import { HomeFeed } from '@/components/home/HomeFeed';
import { EntryBand } from '@/components/home/modules/EntryBand';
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
    <div className="mx-auto max-w-[1440px]">
      <div className="flex items-center justify-between gap-4 px-4 pb-1 pt-5 sm:px-6 sm:pt-7">
        <h1 className="text-h1 text-text-primary">Discover</h1>
        <Link
          href="/browse"
          className="pressable inline-flex min-h-11 shrink-0 items-center gap-2 text-body font-medium text-text-secondary hover:text-text-primary"
        >
          Shop all <span aria-hidden>→</span>
        </Link>
      </div>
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
          discoveryBreak={<EntryBand />}
          storyRail={<StoryRail />}
        />
      </FeedControlsProvider>
      </div>

      <BackToTop />
    </div>
  );
}
