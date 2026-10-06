'use client';

import { Icon } from '@/components/ui/Icon';
import type { SellerProgramme } from '@/lib/api/services/sellerHub';
import { formatPrice, timeAgo } from '@/lib/utils/format';

/**
 * SellerProgrammeCriteria — the performance programme's per-criterion
 * progress (threshold vs actual) plus the gap to the next tier. Renders
 * inside the "Seller standards" section in place of the raw metric list —
 * same numbers, progress semantics. Everything on the wire traces to
 * PROGRAM_CRITERIA in lib/sellerPerformance; no benefits are claimed here
 * because none are wired (visibility boosts are disabled server-side).
 */

/** Hours → the unit the metric reads best in: under a day stays hours. */
function fmtDuration(hours: number): string {
  if (hours < 24) return `${Math.round(hours)}h`;
  const days = hours / 24;
  return `${Number.isInteger(days) ? days : days.toFixed(1)} days`;
}

/** Rate (0-1) → percent; one decimal keeps actuals precise, thresholds whole. */
const fmtRate = (rate: number) => `${(rate * 100).toFixed(1)}%`;
const fmtRateThreshold = (rate: number) => `${Number((rate * 100).toFixed(1))}%`;

interface CriterionRow {
  key: string;
  label: string;
  met: boolean;
  actual: string;
  required: string;
}

/** Gap list to the next tier — only criteria the seller hasn't met yet. */
function nextTierGaps(programme: SellerProgramme): { label: string; gaps: string[] } | null {
  const m = programme.metrics;
  if (!m) return null;

  if (programme.tier === 'top_performer') return null;

  if (programme.tier === 'performer') {
    const t = programme.thresholds.topPerformer;
    const gaps: string[] = [];
    if (m.lifetimeOrders < t.lifetimeOrders) {
      gaps.push(`${t.lifetimeOrders - m.lifetimeOrders} more lifetime orders`);
    }
    if (m.averageShipTimeHours90d > t.maxShipTimeHours) {
      gaps.push(
        `dispatch within ${fmtDuration(t.maxShipTimeHours)} (avg ${fmtDuration(m.averageShipTimeHours90d)})`,
      );
    }
    if (m.cancellationRate90d > t.maxCancellationRate) {
      gaps.push(
        `cancellations under ${fmtRateThreshold(t.maxCancellationRate)} (now ${fmtRate(m.cancellationRate90d)})`,
      );
    }
    return { label: 'Top performer', gaps };
  }

  // standard → performer: the unmet base criteria, verbatim from the wire.
  const c = programme.criteria;
  const gaps: string[] = [];
  if (!c.lifetimeOrders.met) {
    gaps.push(`${c.lifetimeOrders.required - c.lifetimeOrders.value} more lifetime orders`);
  }
  if (!c.orders90d.met && !c.sales90d.met) {
    gaps.push(`${c.orders90d.required} orders or ${formatPrice(c.sales90d.required)} in 90 days`);
  }
  if (!c.shipTime90d.met) {
    gaps.push(`dispatch within ${fmtDuration(c.shipTime90d.requiredHours)}`);
  }
  if (!c.cancellationRate90d.met) {
    gaps.push(`cancellations under ${fmtRateThreshold(c.cancellationRate90d.maxRate)}`);
  }
  if (!c.returnCaseRate90d.met) {
    gaps.push(`return cases under ${fmtRateThreshold(c.returnCaseRate90d.maxRate)}`);
  }
  return { label: 'Performer', gaps };
}

export function SellerProgrammeCriteria({ programme }: { programme: SellerProgramme }) {
  const m = programme.metrics;

  if (!programme.measured || !m) {
    return (
      <p className="mt-3 text-body text-text-muted">
        Not enough completed orders yet — the programme measures your last
        90 days once your first sales settle.
      </p>
    );
  }

  const c = programme.criteria;
  const rows: CriterionRow[] = [
    {
      key: 'lifetimeOrders',
      label: 'Lifetime orders',
      met: c.lifetimeOrders.met,
      actual: m.lifetimeOrders.toLocaleString('en-GB'),
      required: `≥ ${c.lifetimeOrders.required}`,
    },
    {
      // The 90-day activity gate is an OR: enough orders OR enough sales.
      key: 'activity90d',
      label: '90-day activity',
      met: c.orders90d.met || c.sales90d.met,
      actual: `${m.orders90d} orders · ${formatPrice(m.sales90dGbp)}`,
      required: `${c.orders90d.required} orders or ${formatPrice(c.sales90d.required)}`,
    },
    {
      key: 'shipTime90d',
      label: 'Average dispatch',
      met: c.shipTime90d.met,
      actual: fmtDuration(m.averageShipTimeHours90d),
      required: `≤ ${fmtDuration(c.shipTime90d.requiredHours)}`,
    },
    {
      key: 'cancellationRate90d',
      label: 'Cancellation rate',
      met: c.cancellationRate90d.met,
      actual: fmtRate(m.cancellationRate90d),
      required: `≤ ${fmtRateThreshold(c.cancellationRate90d.maxRate)}`,
    },
    {
      key: 'returnCaseRate90d',
      label: 'Return-case rate',
      met: c.returnCaseRate90d.met,
      actual: fmtRate(m.returnCaseRate90d),
      required: `≤ ${fmtRateThreshold(c.returnCaseRate90d.maxRate)}`,
    },
  ];

  const next = nextTierGaps(programme);
  const measured = timeAgo(programme.evaluatedAt);

  return (
    <div className="mt-3">
      <p className="text-label text-text-muted">Programme criteria · rolling 90 days</p>
      <ul className="mt-2 divide-y divide-border-subtle border-y border-border-subtle">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 py-3">
            <span className="flex items-center gap-2 text-body text-text-secondary">
              <Icon
                name={r.met ? 'check' : 'warning'}
                size={14}
                className={r.met ? 'text-success-text' : 'text-warning-text'}
              />
              {r.label}
            </span>
            <span className="shrink-0 text-right">
              <span
                className={`tnum text-body-emphasis font-semibold ${
                  r.met ? 'text-text-primary' : 'text-warning-text'
                }`}
              >
                {r.actual}
              </span>
              <span className="block text-meta font-normal text-text-muted">
                {r.required}
              </span>
            </span>
          </li>
        ))}
      </ul>

      {next ? (
        next.gaps.length > 0 ? (
          <p className="mt-3 text-caption text-text-secondary">
            To reach {next.label}: {next.gaps.join(' · ')}
          </p>
        ) : null
      ) : (
        <p className="mt-3 text-caption text-text-secondary">
          Top performer is the highest tier — it re-measures daily on your
          rolling 90 days.
        </p>
      )}
      {measured ? (
        <p suppressHydrationWarning className="mt-1 text-meta text-text-muted">
          Measured {measured}
        </p>
      ) : null}
    </div>
  );
}
