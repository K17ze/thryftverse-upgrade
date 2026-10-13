import React from 'react';
import type { SellerAnalyticsView } from '@/lib/hooks/seller-queries';
import { FigureRow } from '@/components/ui/FigureRow';
import { MetricDelta } from '@/components/seller/MetricDelta';
import { ColumnChart } from '@/components/charts/ColumnChart';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatCount, formatPrice } from '@/lib/utils/format';
import { SectionTitle, shortDate } from './SellerAnalyticsPrimitives';

export function SellerAnalyticsRevenueSection({ data }: { data: SellerAnalyticsView }) {
  return (
    <section aria-labelledby="analytics-revenue">
      <div className="flex items-baseline justify-between gap-3">
        <SectionTitle id="analytics-revenue">Revenue</SectionTitle>
        <span className="tnum flex items-baseline gap-2">
          <span className="text-price-list font-semibold text-text-primary">
            {formatPrice(data.revenueTotal)}
          </span>
          <MetricDelta delta={data.revenueDelta} />
        </span>
      </div>
      <div className="mt-4">
        {data.series.length ? (
          /* Daily revenue is the seller hub's own surface: the same column
           * grammar, not a smoothed curve through it. A line invents a sale
           * between two days, hides the days that earned nothing, and — with no
           * amount axis — gives the reader a shape they cannot read a number
           * off. Both surfaces are now drawn by ColumnChart, so the same data
           * cannot look two different ways in one product. */
          <ColumnChart
            points={data.series.map((p) => ({
              label: shortDate(p.date),
              value: p.revenue,
              hint: `${p.orders} ${p.orders === 1 ? 'order' : 'orders'}`,
            }))}
            formatValue={(v) => formatPrice(v)}
            axisPrefix="£"
            unitLabel="day"
            absenceLabel="no sales"
            emptyLabel="No revenue in this range"
            ariaLabel={`Daily revenue, ${shortDate(data.range.from)} to ${shortDate(data.range.to)}`}
          />
        ) : (
          <EmptyState
            compact
            icon="analytics"
            title="No sales in this range"
            subtitle="Revenue appears here once orders land in the window."
          />
        )}
      </div>
      <FigureRow
        ariaLabel="Revenue breakdown"
        columns={3}
        className="mt-5"
        figures={[
          { label: 'Orders', value: formatCount(data.ordersTotal) },
          { label: 'Avg sale', value: data.aov != null ? formatPrice(data.aov) : '—' },
          {
            label: 'View-to-sale',
            value: data.conversionPct != null ? `${data.conversionPct}%` : '—',
          },
        ]}
      />
    </section>
  );
}
