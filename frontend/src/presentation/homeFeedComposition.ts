import type { HomeDiscoveryItemVM } from './homeDiscoveryViewModel';

export interface LookFeedMarker {
  id: string;
  type: 'looks';
  looks: Array<{ id: string; mediaUri: string; title?: string; sellerUsername?: string; sellerAvatar?: string; taggedCount?: number }>;
}
export interface FeedSupportMarker { id: string; type: 'support' }
export type FeedDataItem = HomeDiscoveryItemVM | LookFeedMarker | FeedSupportMarker;
export function isLookMarker(item: FeedDataItem): item is LookFeedMarker {
  return 'type' in item && item.type === 'looks';
}
export function isSupportMarker(item: FeedDataItem): item is FeedSupportMarker {
  return 'type' in item && item.type === 'support';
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
