import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import {
  resolveListingMediaAspectRatio,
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
  /** Discovery walls opt into the seller chip on listing tiles;
   *  compact/seller-owned contexts leave it off. */
  showSeller?: boolean;
}

export function unitRatio(unit: DiscoveryFeedUnit): number {
  switch (unit.type) {
    case 'listing':
      return resolveListingMediaAspectRatio(unit.listing) ?? DEFAULT_LISTING_MEDIA_ASPECT_RATIO;
    case 'look':
      return unit.coverAspectRatio ?? 0.75;
    case 'poster':
      return unit.aspectRatio ?? 0.75;
    case 'moodboard':
      return unit.aspectRatio ?? 0.8;
    case 'editorial':
      return unit.aspectRatio ?? DEFAULT_EDITORIAL_ASPECT_RATIO;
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

export function heightIsDeterministic(unit: DiscoveryFeedUnit): boolean {
  return unit.type !== 'listing' && unit.type !== 'recommendation_break';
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
