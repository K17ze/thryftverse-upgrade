'use client';

/**
 * useTopicCover — real-cover resolution shared by the explore theme
 * rows (ExploreRail, ThemeRows). Live covers resolve through the
 * topic's real browse scope — the fixture-authored image only ever
 * renders in fixture mode, so fixture media never poses as live
 * catalogue evidence. `loading` mirrors the live query only.
 */

import { DATA_MODE } from '@/lib/api/client';
import { useListings } from '@/lib/hooks/queries';
import type { ExploreTopic } from './topics';

const LIVE = DATA_MODE === 'live';

export function useTopicCover(topic: ExploreTopic): {
  cover: string;
  loading: boolean;
} {
  const resolved = useListings(topic.scope.category, topic.scope.query, {
    limit: 1,
    subcategory: topic.scope.subcategory,
    enabled: LIVE,
  });
  if (!LIVE) return { cover: topic.image, loading: false };
  const liveItem = resolved.data?.items[0] ?? null;
  return { cover: liveItem?.images[0] ?? '', loading: resolved.isLoading };
}
