import React, { useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useStore } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { parseApiError } from '../../lib/apiClient';
import {
  getIzePosition,
  getSellerWalletBalances,
  type SellerWalletBalanceItem } from '../../services/walletApi';
import { getCurrencyBalances, minorUnitsToMajor } from '../../services/fxApi';
import type { CoOwn1ZeBalance } from '../../components/coown';
import { t } from '../../i18n';

/** Seller wallet: pending vs available balance with per-order breakdown.
 *  `exceptionHeldGbp` is carried through unchanged: money held by a failed
 *  delivery is neither available nor part of the pending release schedule, and a
 *  summary type that dropped it would make the next surface blind to it. */
export interface SellerBalancesSummary {
  availableGbp: number;
  pendingGbp: number;
  heldInReserveGbp: number;
  exceptionHeldGbp: number;
  pendingBreakdown: SellerWalletBalanceItem[];
}

// Canonical 1ZE sub-balances zero state.
const INITIAL_BALANCE: CoOwn1ZeBalance = {
  available: 0,
  reservedForOrders: 0,
  redemptionInProgress: 0,
  otherHolds: 0,
  pendingDeposit: 0,
  unsettledSaleProceeds: 0,
  settledCustomerClaim: 0,
  withdrawable: 0,
  safeguarded: false,
  safeguardingPartner: undefined,
  safeguardingEvidenceUrl: null,
  safeguardingTermsUrl: null,
  snapshotSequence: 0,
  serverTimestamp: '',
  reconciliationState: 'reconciled' };

/**
 * useWalletData — owns the wallet balance lifecycle: canonical 1ZE
 * sub-balances, the parallel fiat snapshot (for "Buy 1ZE with fiat
 * balance"), seller pending/available balances, plus mount hydration,
 * silent focus refetch and pull-to-refresh. Lifted verbatim from
 * WalletScreen; mirrors hooks/portfolio/usePortfolioData.
 */
export function useWalletData() {
  const currentUser = useStore((state) => state.currentUser);
  const { currencyCode } = useCurrencyContext();
  const { show } = useToast();

  // ── Balance state (canonical 1ZE sub-balances) ──
  const [balance, setBalance] = React.useState<CoOwn1ZeBalance>(INITIAL_BALANCE);
  // Fiat balance kept in parallel for the "Buy 1ZE with fiat balance" flow.
  // This is the wallet's OWN fiat pocket — the same read web's
  // AddMoneyLiveFlow makes — NOT the seller_payable ledger: buy-1ze debits
  // wallet_currency_balances[fiatCurrency] via applyWalletLedgerDelta, so
  // seller earnings must never stand in for it. null = unknown (fetch
  // failed / not yet loaded); never coerced to 0.
  const [availableFiatBalance, setAvailableFiatBalance] = useState<number | null>(null);
  // ISO-4217 code of that pocket — the denomination of the fiat-balance
  // input and the fiatCurrency buy-1ze is asked to debit. null whenever the
  // pocket read failed (availableFiatBalance is null at the same time).
  const [fiatPocketCurrency, setFiatPocketCurrency] = useState<string | null>(null);
  const [currencyBalances, setCurrencyBalances] = useState<Awaited<ReturnType<typeof getCurrencyBalances>> | null>(null);
  const [currencyBalancesError, setCurrencyBalancesError] = useState(false);
  const [sellerBalances, setSellerBalances] = useState<SellerBalancesSummary | null>(null);
  // Distinct from isError: the seller-balance fetch is swallowed inside
  // Promise.all so a failure must surface as its own flag — otherwise a
  // real-balance seller reads as "empty" (sellerBalances stays null).
  const [sellerBalancesError, setSellerBalancesError] = useState(false);
  // Error-channel split (useForYouFeed's refreshError pattern). `isError`
  // is the LOAD channel: the canonical position read has never succeeded,
  // so nothing is on screen and the full-screen error state is the honest
  // surface. `refreshError` is the REFRESH channel: last-good balances are
  // on screen and a later read failed — they stay, and the surface renders
  // an inline notice instead of swapping a populated money screen for
  // "your money is gone" over one network blip.
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isError, setIsError] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const requestEpoch = useRef(0);
  // Whether the canonical position read has ever succeeded for the current
  // identity. The balance state cannot answer this — zeros are a legitimate
  // balance — so the ledger lives here. Reset on every non-silent load: a
  // fresh identity's first read is not "last-good data" for the previous
  // identity's balances, so a failed first read for the new identity is a
  // load failure, never a refresh failure over someone else's money.
  const hasLoadedRef = useRef(false);

  // ── Balance hydration ──
  // `silent` skips the full-screen skeleton — used for focus refetches so
  // already-rendered balances never flash loading chrome.
  const loadBalance = React.useCallback((silent: boolean = false) => {
    if (!currentUser?.id) { setIsLoading(false); return; }
    const epoch = ++requestEpoch.current;
    let cancelled = false;
    if (!silent) {
      setIsLoading(true);
      // Non-silent = a fresh identity's first read (mount / identity change)
      // or an explicit retry from the error state. The balances in state are
      // the previous identity's — the "has ever loaded" ledger resets so a
      // failed read here surfaces as the load channel, not as a refresh
      // failure qualifying someone else's money.
      hasLoadedRef.current = false;
    }
    // A new attempt supersedes the previous failure: the inline notice
    // describes the last attempt, and this one is in flight.
    setRefreshError(null);
    const isCurrent = () => !cancelled && epoch === requestEpoch.current;

    Promise.all([
      getIzePosition(currentUser.id, currencyCode),
      getSellerWalletBalances(currentUser.id).catch(() => null),
      // The wallet fiat pocket — independent of the seller read so a
      // seller-ledger outage cannot hide pocket money (and vice versa).
      getCurrencyBalances(currentUser.id).catch(() => null),
    ])
      .then(([position, sellerWallet, currencyBalances]) => {
        if (!isCurrent()) return;
        setIsError(false);
        setRefreshError(null);
        // The canonical read succeeded: these balances are now last-good
        // data, so a later failed refetch is a refresh failure over them,
        // not a load failure.
        hasLoadedRef.current = true;
        setBalance({
          available: position.balances.availableIze,
          reservedForOrders: position.balances.reservedForOrders,
          redemptionInProgress: position.balances.redemptionInProgress,
          otherHolds: position.balances.otherHolds,
          pendingDeposit: position.balances.pendingDeposit,
          unsettledSaleProceeds: position.balances.unsettledSaleProceeds,
          settledCustomerClaim: position.balances.settledCustomerClaim,
          withdrawable: position.balances.withdrawable,
          safeguarded: position.balances.safeguarded,
          safeguardingPartner: position.balances.safeguardingPartner ?? undefined,
          safeguardingEvidenceUrl: position.balances.safeguardingEvidenceUrl ?? null,
          safeguardingTermsUrl: position.balances.safeguardingTermsUrl ?? null,
          snapshotSequence: position.balances.snapshotSequence,
          serverTimestamp: position.balances.serverTimestamp,
          reconciliationState: position.balances.reconciliationState });
        // The fiat-balance funding source is the wallet's own fiat pocket —
        // GET /wallets/:id/currency-balances reports wallets.fiat_currency +
        // fiat_balance_minor, the same figures web's AddMoneyLiveFlow gates
        // its buy-1ze rail on. sellerWallet.balances.availableGbp is
        // seller_payable: a different ledger that buy-1ze never debits, so
        // it must not stand in here (RW P0-1). A failed pocket read stays
        // null — the sheet disables the source rather than show a fake £0.
        setFiatPocketCurrency(currencyBalances?.fiatCurrency ?? null);
        setAvailableFiatBalance(
          currencyBalances
            ? minorUnitsToMajor(currencyBalances.fiatBalanceMinor, currencyBalances.fiatCurrency)
            : null
        );
        // On failure, hide unknown pocket amounts and keep their retry state.
        // The Add money funding source also remains null until the read succeeds.
        setCurrencyBalancesError(currencyBalances === null);
        setCurrencyBalances(currencyBalances);
        // A null here means the fetch failed (the API resolves an object
        // otherwise) — flag it so the screen can refuse the empty state.
        setSellerBalancesError(sellerWallet === null);
        setSellerBalances(sellerWallet
          ? {
            availableGbp: sellerWallet.balances.availableGbp,
            pendingGbp: sellerWallet.balances.pendingGbp,
            heldInReserveGbp: sellerWallet.balances.heldInReserveGbp,
            exceptionHeldGbp: sellerWallet.balances.exceptionHeldGbp,
            pendingBreakdown: sellerWallet.pendingBreakdown }
          : null);
      })
      .catch((err) => {
        if (!isCurrent()) return;
        const parsed = parseApiError(err, t('commerce.wallet.error.unableToLoad'));
        // With last-good balances on screen a failed refetch is a REFRESH
        // failure: the retained balances stay and the failure rides the
        // inline notice channel. The toast and the full-screen error are
        // reserved for the load channel — a silent background refetch must
        // not alarm over a balance the user can still read, and a network
        // blip on a money surface must never read as "my money is gone".
        if (hasLoadedRef.current) {
          setIsError(false);
          setRefreshError(parsed.message);
          return;
        }
        show(parsed.message, 'error');
        setIsError(true);
      })
      .finally(() => {
        if (isCurrent()) {
          setIsLoading(false);
          // Finish refresh when the request settles — no fixed timer (spec 17).
          setRefreshing(false);
        }
      });

    return () => { cancelled = true; };
  }, [currentUser?.id, currencyCode, show]);

  React.useEffect(() => {
    loadBalance();
    return () => { requestEpoch.current += 1; };
  }, [loadBalance]);

  // Refetch balances on screen focus — pushed screens keep Wallet mounted,
  // so a mount-only load leaves balances stale after checkout, offer
  // acceptance, conversions, or sale settlements happen elsewhere. The
  // first focus is owned by the mount effect; later focuses reload
  // silently. Returning loadBalance's cleanup discards in-flight results
  // if the screen blurs mid-fetch.
  const hasFocusedOnceRef = useRef(false);
  useFocusEffect(
    React.useCallback(() => {
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }
      return loadBalance(true);
    }, [loadBalance])
  );

  const handleRefresh = React.useCallback(() => {
    setRefreshing(true);
    // Silent: the RefreshControl spinner is the loading affordance here —
    // a non-silent load would flip isLoading and unmount the ScrollView
    // mid-pull, flashing the full skeleton over an already-rendered wallet.
    loadBalance(true);
  }, [loadBalance]);

  return {
    balance,
    availableFiatBalance,
    fiatPocketCurrency,
    currencyBalances,
    currencyBalancesError,
    sellerBalances,
    sellerBalancesError,
    isLoading,
    isError,
    /** Refresh failure with last-good balances on screen — the inline-notice
     *  channel. `isError` stays false whenever this is set. */
    refreshError,
    refreshing,
    loadBalance,
    handleRefresh,
  };
}
