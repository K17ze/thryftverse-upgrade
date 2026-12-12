'use client';

/**
 * InventorySummaryStrip — mobile InventorySummaryRow parity. One flat
 * hairline strip of tnum counts (items / active / paused / sold / shelf
 * value); the counts are the filters' truth, so the strip is read-only.
 */

import { FigureRow } from '@/components/ui/FigureRow';
import { useLocale } from '@/lib/i18n';
import { formatPrice } from '@/lib/utils/format';
import type {
  ListingFilterBucket,
  ManagedListingRow,
} from './listingManagementModel';

interface InventorySummaryStripProps {
  rows: ManagedListingRow[];
}

export function InventorySummaryStrip({ rows }: InventorySummaryStripProps) {
  const { t } = useLocale();
  // Tallied by the buckets the shelf can actually filter to, so the strip and the
  // chips above it are the same count of the same thing. A queued or under-review
  // row is in `Items` — the only figure that can honestly hold it.
  const counts: Record<ListingFilterBucket, number> = {
    active: 0,
    paused: 0,
    sold: 0,
    draft: 0,
  };
  let value = 0;
  for (const r of rows) {
    if (r.status in counts) counts[r.status as ListingFilterBucket] += 1;
    // Shelf value counts what could still sell — sold rows are history.
    if (r.status === 'active' || r.status === 'paused') value += r.listing.price;
  }

  const cells: { label: string; value: string }[] = [
    { label: t('inventory.summary.items'), value: String(rows.length) },
    { label: t('inventory.summary.active'), value: String(counts.active) },
    { label: t('inventory.summary.paused'), value: String(counts.paused) },
    { label: t('inventory.summary.sold'), value: String(counts.sold) },
    { label: t('inventory.summary.value'), value: formatPrice(Math.round(value * 100) / 100) },
  ];

  return (
    <FigureRow
      ariaLabel="Inventory summary"
      columns={5}
      figures={cells}
    />
  );
}
