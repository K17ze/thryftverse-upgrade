'use client';

import { useLocale } from '@/lib/i18n';
import { formatPrice, timeAgo } from '@/lib/utils/format';
import type { Listing } from '@/lib/contracts/domain';
import type { ManagedListingRow } from '@/components/seller/listingManagementModel';
import { statusBadge } from '@/components/seller/table/ListingStatusBadge';

interface ListingManageIdentityProps {
  listing: Listing;
  status: ManagedListingRow['status'] | null;
}

export function ListingManageIdentity({ listing, status }: ListingManageIdentityProps) {
  const { t } = useLocale();
  return (
    <div className="mt-4 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="clamp-2 text-section-title font-semibold text-text-primary">
          {listing.title}
        </h2>
        <p className="tnum mt-1 text-body text-text-secondary">
          {formatPrice(listing.price)}
          {listing.brand ? ` · ${listing.brand}` : ''}
          {listing.size ? ` · Size ${listing.size}` : ''}
        </p>
        {listing.createdAt ? (
          <p className="mt-1 text-meta text-text-muted">
            Listed {timeAgo(listing.createdAt)}
          </p>
        ) : null}
      </div>
      {/* The same badge the shelf's table renders, from the same status authority.
          Written out by hand it read every state that was not active, paused or
          draft as "Sold" — a listing queued for later, or held for review, claimed
          a sale on the page that manages it. No status, no badge (§11). */}
      {status ? statusBadge(t, status) : null}
    </div>
  );
}
