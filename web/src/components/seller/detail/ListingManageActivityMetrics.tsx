'use client';

import { FigureRow } from '@/components/ui/FigureRow';
import { formatCount } from '@/lib/utils/format';
import type { Listing } from '@/lib/contracts/domain';

interface ListingManageActivityMetricsProps {
  listing: Listing;
  stats?: {
    views: number;
    likes: number;
    watchers: number;
    offers: number;
  } | null;
}

export function ListingManageActivityMetrics({
  listing,
  stats,
}: ListingManageActivityMetricsProps) {
  return (
    <FigureRow
      ariaLabel="Buyer activity"
      columns={4}
      className="mt-5"
      figures={[
        { label: 'Views', value: stats ? formatCount(stats.views) : '—' },
        { label: 'Likes', value: formatCount(listing.likes) },
        { label: 'Watching', value: stats ? formatCount(stats.watchers) : '—' },
        {
          label: 'Offers',
          value: stats ? formatCount(stats.offers) : '—',
          href: `/offers?listing=${listing.id}`,
          hrefLabel: `Open the offers on this listing`,
        },
      ]}
    />
  );
}
