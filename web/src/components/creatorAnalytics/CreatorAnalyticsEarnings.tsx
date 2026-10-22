'use client';

import { Button } from '@/components/ui/Button';
import { parseApiError } from '@/lib/api/http';
import type { EarningsEntry, EarningsSummary } from '@/lib/api/services/creatorAnalytics';
import { formatPrice } from '@/lib/utils/format';
import { entryTypeLabel, MetricLine, SectionLabel } from './CreatorAnalyticsPrimitives';

interface CreatorAnalyticsEarningsProps {
  earnings: EarningsSummary | undefined;
  onPayout: () => void;
  isPayoutPending: boolean;
  isPayoutError: boolean;
  payoutError: unknown;
  isOffline: boolean;
}

export function CreatorAnalyticsEarnings({
  earnings,
  onPayout,
  isPayoutPending,
  isPayoutError,
  payoutError,
  isOffline,
}: CreatorAnalyticsEarningsProps) {
  if (!earnings) return null;

  // One line per state the earnings ledger can actually hold money in. There is
  // no 'Finalized' line because no writer in the backend produces that status -
  // a row that can only ever read zero is a figure a seller would misread as a
  // record. Paid and Refunds render only when the ledger holds the entries that
  // prove them, and Processing only while a bank payout is in flight.
  const lines: {
    key: string;
    label: string;
    amountMinor: number;
    emphasis?: boolean;
    danger?: boolean;
  }[] = [
    {
      key: 'available',
      label: 'Available',
      amountMinor: earnings.available.amountMinor,
      emphasis: true,
    },
    { key: 'estimated', label: 'Estimated', amountMinor: earnings.estimated.amountMinor },
  ];
  if (earnings.held.amountMinor > 0) {
    lines.push({ key: 'held', label: 'Processing', amountMinor: earnings.held.amountMinor });
  }
  if (earnings.paid.entryCount > 0) {
    lines.push({ key: 'paid', label: 'Paid', amountMinor: earnings.paid.amountMinor });
  }
  if (earnings.refundsClawedBack.entryCount > 0) {
    lines.push({
      key: 'refunds',
      label: 'Refunds',
      amountMinor: earnings.refundsClawedBack.amountMinor,
      danger: true,
    });
  }
  const canRequestPayout = earnings.available.amountMinor > 0;

  return (
    <section className="mt-8" aria-label="Earnings">
      <SectionLabel>Earnings</SectionLabel>
      <div className="mt-1">
        {lines.map((line, index) => (
          <MetricLine
            key={line.key}
            label={line.label}
            value={formatPrice(line.amountMinor / 100, earnings.currency)}
            emphasis={line.emphasis}
            danger={line.danger}
            last={
              index === lines.length - 1 &&
              !canRequestPayout &&
              earnings.recentEntries.length === 0
            }
          />
        ))}
      </div>

      {canRequestPayout ? (
        <div className="mt-4">
          <Button
            variant="primary"
            size="md"
            onClick={onPayout}
            disabled={isPayoutPending || isOffline}
          >
            {isPayoutPending ? 'Processing…' : 'Request payout'}
          </Button>
          {isPayoutError ? (
            <p className="mt-2 text-caption font-medium text-danger-text" role="alert">
              {parseApiError(payoutError, 'Payout failed. Please try again.').message}
            </p>
          ) : null}
        </div>
      ) : null}

      {earnings.recentEntries.length > 0 ? (
        <div className="mt-5">
          <p className="text-meta text-text-muted">Recent</p>
          <ul className="mt-1 divide-y divide-border-subtle border-b border-border-subtle">
            {earnings.recentEntries.slice(0, 5).map((entry: EarningsEntry) => (
              <li key={entry.id} className="flex items-baseline gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="text-body text-text-primary">
                    {entryTypeLabel(entry.entryType)}
                    {entry.status === 'held' ||
                    entry.status === 'reversed' ||
                    entry.status === 'pending' ? (
                      <span className="text-text-muted">
                        {entry.status === 'held'
                          ? ' · Processing'
                          : entry.status === 'pending'
                            ? ' · Pending'
                            : ' · Reversed'}
                      </span>
                    ) : null}
                  </span>
                  {entry.description ? (
                    <span className="clamp-1 mt-0.5 block text-meta text-text-muted">
                      {entry.description}
                    </span>
                  ) : null}
                </span>
                <span
                  className={`tnum shrink-0 text-body ${
                    entry.amountMinor < 0 ? 'text-danger-text' : 'text-text-primary'
                  }`}
                >
                  {formatPrice(entry.amountMinor / 100, entry.currency)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
