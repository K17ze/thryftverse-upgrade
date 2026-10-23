import type { CoOwn1ZeBalance } from '../coown';
import { izeToUsd, formatUsd, groupedNumber } from '../../utils/currency';
import { namespaceT } from '../../i18n/i18n';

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
