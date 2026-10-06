'use client';

import { AppImage } from '@/components/ui/AppImage';
import { Rail } from '@/components/ui/Rail';
import type { Listing } from '@/lib/contracts/domain';
import type { ManagedListingRow } from '@/components/seller/listingManagementModel';

interface ListingManageMediaRailProps {
  listing: Listing;
  status: ManagedListingRow['status'] | null;
}

export function ListingManageMediaRail({ listing, status }: ListingManageMediaRailProps) {
  if (!listing.images.length) return null;

  return (
    /* li → div: the shared Rail renders role="list" on a plain
       scroller, so each photo carries the role explicitly. */
    <Rail
      label="Listing photos"
      count={listing.images.length}
      scrollerClassName="mt-6 gap-2 pb-1 lg:mt-0"
    >
      {listing.images.map((uri, i) => (
        <div key={uri} role="listitem" className="relative h-36 w-28 shrink-0">
          <AppImage
            src={uri}
            alt={`${listing.title} photo ${i + 1}`}
            fill
            sizes="112px"
            className="rounded-md"
          />
          {status === 'sold' || status === 'paused' ? (
            <span className="absolute inset-0 bg-overlay/30" />
          ) : null}
        </div>
      ))}
    </Rail>
  );
}
