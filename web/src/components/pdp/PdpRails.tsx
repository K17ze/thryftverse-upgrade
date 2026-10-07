'use client';

/**
 * PdpRails — "More from this seller" reads as a Depop closet preview:
 * the seller row (avatar, @username, rating, item count, quiet "Visit
 * shop" link) is the rail header, a horizontal ProductTile scroller the
 * shelf. It stays a bounded rail on purpose — the page's terminal
 * discovery moved to PdpRelatedWall, the recirculating masonry that now
 * carries the related set (the old "Similar X" rail converted into the
 * wall, so the basis-stated heading and the seed live there instead).
 */

import { useMemo } from 'react';
import Link from 'next/link';
import type { Listing } from '@/lib/contracts/domain';
import { mapListingToDiscoverySummary } from '@/lib/contracts/domain';
import { ProductTile } from '@/components/cards/ProductTile';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { PdpSectionTitle } from './PdpSectionTitle';
import { PdpRailScroller } from './PdpRailScroller';
import { useHydrated } from '@/lib/store/useStore';
import { useRecentlyViewed } from '@/lib/store/recentlyViewed';
import { formatCount } from '@/lib/utils/format';

interface PdpRailsProps {
  listing: Listing;
  sellerItems: Listing[];
  isLoading?: boolean;
  /** The seller-listings query failed — render the honest inline notice
   *  (mobile ItemDetailFooterNotices' recs-unavailable grammar) instead
   *  of silently omitting the closet rail. */
  hasError?: boolean;
  onRetry?: () => void;
}

export function PdpRails({
  listing,
  sellerItems,
  isLoading,
  hasError,
  onRetry,
}: PdpRailsProps) {
  const seller = listing.seller;
  const sellerUsername = seller?.username ?? null;

  // Visited treatment — the session's own viewed trail (persisted store,
  // hydration-gated like every persisted read) gives the rails' titles a
  // real "seen" state, the equivalent of :visited for tile links. The
  // recently-viewed rail itself stays undimmed — being seen is its
  // premise, not a signal.
  const hydrated = useHydrated();
  const viewedIds = useRecentlyViewed((s) => s.listingIds);
  const seen = useMemo(() => new Set(viewedIds), [viewedIds]);
  const tileClass = (id: string) =>
    `w-37.5 shrink-0 sm:w-45${
      hydrated && seen.has(id) ? ' [&_h3_span]:text-text-secondary' : ''
    }`;

  if (isLoading) {
    return (
      <div className="border-t border-border-subtle px-4 py-6 sm:px-6">
        <Skeleton className="mb-4 h-5 w-48" />
        <div className="flex gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="aspect-product w-40 shrink-0 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Fetch failure — an honest inline notice with retry, not a
          silently missing rail. */}
      {hasError && sellerItems.length === 0 ? (
        <div className="border-t border-border-subtle px-4 py-6 sm:px-6">
          <p className="flex items-center gap-1.5 text-caption text-text-secondary" role="status">
            <Icon name="alert" size={14} className="shrink-0 text-warning-text" />
            The seller&apos;s other items couldn&apos;t be loaded.
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="pressable ml-1 font-semibold text-text-secondary underline underline-offset-2 hover:text-text-primary"
              >
                Try again
              </button>
            ) : null}
          </p>
        </div>
      ) : null}

      {sellerItems.length > 0 ? (
        <section className="border-t border-border-subtle py-6" aria-labelledby="pdp-seller-rail">
          {sellerUsername ? (
            /* Closet preview — the seller row is the heading. */
            <div className="mb-4 flex items-center gap-3 px-4 sm:px-6">
              <Avatar src={seller?.avatar} name={sellerUsername} size={36} />
              <h2 id="pdp-seller-rail" className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-body-emphasis font-semibold text-text-primary">
                  <span className="clamp-1">@{sellerUsername}</span>
                  {seller?.verified ? (
                    <Icon name="verified" size={14} className="shrink-0 text-commerce-trust" />
                  ) : null}
                </span>
                <span className="mt-0.5 flex items-center gap-1 text-meta font-normal text-text-secondary">
                  {typeof seller?.rating === 'number' ? (
                    <>
                      <Icon name="star" filled size={12} className="shrink-0 text-rating-star" />
                      <span className="tnum">{seller.rating.toFixed(1)}</span>
                      {seller.reviewCount ? (
                        <span>· {formatCount(seller.reviewCount)} reviews</span>
                      ) : null}
                      <span aria-hidden>·</span>
                    </>
                  ) : null}
                  <span className="tnum">
                    {sellerItems.length} {sellerItems.length === 1 ? 'item' : 'items'}
                  </span>
                </span>
              </h2>
              <Link
                href={`/u/${sellerUsername}`}
                className="pressable shrink-0 rounded-md px-2 py-1.5 text-caption font-semibold text-text-secondary hover:text-text-primary"
                {...{ 'data-module-origin': 'pdp-seller-shop' }}
              >
                Visit shop
              </Link>
            </div>
          ) : (
            <PdpSectionTitle
              id="pdp-seller-rail"
              className="mb-4 px-4 sm:px-6"
            >
              More from this seller
            </PdpSectionTitle>
          )}
          <PdpRailScroller
            label={sellerUsername ? `More from @${sellerUsername}` : 'More from this seller'}
          >
            {sellerItems.map((item) => (
              <div key={item.id} role="listitem" className={tileClass(item.id)}>
                <ProductTile
                  item={mapListingToDiscoverySummary(item)}
                  sizes="(max-width: 640px) 150px, 180px"
                  moduleOrigin="pdp-more-from-seller"
                />
              </div>
            ))}
          </PdpRailScroller>
        </section>
      ) : null}
    </div>
  );
}
