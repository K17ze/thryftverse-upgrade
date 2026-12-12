import type { HomeDiscoveryItemVM } from './homeDiscoveryViewModel';
import type { ViewToken } from 'react-native';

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

/** Preserve product order; optional rails follow real products, never mask an empty feed. */
export function composeHomeFeed(products: HomeDiscoveryItemVM[], looks: LookFeedMarker['looks'], hasSupportingContent: boolean): FeedDataItem[] {
  if (products.length === 0) return [];
  const result: FeedDataItem[] = [...products];
  if (hasSupportingContent) result.splice(Math.min(4, products.length), 0, { id: 'home-discovery-support', type: 'support' });
  if (looks.length > 0 && products.length > 12) {
    result.splice(12 + (hasSupportingContent ? 1 : 0), 0, { id: 'feed-looks-rail', type: 'looks', looks });
  }
  return result;
}
