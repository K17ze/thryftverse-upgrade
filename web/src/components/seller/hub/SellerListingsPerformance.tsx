'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppImage } from '@/components/ui/AppImage';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  DataTable,
  type DataTableColumn,
  type DataTableSort,
} from '@/components/ui/DataTable';
import type { ListingPerformanceRow } from '@/lib/data/fixtures-seller';
import { formatCount, formatPrice } from '@/lib/utils/format';
import { getListingCoverUri } from '@/lib/utils/media';

export type SortKey = 'views' | 'price' | 'age';

interface SellerListingsPerformanceProps {
  performance: ListingPerformanceRow[];
  currency: string;
  /** Renders column-geometry skeleton rows and inerts the region —
   *  surfaces that gate loading above the table can leave it unset. */
  isLoading?: boolean;
}

export function SellerListingsPerformance({ performance, currency, isLoading = false }: SellerListingsPerformanceProps) {
  const router = useRouter();
  // Tri-state sort (MIND): rest → descending → ascending → rest; rest
  // renders the fixture order (oldest first), not a synthetic default.
  const [sort, setSort] = useState<DataTableSort | null>({ key: 'views', direction: 'desc' });

  const rows = useMemo(() => {
    if (!sort) return performance;
    const dir = sort.direction === 'desc' ? -1 : 1;
    return [...performance].sort((a, b) => {
      if (sort.key === 'views') return (a.views - b.views) * dir;
      if (sort.key === 'price') return (a.listing.price - b.listing.price) * dir;
      return (b.ageDays - a.ageDays) * dir;
    });
  }, [performance, sort]);

  // Below sm the sortable columns fold away, so the compact chip group
  // keeps every sort reachable — headers own the job from sm up, so the
  // two controls never share a viewport.
  const cycleSort = (key: SortKey) =>
    setSort((s) =>
      s?.key !== key
        ? { key, direction: 'desc' }
        : s.direction === 'desc'
          ? { key, direction: 'asc' }
          : null,
    );

  const columns: DataTableColumn<ListingPerformanceRow>[] = [
    {
      id: 'item',
      header: 'Item',
      rowHeader: true,
      // Flexible column — max-w-0 lets the clamped title truncate rather
      // than push the numeric columns off-canvas.
      className: 'max-w-0',
      skeleton: (
        <div className="flex items-center gap-3.5">
          <Skeleton className="h-14 w-14 rounded-md" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="mt-1.5 h-3 w-32" />
          </div>
        </div>
      ),
      cell: (row) => {
        const { listing } = row;
        const sold = listing.status === 'sold' || listing.isSold;
        const meta = [listing.brand, listing.size ? `Size ${listing.size}` : null]
          .filter(Boolean)
          .join(' · ');
        return (
          <div className="flex min-w-0 items-center gap-3.5">
            <Link href={`/item/${listing.id}`} className="pressable shrink-0" aria-label={`View ${listing.title}`}>
              <span className="relative block h-14 w-14 overflow-hidden rounded-md bg-surface-alt">
                <AppImage
                  src={getListingCoverUri(listing.images)}
                  alt={listing.title}
                  fill
                  sizes="56px"
                />
                {sold ? <span className="absolute inset-0 bg-overlay/40" /> : null}
              </span>
            </Link>
            <span className="min-w-0">
              <Link
                href={`/item/${listing.id}`}
                className="pressable clamp-1 block text-body-emphasis font-medium text-text-primary"
              >
                {listing.title}
              </Link>
              {/* Compact stats — every folded value stays reachable below
                  sm where the stat columns collapse away. */}
              <span className="tnum mt-0.5 block text-meta text-text-muted sm:hidden">
                {formatCount(row.views)} views · {formatCount(row.likes)} likes · {row.ageDays}d listed
              </span>
              {/* Item specifics from sm up — the same meta grammar the
                  management table's item column uses. */}
              {meta ? (
                <span className="mt-0.5 hidden clamp-1 text-meta text-text-muted sm:block">
                  {meta}
                </span>
              ) : null}
            </span>
          </div>
        );
      },
    },
    {
      id: 'views',
      header: 'Views',
      numeric: true,
      sortable: true,
      hideBelow: 'sm',
      className: 'w-16',
      skeleton: <Skeleton className="ml-auto h-4 w-10" />,
      cell: (row) => formatCount(row.views),
    },
    {
      id: 'likes',
      header: 'Likes',
      numeric: true,
      hideBelow: 'sm',
      className: 'w-16',
      skeleton: <Skeleton className="ml-auto h-4 w-10" />,
      cell: (row) => formatCount(row.likes),
    },
    {
      id: 'age',
      header: 'Listed',
      numeric: true,
      sortable: true,
      hideBelow: 'sm',
      className: 'w-16',
      skeleton: <Skeleton className="ml-auto h-4 w-8" />,
      cell: (row) => `${row.ageDays}d`,
    },
    {
      id: 'status',
      header: 'Status',
      className: 'w-20',
      skeleton: <Skeleton className="h-5 w-14 rounded-full" />,
      cell: (row) => {
        const sold = row.listing.status === 'sold' || row.listing.isSold;
        return <Badge variant={sold ? 'neutral' : 'success'}>{sold ? 'Sold' : 'Active'}</Badge>;
      },
    },
    {
      id: 'price',
      header: 'Price',
      numeric: true,
      sortable: true,
      className: 'w-20 lg:w-24',
      skeleton: <Skeleton className="ml-auto h-4 w-14" />,
      cell: (row) => (
        <span className="tnum text-body-emphasis font-semibold text-text-primary">
          {formatPrice(row.listing.price, currency)}
        </span>
      ),
    },
  ];

  return (
    <section aria-label="Listing performance" className="mt-10 scroll-mt-20" id="performance">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-section-title font-semibold text-text-primary">Your listings</h2>
        {/* Compact sort — the chip group stands in for the folded
            sortable headers below sm; the headers take over from sm. */}
        <div className="flex items-center gap-x-2 sm:hidden" role="group" aria-label="Sort listings">
          <span className="text-meta text-text-muted">Sort</span>
          {(['views', 'price', 'age'] as const).map((k, index) => (
            <React.Fragment key={k}>
              {index > 0 ? (
                <span aria-hidden className="h-3 w-px bg-border-subtle" />
              ) : null}
              <button
                type="button"
                onClick={() => cycleSort(k)}
                aria-pressed={sort?.key === k}
                className={`pressable relative text-meta capitalize after:absolute after:-inset-y-1 after:content-[""] ${
                  sort?.key === k
                    ? 'font-semibold text-text-primary'
                    : 'font-medium text-text-muted hover:text-text-primary'
                }`}
              >
                {k}
              </button>
            </React.Fragment>
          ))}
        </div>
      </div>

      {rows.length > 0 || isLoading ? (
        <DataTable
          ariaLabel="Your listings"
          columns={columns}
          rows={rows}
          rowKey={(row) => row.listing.id}
          sort={sort}
          onSortChange={setSort}
          isLoading={isLoading}
          skeletonRowCount={4}
          className="mt-3"
        />
      ) : (
        <EmptyState
          compact
          icon="inventory"
          title="Nothing listed yet"
          subtitle="Photograph a piece, set a price — your first listing takes minutes."
          actionLabel="List an item"
          onAction={() => router.push('/sell')}
        />
      )}
    </section>
  );
}
