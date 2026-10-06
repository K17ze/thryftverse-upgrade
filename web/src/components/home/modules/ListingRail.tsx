'use client';

/**
 * ListingRail — horizontal snap-scroll shelf of ProductTiles at a fixed
 * rail width on the shared Rail primitive (edge-fade scroll affordance).
 * The single pattern every home module shelf collapses to on mobile.
 */

import type { DiscoveryListingSummary } from '@/lib/contracts/domain';
import { ProductTile } from '@/components/cards/ProductTile';
import { Rail } from '@/components/ui/Rail';

interface ListingRailProps {
  items: DiscoveryListingSummary[];
  label: string;
  /** Discovery shelves opt into the seller chip on tiles; utility
   *  contexts (bag recovery, seller-owned lists) leave it off. */
  showSeller?: boolean;
}

export function ListingRail({ items, label, showSeller }: ListingRailProps) {
  if (items.length === 0) return null;
  return (
    <Rail label={label}>
      {items.map((item) => (
        <div
          key={item.id}
          role="listitem"
          className="w-45 shrink-0 snap-start sm:w-55"
        >
          <ProductTile item={item} showSeller={showSeller} />
        </div>
      ))}
    </Rail>
  );
}
