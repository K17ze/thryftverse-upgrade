import React from 'react';
import { RecommendationRail } from './RecommendationRail';
import { useContinueExploringFeed } from '../../hooks/itemDetail/useContinueExploringFeed';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { Listing } from '../../domain';
import type { RecommendationSection } from '../../platform/product/recommendationTypes';

/**
 * The PDP "Explore more" rail, paginated.
 *
 * A drop-in for `RecommendationRail` limited to the one section the backend
 * actually keyset-pages (`continue_exploring`). It feeds the rail the
 * accumulated feed and hands it the continuation controls, so swiping past
 * the last tile requests the next window from the same cursor the backend
 * issued. Everything the plain rail does — self-omitting on an empty
 * section, per-tile analytics, press handling — is inherited unchanged.
 */
export interface ContinueExploringRailProps {
  section: RecommendationSection;
  listingId: string;
  onPressItem: (
    item: Listing,
    sectionKey: string,
    position: number,
    reasonCode?: string,
    personalised?: boolean,
  ) => void;
  onSeeAll?: () => void;
  /** The serve that produced `section`'s first page. Later pages bring their own. */
  initialRequestId?: string | null;
}

export function ContinueExploringRail({
  section,
  listingId,
  onPressItem,
  onSeeAll,
  initialRequestId,
}: ContinueExploringRailProps) {
  const { t } = useAppTranslation('listing');
  const feed = useContinueExploringFeed(section, listingId, initialRequestId);
  // No first page means nothing real to show; the rail self-omits.
  if (!feed) return null;

  return (
    <RecommendationRail
      section={feed.section}
      listingId={listingId}
      onPressItem={onPressItem}
      onSeeAll={onSeeAll}
      hasMore={feed.hasMore}
      isPaginating={feed.isPaginating}
      paginationError={feed.error}
      paginationLabels={{
        failed: t('footer.railLoadMoreFailed'),
        retry: t('footer.railRetry'),
        retryA11y: t('footer.railRetryA11y'),
      }}
      onLoadMore={feed.hasMore ? () => void feed.loadMore() : undefined}
      onRetryPage={() => void feed.retryPage()}
      onViewableItemsChanged={feed.onViewableItemsChanged}
    />
  );
}
