/**
 * mediaPickerTypes — shared types and constants for the MediaPicker
 * sheet and its extracted sub-components.
 *
 * Extracted from MediaPicker.tsx (pure move — no behavior change).
 */

import type { MutableRefObject } from 'react';

export interface MediaAsset {
  id: string;
  uri: string;
  mediaType: 'image' | 'video';
  width: number;
  height: number;
  /**
   * Video duration in milliseconds, normalized at the boundary.
   * The legacy expo-media-library API returns duration in seconds, while
   * expo-image-picker returns it in milliseconds. Both are converted to
   * milliseconds here so all downstream comparisons and display formatting
   * use one consistent unit.
   */
  durationMs?: number;
}

/** Aspect-preserving centered placement for a photo used as a sticker layer. */
export function photoOverlayBounds(
  asset: Pick<MediaAsset, 'width' | 'height'>,
  index: number,
  canvasAspect: number,
): { width: number; height: number; x: number; y: number } {
  const imageAspect = asset.width > 0 && asset.height > 0 ? asset.height / asset.width : 1;
  let width = 0.55;
  let height = width * canvasAspect * imageAspect;
  if (height > 0.85) {
    height = 0.85;
    width = height / (canvasAspect * imageAspect);
  }
  const offset = Math.min(index, 4) * 0.03;
  return { width, height, x: 0.5 + offset, y: 0.5 + offset };
}

export function isPhotoOverlayAllowed(primaryMediaType?: 'image' | 'video'): boolean {
  return primaryMediaType !== 'video';
}

// Camera roll category tabs
// Note: "Selfies" was previously inferred from square aspect ratio, which is
// not truthful (a square image is not necessarily a selfie). Renamed to
// "Square" so the filter label matches what it actually does. Querying
// actual smart albums (iOS Selfies album) requires platform-specific APIs
// not reliably available through expo-media-library.
export type MediaCategory = 'recent' | 'photos' | 'videos' | 'albums';
export const MEDIA_CATEGORIES: { key: MediaCategory; labelKey: string }[] = [
  { key: 'recent', labelKey: 'stickers.media.catRecent' },
  { key: 'photos', labelKey: 'stickers.media.catPhotos' },
  { key: 'videos', labelKey: 'stickers.media.catVideos' },
  { key: 'albums', labelKey: 'stickers.media.catAlbums' },
];

/**
 * Reject videos exceeding the max supported duration (60s) before they enter the
 * selection: the user must not be able to build a selection that the editor or
 * upload pipeline will refuse. The rule is shared with the other media picker
 * and declared once, in `creator/shared/assetPickerLimits.ts`; re-exported here
 * so this module's existing import path is unchanged.
 */
export { MAX_VIDEO_DURATION_MS } from '../../shared/assetPickerLimits';

/**
 * Per-tab layout measurements recorded from each tab's onLayout. Drives
 * the spring underline indicator (x + width) under the active tab.
 */
export type TabLayoutsRef = MutableRefObject<
  Partial<Record<MediaCategory, { x: number; width: number }>>
>;
