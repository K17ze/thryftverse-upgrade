'use client';

/**
 * OrderMoneyMovementSection — the order's posted money movement, itemized
 * for the reader (a buyer: their charge and any refund; a seller: the
 * release and any recovery). Flat canvas section in the grammar of the
 * purchase summary above it — hairline separators, one uppercase meta
 * label, no card, no badges (native OrderMoneyMovementSection parity).
 *
 * The amount discipline is the wallet ledger's: an explicit sign (a debit
 * renders "−£x" — Math.abs on the value alone would hide the direction),
 * tabular figures, and the tone from resolveOrderLedgerAmountClass, never
 * from the sign alone. The order legs carry no running balance, so no
 * balance line is rendered — an invented one would be a fabricated figure.
 *
 * Self-fetching (GET /orders/:orderId/ledger via useOrderLedger): the read
 * is participant-gated and `null` — a gated or failed read — renders
 * nothing; `items: []` is the honest empty projection and says so in words
 * instead of rendering a £0.00 total.
 */

import { useOrderLedger } from '@/lib/hooks/order-queries';
import { formatLedgerMoney } from '@/components/wallet/ledger/ledgerFormatting';
import { formatDate } from '@/lib/utils/format';
import {
  getOrderLedgerLineLabel,
  orderMoneyMovementVisible,
  resolveOrderLedgerAmountClass,
  selectViewerLedgerEntries,
} from './orderMoneyMovement';
import type { OrderLedgerEntry } from '../../../../packages/contracts/orders';

interface Props {
  orderId: string;
  /** The reader whose own legs are itemized (their buyer/seller accounts). */
  viewerId: string | null | undefined;
  /** True while the order still awaits payment ('created') — the one state
   *  where an empty projection restates what the hold notice already says. */
  awaitingPayment: boolean;
}

/** A money row is a record the reader quotes back — the date is part of it.
 *  A timestamp the read could not parse gets no date, never an invented
 *  one (the wallet ledger's undated-row rule; formatDate would otherwise
 *  print "Invalid Date"). */
function rowDateLabel(createdAt: string): string {
  if (!createdAt || Number.isNaN(new Date(createdAt).getTime())) return '';
  return formatDate(createdAt);
}

function LedgerLine({
  entry,
  amountText,
}: {
  entry: OrderLedgerEntry;
  amountText: string;
}) {
  const label = getOrderLedgerLineLabel(entry.lineType);
  const isCredit = entry.direction === 'credit';
  const dateLabel = rowDateLabel(entry.createdAt);

  // The spoken grammar is the wallet ledger row's: direction in words, the
  // signed amount as written, then the date.
  const accessibilityLabel = [
    label,
    `${isCredit ? 'credit' : 'debit'} ${amountText}`,
    dateLabel,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <li
      aria-label={accessibilityLabel}
      className="flex items-center justify-between gap-3 py-2"
    >
      <div className="min-w-0">
        <p className="truncate text-body text-text-primary">{label}</p>
        {dateLabel ? (
          <p className="mt-0.5 text-meta text-text-muted">{dateLabel}</p>
        ) : null}
      </div>
      {/* The amount is the row's money — tabular figures; the tone comes
          from the settled-row gate, the sign carries the direction. */}
      <p
        className={`tnum shrink-0 text-body font-semibold ${resolveOrderLedgerAmountClass(
          entry.direction,
        )}`}
      >
        {amountText}
      </p>
    </li>
  );
}

export function OrderMoneyMovementSection({
  orderId,
  viewerId,
  awaitingPayment,
}: Props) {
  const { data: entries } = useOrderLedger(orderId);

  // Nothing readable, or nothing of the reader's on an unpaid order: the
  // section is absent (orderMoneyMovementVisible owns the full rule).
  if (
    !orderMoneyMovementVisible({
      entries: entries ?? null,
      viewerId,
      awaitingPayment,
    })
  ) {
    return null;
  }

  const rows = entries ? selectViewerLedgerEntries(entries, viewerId) : [];

  return (
    <section aria-label="Money movement" className="border-b border-border-subtle py-4">
      <p className="mb-2 text-label text-text-muted">Money movement</p>
      {rows.length === 0 ? (
        // The projection answered with nothing at all. Say exactly that —
        // never a £0.00 total, which would read as a settled zero.
        <p className="text-caption text-text-muted">No money movements recorded.</p>
      ) : (
        <ul className="divide-y divide-border-subtle">
          {rows.map((entry) => {
            // Major units, always positive — the sign is carried by
            // `direction`, never folded into the amount. A debit renders
            // "−£x": the tone alone is never the direction.
            const sign = entry.direction === 'credit' ? '+' : '−';
            return (
              <LedgerLine
                key={entry.id}
                entry={entry}
                amountText={`${sign}${formatLedgerMoney(Math.abs(entry.amountGbp), 'GBP')}`}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}