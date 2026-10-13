'use client';

/**
 * RevenueChart — the hub's dominant surface, drawn by the house column grammar.
 *
 * The reasoning lives in charts/ColumnChart.tsx: revenue lands in discrete days
 * with real zero-spikes, so columns are the truthful form, the amount axis has to
 * be readable without hovering every bar, a day with no sales is drawn rather
 * than omitted, and the reference line is the average of the very days being
 * plotted. This file is the seller-shaped adapter over that grammar — it decides
 * what a bucket means here (a day), what produced it (orders), and how a zero is
 * named ("no sales") — and nothing about how it is drawn.
 */

import { ColumnChart } from '@/components/charts/ColumnChart';
import type { SellerDailyPoint } from '@/lib/data/fixtures-seller';

const shortDate = (iso: string) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

const money = (v: number) =>
  new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: v % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(v);

export function RevenueChart({
  points,
  ariaLabel,
}: {
  points: SellerDailyPoint[];
  ariaLabel: string;
}) {
  return (
    <ColumnChart
      points={points.map((p) => ({
        label: shortDate(p.date),
        value: p.revenue,
        hint: `${p.orders} ${p.orders === 1 ? 'order' : 'orders'}`,
      }))}
      formatValue={money}
      axisPrefix="£"
      unitLabel="day"
      absenceLabel="no sales"
      emptyLabel="No revenue in this period"
      ariaLabel={ariaLabel}
    />
  );
}
