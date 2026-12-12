'use client';

/**
 * OrderTimeline — ordered → paid → shipped → delivered milestone trail.
 * Completed milestones get a quiet check; the newest completed state is the
 * highlighted one (filled node, stronger label); future milestones stay
 * muted with an honest pending caption. Cancelled/refunded orders and
 * carrier failures render a single honest banner instead of a fake
 * timeline.
 */

import type { CommerceOrder } from '@/lib/contracts/domain';
import { Icon } from '@/components/ui/Icon';
import { Notice } from '@/components/ui/Notice';
import type { OrderDetailInfo } from '@/lib/data/fixtures-commerce';
import { formatDate } from '@/lib/utils/format';
import {
  isCarrierFailureStatus,
  isCancelledStatus,
  normaliseOrderStatus,
  CARRIER_FAILURE_STATUSES,
  COMPLETED_STATUSES,
  IN_TRANSIT_STATUSES,
  PRE_DISPATCH_ALIASES,
} from './orderCapabilities';

const STEPS = ['ordered', 'paid', 'shipped', 'delivered'] as const;
type StepKey = (typeof STEPS)[number];

const FALLBACK_LABEL: Record<StepKey, string> = {
  ordered: 'Order placed',
  paid: 'Paid',
  shipped: 'Shipped',
  delivered: 'Delivered',
};

const PENDING_CAPTION: Record<StepKey, string> = {
  ordered: 'Processing',
  paid: 'Awaiting payment',
  shipped: 'Awaiting dispatch',
  delivered: 'After dispatch',
};

/**
 * Statuses where each milestone is genuinely reached. The membership comes from
 * the shared order vocabulary rather than a list of spellings kept here: this
 * file used to write 'shipped'/'in transit'/'out for delivery' out twice, which
 * is exactly where a vocabulary change would land on one side only.
 */
const PAID_REACHED = new Set([
  'paid',
  ...PRE_DISPATCH_ALIASES,
  ...IN_TRANSIT_STATUSES,
  ...COMPLETED_STATUSES,
  ...CARRIER_FAILURE_STATUSES,
]);
const SHIPPED_REACHED = new Set([
  ...IN_TRANSIT_STATUSES,
  ...COMPLETED_STATUSES,
  ...CARRIER_FAILURE_STATUSES,
]);
const DELIVERED_REACHED = new Set([...COMPLETED_STATUSES]);

export function OrderTimeline({ order, detail }: { order: CommerceOrder; detail: OrderDetailInfo }) {
  if (isCancelledStatus(order.status)) {
    const key = normaliseOrderStatus(order.status);
    return (
      <Notice tone="danger" icon="alert" role="status">
        <span className="text-body">
          {key === 'refunded'
            ? 'This order was refunded.'
            : key === 'refunding'
              ? 'A refund is in progress for this order.'
              : 'This order was cancelled.'}
        </span>
      </Notice>
    );
  }

  if (isCarrierFailureStatus(order.status)) {
    return (
      <Notice tone="danger" icon="warning" role="status">
        <span className="text-body">
          {normaliseOrderStatus(order.status) === 'returned'
            ? 'The parcel was returned to the seller.'
            : 'Delivery was attempted but failed.'}
        </span>
      </Notice>
    );
  }

  const key = normaliseOrderStatus(order.status);
  const reachedIndex = DELIVERED_REACHED.has(key)
    ? 3
    : SHIPPED_REACHED.has(key)
      ? 2
      : PAID_REACHED.has(key)
        ? 1
        : 0;

  // Milestone dates must be real evidence, not echoes: ordered stamps
  // createdAt and paid prefers the server's capture stamp (paidAt),
  // falling back to createdAt on older rows that never carried it.
  // Shipped/delivered only render a date when the contract carries a
  // real stamp (shippedAt/deliveredAt) or an authored timeline entry.
  // The derived detail fallback stamps createdAt on reached milestones —
  // an entry equal to createdAt on a post-ordered step is that echo, not
  // a real dispatch/delivery time, and renders without a date instead.
  const stampFor = (stepKey: StepKey, authored: string | null | undefined): string | null => {
    switch (stepKey) {
      case 'ordered':
        return order.createdAt;
      case 'paid':
        return order.paidAt ?? order.createdAt;
      case 'shipped':
        return order.shippedAt ?? (authored && authored !== order.createdAt ? authored : null);
      case 'delivered':
        return order.deliveredAt ?? (authored && authored !== order.createdAt ? authored : null);
    }
  };

  return (
    <ol className="flex flex-col">
      {STEPS.map((stepKey, i) => {
        const step = detail.timeline.find((s) => s.key === stepKey);
        const at = i <= reachedIndex ? stampFor(stepKey, step?.at) : null;
        const done = i <= reachedIndex;
        const current = done && i === reachedIndex;
        const isLast = i === STEPS.length - 1;
        return (
          <li key={stepKey} className="flex gap-3">
            <div className="flex w-5 flex-col items-center">
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                  current
                    ? 'bg-success text-scrim-text-primary'
                    : done
                      ? 'bg-success-subtle text-success-text'
                      : 'bg-surface-alt text-text-muted'
                }`}
              >
                {done ? <Icon name="check" size={12} /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
              </span>
              {!isLast ? (
                <span className={`w-px flex-1 ${i < reachedIndex ? 'bg-success' : 'bg-border'}`} aria-hidden />
              ) : null}
            </div>
            <div className={isLast ? '' : 'pb-6'}>
              <p
                className={`text-body ${
                  current
                    ? 'font-semibold text-text-primary'
                    : done
                      ? 'font-medium text-text-secondary'
                      : 'font-medium text-text-muted'
                }`}
              >
                {step?.label ?? FALLBACK_LABEL[stepKey]}
              </p>
              {at ? (
                <p className="text-caption text-text-secondary">{formatDate(at)}</p>
              ) : done ? (
                // Milestone reached, no recorded timestamp — the event is
                // true, the date is unknown and stays unstated.
                <p className="text-caption text-text-muted">Confirmed</p>
              ) : (
                <p className="text-caption text-text-muted">{PENDING_CAPTION[stepKey]}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
