import React from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useStore } from '../../store/useStore';
import { useBiometricGate } from '../useBiometricGate';
import { getSellerWalletBalances } from '../../services/walletApi';

export interface UseSettingsScreenDataResult {
  /** True while the persist store is still rehydrating user/session data. */
  isHydrating: boolean;
  /** Available GBP the user can withdraw — the ledger-backed seller position
   *  (GET /users/:id/wallet/balances, computed server-side from ledger
   *  entries). Null while loading AND when the load failed — an unknown
   *  balance is never presented as £0 (F07). */
  walletBalance: number | null;
  /** True when the balance LOAD failed and no last-good figure is on screen
   *  — the card shows "Unavailable", not a fabricated zero. A failed REFETCH
   *  over a last-good balance keeps the figure (useWalletData's error-channel
   *  split, 4cb4ad5b): one network blip on a money surface must not read as
   *  "your balance is gone". */
  walletBalanceFailed: boolean;
  /** Whether the device has enrolled biometric hardware. */
  isBiometricAvailable: boolean;
}

/**
 * The balance is owned by the account identity it was fetched for.
 * Render-time scoping (below) means a retained hook can never surface
 * account A's £-figure while account B is signed in — not even for the one
 * render between an identity change and the clearing effect (S21-05).
 */
interface WalletBalanceState {
  userId: string;
  balance: number | null;
  failed: boolean;
}

// Matches the project's focus-refetch debounce (useRefetchOnFocus): a
// refocus inside the window doesn't re-issue the fetch — the identity
// effect already covers mount, so the focus path handles real returns.
const FOCUS_REFETCH_DEBOUNCE_MS = 5_000;

/**
 * Screen-level data for the Settings orchestrator: persist-store hydration
 * gate, withdrawable-balance fetch, and biometric hardware availability.
 *
 * The figure is the ledger-backed seller position — the same read the
 * wallet and withdraw surfaces use — not the /wallets/:id/snapshot blob:
 * that read accepts a client-asserted payload whose only writer has no
 * callers, so every reader saw "Unavailable" forever (the web port
 * documents the same rejection). A fetch failure with no last-good figure
 * leaves walletBalance null and sets the failed flag — the card renders
 * "Unavailable", never a fabricated £0.
 *
 * Freshness (S21-05): the balance refetches when the screen regains focus —
 * returning from a withdrawal, top-up, or earnings mutation never shows a
 * stale amount.
 */
export function useSettingsScreenData(): UseSettingsScreenDataResult {
  const currentUser = useStore((state) => state.currentUser);

  const [isHydrating, setIsHydrating] = React.useState(!useStore.persist.hasHydrated());
  const [snapshot, setSnapshot] = React.useState<WalletBalanceState | null>(null);

  // Guards an older account's late response from overwriting a newer one:
  // every issued fetch bumps the epoch and only the latest may write.
  const fetchEpochRef = React.useRef(0);
  const lastFetchAtRef = React.useRef(0);

  const loadWalletBalance = React.useCallback((userId: string) => {
    const epoch = ++fetchEpochRef.current;
    lastFetchAtRef.current = Date.now();
    return getSellerWalletBalances(userId)
      .then((res) => {
        if (epoch !== fetchEpochRef.current) return;
        const availableGbp = res?.balances?.availableGbp;
        setSnapshot({
          userId,
          // Successful response but unusable/missing balance — unavailable,
          // not zero.
          balance:
            typeof availableGbp === 'number' && Number.isFinite(availableGbp)
              ? availableGbp
              : null,
          failed:
            typeof availableGbp !== 'number' || !Number.isFinite(availableGbp),
        });
      })
      .catch(() => {
        if (epoch !== fetchEpochRef.current) return;
        setSnapshot((previous) => {
          // Error-channel split: a failed refetch over this account's
          // last-good balance keeps the figure on screen — the failure
          // states nothing new about the money, and swapping a populated
          // card for "Unavailable" over one blip is the 4cb4ad5b defect.
          // A failed load with nothing on screen (or a figure that belongs
          // to another identity) is the honest unavailable channel.
          const retainsLastGood =
            previous !== null
            && previous.userId === userId
            && previous.balance !== null;
          if (retainsLastGood) return previous;
          return { userId, balance: null, failed: true };
        });
      });
  }, []);

  // Identity change = new balance owner. No manual clearing is needed:
  // the state is tagged with its userId, so a stale value is invisible at
  // render time even before this effect runs.
  React.useEffect(() => {
    const userId = currentUser?.id;
    if (!userId) return;
    void loadWalletBalance(userId);
  }, [currentUser?.id, loadWalletBalance]);

  // Focus refetch — returning from a wallet mutation elsewhere (withdrawal,
  // top-up, order payout) refreshes the balance in place. Silent: the
  // existing balance stays on screen until the new value lands. Debounced
  // so the mount-time focus event doesn't double-fetch with the identity
  // effect above.
  useFocusEffect(
    React.useCallback(() => {
      const userId = useStore.getState().currentUser?.id;
      if (!userId) return;
      // The blocked-users count on the hub row reads the store mirror, which
      // is only updated by local mutations — without hydration it can claim
      // "None" while the server still holds entries. Best-effort and silent:
      // hydrateBlockedUsers swallows failures and never blocks rendering.
      void useStore.getState().hydrateBlockedUsers();
      if (Date.now() - lastFetchAtRef.current < FOCUS_REFETCH_DEBOUNCE_MS) return;
      void loadWalletBalance(userId);
    }, [loadWalletBalance]),
  );

  // Probe biometric hardware availability so the toggle subtitle is truthful —
  // "Not available on this device" when the device has no enrolled biometric,
  // rather than showing a toggle that silently does nothing.
  const { isAvailable: isBiometricAvailable } = useBiometricGate();

  // Track persist-store hydration so the screen can show a skeleton until the
  // user/session data is available instead of flashing "Not signed in".
  React.useEffect(() => {
    if (useStore.persist.hasHydrated()) {
      setIsHydrating(false);
      return;
    }
    const unsub = useStore.persist.onFinishHydration(() => setIsHydrating(false));
    return unsub;
  }, []);

  // Render-time ownership: only a balance tagged with the CURRENT account
  // is allowed to surface — an A-tagged value can never read as B's balance.
  const scoped = snapshot && snapshot.userId === currentUser?.id ? snapshot : null;

  return {
    isHydrating,
    walletBalance: scoped?.balance ?? null,
    walletBalanceFailed: scoped?.failed ?? false,
    isBiometricAvailable,
  };
}