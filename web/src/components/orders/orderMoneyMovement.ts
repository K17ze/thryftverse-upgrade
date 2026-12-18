import type { OrderLedgerEntry } from '../../../../packages/contracts/orders';

// View model for the order-detail "Money movement" section — the order's
// posted ledger legs (GET /orders/:orderId/ledger), rendered with the
// wallet ledger's row grammar (explicit sign, tabular figures, no invented
// balance). Web mirror of frontend/src/components/orders/orderMoneyMovement.ts
// — same labels, same selection rule, same visibility predicate.
//
// Why the wallet's resolvers and not the wallet's component: the web wallet
// ledger row (LedgerList) consumes wallet_ledger rows carrying a running
// balance, an asset and a settlement state. The order projection carries
// none of those; mapping one onto the other would fabricate fields. What is
// reused is the grammar's truthfulness mechanics — the explicit sign, the
// settled-tone mapping, and no invented balance — inside the row container
// this surface's own sections already own.
//
// The events projection (GET /orders/:orderId/events) is deliberately NOT
// surfaced here. order_events is the platform's internal audit trail —
// machine-source rows whose buyer-relevant facts this surface already states
// elsewhere. Decision recorded natively 2026-12-16; inherited unchanged.

/** Display labels for the line types the backend can post for an order-keyed
 *  leg — the completeness contract, mirroring the native map and the wallet
 *  ledger's kind register:
 *
 *   - `buyer_charge`, `platform_commission_credit`, `postage_fee_credit` —
 *     the payment legs (order_payment)
 *   - `seller_payable_release` — the escrow release (order_delivery)
 *   - `buyer_refund`, `platform_commission_reversal`, `postage_fee_reversal`,
 *     `seller_payable_recovery` — the refund legs and their reversals
 *
 *  A leg this build has never seen is never dropped and never dressed up as
 *  a known type — it humanizes and renders neutral. */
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
 * The ink the amount column renders in. The order projection states no
 * settlement lifecycle: a leg is posted when the money actually moved
 * (capture, release, refund settlement), so every row is settled — a credit
 * wears the success ink, a debit the primary ink (a purchase is not a loss).
 * A direction outside the closed set lands on the neutral default, never an
 * invented tone. The sign carries the direction; the ink never does.
 */
export function resolveOrderLedgerAmountClass(
  direction: OrderLedgerEntry['direction'],
): string {
  if (direction === 'credit') return 'text-success-text';
  if (direction === 'debit') return 'text-text-primary';
  return 'text-text-secondary';
}

/**
 * Whether the Money movement section mounts at all. One predicate owns the
 * mount decision and the section's own states:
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