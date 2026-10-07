import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import {
  resolveCoverAspectRatio,
  resolveListingMediaAspectRatio,
  clampFeedMediaAspectRatio,
  DEFAULT_LISTING_MEDIA_ASPECT_RATIO,
} from '@/lib/utils/media';
import { DEFAULT_EDITORIAL_ASPECT_RATIO } from '../FeedUnits';

export interface MasonryGridProps {
  units: DiscoveryFeedUnit[];
  columns: number;
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  emptySubtitle?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  prioritizeFirst?: boolean;
  /** Commerce results: render a uniform grid at this media aspect ratio
   *  (browse/search/category) instead of masonry. */
  uniformRatio?: number;
  /** Discovery walls opt into the seller attribution line on listing
   *  tiles; compact/seller-owned contexts leave it off. */
  showSeller?: boolean;
}

/** The media-box aspect for one unit — single source shared by the
 *  distributor's span estimate and the tile render (FeedUnits passes this
 *  straight to AppImage); if they ever disagree the column heights lie.
 *  Declared ratios win (authored crops); natural dims fill in only when
 *  the unit declares no ratio, then the per-type default stands. */
export function unitRatio(unit: DiscoveryFeedUnit): number {
  switch (unit.type) {
    case 'listing':
      // Feed clamp — the tile renders the same clamped ratio
      // (ProductTile), so the span estimate must use it too or the
      // column heights lie. Authored units keep their declared crops.
      return clampFeedMediaAspectRatio(
        resolveListingMediaAspectRatio(unit.listing) ??
          DEFAULT_LISTING_MEDIA_ASPECT_RATIO,
      );
    case 'look':
      return resolveCoverAspectRatio(unit.coverAspectRatio, unit.coverWidth, unit.coverHeight) ?? 0.75;
    case 'poster':
      return resolveCoverAspectRatio(unit.aspectRatio, unit.coverWidth, unit.coverHeight) ?? 0.75;
    case 'moodboard':
      return resolveCoverAspectRatio(unit.aspectRatio, unit.coverWidth, unit.coverHeight) ?? 0.8;
    case 'editorial':
      return resolveCoverAspectRatio(unit.aspectRatio, unit.mediaWidth, unit.mediaHeight) ?? DEFAULT_EDITORIAL_ASPECT_RATIO;
    case 'recommendation_break':
      return 0.4;
  }
}

export const MASONRY_ROW_PX = 4;

/** Resize discipline — Gestalt's RESIZE_DEBOUNCE: a container resize
 *  commits layout once per 300ms, not once per observer tick. */
export const RESIZE_DEBOUNCE_MS = 300;

/** Virtualization buffer — Gestalt's virtualBufferFactor 0.7: units stay
 *  mounted within viewport ± 0.7 × viewport height of the scroll
 *  container. Expressed as an IntersectionObserver root margin; root
 *  margin percentages resolve against the root (viewport) height. */
export const VIRTUAL_BUFFER_ROOT_MARGIN = '70% 0% 70% 0%';
/** Pre-measure metadata reservation for non-deterministic units. The real
 *  TileMetadata budget lands ≈88px (pt-2 + brand/title lines + facts +
 *  price); under-reserving deflates the row span, so the correction after
 *  first measure pushes every cell below it down — visible reflow. */
export const TILE_INFO_ESTIMATE_PX = 88;

/** Exact under-media caption height on the authored social units — the
 *  look/poster/moodboard tiles render a fixed h-8 meta line (identity
 *  moved off the media; FeedUnits renders the box even when empty).
 *  Because the height is fixed by CSS, the estimate can reserve it
 *  verbatim and these units stay deterministic — no measure pass, no
 *  reflow. */
export const SOCIAL_META_PX = 32;

export function heightIsDeterministic(unit: DiscoveryFeedUnit): boolean {
  return unit.type !== 'listing' && unit.type !== 'recommendation_break';
}

/** Deterministic per-unit meta reservation: social units carry the fixed
 *  caption; the editorial hero keeps its on-media headline (0). */
export function metaReservePx(unit: DiscoveryFeedUnit): number {
  switch (unit.type) {
    case 'look':
    case 'poster':
    case 'moodboard':
      return SOCIAL_META_PX;
    default:
      return 0;
  }
}

export function readRowGapPx(el: HTMLElement): number {
  const raw = getComputedStyle(el).getPropertyValue('--density-row-gap').trim();
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? Math.max(4, parsed) : 8;
}

export type BandSegment =
  | { kind: 'cols'; units: DiscoveryFeedUnit[] }
  | {
      kind: 'feature';
      lead: DiscoveryFeedUnit;
      span: number;
      companions: DiscoveryFeedUnit[];
      placement: 'lead' | 'trail';
    };
