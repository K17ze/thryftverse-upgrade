'use client';

/**
 * ProductTile — media-first tile: reserved aspect ratio, sold scrim,
 * on-media status via MediaBadge (Paused / video), always-visible heart
 * top-right, hover crossfade to the second usable image on desktop
 * (single-image tiles keep the 3% media-zoom). Metadata budget:
 * disclosure → brand → title → size·condition → price + was/free
 * delivery. Seller lives on the PDP. Whole tile navigates via a
 * stretched link; action controls sit above it.
 * Decomposed into modular domain components (< 400 LOC standard):
 *  - TileVideo
 *  - TileQuickActions
 *  - TileMetadata
 */

import Link from 'next/link';
import { memo } from 'react';
import type { DiscoveryListingSummary } from '@/lib/contracts/domain';
import { AppImage } from '@/components/ui/AppImage';
import { MediaBadge } from '@/components/ui/MediaBadge';
import { SoldOverlay } from '@/components/ui/SoldOverlay';
import {
  getListingCoverUri,
  getPrimaryMedia,
  resolveListingMediaAspectRatio,
  DEFAULT_LISTING_MEDIA_ASPECT_RATIO,
  isVideoUri,
  isUsableUri,
  getCategoryFocalPoint,
} from '@/lib/utils/media';
import { listingTileAlt } from '@/lib/utils/listingAlt';
import { TileVideo } from './TileVideo';
import { TileQuickActions } from './TileQuickActions';
import { TileMetadata } from './TileMetadata';

export interface ProductTileProps {
  item: DiscoveryListingSummary;
  /** Reserve the frame — from server media metadata or measured fallback. */
  aspectRatio?: number;
  visualOnly?: boolean;
  priority?: boolean;
}

/**
 * Memoized — the grid's hottest leaf. A toast, a save elsewhere in the
 * feed, or a sibling's hover state re-renders the grid container; the
 * tile's props (item reference + primitives) don't change, so the tile
 * skips its media + metadata render. Requires callers to keep `item`
 * references stable (feed units are memoized upstream) and callbacks
 * already live in stores, not props.
 */
function ProductTileImpl({
  item,
  aspectRatio,
  visualOnly,
  priority,
}: ProductTileProps) {
  const usableImages = item.images.filter(isUsableUri);
  const cover = getListingCoverUri(item.images);
  const primaryMedia = getPrimaryMedia(item);

  /** A video cover renders a real <video> — autoplay grammar lives in
   *  TileVideo; a non-cover video just earns the play badge. */
  const coverIsVideo = isVideoUri(cover);
  const hasVideo = usableImages.some(isVideoUri);
  const ratio =
    aspectRatio ??
    resolveListingMediaAspectRatio(item) ??
    DEFAULT_LISTING_MEDIA_ASPECT_RATIO;

  const isPaused = item.status === 'paused';
  /** Desktop hover crossfade: a second still image swaps in; video
   *  covers and single-image tiles keep the plain zoom instead. */
  const altImage = coverIsVideo
    ? undefined
    : usableImages.find((u) => u !== cover && !isVideoUri(u));

  /** Row-generated accessible name (Vinted grammar, lib/utils/listingAlt)
   *  shared by the media alt, the video label, and the stretched link. */
  const tileLabel = listingTileAlt(item);

  return (
    <article
      className={`group relative pressable ${item.isSold ? 'opacity-70' : ''}`}
    >
      <div className="relative overflow-hidden rounded-lg bg-surface-alt">
        {coverIsVideo ? (
          <TileVideo src={cover} label={tileLabel} aspectRatio={ratio} />
        ) : (
          <AppImage
            src={cover}
            alt={tileLabel}
            aspectRatio={ratio}
            focalPoint={
              primaryMedia?.focalPoint ?? getCategoryFocalPoint(item.category)
            }
            blurDataURL={primaryMedia?.lqip ?? null}
            priority={priority}
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
            className={altImage ? '' : 'media-zoom'}
          />
        )}
        {altImage ? (
          <div aria-hidden className="tile-alt pointer-events-none absolute inset-0">
            <AppImage
              src={altImage}
              alt=""
              fill
              focalPoint={primaryMedia?.focalPoint ?? getCategoryFocalPoint(item.category)}
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
            />
          </div>
        ) : null}

        {/* Sold — scrim + centered label. Paused — the same status
            grammar at badge weight: a small on-media chip, no scrim, so
            the tile stays browsable without reading as purchasable. */}
        {item.isSold ? (
          <SoldOverlay />
        ) : isPaused ? (
          <MediaBadge className="absolute left-2 top-2">Paused</MediaBadge>
        ) : null}

        {/* Non-cover video badge — top-left so it never collides with
            the heart. Video covers own their badge inside TileVideo —
            it's suppressed while the clip is actually playing. */}
        {!coverIsVideo && hasVideo ? (
          <MediaBadge icon="play" className="absolute left-2 top-2" aria-label="Has video" />
        ) : null}

        {/* Quick actions — 44px hit areas, glyph scrim, no chrome circles. */}
        <TileQuickActions item={item} />
      </div>

      {/* Info — metadata budget: disclosure → brand → title → size·condition → price + was/free delivery */}
      {!visualOnly ? <TileMetadata item={item} /> : null}

      {/* Stretched link — the whole tile navigates; actions sit above it.
          Same generated name as the media alt so screen readers announce
          one consistent label for the tile. */}
      <Link
        href={`/item/${item.id}`}
        className="absolute inset-0 z-[1] rounded-lg"
        aria-label={tileLabel}
      />
    </article>
  );
}

export const ProductTile = memo(ProductTileImpl);
