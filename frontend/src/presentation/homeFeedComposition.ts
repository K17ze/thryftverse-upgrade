import type { HomeDiscoveryItemVM } from './homeDiscoveryViewModel';
import type { ViewToken } from 'react-native';
import type { LookApiItem } from '../services/looksApi';
import { FeedLayout } from '../theme/designTokens';

export interface LookFeedMarker {
  id: string;
  type: 'looks';
  looks: Array<{ id: string; mediaUri: string; title?: string; sellerUsername?: string; sellerAvatar?: string; taggedCount?: number; blurhash?: string; focalPoint?: { x: number; y: number } | null }>;
}
export interface FeedSupportMarker { id: string; type: 'support' }

/**
 * A single look rendered as its own feed unit — the Following tab's union
 * lane (a followed creator's published look, from GET /looks?sort=following).
 * Distinct from LookFeedMarker, which is the full-span horizontal rail.
 */
export interface LookFeedItemVM {
  /** Namespaced (`look_`) so a keyset repeat can never collide with a
   *  listing tile's key in the same list. */
  id: string;
  type: 'look-item';
  look: LookApiItem;
}

export type FeedDataItem = HomeDiscoveryItemVM | LookFeedMarker | FeedSupportMarker | LookFeedItemVM;
export function isLookMarker(item: FeedDataItem): item is LookFeedMarker {
  return 'type' in item && item.type === 'looks';
}
export function isSupportMarker(item: FeedDataItem): item is FeedSupportMarker {
  return 'type' in item && item.type === 'support';
}
export function isLookItem(item: FeedDataItem): item is LookFeedItemVM {
  return 'type' in item && item.type === 'look-item';
}

/** The feed unit for a single look — the canonical look tile renders it. */
export function toHomeLookItemVM(look: LookApiItem): LookFeedItemVM {
  return { id: `look_${look.id}`, type: 'look-item', look };
}

export function homeFeedPlaybackKey(item: FeedDataItem): string | null {
  if (isLookMarker(item) || isSupportMarker(item) || isLookItem(item) || item.media.kind !== 'video' || !item.media.uri) return null;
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
      // Product tiles and single-look tiles both occupy one row cell; only
      // the full-span units (featured tiles, the rail markers) do not.
      const occupiesSingleCell = !isLookMarker(item) && !isSupportMarker(item)
        && (isLookItem(item) || !item.featured);
      if (occupiesSingleCell) singles++;
    }
    if (singles % columns === 0) return i;
  }
  return base;
}

/**
 * Preserve feed order; optional rails follow real units, never mask an empty
 * feed. `products` is the feed's unit list — listing tiles and, on the
 * Following tab, single-look tiles (a look item occupies one row cell, so it
 * counts toward the full-span markers' parity like any other single). Markers
 * already present in the input pass through; the function only ever inserts.
 */
export function composeHomeFeed(
  products: FeedDataItem[],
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

/**
 * The union merge — one recency-ordered feed over two sources. This is the
 * client half of the `/feed/following` contract the backend serves (feed.ts):
 * listings from followed sellers and looks from followed creators interleave
 * by createdAt DESC. Recency decides, not lane — the Following tab is one
 * feed, not a listings list with looks appended.
 *
 * Both inputs are already ordered newest-first within their own source; the
 * merge interleaves them. Rows whose timestamp is missing or unparseable sort
 * last rather than corrupting the comparator, and equal timestamps keep
 * source order (Array#sort is stable) — listings ahead of looks.
 */
export function mergeFeedByRecency<T>(
  listings: Array<{ item: T; at: string | null }>,
  looks: Array<{ item: T; at: string | null }>,
): T[] {
  const time = (at: string | null): number => {
    const parsed = at ? Date.parse(at) : NaN;
    return Number.isNaN(parsed) ? 0 : parsed;
  };
  return [...listings, ...looks]
    .sort((a, b) => time(b.at) - time(a.at))
    .map((entry) => entry.item);
}
