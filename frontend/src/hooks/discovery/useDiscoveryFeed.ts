import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

import { useBackendData } from '../../context/BackendDataContext';
import { useForYouFeed } from '../useForYouFeed';
import { useDiscoveryCategoryListings } from './useDiscoveryCategoryListings';
import { type DynamicSignalChip } from '../../services/algorithmicSignalsService';
import { assembleDiscoveryFeed, mergeRankedWithBackfill } from '../../utils/discoveryFeedAssembly';
import { FeedLayout } from '../../theme/designTokens';
import type { LookApiItem } from '../../services/looksApi';
import type { PosterStory } from '../../services/postersApi';
import type { Moodboard } from '../../services/moodboardApi';

interface UseDiscoveryFeedInput {
  activeCategory: string;
  activeSignalChip: DynamicSignalChip;
  looks: LookApiItem[];
  posters: PosterStory[];
  moodboards: Moodboard[];
  isDiscoveryLoading: boolean;
  discoveryFailed: boolean;
}

/**
 * Owns the personalised listing pipeline for the discovery feed:
 * For You listings fall back to the backend cursor, the active category
 * chip filters/sorts them, and assembleDiscoveryFeed interleaves the
 * creator modules (looks / posters / moodboards) into the masonry units.
 * Also derives the surface state flags (loading skeleton, error, empty,
 * filtered-empty) the view switches on.
 */
export function useDiscoveryFeed({
  activeCategory,
  activeSignalChip,
  looks,
  posters,
  moodboards,
  isDiscoveryLoading,
  discoveryFailed }: UseDiscoveryFeedInput) {
  const { listings: backendListings, refreshListings, isSyncing, lastError, hasMore, isLoadingMore, loadMoreError, loadMoreListings, retryLoadMoreListings } = useBackendData();
  const filtered = activeCategory !== 'All';
  const categoryFeed = useDiscoveryCategoryListings(activeCategory, activeSignalChip);
  const forYouFeed = useForYouFeed('discovery');

  // ── Personalised listings: the For You slate leads, the backend cursor
  //  continues beneath it, so pagination always extends the feed. ──
  const baseListings = useMemo(
    () => mergeRankedWithBackfill(forYouFeed.listings, backendListings),
    [forYouFeed.listings, backendListings],
  );
  const feedHasMore = filtered ? categoryFeed.hasMore : hasMore;
  const feedIsLoadingMore = filtered ? categoryFeed.loadingMore : isLoadingMore;
  const loadMore = filtered ? categoryFeed.loadMore : loadMoreListings;
  // A continuation failure belongs to the window, not to the feed: the rows
  // already on screen stay, and only the failed page is re-read.
  const feedPageError = filtered ? categoryFeed.pageError : loadMoreError;
  const retryPage = filtered ? categoryFeed.retryPage : retryLoadMoreListings;
  const personalisedListings = filtered ? categoryFeed.listings : baseListings;
  const sourceLoading = filtered ? categoryFeed.loading : (isDiscoveryLoading || forYouFeed.isLoading || (isSyncing && !lastError));
  // Continuation failures belong to the page footer. They deliberately share
  // the category loader's transport error field, but must not also surface as
  // a whole-window listings refresh action above the feed.
  const categoryRefreshError = categoryFeed.pageError ? undefined : categoryFeed.error;
  const sourceError = filtered ? categoryRefreshError : (lastError || (discoveryFailed ? 'Discovery unavailable' : undefined));

  // ── Assemble the heterogeneous discovery feed ──
  // Columns come from the published ladder against the live window width
  // (FeedLayout.columnsFor, VNT-024 grammar); the view resolves the same
  // pure function and renders with the same count, so authored spans can
  // never orphan.
  const { width: viewportWidth } = useWindowDimensions();
  const feedColumns = FeedLayout.columnsFor(viewportWidth);
  const feedUnits = useMemo(
    () => assembleDiscoveryFeed(
      personalisedListings,
      feedColumns,
      activeCategory === 'All' ? { looks, posters, moodboards } : {},
    ),
    [personalisedListings, looks, posters, moodboards, activeCategory, feedColumns],
  );

  const hasAnyContent = feedUnits.length > 0;
  const showLoadingSkeleton = !hasAnyContent && sourceLoading;
  const showError = !hasAnyContent && Boolean(sourceError) && !sourceLoading;
  const showEmpty = !hasAnyContent && !sourceLoading && !sourceError;
  // Filtered-empty: a category pill is selected but returns 0 listings. This
  // is distinct from the generic empty state (no data at all) — here we have
  // data, just none matching the selected category. Takes precedence over
  // showEmpty so the user gets a contextual message + "Browse all" action.
  const showFilteredEmpty =
    activeCategory !== 'All' &&
    personalisedListings.length === 0 &&
    !showLoadingSkeleton &&
    !showError;

  return {
    forYouFeed,
    refreshListings: filtered ? categoryFeed.refresh : refreshListings,
    feedUnits,
    feedColumns,
    hasAnyContent,
    showLoadingSkeleton,
    showError,
    showEmpty,
    showFilteredEmpty,
    // Staleness — surfaced as a quiet retry banner when content is on
    // screen but the last listings sync failed.
    lastError: filtered ? categoryRefreshError : lastError,
    isSyncing: filtered ? categoryFeed.loading : isSyncing,
    feedHasMore,
    feedIsLoadingMore,
    loadMore,
    feedPageError,
    retryPage,
  };
}
