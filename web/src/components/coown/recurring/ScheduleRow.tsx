'use client';

/**
 * ScheduleRow — one recurring-buy schedule as a flat hairline row (the
 * OpenOrders grammar: stacked mobile block, aligned desktop grid, row
 * swaps to a confirm strip when cancel is armed). Cancel is a real
 * write, so it takes two taps; `onCancel` resolves when the API accepts.
 */

import { useState } from 'react';
import Link from 'next/link';
import { AssetThumb } from '@/components/coown/AssetThumb';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ClientTime } from '@/components/ui/ClientTime';
import type { CoOwnRecurringOrder } from '@/lib/api/services/coown';
import type { CoOwnAsset } from '@/lib/contracts/coown';
import { formatDate } from '@/lib/utils/format';
import { formatUnits, gbp } from '@/components/coown/format';

/** Shared by the row grid and the list's column-header strip in the view —
 *  one template so the two can never drift apart. */
export const SCHEDULE_GRID =
  'md:grid-cols-[minmax(0,1.6fr)_10rem_minmax(0,1fr)_6.5rem]';

const FREQUENCY_LABELS: Record<CoOwnRecurringOrder['frequency'], string> = {
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
};

const lastRunFormat = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

function capLabel(order: CoOwnRecurringOrder): string {
  return order.maxPriceGbpMinor != null
    ? `cap ${gbp(order.maxPriceGbpMinor / 100)}`
    : 'no cap';
}

export function ScheduleRow({
  order,
  asset,
  onCancel,
  cancelling,
}: {
  order: CoOwnRecurringOrder;
  asset: CoOwnAsset | undefined;
  /** Resolves when the ledger accepts the cancellation. */
  onCancel: (id: string) => void | Promise<void>;
  cancelling: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const title = asset?.title ?? 'Unknown market';
  const meta = `${formatUnits(order.unitsPerExecution)} units · ${
    FREQUENCY_LABELS[order.frequency] ?? order.frequency
  } · ${capLabel(order)}`;

  const confirm = () => {
    setBusy(true);
    Promise.resolve(onCancel(order.id)).finally(() => {
      setBusy(false);
      setConfirming(false);
    });
  };

  const confirmCopy =
    'Stop this schedule — no more runs will execute. Any run already submitted stays in your order ledger.';

  const lastRun = order.lastExecutionStatus ? (
    order.lastExecutionStatus === 'failed' ? (
      <span className="text-danger-text">Last run failed</span>
    ) : (
      <span>Last run executed</span>
    )
  ) : null;

  return (
    <li>
      {/* Mobile — stacked block; confirm actions inline */}
      <div className="py-4 md:hidden">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {asset ? (
              <AssetThumb src={asset.imageUrl} alt="" className="h-10 w-10 shrink-0" />
            ) : null}
            <div className="min-w-0">
              <Link
                href={`/co-own/${order.assetId}`}
                className="clamp-1 block text-body font-semibold text-text-primary hover:underline"
              >
                {title}
              </Link>
              <p className="mt-0.5 text-meta text-text-secondary tnum">{meta}</p>
            </div>
          </div>
          {order.active ? (
            confirming ? null : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirming(true)}
                disabled={cancelling}
              >
                Cancel
              </Button>
            )
          ) : (
            <Badge variant="neutral">Cancelled</Badge>
          )}
        </div>

        <p className="mt-2 text-meta text-text-secondary tnum">
          Next {formatDate(order.nextExecutionAt)} · {formatUnits(order.executionsCount)}{' '}
          {order.executionsCount === 1 ? 'run' : 'runs'} submitted
        </p>
        {order.lastExecutionAt ? (
          <p className="mt-1 text-meta text-text-muted tnum">
            {lastRun ? <>{lastRun}{' · '}</> : null}
            <ClientTime iso={order.lastExecutionAt} format={lastRunFormat} />
          </p>
        ) : null}
        {order.lastExecutionError ? (
          <p className="mt-1 text-meta text-danger-text">
            {order.lastExecutionError}
          </p>
        ) : null}
        {order.lastOrderId ? (
          <p className="mt-1 text-meta">
            <Link
              href={`/co-own/orders?order=${encodeURIComponent(order.lastOrderId)}`}
              className="text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
            >
              View order receipt
            </Link>
          </p>
        ) : null}

        {confirming ? (
          <div className="mt-3 flex flex-col gap-2.5">
            <p className="text-meta text-text-secondary">{confirmCopy}</p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="quiet"
                onClick={() => setConfirming(false)}
                disabled={busy}
              >
                Keep schedule
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={confirm}
                disabled={busy || cancelling}
              >
                {busy ? 'Cancelling…' : 'Cancel schedule'}
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Desktop — aligned grid; armed rows swap to a confirm strip */}
      {confirming && order.active ? (
        <div className="hidden items-center justify-between gap-4 border-l-2 border-danger-border px-1 py-3.5 md:flex">
          <p className="text-body text-text-secondary">{confirmCopy}</p>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              size="sm"
              variant="quiet"
              onClick={() => setConfirming(false)}
              disabled={busy}
            >
              Keep schedule
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={confirm}
              disabled={busy || cancelling}
            >
              {busy ? 'Cancelling…' : 'Cancel schedule'}
            </Button>
          </div>
        </div>
      ) : (
        <div className={`hidden items-center gap-4 px-1 py-3.5 md:grid ${SCHEDULE_GRID}`}>
          <div className="flex min-w-0 items-center gap-3">
            {asset ? (
              <AssetThumb src={asset.imageUrl} alt="" className="h-9 w-9 shrink-0" />
            ) : null}
            <div className="min-w-0">
              <Link
                href={`/co-own/${order.assetId}`}
                className="clamp-1 block text-body font-semibold text-text-primary hover:underline"
              >
                {title}
              </Link>
              <p className="mt-0.5 text-meta text-text-secondary tnum">{meta}</p>
            </div>
          </div>

          <p className="text-body text-text-secondary tnum">
            {formatDate(order.nextExecutionAt)}
          </p>

          <div className="min-w-0">
            <p className="text-body text-text-secondary tnum">
              {formatUnits(order.executionsCount)}{' '}
              {order.executionsCount === 1 ? 'run' : 'runs'}
            </p>
            {order.lastExecutionAt ? (
              <p className="mt-0.5 text-meta text-text-muted tnum">
                {lastRun ? <>{lastRun}{' · '}</> : null}
                <ClientTime iso={order.lastExecutionAt} format={lastRunFormat} />
              </p>
            ) : null}
            {order.lastExecutionError ? (
              <p className="mt-0.5 clamp-1 text-meta text-danger-text">
                {order.lastExecutionError}
              </p>
            ) : null}
            {order.lastOrderId ? (
              <p className="mt-0.5 text-meta">
                <Link
                  href={`/co-own/orders?order=${encodeURIComponent(order.lastOrderId)}`}
                  className="text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
                >
                  View order receipt
                </Link>
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2">
            {!order.active ? <Badge variant="neutral">Cancelled</Badge> : null}
            {order.active ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirming(true)}
                disabled={cancelling}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </li>
  );
}
