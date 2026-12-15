'use client';

/**
 * CheckoutTrustCluster — the trust facts about THIS order, rendered once,
 * inline under the payment row (port of native CheckoutTrustCluster).
 *
 * Every row here is a claim about this order, so every row is gated on
 * the fact that evidences it and the cluster renders nothing when it has
 * nothing to say (fail-closed, AGENTS.md §11/§37.5):
 *
 *  - Buyer protection — only when the order actually pays a protection
 *    fee (the ledger's own row is the evidence; a £0-fee order states
 *    no protection it did not charge for).
 *  - Secure payment — only when the selected tender settles through card
 *    credentials; a 1ZE-wallet tender presents no card, so the line is
 *    absent.
 *
 * The commit dock carries NO trust chrome (native CheckoutFooter
 * grammar): the dock is quiet cost rows → one dominant total → one
 * commit action. Printing these flags beside the buy action as well
 * duplicated every label in one viewport and grew the dock until the
 * total competed with its own footnotes.
 *
 * The returns window is deliberately absent: the web checkout holds no
 * frozen per-order returns evidence, and a cluster never prints a return
 * window it cannot evidence — the seller-policy snapshot block above the
 * terms carries the order's actual policy truth.
 */

import { Icon } from '@/components/ui/Icon';

interface CheckoutTrustClusterProps {
  /** The protection fee this order will actually pay — the row renders
   *  only when it is a real, non-zero charge. */
  protectionFee?: number;
  /** True only when the selected tender settles through card credentials.
   *  Defaults to false, so the row is absent unless a caller has proven it. */
  cardBackedTender?: boolean;
  /** The dispatch SLA in days the selected listings commit to — the row
   *  renders only when a real figure exists. */
  dispatchDays?: number | null;
}

export function CheckoutTrustCluster({
  protectionFee,
  cardBackedTender = false,
  dispatchDays,
}: CheckoutTrustClusterProps) {
  const showProtection = typeof protectionFee === 'number' && protectionFee > 0;
  const showPayment = cardBackedTender === true;
  const showDispatch = typeof dispatchDays === 'number' && dispatchDays > 0;

  if (!showProtection && !showPayment && !showDispatch) return null;

  return (
    <div role="text" className="mt-3 flex flex-col gap-1.5">
      {showProtection ? (
        <p className="flex items-start gap-2 text-caption text-text-secondary">
          <Icon
            name="shieldCheck"
            size={14}
            className="mt-0.5 shrink-0 text-success-text"
            aria-hidden
          />
          <span>
            <span className="font-semibold text-text-primary">Buyer protection</span>
            {' — '}your money is held until the item arrives as described, then released
            to the seller.
          </span>
        </p>
      ) : null}
      {showPayment ? (
        <p className="flex items-start gap-2 text-caption text-text-secondary">
          <Icon name="lock" size={14} className="mt-0.5 shrink-0 text-text-muted" aria-hidden />
          <span>
            <span className="font-semibold text-text-primary">Secure payment</span>
            {' — '}card details encrypted.
          </span>
        </p>
      ) : null}
      {showDispatch ? (
        <p className="flex items-start gap-2 text-caption text-text-secondary">
          <Icon name="clock" size={14} className="mt-0.5 shrink-0 text-text-muted" aria-hidden />
          <span>
            Dispatches within{' '}
            <span className="tnum font-semibold text-text-primary">{dispatchDays}</span>{' '}
            {dispatchDays === 1 ? 'day' : 'days'} of payment — tracking lands on your order.
          </span>
        </p>
      ) : null}
    </div>
  );
}