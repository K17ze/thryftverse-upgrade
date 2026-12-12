import { useCallback, useEffect, useMemo, useState } from 'react';
import { ProductAnalytics, mediaFromListing } from '../../platform/product';
import type { Listing } from '../../services/listingsApi';
import { commerceMediaKey } from '../useCommerceMediaPager';

export interface ItemDetailMediaContext {
  /** The resolved listing (used for mediaZoom analytics). */
  listing: Listing | null;
  /** Route identity prevents stale query data from selecting another listing. */
  listingId?: string;
  /** Only accepted when it identifies media belonging to the resolved listing. */
  initialMediaUri?: string;
}

export interface ItemDetailMediaResult {
  /** Currently active image index (drives the thumbnail strip + viewer). */
  activeIndex: number;
  /** Set the active image index (from onViewableItemsChanged / viewer). */
  setActiveIndex: (index: number) => void;
  /** Whether the full-screen media viewer is visible. */
  isViewerVisible: boolean;
  /** Open the full-screen viewer at a given index. */
  openViewer: (index: number) => void;
  /** Close the full-screen viewer. */
  closeViewer: () => void;
}

/** Selection follows media identity, including when a refresh reorders photos. */
export function useItemDetailMedia(
  ctx: ItemDetailMediaContext,
): ItemDetailMediaResult {
  const { listing, listingId, initialMediaUri } = ctx;
  const item = listing && (!listingId || listing.id === listingId) ? listing : null;
  const media = useMemo(() => item ? mediaFromListing(item) : [], [item]);
  const key = JSON.stringify([listingId ?? item?.id, initialMediaUri]);
  const [selection, setSelection] = useState<{
    key: string;
    mediaKey: string | undefined;
    index: number;
    viewer: boolean;
  } | null>(null);

  // Selection is a single route-scoped session, not a cache of gallery state
  // per listing. Clear it when the route identity changes so returning to a
  // prior listing cannot revive a fullscreen viewer that was left open there.
  useEffect(() => {
    setSelection((previous) => previous?.key === key ? previous : null);
  }, [key]);

  const current = selection?.key === key ? selection : null;
  const entryUri = item?.media?.find((record) =>
    record.uri === initialMediaUri || record.url === initialMediaUri
  )?.uri ?? initialMediaUri;
  const indexedMedia = current ? media[current.index] : undefined;
  const foundIndex = current
    ? indexedMedia && commerceMediaKey(indexedMedia) === current.mediaKey
      ? current.index
      : media.findIndex((photo) => commerceMediaKey(photo) === current.mediaKey)
    : media.findIndex((photo) => photo.uri === entryUri);
  const activeIndex = foundIndex >= 0 ? foundIndex : Math.max(0, Math.min(current?.index ?? 0, media.length - 1));
  const activeMedia = media[activeIndex];
  const activeMediaKey = activeMedia ? commerceMediaKey(activeMedia) : undefined;
  const isViewerVisible = !!current?.viewer && media.length > 0;

  // Removed media falls back to the nearest remaining position once and won't reselect itself
  // if a later refresh happens to include that old URI again.
  useEffect(() => {
    if (item && current && (current.mediaKey !== activeMediaKey || current.index !== activeIndex)) {
      setSelection((previous) => previous === current
        ? { key, mediaKey: activeMediaKey, index: activeIndex, viewer: current.viewer && !!activeMediaKey }
        : previous);
    }
  }, [item, current, key, activeIndex, activeMediaKey]);

  const setActiveIndex = useCallback((index: number) => {
    if (!Number.isFinite(index) || media.length === 0) return;
    const boundedIndex = Math.max(0, Math.min(media.length - 1, Math.trunc(index)));
    const mediaKey = commerceMediaKey(media[boundedIndex]);
    setSelection((previous) => previous?.key === key && previous?.mediaKey === mediaKey && previous?.index === boundedIndex
      ? previous
      : { key, mediaKey, index: boundedIndex, viewer: previous?.key === key && previous.viewer });
  }, [key, media]);

  const openViewer = useCallback((index: number) => {
    if (!item || !Number.isFinite(index) || media.length === 0) return;
    const boundedIndex = Math.max(0, Math.min(media.length - 1, Math.trunc(index)));
    setSelection({ key, mediaKey: commerceMediaKey(media[boundedIndex]), index: boundedIndex, viewer: true });
    ProductAnalytics.mediaZoom(item.id);
  }, [item, key, media]);

  const closeViewer = useCallback(() => {
    setSelection((previous) => previous ? { ...previous, viewer: false } : previous);
  }, []);

  return {
    activeIndex,
    setActiveIndex,
    isViewerVisible,
    openViewer,
    closeViewer,
  };
}
