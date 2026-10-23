import { useCallback, useEffect, useMemo, useState } from 'react';
import { ProductAnalytics, mediaFromListing } from '../../platform/product';
import type { Listing } from '../../services/listingsApi';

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
    uri: string | undefined;
    viewer: boolean;
  } | null>(null);
  const current = selection?.key === key ? selection : null;
  const entryUri = item?.media?.find((record) =>
    record.uri === initialMediaUri || record.url === initialMediaUri
  )?.uri ?? initialMediaUri;
  const requestedUri = current ? current.uri : entryUri;
  const activeIndex = Math.max(0, media.findIndex((photo) => photo.uri === requestedUri));
  const activeUri = media[activeIndex]?.uri;
  const isViewerVisible = !!current?.viewer && media.length > 0;

  // Removed media falls back to the cover once; it must not reselect itself
  // if a later refresh happens to include that old URI again.
  useEffect(() => {
    if (item && current && current.uri !== activeUri) {
      setSelection({ key, uri: activeUri, viewer: current.viewer && !!activeUri });
    }
  }, [item, current, key, activeUri]);

  const setActiveIndex = useCallback((index: number) => {
    if (!Number.isFinite(index) || media.length === 0) return;
    const boundedIndex = Math.max(0, Math.min(media.length - 1, Math.trunc(index)));
    setSelection((previous) => ({
      key, uri: media[boundedIndex].uri,
      viewer: previous?.key === key && previous.viewer,
    }));
  }, [key, media]);

  const openViewer = useCallback((index: number) => {
    if (!item || !Number.isFinite(index) || media.length === 0) return;
    const boundedIndex = Math.max(0, Math.min(media.length - 1, Math.trunc(index)));
    setSelection({ key, uri: media[boundedIndex].uri, viewer: true });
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
