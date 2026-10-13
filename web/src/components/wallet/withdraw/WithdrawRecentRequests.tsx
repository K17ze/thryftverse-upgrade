'use client';

/**
 * WithdrawRecentRequests — display recent payout requests and status badges.
 */

import { Icon } from '@/components/ui/Icon';
import { formatPrice } from '@/lib/utils/format';
import type { PayoutRequest } from '@/lib/data/fixtures';
import {
  formatRequestDate,
  resolvePayoutStatusConfig,
  STATUS_TEXT_CLASS,
} from './withdrawViewModel';

interface WithdrawRecentRequestsProps {
  recentRequests: PayoutRequest[];
  requestsError: boolean;
  onRefetchPayouts: () => void;
}

export function WithdrawRecentRequests({
  recentRequests,
  requestsError,
  onRefetchPayouts,
}: WithdrawRecentRequestsProps) {
  if (requestsError) {
    return (
      <section aria-label="Recent withdrawals" className="mt-10 px-4 sm:px-6">
        <h2 className="text-section-title font-semibold text-text-primary">
          Recent withdrawals
        </h2>
        <p className="mt-3 text-body text-text-muted">
          Withdrawal history couldn&rsquo;t be loaded.{' '}
          <button
            type="button"
            onClick={onRefetchPayouts}
            className="pressable font-medium text-text-secondary underline underline-offset-2 hover:text-text-primary"
          >
            Try again
          </button>
        </p>
      </section>
    );
  }

  if (recentRequests.length === 0) return null;

  return (
    <section aria-label="Recent withdrawals" className="mt-10 px-4 sm:px-6">
      <h2 className="text-section-title font-semibold text-text-primary">
        Recent withdrawals
      </h2>
      <ul className="mt-1 divide-y divide-border-subtle">
        {recentRequests.map((r) => {
          const cfg = resolvePayoutStatusConfig(r.status);
          return (
            <li key={r.id} className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="tnum text-body font-medium text-text-primary">
                  {formatPrice(r.amountGbp, r.currency)}
                </p>
                <p className="clamp-1 text-caption text-text-muted">
                  {r.destinationLabel} · {formatRequestDate(r.createdAt)}
                </p>
              </div>
              <p
                className={`flex shrink-0 items-center gap-1 text-caption font-medium ${
                  STATUS_TEXT_CLASS[cfg.badge]
                }`}
              >
                {cfg.pending ? (
                  <Icon name="clock" size={12} className="shrink-0" />
                ) : null}
                {cfg.label}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
