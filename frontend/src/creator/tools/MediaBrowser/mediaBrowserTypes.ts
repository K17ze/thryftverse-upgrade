/**
 * Shared types, constants, and helpers for the MediaBrowser sheet.
 *
 * Extracted from MediaBrowserSheet (spec 08_MEDIA_TOOLCHAIN) — pure
 * extraction, no behavior change.
 */

/**
 * A media asset selected by the user. Returned via onConfirm in tap order.
 */
export interface SelectedAsset {
  uri: string;
  mediaType: 'image' | 'video';
  width?: number;
  height?: number;
  /** Video duration in milliseconds (normalized at the boundary). */
  durationMs?: number;
  filename?: string;
}

export interface MediaBrowserSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Called with the selected assets in tap order when the user confirms. */
  onConfirm: (assets: SelectedAsset[]) => void;
  /** Maximum number of selectable assets. Default: unlimited. */
  maxSelections?: number;
  /** Sheet title. Default: "Select photos". */
  title?: string;
  /** Show the camera tile at the first grid position. Default: true. */
  showCameraTile?: boolean;
  /** Allow video selection. Default: true. */
  allowVideos?: boolean;
}

// ── Internal media asset (from MediaLibrary) ────────────────────────

export interface MediaAsset {
  id: string;
  uri: string;
  mediaType: 'image' | 'video';
  width: number;
  height: number;
  /** Video duration in milliseconds (normalized at the boundary). */
  durationMs?: number;
  filename?: string;
}

// ── Tab model ───────────────────────────────────────────────────────
// "Albums" tab shows a list of device albums; selecting one scopes the
// grid to that album and switches back to the "Recents" tab showing
// only that album's contents.

export type MediaTab = 'recents' | 'albums' | 'photos' | 'videos';

export const MEDIA_TABS: { key: MediaTab; label: string; labelKey: string }[] = [
  { key: 'recents', label: 'Recents', labelKey: 'mediaBrowser.tab.recents' },
  { key: 'albums', label: 'Albums', labelKey: 'mediaBrowser.tab.albums' },
  { key: 'photos', label: 'Photos', labelKey: 'mediaBrowser.tab.photos' },
  { key: 'videos', label: 'Videos', labelKey: 'mediaBrowser.tab.videos' },
];

/**
 * Per-tab measured layouts (x offset + width) used to position the
 * animated tab indicator. Populated lazily by each tab's onLayout, so
 * keys may be absent until the corresponding tab has rendered.
 */
export type TabLayoutMap = Partial<Record<MediaTab, { x: number; width: number }>>;

// ── Grid geometry ───────────────────────────────────────────────────

/** Media-browser thumbnails are utility tiles for a picking task, so their density
 *  is fixed by this tool rather than following the product-feed ladder. Tile width
 *  is not: that comes from the published FeedLayout.tileWidth, used identically by
 *  the grid and its skeleton so the two cannot measure different tiles while loading. */
export const GRID_COLUMNS = 3;

/**
 * The video-duration rule is shared with the other media picker and is declared
 * once, in `creator/shared/assetPickerLimits.ts`. Re-exported here so this
 * module's existing import path is unchanged.
 */
export { MAX_VIDEO_DURATION_MS } from '../../shared/assetPickerLimits';

// ── FlashList row model ─────────────────────────────────────────────

/** A FlashList row: either a real media asset or the camera tile sentinel. */
export type GridItem = MediaAsset | 'camera';

// ── Duration formatting ─────────────────────────────────────────────

export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes > 0) {
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }
  return `${seconds}s`;
}
