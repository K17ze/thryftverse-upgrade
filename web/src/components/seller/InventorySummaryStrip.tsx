'use client';

/**
 * InventorySummaryStrip — mobile InventorySummaryRow parity. One flat
 * hairline strip of tnum counts (items / active / paused / sold / shelf
 * value); the counts are the filters' truth, so the strip is read-only.
 */

import { FigureRow } from '@/components/ui/FigureRow';
import { formatPrice } from '@/lib/utils/format';
import type { ManagedListingRow } from './listingManagementModel';

interface InventorySummaryStripProps {
  rows: ManagedListingRow[];
}

export function InventorySummaryStrip({ rows }: InventorySummaryStripProps) {
  const counts = { active: 0, paused: 0, sold: 0, draft: 0, held: 0 };
  let value = 0;
  for (const r of rows) {
    counts[r.status] += 1;
    // Shelf value counts what could still sell — sold rows are history.
    if (r.status === 'active' || r.status === 'paused') value += r.listing.price;
  }

  const cells: { label: string; value: string }[] = [
    { label: 'Items', value: String(rows.length) },
    { label: 'Active', value: String(counts.active) },
    { label: 'Paused', value: String(counts.paused) },
    { label: 'Sold', value: String(counts.sold) },
    { label: 'Value', value: formatPrice(Math.round(value * 100) / 100) },
  ];

  return (
    <FigureRow
      ariaLabel="Inventory summary"
      columns={5}
      figures={cells}
    />
  );
}
