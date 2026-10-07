'use client';

/**
 * ProductTile — media-first tile: reserved aspect ratio, sold scrim,
 * on-media status via MediaBadge (Paused / video), Vinted-grammar heart
 * top-right (hover/focus-within reveal, permanent when wishlisted,
 * always visible on touch), hover crossfade to the second usable image
 * on desktop (single-image tiles keep the 3% media-zoom). Metadata budget:
 * disclosure → brand → title → size·condition → price + was/free
 * delivery. Seller lives on the PDP by default; discovery walls opt
 * into the Depop-grammar on-media seller chip via `showSeller` (avatar
 * + @handle, bottom-left, MediaBadge scrim treatment — never rendered
 * when the row carries no seller). Whole tile navigates via a
 * stretched link; action controls sit above it.
 * Decomposed into modular domain components (< 400 LOC standard):
 *  - TileVideo
 *  - TileQuickActions
 *  - TileMetadata
 */

import Link from 'next/link';
import { memo } from 'react';
import type { DiscoveryListingSummary } from '@/lib/contracts/domain';
import { useTransitionLink } from '@/lib/transitions';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { MediaBadge } from '@/components/ui/MediaBadge';
import { SoldOverlay } from '@/components/ui/SoldOverlay';
import {
  getListingCoverUri,
  getMediaRecordForUri,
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

/** Media `sizes` for a tile inside the shared masonry/result grids —
 *  one rung per useMasonryColumns breakpoint (2 → 3 → 4 → 5 → 6 cols) so
 *  the browser fetches the rendition that matches the real rendered
 *  width. Fixed-width rails override with their own slot size. */
export const PRODUCT_TILE_SIZES =
  '(max-width: 768px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, (max-width: 1536px) 20vw, 16vw';

export interface ProductTileProps {
  item: DiscoveryListingSummary;
  /** Reserve the frame — from server media metadata or measured fallback. */
  aspectRatio?: number;
  visualOnly?: boolean;
  priority?: boolean;
  /** Media `sizes` — defaults to the masonry column ladder; fixed-width
   *  rails pass their real slot width instead. */
  sizes?: string;
  /** Link-level module attribution (Depop moduleOrigin grammar) — stamped
   *  as `data-module-origin` on the tile's stretched link so rails can
   *  attribute their traffic without touching the destination URL. */
  moduleOrigin?: string;
  /** Opt-in seller presence (Depop signature): overlays a small authored
   *  chip on the media — 20px avatar + @handle + verified tick — using
   *  the MediaBadge scrim grammar. Only discovery walls pass this; the
   *  chip self-omits whenever the row carries no seller avatar. */
  showSeller?: boolean;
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
  sizes = PRODUCT_TILE_SIZES,
  moduleOrigin,
  showSeller = false,
}: ProductTileProps) {
  const transitionLink = useTransitionLink();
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
  /** Per-image record for the hover frame — its own dims, not the
   *  cover's. */
  const altMedia = altImage ? getMediaRecordForUri(item.media, altImage) : null;

  /** Seller chip — opt-in, bottom-left on the media. Gated on a usable
   *  avatar so the wall never fabricates identity: a null seller or a
   *  dead avatar URI renders nothing. The handle also joins the tile's
   *  accessible name below, so the chip itself can stay aria-hidden. */
  const seller = showSeller ? item.seller : null;
  const sellerHandle = seller?.username?.trim() || null;
  const showSellerChip = seller != null && isUsableUri(seller.avatar);

  /** Row-generated accessible name (Vinted grammar, lib/utils/listingAlt)
   *  shared by the media alt, the video label, and the stretched link.
   *  listingTileAlt doesn't carry the seller, so a rendered chip adds
   *  "by @handle" here instead of double-announcing itself. */
  const tileLabel =
    listingTileAlt(item) +
    (showSellerChip && sellerHandle ? `, by @${sellerHandle}` : '');

  return (
    <article
      className={`group relative pressable ${item.isSold ? 'opacity-70' : ''}`}
    >
      <div className="relative overflow-hidden rounded-xl bg-surface-alt">
        {coverIsVideo ? (
          <TileVideo src={cover} label={tileLabel} aspectRatio={ratio} />
        ) : (
          <AppImage
            src={cover}
            alt={tileLabel}
            aspectRatio={ratio}
            naturalWidth={primaryMedia?.width}
            naturalHeight={primaryMedia?.height}
            focalPoint={
              primaryMedia?.focalPoint ?? getCategoryFocalPoint(item.category)
            }
            blurDataURL={primaryMedia?.lqip ?? null}
            priority={priority}
            sizes={sizes}
            className={altImage ? '' : 'media-zoom'}
          />
        )}
        {altImage ? (
          <div aria-hidden className="tile-alt pointer-events-none absolute inset-0">
            <AppImage
              src={altImage}
              alt=""
              fill
              naturalWidth={altMedia?.width}
              naturalHeight={altMedia?.height}
              focalPoint={altMedia?.focalPoint ?? primaryMedia?.focalPoint ?? getCategoryFocalPoint(item.category)}
              sizes={sizes}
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

        {/* Seller chip — Depop's avatar-on-photo grammar at MediaBadge
            weight: the same h-6 / rounded-md / bg-overlay scrim fill the
            status badges use, tuned for an avatar row (pl-1 so the face
            sits nearly flush). Bottom-left because quick actions own
            bottom-right; the min() cap + truncate keeps even long
            handles clear of that 44px cluster on 2-col and wide tiles.
            Decorative — the stretched link already announces
            "by @handle"; pointer-events off so it can never sit between
            the press and the navigation. */}
        {showSellerChip ? (
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-2 start-2 inline-flex h-6 max-w-[min(62%,10rem)] items-center gap-1.5 rounded-md bg-overlay ps-1 pe-2 text-meta font-semibold text-scrim-text-primary"
          >
            <Avatar src={seller.avatar} name={seller.username} size={20} />
            {sellerHandle ? (
              <span className="truncate">@{sellerHandle}</span>
            ) : null}
            {seller.verified === true ? (
              <Icon name="verified" size={11} filled className="shrink-0" />
            ) : null}
          </span>
        ) : null}

        {/* Quick actions — 44px hit areas, glyph scrim, no chrome circles. */}
        <TileQuickActions item={item} />
      </div>

      {/* Info — metadata budget: disclosure → brand → title → size·condition → price + was/free delivery */}
      {!visualOnly ? <TileMetadata item={item} /> : null}

      {/* Stretched link — the whole tile navigates; actions sit above it.
          Same generated name as the media alt so screen readers announce
          one consistent label for the tile. The attribution attribute is
          spread (not written literally) because data-* props on a
          component aren't in Link's typed surface. */}
      <Link
        href={`/item/${item.id}`}
        onClick={(e) => transitionLink(e, `/item/${item.id}`)}
        className="absolute inset-0 z-[1] rounded-xl"
        aria-label={tileLabel}
        {...(moduleOrigin ? { 'data-module-origin': moduleOrigin } : null)}
      />
    </article>
  );
}

export const ProductTile = memo(ProductTileImpl);
