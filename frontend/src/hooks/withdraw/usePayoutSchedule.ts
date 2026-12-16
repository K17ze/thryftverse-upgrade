import { useCallback, useEffect, useRef, useState } from 'react';
import {
  listPayoutAccounts,
  updatePayoutSchedule,
  type PayoutAccountPayload } from '../../services/walletApi';
import { parseApiError } from '../../lib/apiClient';

export interface UsePayoutScheduleOptions {
  userId: string | undefined;
}

export type PayoutScheduleLoadState = 'idle' | 'loading' | 'loaded' | 'error';

/**
 * usePayoutSchedule — owns the payout account's schedule state for the
 * seller money surface: the account read the schedule hangs off, and the
 * switch-to-on-demand mutation with its failure channel.
 *
 * The schedule lives on the payout_accounts row (094_payout_scheduling.sql),
 * so the account read is the only honest source — a surface that showed
 * "your schedule" without it would be guessing. The account pick mirrors
 * useWithdrawData's (active first, then the newest); a failed read leaves
 * the section unrendered rather than defaulted, because "no schedule" is
 * not a state this hook may invent.
 *
 * The mutation is a settings-grade write, not a money movement: the PUT is
 * idempotent by nature (the same schedule twice is the same row), so a lost
 * response needs no key — the failure channel keeps the last-good account
 * on screen (4cb4ad5b's grammar: retained data + a named inline failure)
 * and the action stays retryable. On success the PUT's own response states
 * the new schedule and the next scheduled payout — the server's computed
 * values — and those are what the section renders; nothing here recomputes
 * the sweep's cycle arithmetic on the phone.
 */
export function usePayoutSchedule({ userId }: UsePayoutScheduleOptions) {
  const [account, setAccount] = useState<PayoutAccountPayload | null>(null);
  const [loadState, setLoadState] = useState<PayoutScheduleLoadState>('idle');
  const [isUpdating, setIsUpdating] = useState(false);
  // The mutation's failure channel: a failed switch keeps the last-good
  // account on screen and names the failure inline — the schedule never
  // vanishes over one network blip, and the action stays available to
  // retry (the write is idempotent, so retrying is safe).
  const [updateError, setUpdateError] = useState<string | null>(null);
  // Whether the account read has ever succeeded for the current identity —
  // a null account cannot answer this (no account is a legitimate result),
  // so the ledger lives here. Reset per identity: a new account's failed
  // first read is not "last-good data" for the previous identity.
  const hasLoadedRef = useRef(false);
  const requestEpoch = useRef(0);

  useEffect(() => {
    let isCancelled = false;
    const epoch = ++requestEpoch.current;

    const hydrateAccount = async () => {
      if (!userId) {
        setAccount(null);
        setLoadState('idle');
        hasLoadedRef.current = false;
        return;
      }
      setLoadState('loading');
      hasLoadedRef.current = false;
      try {
        const accounts = await listPayoutAccounts(userId);
        if (isCancelled || epoch !== requestEpoch.current) return;
        const activeAccount =
          accounts.find((account) => account.status === 'active') ?? accounts[0] ?? null;
        setAccount(activeAccount);
        hasLoadedRef.current = true;
        setLoadState('loaded');
      } catch {
        if (isCancelled || epoch !== requestEpoch.current) return;
        // Load channel only: the read never succeeded for this identity, so
        // there is nothing on screen to keep. The section renders nothing —
        // an unread schedule is not a schedule this surface may state.
        setAccount(null);
        setLoadState('error');
      }
    };

    void hydrateAccount();

    return () => {
      isCancelled = true;
    };
  }, [userId]);

  const switchToOnDemand = useCallback(async (): Promise<boolean> => {
    if (!userId || !account?.id || isUpdating) return false;
    setIsUpdating(true);
    // A new attempt supersedes the previous failure: the inline notice
    // describes the last attempt, and this one is in flight.
    setUpdateError(null);
    try {
      // The route requires the payout account id — the schedule lives on
      // the account row. Day-of-week and minimum are omitted on purpose:
      // the server applies its own defaults, and inventing either here
      // would be this client second-guessing the account's settings.
      const response = await updatePayoutSchedule(userId, {
        payoutAccountId: account.id,
        schedule: 'on_demand',
      });
      // The response states the write's outcome — the new schedule and the
      // server-computed next instant (null for on_demand). Those are the
      // values the section renders; the row's other fields are untouched
      // because none of them is displayed in the on_demand state.
      setAccount((previous) =>
        previous
          ? {
              ...previous,
              payoutSchedule: response.schedule,
              nextScheduledPayoutAt: response.nextScheduledPayoutAt,
            }
          : previous,
      );
      return true;
    } catch (cause) {
      // Last-good account retained; the failure rides inline (the section's
      // error channel), never a swap of the schedule for an error canvas.
      setUpdateError(parseApiError(cause, 'Could not update your payout schedule').message);
      return false;
    } finally {
      setIsUpdating(false);
    }
  }, [userId, account?.id, isUpdating]);

  return {
    account,
    loadState,
    isUpdating,
    updateError,
    switchToOnDemand,
  };
}