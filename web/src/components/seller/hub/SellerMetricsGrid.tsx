'use client';

import { FigureRow } from '@/components/ui/FigureRow';
import { MetricDelta } from '@/components/seller/MetricDelta';
import type { SellerOverview } from '@/lib/hooks/seller-queries';
import type { SellerPeriod, SellerMetric } from '@/lib/data/fixtures-seller';
import { formatCount } from '@/lib/utils/format';

interface SellerMetricsGridProps {
  overview: SellerOverview;
  period: SellerPeriod;
}

/** Quiet unit context for metrics whose denominator isn't self-evident —
 *  same inline grammar as the `· est.` marker. Conversion is orders per
 *  listing view, which reads small against raw view counts. */
const METRIC_CONTEXT: Partial<Record<SellerMetric['key'], string>> = {
  conversion: 'of listing views',
};

export function SellerMetricsGrid({ overview, period }: SellerMetricsGridProps) {
  return (
    <section aria-label="Performance metrics" className="mt-10">
      {/* Figures, not tiles. This grid used to be `grid gap-px bg-border-subtle`
          — a hairline drawn out of the gutter, which is what made five
          measurements look like one widget. */}
      <FigureRow
        ariaLabel="Performance metrics"
        columns={5}
        figures={overview.metrics.map((m: SellerMetric) => ({
          label: m.label,
          value: m.value,
          note: m.estimated
            ? '· est.'
            : METRIC_CONTEXT[m.key]
              ? `· ${METRIC_CONTEXT[m.key]}`
              : undefined,
          detail: <MetricDelta delta={m.delta} />,
        }))}
      />

      {/* The funnel the metrics report — same numbers, in order.
          Offers are real offer records; a failed live fetch is an
          honest "—", never an interpolated count. */}
      <p className="tnum mt-3 text-meta text-text-muted">
        <span className="font-semibold text-text-secondary">
          {period === '7d' ? '7-day' : period === '90d' ? '90-day' : '30-day'} funnel
        </span>
        {' — '}
        {formatCount(overview.funnel.views)} views ·{' '}
        {formatCount(overview.funnel.watchers)} watching ·{' '}
        {overview.funnel.offers != null
          ? `${formatCount(overview.funnel.offers)} offers`
          : '— offers'}{' '}
        · {formatCount(overview.funnel.orders)} sold
      </p>
      {overview.metrics.some((m: SellerMetric) => m.estimated) ? (
        <p className="mt-1.5 text-meta text-text-muted">
          Watchers is estimated from saves — demo telemetry, not a measured count.
        </p>
      ) : null}
    </section>
  );
}
