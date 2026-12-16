/**
 * The auction card family's cover-media grammar — resolved once so every
 * card ships the identical placeholder treatment the discovery feed's
 * tiles already carry (HomeDiscoveryCard → MediaPreview → CachedImage):
 *
 *   - the authored focal point wins; the category heuristic is the honest
 *     fallback when the media row carries none — the feed's own rule,
 *     `primaryMedia?.focalPoint ?? getCategoryFocalPoint(...)`;
 *   - BlurHash is the placeholder; the 20px LQIP is the fallback only
 *     when no blurhash exists — the feed's
 *     `posterUri ?? (blurhash ? undefined : lqip)` precedence;
 *   - the rendition ladder serves image covers only — a video cover's
 *     `imageUrl` is already its poster still, and a video asset's ladder
 *     is HLS renditions, never a sized image source.
 *
 * A null/absent projection resolves to exactly the props the cards
 * shipped before the wire carried derivatives: category-anchored cover,
 * no placeholder, no ladder. Nothing is fabricated.
 */
import { getCategoryFocalPoint } from '../../utils/media';
import type { ListingMediaDerivative } from '../../contracts/listingMedia';
import type { AuctionCoverMedia } from '../../services/marketApi';

/** The CachedImage props this grammar contributes — `uri`, layout styles
 *  and `downscaleWidth` stay with each card, which owns its geometry. */
export interface AuctionCardMediaProps {
  blurhash?: string;
  previewUri?: string;
  focalPoint: { x: number; y: number };
  derivatives?: ListingMediaDerivative[];
}

export function resolveAuctionCardMediaProps(
  coverMedia: AuctionCoverMedia | null | undefined,
  category?: string | null,
): AuctionCardMediaProps {
  return {
    blurhash: coverMedia?.blurhash ?? undefined,
    // LQIP is the placeholder fallback, never a second placeholder beside
    // a blurhash — the feed tile's exact precedence.
    previewUri: coverMedia?.blurhash ? undefined : coverMedia?.lqip ?? undefined,
    focalPoint: coverMedia?.focalPoint ?? getCategoryFocalPoint(category),
    derivatives:
      coverMedia && coverMedia.kind !== 'video' && coverMedia.derivatives.length > 0
        ? coverMedia.derivatives
        : undefined,
  };
}