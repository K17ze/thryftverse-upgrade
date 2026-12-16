import type { CoOwn1ZeBalance } from '../../components/coown';
import { getUsdParityLabel } from '../../components/wallet/walletViewModels';

/**
 * useWalletDerived — derived wallet state: the operational guard
 * (reconciled & online), the withdrawable fallback and the at-par USD label.
 * Pure derivation over the canonical
 * balance — mirrors hooks/portfolio/usePortfolioDerived.
 */
export function useWalletDerived(balance: CoOwn1ZeBalance, isOffline: boolean) {
  const isWalletOperational = balance.reconciliationState === 'reconciled' && !isOffline;

  // ── Derived sub-balance values (preserving reconciliation truth) ──
  // The position read's `withdrawable` (= availableIze): the spendable 1ZE
  // whose stated exit is Convert (the withdraw rail moves sale proceeds
  // only — see WalletScreen's canWithdraw gate).
  const withdrawable = balance.withdrawable ?? balance.available;
  const usdLabel = getUsdParityLabel(balance.available);

  return {
    isWalletOperational,
    withdrawable,
    usdLabel,
  };
}
