import type { MediaStageItem } from '../../contracts/mediaStage';
import { resolveCachedImageSourceUri } from '../CachedImage';
import { preloadCriticalImages } from '../../utils/imagePreloader';

/** Resolve a bounded forward window using the same rendition as each page.
 * Video payloads are never warmed; only an authored poster can be. */
export function mediaStagePrefetchUris(
  items: readonly MediaStageItem[],
  activeIndex: number,
  imageWidth: number,
  posterWidth = imageWidth,
): string[] {
  return items.slice(activeIndex + 1, activeIndex + 3).flatMap((item) => {
    const isPoster = item.kind === 'video';
    const uri = isPoster ? item.posterUri : item.uri;
    if (!uri) return [];
    return [resolveCachedImageSourceUri(uri, {
      downscaleWidth: isPoster ? posterWidth : imageWidth,
      derivatives: isPoster ? undefined : item.derivatives,
      mediaKind: 'image',
    })];
  });
}

export function preloadMediaStageWindow(
  items: readonly MediaStageItem[],
  activeIndex: number,
  imageWidth: number,
  posterWidth = imageWidth,
): void {
  const uris = mediaStagePrefetchUris(items, activeIndex, imageWidth, posterWidth);
  if (uris.length) {
    void preloadCriticalImages(uris, {
      priority: 'low', maxConcurrent: 2, cachePolicy: 'disk',
    });
  }
}
