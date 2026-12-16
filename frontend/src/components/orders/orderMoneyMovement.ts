import type { OrderLedgerEntry } from '../../services/commerceApi';
import {
  resolveLedgerAmountTone,
  type LedgerAmountTone,
} from '../wallet/ledgerViewModels';

// View model for the order-detail "Money movement" section — the order's
// posted ledger legs (GET /orders/:orderId/ledger), rendered with the wallet
// ledger's row grammar.
//
// Why the wallet's resolvers and not the wallet's component: LedgerRow
// consumes WalletLedgerItem — wallet_ledger rows carrying a running balance,
// an asset and a settlement state. The order projection carries none of
// those; mapping one onto the other would fabricate fields. What is reused
// is the grammar's truthfulness mechanics through the shared resolvers — the
// amount tone's one gate (resolveLedgerAmountTone), an explicit sign, and no
// invented balance — inside the row container this screen's own
// TransactionBreakdown already owns.
//
// The events projection (GET /orders/:orderId/events) is deliberately NOT
// surfaced here. order_events is the platform's internal audit trail
// (payment_settlement, reservation/escrow sweeps, repricing, auto-feedback)
// — machine-source rows whose buyer-relevant facts this surface already
// states: the status header, the parcel-events tracking timeline, the escrow
// projection and the return case. A second feed of audit rows would restate
// those, and the money movement the reader asks about is itemized by the
// ledger projection above. Decision recorded 2026-12-16.

/** Display labels for the line types the backend can post for an order-keyed
 *  leg — the completeness contract, mirroring the wallet ledger's kind map:
 *
 *   - `buyer_charge`, `platform_commission_credit`, `postage_fee_credit` —
 *     postOrderPaymentLedger (backend index.ts, order_payment legs)
 *   - `seller_payable_release` — the escrow release (order_delivery legs)
 *   - `buyer_refund`, `platform_commission_reversal`, `postage_fee_reversal`,
 *     `seller_payable_recovery` — postCommerceOrderRefundLedgerReversal
 *     (refund legs)
 *
 *  Labels are accounting nouns in the wallet ledger's register (its
 *  LEDGER_KIND_META is the same shape and language). A leg this build has
 *  never seen is never dropped and never dressed up as a known type — it
 *  humanizes and renders neutral. */
export const ORDER_LEDGER_LINE_LABELS: Record<string, string> = {
  buyer_charge: 'Payment',
  platform_commission_credit: 'Platform fee',
  postage_fee_credit: 'Postage',
  seller_payable_release: 'Sale proceeds',
  buyer_refund: 'Refund',
  platform_commission_reversal: 'Fee reversal',
  postage_fee_reversal: 'Postage reversal',
  seller_payable_recovery: 'Refund recovery',
};

/** Fail-closed label for a line type with no copy: humanize the raw enum
 *  ('some_new_leg' → 'Some new leg') so the row stays truthful. */
export function humanizeOrderLedgerLineType(lineType: string): string {
  const humanized = lineType
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .join(' ');
  if (!humanized) return 'Ledger entry';
  return humanized.charAt(0).toUpperCase() + humanized.slice(1);
}

export function getOrderLedgerLineLabel(lineType: string): string {
  return ORDER_LEDGER_LINE_LABELS[lineType] ?? humanizeOrderLedgerLineType(lineType);
}

/**
 * The reader's own legs — the ones posted against an account they own. The
 * endpoint is participant-gated and returns every leg of the order, but a
 * buyer's money movement is their charge and their refund, and a seller's is
 * the release and any recovery: platform-side legs (fee credits and their
 * reversals) belong to the platform's book, not the reader's, and rendering
 * them would show one party the other's accounts. No viewer (or no
 * projection) selects nothing — the section then falls to its honest states.
 */
export function selectViewerLedgerEntries(
  entries: OrderLedgerEntry[] | null,
  viewerId: string | null | undefined,
): OrderLedgerEntry[] {
  if (!entries || !viewerId) return [];
  return entries.filter(
    (entry) =>
      entry.account?.ownerType === 'user' && entry.account?.ownerId === viewerId,
  );
}

/**
 * The tone the amount column renders in — through the wallet ledger's one
 * gate (resolveLedgerAmountTone), never a colour picked from the sign alone.
 *
 * The order projection states no settlement lifecycle: a leg is posted when
 * the money actually moved (capture, release, refund settlement), so every
 * row is settled and the gate resolves its settled default — a credit wears
 * success, a debit primary (a purchase is not a loss). A direction outside
 * the closed set lands on the neutral default, never an invented tone.
 */
export function resolveOrderLedgerAmountTone(
  direction: OrderLedgerEntry['direction'],
): LedgerAmountTone {
  return resolveLedgerAmountTone(
    null,
    direction === 'credit' ? 'successText' : 'textPrimary',
  );
}

/**
 * Whether the Money movement section mounts at all. The screen owns the
 * section's dividers, so the mount decision and the section's own states
 * read from this one predicate:
 *
 *   - no readable projection (loading, gated 403/404, failed first read) →
 *     absent — a section that could not read its legs renders nothing rather
 *     than movements it never saw;
 *   - the reader's own legs exist → rows;
 *   - the projection answered with nothing at all and the order is past
 *     creation → the honest empty line ("no money movements recorded");
 *   - the projection answered with nothing at all while the order still
 *     awaits payment → absent: before payment an empty projection restates
 *     what the hold notice already says;
 *   - the projection has legs but none of the reader's → absent: movements
 *     exist, they are simply not this reader's to itemize.
 */
export function orderMoneyMovementVisible(args: {
  entries: OrderLedgerEntry[] | null;
  viewerId: string | null | undefined;
  awaitingPayment: boolean;
}): boolean {
  const { entries, viewerId, awaitingPayment } = args;
  if (!entries) return false;
  if (selectViewerLedgerEntries(entries, viewerId).length > 0) return true;
  return entries.length === 0 && !awaitingPayment;
}