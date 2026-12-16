import type { CoOwn1ZeBalance } from '../coown';
import type { CurrencyBalancesResponse, WalletCurrencyPocket } from '../../services/fxApi';
import { IZE_DECIMALS, izeToUsd, formatUsd, groupedNumber } from '../../utils/currency';
import { namespaceT } from '../../i18n/i18n';
import { formatDeadlineDateTime, formatFullDate, parseServerDate } from '../../utils/dateFormat';

/** Group a 1ZE balance in the reader's locale. The view supplies the denomination. */
export function formatWalletBalance(value: number): string {
  return groupedNumber(value, 2);
}

/**
 * The canonical height of a dense Wallet transaction row.
 *
 * `Design.md` C2 and the DenseValueRow component-quality rule put this row in
 * the 52–64pt band; the shared `Control.row` floor (48pt) is a control height,
 * not a dense-value row height, and reading it here made the ledger sit below
 * the contract. 56 is a named point inside the stated band, not a magic number.
 */
export const WALLET_TRANSACTION_ROW_HEIGHT = 56;

/** The lower breakdown covers committed funds. Incoming positions appear by the hero. */
export function hasWalletCommittedHolds(balance: CoOwn1ZeBalance): boolean {
  return balance.reservedForOrders > 0 ||
    balance.redemptionInProgress > 0 ||
    balance.otherHolds > 0;
}

export function hasWallet1zePosition(balance: CoOwn1ZeBalance): boolean {
  return balance.available > 0 ||
    hasWalletCommittedHolds(balance) ||
    balance.pendingDeposit > 0 ||
    balance.unsettledSaleProceeds > 0;
}

/** Prefer the top-level fiat record over any older duplicate in the pocket list. */
export function getNonZeroWalletPockets(payload: CurrencyBalancesResponse | null): WalletCurrencyPocket[] {
  if (!payload) return [];

  const fiatCurrency = payload.fiatCurrency.toUpperCase();
  const pocketsByCurrency = new Map<string, WalletCurrencyPocket>();
  payload.balances.forEach((pocket) => {
    const currency = pocket.currency.toUpperCase();
    if (currency !== fiatCurrency) pocketsByCurrency.set(currency, { ...pocket, currency });
  });
  const foreignPockets = [...pocketsByCurrency.values()].filter((pocket) => pocket.balanceMinor !== 0);
  if (payload.fiatBalanceMinor === 0) return foreignPockets;

  const defaultPocket = payload.balances.find((pocket) => pocket.currency.toUpperCase() === fiatCurrency);
  return [{
    currency: fiatCurrency,
    balanceMinor: payload.fiatBalanceMinor,
    version: defaultPocket?.version ?? 0,
  }, ...foreignPockets];
}

function formatPendingPosition(amount: number): string {
  // A positive amount below one hundredth must stay visible at ledger precision.
  return groupedNumber(amount, amount < 0.01 ? IZE_DECIMALS : 2);
}

/** Distinct incoming positions stay separate from the spendable balance. */
export function getWalletPendingBalanceRows(balance: CoOwn1ZeBalance) {
  const t = namespaceT('commerce');
  const rows = [];

  if (balance.pendingDeposit > 0) {
    const amount = formatPendingPosition(balance.pendingDeposit);
    rows.push({
      key: 'deposit',
      label: t('commerce:wallet.pendingDeposit'),
      amount,
      accessibilityLabel: t('commerce:wallet.depositPending', { amount }),
    });
  }

  if (balance.unsettledSaleProceeds > 0) {
    const amount = formatPendingPosition(balance.unsettledSaleProceeds);
    const source = t('coown:hub.title');
    rows.push({
      key: 'proceeds',
      label: `${t('commerce:wallet.unsettledSaleProceeds')} · ${source}`,
      amount,
      accessibilityLabel: `${t('commerce:wallet.proceedsUnsettled', { amount })} · ${source}`,
    });
  }

  return rows;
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

// ── Payout schedule — the other half of "when do I get paid" ───────────────
//
// The release schedule above says when a sale's proceeds BECOME available.
// These say when available proceeds MOVE to the bank: the payout account's
// own schedule (094_payout_scheduling.sql — on_demand | weekly | biweekly |
// monthly), swept by the schedule-sweep queue. Every value here is the
// server's: the frequency the account row states, the next instant the PUT
// computed, the minimum the sweep compares against. Nothing is recomputed
// on the phone — the sweep's cycle arithmetic (day-of-week, biweekly offset,
// monthly rollover) is the server's, and a client copy of it would be a
// second opinion on someone else's money movement.

/** The frequency line for a payout account's stated schedule. Fail-closed
 *  like the ledger kind grammar: a frequency this build does not know is
 *  humanized — never dropped, never dressed up as a known one. Null when the
 *  account states no schedule (an account read without the schedule columns,
 *  an older backend) — the section then renders nothing rather than a
 *  default it was never given. */
export function resolvePayoutScheduleLabel(frequency: string | null | undefined): string | null {
  if (typeof frequency !== 'string' || !frequency) return null;
  const t = namespaceT('commerce');
  switch (frequency) {
    case 'on_demand':
      return t('commerce:wallet.payoutSchedule.onDemand');
    case 'weekly':
      return t('commerce:wallet.payoutSchedule.weekly');
    case 'biweekly':
      return t('commerce:wallet.payoutSchedule.biweekly');
    case 'monthly':
      return t('commerce:wallet.payoutSchedule.monthly');
    default: {
      // A backend that adds a frequency tomorrow is not licence to guess:
      // the raw value, humanized, stays truthful on the line.
      const humanized = frequency
        .toLowerCase()
        .split('_')
        .filter(Boolean)
        .join(' ');
      return humanized ? humanized.charAt(0).toUpperCase() + humanized.slice(1) : null;
    }
  }
}

/** The next scheduled payout instant, in the reader's record-date form —
 *  the value the backend computed for this schedule, never a client guess
 *  at the next cycle. Null when the account states no scheduled payout
 *  (on_demand, or the sweep stood the cycle down): no line, no invented
 *  date. */
export function formatPayoutNextPayoutDate(
  nextScheduledPayoutAt: string | null | undefined,
): string | null {
  if (typeof nextScheduledPayoutAt !== 'string' || !nextScheduledPayoutAt) return null;
  const parsed = parseServerDate(nextScheduledPayoutAt);
  if (!parsed) return null;
  return formatFullDate(parsed);
}

/** The minimum-balance rule the schedule sweep enforces: a scheduled payout
 *  is created only when the available balance reaches the account's minimum
 *  (the sweep skips and stands the cycle down below it). Mirrored honestly —
 *  the figure renders only when the server stated one above zero: 0 is the
 *  migration default, and the sweep's own fallback for it is a platform
 *  figure this client cannot know, so "no minimum" would be a lie and a
 *  guessed "£10" would be worse. The amount is formatted by the caller
 *  (one currency authority, the same injection `formatLedgerBalanceText`
 *  uses) — the view model holds no currency of its own. */
export function resolvePayoutMinimumLine(
  minimumGbp: number | null | undefined,
  formatAmount: (amountGbp: number) => string,
): string | null {
  const t = namespaceT('commerce');
  if (typeof minimumGbp === 'number' && Number.isFinite(minimumGbp) && minimumGbp > 0) {
    return t('commerce:wallet.payoutSchedule.minimumReached', {
      amount: formatAmount(minimumGbp),
    });
  }
  return t('commerce:wallet.payoutSchedule.minimumMeets');
}

