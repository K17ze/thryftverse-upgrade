import type { HomeDiscoveryItemVM } from './homeDiscoveryViewModel';
import type { ViewToken } from 'react-native';
import { FeedLayout } from '../theme/designTokens';

export interface LookFeedMarker {
  id: string;
  type: 'looks';
  looks: Array<{ id: string; mediaUri: string; title?: string; sellerUsername?: string; sellerAvatar?: string; taggedCount?: number; blurhash?: string; focalPoint?: { x: number; y: number } | null }>;
}
export interface FeedSupportMarker { id: string; type: 'support' }
export type FeedDataItem = HomeDiscoveryItemVM | LookFeedMarker | FeedSupportMarker;
export function isLookMarker(item: FeedDataItem): item is LookFeedMarker {
  return 'type' in item && item.type === 'looks';
}
export function isSupportMarker(item: FeedDataItem): item is FeedSupportMarker {
  return 'type' in item && item.type === 'support';
}

export function homeFeedPlaybackKey(item: FeedDataItem): string | null {
  if (isLookMarker(item) || isSupportMarker(item) || item.media.kind !== 'video' || !item.media.uri) return null;
  return JSON.stringify([item.id, item.media.uri]);
}

export function firstViewableHomeClip(tokens: readonly ViewToken[], data: readonly FeedDataItem[]): string | null {
  for (const { item: reportedItem, index, isViewable } of tokens) {
    if (!isViewable || index == null) continue;
    const item = data[index];
    if (!item || item.id !== reportedItem?.id) continue;
    const key = homeFeedPlaybackKey(item);
    if (key != null && homeFeedPlaybackKey(reportedItem) === key) return key;
  }
  return null;
}

/**
 * Next position at or after `base` where a full-span marker does not strand
 * a half row: the single-span products before it must fill whole rows in the
 * resolved column count. Full-span tiles (the editorial hero) consume a row
 * entirely, so an odd tile count beside the marker would leave a visible hole
 * — e.g. a hero at index 0 pushes the support rail's parity from 4 to 5.
 * Returns `base` unchanged when the feed is too short to place the marker
 * safely (the marker then rides the end, as it always has).
 */
function paritySafeInsertIndex(result: readonly FeedDataItem[], base: number, columns: number): number {
  for (let i = Math.min(base, result.length); i <= result.length; i++) {
    let singles = 0;
    for (let j = 0; j < i; j++) {
      const item = result[j];
      if (!isLookMarker(item) && !isSupportMarker(item) && !item.featured) singles++;
    }
    if (singles % columns === 0) return i;
  }
  return base;
}

/** Preserve product order; optional rails follow real products, never mask an empty feed. */
export function composeHomeFeed(
  products: HomeDiscoveryItemVM[],
  looks: LookFeedMarker['looks'],
  hasSupportingContent: boolean,
  /** The feed's resolved ladder column count (FeedLayout.columnsFor) — the
   *  marker positions are parity-checked against it, defaulting to the
   *  phone rung so existing two-column callers keep their authored slots. */
  columns: number = FeedLayout.feedColumns,
): FeedDataItem[] {
  if (products.length === 0) return [];
  const result: FeedDataItem[] = [...products];
  if (hasSupportingContent) {
    const at = paritySafeInsertIndex(result, Math.min(4, products.length), columns);
    result.splice(at, 0, { id: 'home-discovery-support', type: 'support' });
  }
  if (looks.length > 0 && products.length > 12) {
    const at = paritySafeInsertIndex(result, 12 + (hasSupportingContent ? 1 : 0), columns);
    result.splice(at, 0, { id: 'feed-looks-rail', type: 'looks', looks });
  }
  return result;
}
