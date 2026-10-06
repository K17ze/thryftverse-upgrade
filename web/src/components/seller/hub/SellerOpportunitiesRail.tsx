'use client';

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Rail } from '@/components/ui/Rail';
import type { SellerOpportunity } from '@/lib/hooks/seller-queries';
import { formatPrice } from '@/lib/utils/format';

interface SellerOpportunitiesRailProps {
  opportunities?: SellerOpportunity[] | null;
  currency: string;
}

export function SellerOpportunitiesRail({ opportunities, currency }: SellerOpportunitiesRailProps) {
  if (!opportunities || opportunities.length === 0) return null;

  return (
    <section aria-label="Views, no sales yet" className="mt-10">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-section-title font-semibold text-text-primary">
          Views, no sales yet
        </h2>
        <Link
          href="/seller-hub/listings"
          className="pressable text-caption font-semibold text-text-secondary hover:text-text-primary"
        >
          View all
        </Link>
      </div>
      {/* li → div: the shared Rail renders role="list" on a plain
          scroller, so each item carries the role explicitly. */}
      <Rail
        label="Views, no sales yet"
        count={opportunities.length}
        scrollerClassName="-mx-4 mt-3 gap-4 px-4 sm:-mx-6 sm:px-6"
      >
        {opportunities.map((o) => (
          <div key={o.listingId} role="listitem" className="w-28 shrink-0">
            <Link
              href={`/seller-hub/listings/${o.listingId}`}
              className="pressable group block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              /* WCAG 2.5.3 — the name leads with the exact visible text
                 (title + price + view count), then adds the "no sales"
                 context the tile implies. */
              aria-label={`${o.title} ${o.priceGbp != null ? `${formatPrice(o.priceGbp, currency)} · ` : ''}${o.views30d} views — in 30 days, no sales`}
            >
              {/* The frame clips the media-zoom edge — same grammar as
                  the other listing tiles. */}
              <div className="overflow-hidden rounded-md">
                <AppImage
                  src={o.imageUrl}
                  alt={o.title}
                  className="aspect-square rounded-md media-zoom"
                  sizes="112px"
                  fallbackIcon="tag"
                />
              </div>
              <span className="clamp-1 mt-2 block text-caption font-medium text-text-primary">
                {o.title}
              </span>
              <span className="tnum mt-0.5 block text-meta text-text-muted">
                {o.priceGbp != null
                  ? `${formatPrice(o.priceGbp, currency)} · `
                  : ''}
                {o.views30d} views
              </span>
            </Link>
          </div>
        ))}
      </Rail>
    </section>
  );
}
