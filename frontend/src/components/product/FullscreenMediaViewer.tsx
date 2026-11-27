/**
 * FullscreenMediaViewer — the product-side entry point to `MediaStage`.
 *
 * This used to be the app's media engine: ~680 lines of pager, zoom, pan,
 * double-tap, drag-to-dismiss, video policy, failure recovery, filmstrip and
 * accessibility living inside a product component and typed to
 * `ProductMediaItem`. That is why the same interaction grammar had to be
 * written twice more elsewhere (see `components/media/MediaStage`).
 *
 * The engine now lives in `MediaStage`, typed to the `MediaStageItem`
 * contract. This file keeps the commerce call surface — listing `images[]`
 * plus canonical `media[]` plus declared `videoUris[]` — and expresses it as
 * contract items. Behaviour, test IDs and screen-reader labels are unchanged.
 */

import React, { useMemo } from 'react';
import { mediaStageFromUris, type MediaStageItem } from '../../contracts/mediaStage';
import { MediaStage } from '../media/MediaStage';
import type { ProductMediaItem } from '../../platform/product/productDetailViewModel';

export interface FullscreenMediaViewerProps {
  images?: string[];
  media?: readonly ProductMediaItem[];
  /** Canonical video URLs supplied by the API. URL-suffix detection remains
   * as a compatibility fallback for older callers. */
  videoUris?: readonly string[];
  initialIndex: number;
  visible: boolean;
  onClose: () => void;
  onZoomStart?: () => void;
  onActiveIndexChange?: (index: number) => void;
}

export function FullscreenMediaViewer({
  images = [],
  media,
  videoUris = [],
  initialIndex,
  visible,
  onClose,
  onZoomStart,
  onActiveIndexChange }: FullscreenMediaViewerProps) {
  const items = useMemo<MediaStageItem[]>(() => {
    // A media record carries its own placeholder, ladder, focal point and
    // kind. Where the read supplied records, they win; the flat URI list is
    // the older path kept for callers that have no contract yet.
    if (media) return media.filter((item) => !!item.uri);
    return mediaStageFromUris(images, { videoUris });
  }, [images, media, videoUris]);

  if (!visible) return null;

  return (
    <MediaStage
      items={items}
      initialIndex={initialIndex}
      onActiveIndexChange={onActiveIndexChange}
      presentation="fullscreen"
      chrome="filmstrip"
      onClose={onClose}
      onZoomStart={onZoomStart}
      testIDs={{
        pager: 'fullscreen-media-pager',
        filmstrip: 'fullscreen-photo-thumbnails',
        chrome: 'fullscreen-filmstrip-controls',
      }}
    />
  );
}
