'use client';

/**
 * WithdrawConfirmCard — explicit withdrawal confirmation view.
 * Shows requested amount, receive line, destination bank/Stripe account,
 * and payout review disclosure. No fee LINE: the fee is stated by the
 * server on the request response and rendered on the receipt
 * (WithdrawSuccessReceipt) — a client-side fee constant here would
 * silently lie on a money confirmation the day the server starts charging.
 * The "You receive" line is derived from fee state
 * (resolveWithdrawReceiveLabel): a stated non-zero fee renders the net, so
 * the full-amount claim cannot outlive the fee.
 */

import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { formatPrice } from '@/lib/utils/format';
import { ConvertSummaryRow } from '../ConvertSummaryRow';
import {
  destinationLabel,
  resolveWithdrawReceiveLabel,
  WITHDRAWAL_REVIEW_LABEL,
  type PayoutDestination,
} from './withdrawViewModel';

interface WithdrawConfirmCardProps {
  numericAmount: number;
  selected: PayoutDestination;
  /** The fee stated against this request, when one has been stated. Null /
   *  absent = none stated (the rail charges none today). */
  statedFeeGbp?: number | null;
  onExecute: () => void;
  onBack: () => void;
}

export function WithdrawConfirmCard({
  numericAmount,
  selected,
  statedFeeGbp = null,
  onExecute,
  onBack,
}: WithdrawConfirmCardProps) {
  const amountLabel = formatPrice(numericAmount, 'GBP');
  const receiveLabel = resolveWithdrawReceiveLabel(
    amountLabel,
    numericAmount,
    statedFeeGbp,
    (value) => formatPrice(value, 'GBP'),
  );

  return (
    <div className="mx-auto w-full max-w-compact pb-16 lg:max-w-column">
      <div className="flex items-center gap-1 px-2 pt-1 sm:px-4">
        <IconButton name="back" aria-label="Back to edit" onClick={onBack} />
        <h1 className="text-screen-title text-text-primary">Confirm withdrawal</h1>
      </div>

      <section aria-label="Withdrawal summary" className="mt-8 px-4 sm:px-6">
        <ConvertSummaryRow label="Amount" value={amountLabel} />
        <ConvertSummaryRow label="You receive" value={receiveLabel} total />
        <ConvertSummaryRow label="Destination" value={destinationLabel(selected)} />
        <ConvertSummaryRow label="Payout review" value={WITHDRAWAL_REVIEW_LABEL} />
      </section>

      <p className="mt-6 flex items-start gap-1.5 px-4 text-caption text-text-muted sm:px-6">
        <Icon name="lock" size={14} className="mt-0.5 shrink-0" />
        Withdrawals are processed from completed sale proceeds. This action cannot be undone.
      </p>

      <div className="mt-8 flex flex-col gap-2 px-4 sm:px-6">
        <Button variant="primary" size="lg" fullWidth onClick={onExecute}>
          Confirm withdrawal
        </Button>
        <Button variant="outline" size="md" fullWidth onClick={onBack}>
          Back to edit
        </Button>
      </div>
    </div>
  );
}
