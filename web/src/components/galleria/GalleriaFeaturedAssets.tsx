'use client';

/**
 * GalleriaFeaturedAssets — spotlight on individual collectable pieces.
 * Mobile GalleriaFeaturedAssetCard grammar: provenance line → title →
 * valuation, with an editor's note. Each card routes to /item/[id].
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { SoldOverlay } from '@/components/ui/SoldOverlay';
import { formatPrice } from '@/lib/utils/format';
import { getListingCoverUri, getPrimaryMedia } from '@/lib/utils/media';
import type { Listing } from '@/lib/contracts/domain';
import type { GalleriaFeaturedAsset } from '@/lib/data/fixtures-media';

export interface ResolvedGalleriaAsset extends GalleriaFeaturedAsset {
  listing: Listing;
}

interface GalleriaFeaturedAssetsProps {
  assets: ResolvedGalleriaAsset[];
}

function AssetCard({ asset }: { asset: ResolvedGalleriaAsset }) {
  const { listing } = asset;
  const primaryMedia = getPrimaryMedia(listing);

  return (
    <article className="group relative">
      <div className="relative w-full overflow-hidden rounded-lg">
        <AppImage
          src={getListingCoverUri(listing.images)}
          alt={listing.title}
          fill
          focalPoint={primaryMedia?.focalPoint}
          className="aspect-product h-full w-full"
          sizes="(max-width: 768px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, 224px"
        />
        {listing.isSold ? <SoldOverlay /> : null}
      </div>

      <div className="mt-3 flex flex-col gap-1 px-0.5">
        <p className="text-label text-text-muted">
          {asset.fromCollection}
        </p>
        {/* Same tiered tile grammar as ProductTile's TileMetadata (audit
            C2): the full item-title / price-list roles only from 1536px
            up. This grid goes 6-up at 1280, and the 1280–1535 slots are
            under 200px wide — an 18/20px pair there reads as shouted
            chrome over the media, which is the surface-budget rule the
            masonry feed applies at the same rung. Below 1536 the copy
            rests at body-large; eyebrow and note stay at micro/meta. */}
        <h3 className="clamp-1 min-[1536px]:text-item-title text-body-large text-text-primary">
          {listing.brand ? `${listing.brand} — ` : ''}
          {listing.title}
        </h3>
        <p className="clamp-2 text-meta text-text-secondary">{asset.note}</p>
        <p className="tnum mt-0.5 min-[1536px]:text-price-list text-body-large text-text-primary">
          {listing.isSold ? 'Sold' : formatPrice(listing.price)}
        </p>
      </div>

      {/* Stretched link — whole card routes to the PDP */}
      <Link
        href={`/item/${listing.id}`}
        className="absolute inset-0 z-[1] rounded-lg"
        aria-label={`${listing.brand ? `${listing.brand} — ` : ''}${listing.title}${
          listing.price != null ? `, ${formatPrice(listing.price)}` : ''
        }${listing.isSold ? ', Sold' : ''}`}
      />
    </article>
  );
}

export function GalleriaFeaturedAssets({ assets }: GalleriaFeaturedAssetsProps) {
  if (assets.length === 0) return null;
  return (
    <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-9 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
      {assets.map((asset) => (
        <AssetCard key={asset.listingId} asset={asset} />
      ))}
    </div>
  );
}
