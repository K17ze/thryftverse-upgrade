/**
 * useSellerLotControls — the lot management state machine for a live
 * seller broadcast.
 *
 * Owns the real lot-engine transitions only:
 * - open bidding / close lot / cancel lot / advance to next lot
 * - settle a sold lot (order creation → payment reservation)
 * - shared pending guards so only one transition runs at a time
 * - one bounded re-read when a settled lot's stated checkout-hold answer stops
 *   being evidence (useStatedHoldReread — the same rule the viewer surface uses)
 *
 * Lot state itself lives in useSellerBroadcast (it is also written by
 * go-live scheduling and session resume); this hook mutates it through
 * the provided setters.
 */

import { useCallback, useState } from 'react';
import { useHaptic } from '../useHaptic';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  openLot,
  closeLot,
  cancelLot,
  settleLot,
  setCurrentLot,
  fetchSessionLots,
  DEFAULT_LOT_DURATION_SECONDS,
  type LiveLotAggregate,
  type LotSettlementStatus } from '../../services/liveShoppingApi';
import { useStatedHoldReread } from './useStatedHoldReread';

interface UseSellerLotControlsOptions {
  sessionId: string | null;
  lots: LiveLotAggregate[];
  currentLotIndex: number;
  setLots: React.Dispatch<React.SetStateAction<LiveLotAggregate[]>>;
  setCurrentLotIndex: React.Dispatch<React.SetStateAction<number>>;
  setSettlementStatus: React.Dispatch<React.SetStateAction<LotSettlementStatus | null>>;
  /** The show's configured bidding window (seconds), sent as
   *  durationSeconds when a lot opens. Null — a resumed session, or a
   *  caller that configured none — falls back to the historical fixed
   *  default; the schedule stores no window and the engine keeps none. */
  openWindowSeconds?: number | null;
  /** Record a confirmed sale (sold status + positive high bid) into the
   *  broadcast stats owned by useSellerBroadcast. lotId dedupes against
   *  the realtime lot.sold event. */
  recordSale: (highBidMinor: number, lotId?: string | null) => void;
}

export function useSellerLotControls({
  sessionId,
  lots,
  currentLotIndex,
  setLots,
  setCurrentLotIndex,
  setSettlementStatus,
  openWindowSeconds,
  recordSale }: UseSellerLotControlsOptions) {
  const haptic = useHaptic();
  const { show } = useToast();
  const { t } = useAppTranslation('liveSeller');

  const [lotActionPending, setLotActionPending] = useState(false);
  const [settlePending, setSettlePending] = useState(false);

  const currentLot = lots[currentLotIndex] ?? null;
  const nextLot = lots[currentLotIndex + 1] ?? null;
  const remainingLots = lots.filter((l) => l.status === 'scheduled').length;

  // The host's hold line ages exactly the way the viewer's does, so it re-asks
  // exactly the same way: one wake, at the instant the stated answer stops being
  // evidence, through the same hook the viewer surface uses (§7) — not a second
  // copy of that rule in a second hook.
  //
  // The authoritative read here is the lot list this screen was built from, which
  // now states each settled lot's hold (routes/liveLotEngine.ts). Only the hold
  // facts are adopted: this screen's copy of every other lot field is newer than
  // any read, because bid prices and bid counts arrive on live.bid.placed through
  // useSellerBroadcast, and replacing a lot wholesale would erase facts the host
  // legitimately holds and this read does not carry. The guard is the viewer's
  // guard — a wake may not write onto a lot whose answer already changed
  // underneath it.
  const watchedLotId = currentLot?.id ?? null;
  const watchedHoldExpiresAt = currentLot?.reservationExpiresAt ?? null;
  useStatedHoldReread({
    hold: currentLot,
    reread: async () => {
      if (!sessionId || !watchedLotId) return null;
      const { lots: freshLots } = await fetchSessionLots(sessionId);
      return freshLots.find((l) => l.id === watchedLotId) ?? null;
    },
    adopt: (latest) => {
      if (!watchedLotId || !watchedHoldExpiresAt) return;
      setLots((prev) => prev.map((l) => (
        l.id === watchedLotId && l.reservationExpiresAt === watchedHoldExpiresAt
          ? {
            ...l,
            reservationStatus: latest.reservationStatus ?? null,
            reservationExpiresAt: latest.reservationExpiresAt ?? null,
            reservationExpired: latest.reservationExpired ?? null,
          }
          : l
      )));
    },
  });

  const handleOpenLot = useCallback(async () => {
    if (!sessionId || !currentLot || lotActionPending) return;
    setLotActionPending(true);
    haptic.medium();
    try {
      // Send the show's configured window so the server sets closes_at and
      // the auto-close sweep can pick the lot up if the host walks away;
      // no configured window falls back to the historical fixed default.
      const updated = await openLot(sessionId, currentLot.id, {
        durationSeconds: openWindowSeconds ?? DEFAULT_LOT_DURATION_SECONDS,
      });
      setLots((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      setSettlementStatus(null);
    } catch {
      show(t('lot.toastOpenFailed'), 'error');
      haptic.error();
    } finally {
      setLotActionPending(false);
    }
  }, [sessionId, currentLot, lotActionPending, haptic, show, setLots, setSettlementStatus, openWindowSeconds, t]);

  const handleCloseLot = useCallback(async () => {
    if (!sessionId || !currentLot || lotActionPending) return;
    setLotActionPending(true);
    haptic.medium();
    try {
      const result = await closeLot(sessionId, currentLot.id);
      setLots((prev) => prev.map((l) => (l.id === result.id ? { ...l, ...result } : l)));
      setSettlementStatus(result.settlementStatus ?? null);
      if (result.status === 'sold' && result.highBidMinor > 0) {
        recordSale(result.highBidMinor, result.id);
      }
      haptic.success();
    } catch {
      show(t('lot.toastCloseFailed'), 'error');
      haptic.error();
    } finally {
      setLotActionPending(false);
    }
  }, [sessionId, currentLot, lotActionPending, haptic, show, setLots, setSettlementStatus, recordSale, t]);

  const handleCancelLot = useCallback(async () => {
    if (!sessionId || !currentLot || lotActionPending) return;
    setLotActionPending(true);
    haptic.light();
    try {
      const updated = await cancelLot(sessionId, currentLot.id);
      setLots((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
    } catch {
      show(t('lot.toastCancelFailed'), 'error');
      haptic.error();
    } finally {
      setLotActionPending(false);
    }
  }, [sessionId, currentLot, lotActionPending, haptic, show, setLots, t]);

  const handleNextLot = useCallback(async () => {
    if (!sessionId || lotActionPending) return;
    const nextIndex = currentLotIndex + 1;
    const next = lots[nextIndex];
    if (!next) return;
    setLotActionPending(true);
    haptic.light();
    try {
      await setCurrentLot(sessionId, next.listingId, next.lotNumber);
      setCurrentLotIndex(nextIndex);
      setSettlementStatus(null);
    } catch {
      show(t('lot.toastNextFailed'), 'error');
      haptic.error();
    } finally {
      setLotActionPending(false);
    }
  }, [sessionId, lots, currentLotIndex, lotActionPending, haptic, show, setCurrentLotIndex, setSettlementStatus, t]);

  const handleSettleLot = useCallback(async () => {
    if (!sessionId || !currentLot || settlePending) return;
    setSettlePending(true);
    haptic.medium();
    try {
      const result = await settleLot(sessionId, currentLot.id);
      setSettlementStatus(result.status);
      // The settlement response states the hold it created — or the one an earlier
      // attempt created and this replay re-read — so the host's own lot card
      // carries it at once instead of waiting for the next lot-list read. Only the
      // facts the response named are merged: the status it stated, its deadline,
      // and no answer about whether it has lapsed, which is the next read's
      // business. A settlement that placed no order states nothing.
      if (result.reservationStatus !== undefined || result.reservationExpiresAt !== undefined) {
        const settledLotId = currentLot.id;
        setLots((prev) => prev.map((l) => (
          l.id === settledLotId
            ? {
              ...l,
              reservationStatus: result.reservationStatus ?? null,
              reservationExpiresAt: result.reservationExpiresAt ?? null,
              reservationExpired: result.reservationExpired ?? null,
            }
            : l
        )));
      }
      haptic.success();
    } catch {
      show(t('lot.toastSettleFailed'), 'error');
      haptic.error();
    } finally {
      setSettlePending(false);
    }
  }, [sessionId, currentLot, settlePending, haptic, show, setLots, setSettlementStatus, t]);

  return {
    currentLot,
    nextLot,
    remainingLots,
    lotActionPending,
    settlePending,
    handleOpenLot,
    handleCloseLot,
    handleCancelLot,
    handleNextLot,
    handleSettleLot };
}
