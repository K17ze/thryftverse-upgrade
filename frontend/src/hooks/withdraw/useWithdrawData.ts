import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getSellerWalletBalances,
  listPayoutAccounts,
  listPayoutRequests,
  type PayoutAccountPayload,
  type PayoutRequestPayload } from '../../services/walletApi';
import { getUserCountryCapabilities, type UserCountryCapabilities } from '../../services/capabilitiesApi';
import type { WithdrawalsLoadState } from '../../components/withdraw/withdrawViewModels';

export interface UseWithdrawDataOptions {
  userId: string | undefined;
}

/**
 * useWithdrawData — owns the withdraw surface's hydration: available
 * balance, country capabilities, the connected payout account and the
 * recent-withdrawals list. Every fetch is keyed on `userId` and is
 * cancellation-safe.
 */
export function useWithdrawData({ userId }: UseWithdrawDataOptions) {
  const [availableBalance, setAvailableBalance] = useState(0);
  const [isHydratingBalance, setIsHydratingBalance] = useState(true);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [balanceReloadNonce, setBalanceReloadNonce] = useState(0);
  const [payoutAccount, setPayoutAccount] = useState<PayoutAccountPayload | null>(null);
  const [countryCapabilities, setCountryCapabilities] = useState<UserCountryCapabilities | null>(null);
  const [withdrawals, setWithdrawals] = useState<PayoutRequestPayload[]>([]);
  const [withdrawalsLoadState, setWithdrawalsLoadState] = useState<WithdrawalsLoadState>('idle');
  // Keyset continuation for the history list: the endpoint hands back an
  // opaque nextCursor (null = exhausted). Backends that predate the
  // contract omit it — the list then holds exactly one page and the
  // "earlier withdrawals" affordance never appears.
  const [withdrawalsNextCursor, setWithdrawalsNextCursor] = useState<string | null>(null);
  const [withdrawalsLoadingMore, setWithdrawalsLoadingMore] = useState(false);
  const withdrawalsPageInFlight = useRef(false);
  // A failed page of older history. The affordance stays available because the
  // cursor is unchanged, but the user must be able to see that the last attempt
  // failed rather than being handed the same list with no explanation.
  const [withdrawalsPageError, setWithdrawalsPageError] = useState(false);

  useEffect(() => {
    let isCancelled = false;

    const hydrateBalance = async () => {
      if (!userId) {
        setIsHydratingBalance(false);
        return;
      }
      setIsHydratingBalance(true);
      setBalanceError(null);
      try {
        // Ledger-backed balances — the wallet snapshot endpoint accepts a
        // client-asserted blob, so it cannot be the source for money UI.
        const balances = await getSellerWalletBalances(userId);
        if (!isCancelled) {
          setAvailableBalance(balances.balances.availableGbp);
        }
      } catch {
        if (!isCancelled) {
          // Honest failure — a fabricated £0 would hide real seller funds
          // and invite the user to think their balance is gone.
          setBalanceError('We could not load your available balance.');
        }
      } finally {
        if (!isCancelled) {
          setIsHydratingBalance(false);
        }
      }
    };

    void hydrateBalance();

    return () => {
      isCancelled = true;
    };
  }, [userId, balanceReloadNonce]);

  useEffect(() => {
    let isCancelled = false;

    const hydrateCapabilities = async () => {
      if (!userId) {
        setCountryCapabilities(null);
        return;
      }

      try {
        const capabilities = await getUserCountryCapabilities(userId);
        if (!isCancelled) {
          setCountryCapabilities(capabilities);
        }
      } catch {
        if (!isCancelled) {
          setCountryCapabilities(null);
        }
      }
    };

    void hydrateCapabilities();

    return () => {
      isCancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    let isCancelled = false;

    const hydratePayoutAccount = async () => {
      if (!userId) {
        setPayoutAccount(null);
        return;
      }

      try {
        const accounts = await listPayoutAccounts(userId);
        if (isCancelled) {
          return;
        }

        const activeAccount = accounts.find((account) => account.status === 'active') ?? accounts[0] ?? null;
        setPayoutAccount(activeAccount);
      } catch {
        if (!isCancelled) {
          setPayoutAccount(null);
        }
      }
    };

    void hydratePayoutAccount();

    return () => {
      isCancelled = true;
    };
  }, [userId]);

  const loadWithdrawals = useCallback(async (loadUserId: string) => {
    setWithdrawalsLoadState('loading');
    setWithdrawalsPageError(false);
    try {
      const page = await listPayoutRequests(loadUserId, { limit: 10 });
      // Most-recent first — backend may already order these, but enforce
      // a stable client-side order so the surface is predictable.
      const sorted = [...page.items].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      setWithdrawals(sorted);
      setWithdrawalsNextCursor(page.nextCursor);
      setWithdrawalsLoadState('loaded');
    } catch {
      setWithdrawalsLoadState('error');
    }
  }, []);

  /**
   * Bounded continuation — appends the next page of older withdrawals.
   * Dedupes by payout id and keeps newest-first order.
   */
  const loadMoreWithdrawals = useCallback(async (loadUserId: string) => {
    if (!withdrawalsNextCursor || withdrawalsLoadingMore || withdrawalsPageInFlight.current) return;
    withdrawalsPageInFlight.current = true;
    setWithdrawalsLoadingMore(true);
    setWithdrawalsPageError(false);
    try {
      const page = await listPayoutRequests(loadUserId, { limit: 10, cursor: withdrawalsNextCursor });
      setWithdrawals((previous) => {
        const seen = new Set(previous.map((w) => w.id));
        const fresh = page.items.filter((w) => !seen.has(w.id));
        return [...previous, ...fresh].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      });
      setWithdrawalsNextCursor(page.nextCursor);
    } catch {
      // The loaded history and the cursor both stay, so the affordance can be
      // used again for the same page. What must not stay invisible is that the
      // attempt failed — a money ledger cannot fail quietly.
      setWithdrawalsLoadState('loaded');
      setWithdrawalsPageError(true);
    } finally {
      withdrawalsPageInFlight.current = false;
      setWithdrawalsLoadingMore(false);
    }
  }, [withdrawalsNextCursor, withdrawalsLoadingMore]);

  useEffect(() => {
    let isCancelled = false;

    const hydrateWithdrawals = async () => {
      if (!userId) {
        setWithdrawals([]);
        setWithdrawalsNextCursor(null);
        setWithdrawalsLoadState('idle');
        return;
      }
      if (isCancelled) return;
      await loadWithdrawals(userId);
    };

    void hydrateWithdrawals();

    return () => {
      isCancelled = true;
    };
  }, [userId, loadWithdrawals]);

  return {
    availableBalance,
    setAvailableBalance,
    isHydratingBalance,
    balanceError,
    reloadBalance: () => setBalanceReloadNonce((n) => n + 1),
    countryCapabilities,
    setCountryCapabilities,
    payoutAccount,
    setPayoutAccount,
    withdrawals,
    withdrawalsLoadState,
    loadWithdrawals,
    withdrawalsHasMore: withdrawalsNextCursor != null,
    withdrawalsLoadingMore,
    /** A page of older history failed; the cursor is unchanged and the
     *  affordance re-reads the same page. */
    withdrawalsPageError,
    loadMoreWithdrawals,
  };
}
