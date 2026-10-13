import { useCallback, useEffect, useState } from 'react';
import { ProductAnalytics } from '../../platform/product';
import type { Listing } from '../../services/listingsApi';

export interface ItemDetailMediaContext {
  /** The resolved listing (used for mediaZoom analytics). */
  listing: Listing | null;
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

/**
 * Owns the media-stage state for the item detail screen: the active image
 * index and the full-screen viewer visibility. This is the discrete integer
 * state the stage and the thumbnail rail report. There is no second, animated
 * copy of it: the page indicator the detail screen shows is the thumbnail rail
 * inside the stage, so the spring-driven float the removed dot component used
 * to be fed has been deleted rather than kept running for a consumer that no
 * longer exists.
 */
export function useItemDetailMedia(
  ctx: ItemDetailMediaContext,
): ItemDetailMediaResult {
  const { listing: item } = ctx;
  const [activeIndex, setActiveIndexState] = useState(0);
  const [isViewerVisible, setIsViewerVisible] = useState(false);

  // New listing → back to the cover. Without the reset, navigating
  // PDP → PDP (or a param swap) left the stage on image N of the
  // previous item — and, for shorter carousels, an out-of-range index.
  const itemId = item?.id;
  useEffect(() => {
    setActiveIndexState(0);
  }, [itemId]);

  const setActiveIndex = useCallback((index: number) => {
    setActiveIndexState(index);
  }, []);

  const openViewer = useCallback((index: number) => {
    setActiveIndexState(index);
    setIsViewerVisible(true);
    if (item) ProductAnalytics.mediaZoom(item.id);
  }, [item]);

  const closeViewer = useCallback(() => {
    setIsViewerVisible(false);
  }, []);

  return {
    activeIndex,
    setActiveIndex,
    isViewerVisible,
    openViewer,
    closeViewer,
  };
}
