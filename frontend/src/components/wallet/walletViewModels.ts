import type { CoOwn1ZeBalance } from '../coown';
import { izeToUsd, formatUsd, groupedNumber } from '../../utils/currency';
import { namespaceT } from '../../i18n/i18n';
import { formatDeadlineDateTime } from '../../utils/dateFormat';

/**
 * Pure derivation/formatting view-models for the Wallet surface.
 * Extracted from WalletScreen — no behaviour change; every expression is
 * lifted verbatim so rendered copy and a11y strings are identical.
 */

/**
 * A 1ZE balance, grouped the way the reader groups numbers, at two decimals.
 *
 * This is the figure at the top of the Wallet screen and the number inside the "deposit pending" line. The
 * unit is written by the copy around it, so the function returns digits only - which is precisely what
 * `utils/currency.ts`'s `groupedNumber` exists for, and the same reason its own doc gives: a trading
 * ladder's column header already names the unit, and so does a balance row.
 *
 * Until now this function named `en-GB` inside its own call, while the USD line eleven lines below it in
 * the same file went through `formatUsd`. One file, two money lines, one of them owned. The practical
 * effect was that a reader on Deutsch saw their own balance as `1,234.56` when their language writes
 * `1.234,56`. 1ZE is this platform's unit and has no national convention to inherit - `readerLocale.ts`
 * decides its grouping - while the two decimals belong to this surface, which is why they stay an argument
 * here rather than a default in the module.
 */
export function formatWalletBalance(value: number): string {
  return groupedNumber(value, 2);
}

/** True when any non-available sub-balance is present — decides whether the
 *  flat breakdown section or the withdrawable-only row renders. */
export function hasWalletSubBalances(balance: CoOwn1ZeBalance): boolean {
  return (
    balance.reservedForOrders > 0 ||
    balance.redemptionInProgress > 0 ||
    balance.otherHolds > 0 ||
    balance.pendingDeposit > 0 ||
    balance.unsettledSaleProceeds > 0
  );
}

/** Pending-attention row shows only when real money is in flight
 *  (spec 17 viewport 1). */
export function hasPendingWalletAttention(balance: CoOwn1ZeBalance): boolean {
  return balance.pendingDeposit > 0 || balance.unsettledSaleProceeds > 0;
}

/** "X 1ZE deposit pending · Y 1ZE proceeds unsettled" summary line
 *  (spec 17 viewport 1).
 *
 *  The translator is resolved here, inside the function, rather than captured beside it: a
 *  module-level translator is evaluated when this file is first imported and then answers in
 *  whatever language that happened to be, so a person who changes the language in Settings
 *  would keep seeing the previous one until the app restarted. */
export function getPendingAttentionTitle(balance: CoOwn1ZeBalance): string {
  const t = namespaceT('commerce');
  return [
    balance.pendingDeposit > 0
      ? t('commerce:wallet.depositPending', { amount: formatWalletBalance(balance.pendingDeposit) })
      : null,
    balance.unsettledSaleProceeds > 0
      ? t('commerce:wallet.proceedsUnsettled', { amount: formatWalletBalance(balance.unsettledSaleProceeds) })
      : null,
  ].filter(Boolean).join(' · ');
}

/** At-par USD equivalent for the spendable hero.
 *  1 1ZE = $1.00 USD — always, at par. Shown as the honest USD value. */
export function getUsdParityLabel(available: number): string | undefined {
  return available > 0 ? formatUsd(izeToUsd(available)) : undefined;
}

/** How loudly a hold line is said. Maps to the surface's existing palette:
 *  neutral for an ordinary state on its way, warning for a state the seller
 *  should notice, alarm for money held by something that went wrong. */
export type SellerEarningsHoldTone = 'neutral' | 'warning' | 'alarm';

/** The facts the seller-earnings read states about one held amount. */
export interface SellerEarningsHoldFacts {
  holdReason?: string | null;
  releaseWindowClosed?: boolean | null;
  releaseScheduledAt?: string | null;
}

/**
 * The line that says why one sale's proceeds are not yet the seller's to
 * withdraw — built only from what the server stated about that amount.
 *
 * What it replaces was a judgement made on the phone. The screen read
 * `orderStatus`, compared `releaseScheduledAt` against `Date.now()`, and turned a
 * negative number of days into "Releasing soon", so an amount whose
 * buyer-protection window had already closed and an amount whose window was three
 * weeks away read the same. Two more branches keyed on `disputed` and
 * `under_review`: neither value exists in `orders_status_check` (migration 313:
 * created, paid, shipped, delivered, completed, cancelled, refunded, refunding,
 * delivery_failed, returned), and none of `cancelled`/`refunded`/`returned` is in
 * the pending set this read selects — the screen carried wording for states it
 * could never be shown while the one judgement it did make, whether a window had
 * ended, it made from a clock that has no authority over escrow.
 *
 * The reference shape worth copying states the hold instead of inferring it.
 * Depop carries `isOnHold` and `onHoldReason` on the money objects themselves —
 * the payout (`com/depop/gn9.java:40`), the sale (`com/depop/hn9.java:28`), the
 * receipt (`com/depop/tcm.java:36`), the presentation model
 * (`com/depop/xvo.java:46`) — and its mapper (`com/depop/dz5.java:30-64`) takes
 * the flag from the payout, falls back to the sale, produces a reason ONLY when
 * something says the money is on hold, resolves that reason string against the
 * wire values of the `z1l` enum (`awaiting_delivery`, `dispute_raised`,
 * `awaiting_payment_setup`) and lands on `z1l.UNKNOWN` when nothing matches; then
 * `:75-107` formats the server's own `arrivalDate`/`availableOn` strings with no
 * arithmetic against a device anywhere. A hold is a stated fact with a stated
 * reason, and an unknown reason is an admitted value rather than a guess.
 *
 * So this function maps stated facts to a line. It never infers a reason from an
 * order status, never decides that a window has passed, and never says an amount
 * is still held when the authority that holds it says the window has ended — that
 * outranks the reason, because "the window is open" is the stronger claim of the
 * two. A reason this build does not know — a backend that changes its vocabulary
 * tomorrow — lands on the plain "on hold" line with the amount still shown: no
 * invented cause, nothing dropped.
 */
export function resolveSellerEarningsHoldLine(
  facts: SellerEarningsHoldFacts,
): { text: string; tone: SellerEarningsHoldTone } {
  const t = namespaceT('commerce');
  const reason = typeof facts.holdReason === 'string' ? facts.holdReason : '';
  const windowClosed = facts.releaseWindowClosed === true;

  if (windowClosed) {
    return { text: t('commerce:wallet.earnings.releaseDue'), tone: 'neutral' };
  }

  switch (reason) {
    case 'awaiting_delivery':
      return { text: t('commerce:wallet.earnings.awaitingDelivery'), tone: 'neutral' };
    case 'delivery_exception':
      return { text: t('commerce:wallet.earnings.deliveryException'), tone: 'alarm' };
    case 'protection_window': {
      const date = typeof facts.releaseScheduledAt === 'string' && facts.releaseScheduledAt
        ? formatDeadlineDateTime(facts.releaseScheduledAt)
        : '';
      // A window with no date in it is not a window this surface can promise.
      if (!date) return { text: t('commerce:wallet.earnings.onHold'), tone: 'warning' };
      return { text: t('commerce:wallet.earnings.heldUntil', { date }), tone: 'neutral' };
    }
    case 'release_due':
      return { text: t('commerce:wallet.earnings.releaseDue'), tone: 'neutral' };
    case 'release_not_scheduled':
      return { text: t('commerce:wallet.earnings.releaseNotScheduled'), tone: 'warning' };
    default:
      return { text: t('commerce:wallet.earnings.onHold'), tone: 'warning' };
  }
}

/** The label for the amount held by a delivery exception — its own figure on the
 *  surface, never added to the pending total it sits beside. */
export function getSellerEarningsExceptionHeldLabel(): string {
  return namespaceT('commerce')('commerce:wallet.earnings.exceptionHeld');
}

/** Says how much of the held list is actually on screen. The read caps the
 *  breakdown and states the true counts precisely so a page cannot read as the
 *  whole story. */
export function getSellerEarningsTruncationNotice(shown: number, total: number): string {
  return namespaceT('commerce')('commerce:wallet.earnings.showingOfTotal', {
    shown: String(shown),
    total: String(total),
  });
}

