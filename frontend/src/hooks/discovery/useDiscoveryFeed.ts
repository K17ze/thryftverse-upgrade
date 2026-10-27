import { useMemo } from 'react';

import { useBackendData } from '../../context/BackendDataContext';
import { useForYouFeed } from '../useForYouFeed';
import { useDiscoveryCategoryListings } from './useDiscoveryCategoryListings';
import { type DynamicSignalChip } from '../../services/algorithmicSignalsService';
import { assembleDiscoveryFeed, DISCOVERY_FEED_COLUMNS, mergeRankedWithBackfill } from '../../utils/discoveryFeedAssembly';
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
  const { listings: backendListings, refreshListings, isSyncing, lastError, hasMore, isLoadingMore, loadMoreListings } = useBackendData();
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
  const personalisedListings = filtered ? categoryFeed.listings : baseListings;
  const sourceLoading = filtered ? categoryFeed.loading : (isDiscoveryLoading || forYouFeed.isLoading || (isSyncing && !lastError));
  const sourceError = filtered ? categoryFeed.error : (lastError || (discoveryFailed ? 'Discovery unavailable' : undefined));

  // ── Assemble the heterogeneous discovery feed ──
  const feedUnits = useMemo(
    () => assembleDiscoveryFeed(
      personalisedListings,
      DISCOVERY_FEED_COLUMNS,
      activeCategory === 'All' ? { looks, posters, moodboards } : {},
    ),
    [personalisedListings, looks, posters, moodboards, activeCategory],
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
    hasAnyContent,
    showLoadingSkeleton,
    showError,
    showEmpty,
    showFilteredEmpty,
    // Staleness — surfaced as a quiet retry banner when content is on
    // screen but the last listings sync failed.
    lastError: filtered ? categoryFeed.error : lastError,
    isSyncing: filtered ? categoryFeed.loading : isSyncing,
    feedHasMore,
    feedIsLoadingMore,
    loadMore,
  };
}
