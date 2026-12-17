/**
 * useSellerLotControls — the lot management state machine for a live
 * seller broadcast.
 *
 * Owns the real lot-engine transitions only:
 * - open bidding / close lot / cancel lot / advance to next lot
 * - settle a sold lot (order creation → payment reservation)
 * - mid-stream queue management: add a lot (schedule into the queue) and
 *   feature a lot (re-point the session's current lot)
 * - shared pending guards so only one transition runs at a time
 * - one bounded re-read when a settled lot's stated checkout-hold answer stops
 *   being evidence (useStatedHoldReread — the same rule the viewer surface uses)
 *
 * Lot state itself lives in useSellerBroadcast (it is also written by
 * go-live scheduling and session resume); this hook mutates it through
 * the provided setters.
 *
 * Backend stance (locked by the engine's tests): the queue is
 * schedule-only + pin. A scheduled lot's terms are written once, at
 * schedule time, and never edited — the open-lot state machine is the
 * engine's and is locked. Adding mid-stream appends a NEW scheduled lot;
 * featuring re-points the current-lot projection through the existing
 * PUT (whose different-lot reset semantics are locked — see
 * routes/streaming.ts's re-pin-residue comment). No route here edits an
 * open lot.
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
  scheduleLot,
  setCurrentLot,
  fetchSessionLots,
  DEFAULT_LOT_DURATION_SECONDS,
  type LiveLotAggregate,
  type LotSettlementStatus } from '../../services/liveShoppingApi';
import type { LiveLotScheduleParams } from './liveLotConfig';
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
  // Separate pending flags per queue action: a feature (pin) in flight must
  // not disable the panel's engine transitions and an add in flight must not
  // block either — the three are independent routes on independent rows.
  const [featurePending, setFeaturePending] = useState(false);
  const [addLotPending, setAddLotPending] = useState(false);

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

  /**
   * Mid-stream add — schedule one of the host's active listings into the
   * running session's queue. The schedule route accepts a live session (no
   * status gate — the host check is the gate); this is the schedule-only
   * half of the locked stance: a NEW scheduled lot, terms written once at
   * schedule time, nothing existing edited.
   *
   * The lot takes the next lot_number and the append queue slot
   * (`lots.length`), so existing lots keep the identities the current-lot
   * pointer and in-flight bids already carry. The show's configured bidding
   * window needs no wiring here — it rides at open time through
   * `openWindowSeconds`, exactly like a lot scheduled at go-live.
   *
   * Returns true when the lot was scheduled so the queue sheet can show the
   * host the updated queue; failures land in the error toast (the engine's
   * eligibility answer — a listing that stopped being active — is the
   * server's to give).
   */
  const handleAddLot = useCallback(async (
    listing: { id: string; priceGbp: number },
    terms?: LiveLotScheduleParams,
  ): Promise<boolean> => {
    if (!sessionId || addLotPending) return false;
    setAddLotPending(true);
    try {
      const lotNumber = lots.reduce((max, l) => Math.max(max, l.lotNumber), 0) + 1;
      const created = await scheduleLot(sessionId, {
        listingId: listing.id,
        lotNumber,
        position: lots.length,
        startPriceMinor: Math.round(listing.priceGbp * 100),
        ...(terms?.buyNowPriceMinor != null ? { buyNowPriceMinor: terms.buyNowPriceMinor } : {}),
        ...(terms?.reservePriceMinor != null ? { reservePriceMinor: terms.reservePriceMinor } : {}),
      });
      setLots((prev) => [...prev, created]);
      haptic.success();
      return true;
    } catch {
      show(t('lot.toastAddFailed'), 'error');
      haptic.error();
      return false;
    } finally {
      setAddLotPending(false);
    }
  }, [sessionId, lots, addLotPending, haptic, show, setLots, t]);

  /**
   * Feature (pin) — re-point the session's current lot at a queued lot
   * through the existing PUT /current-lot. Viewers converge on the
   * live.current_lot.update broadcast the route emits; the host's own
   * surface moves its pointer here once the PUT confirms.
   *
   * The PUT's semantics are the engine's and locked: a pin to a different
   * lot fully resets the projection (no leader/winner/countdown residue —
   * the re-pin-residue fix), a re-pin of the same lot preserves it. This
   * action adds no engine behaviour; it is the host-facing affordance over
   * the locked machinery.
   *
   * Returns true when the pointer moved; failures land in the error toast.
   */
  const handleFeatureLot = useCallback(async (lot: LiveLotAggregate): Promise<boolean> => {
    if (!sessionId || featurePending) return false;
    const targetIndex = lots.findIndex((l) => l.id === lot.id);
    // Featuring the lot already on the dock is a no-op, not a request —
    // the pointer is already there and the PUT would only echo it.
    if (targetIndex < 0 || targetIndex === currentLotIndex) return false;
    setFeaturePending(true);
    try {
      await setCurrentLot(sessionId, lot.listingId, lot.lotNumber);
      setCurrentLotIndex(targetIndex);
      setSettlementStatus(null);
      haptic.medium();
      return true;
    } catch {
      show(t('lot.toastFeatureFailed'), 'error');
      haptic.error();
      return false;
    } finally {
      setFeaturePending(false);
    }
  }, [sessionId, lots, currentLotIndex, featurePending, haptic, show, setCurrentLotIndex, setSettlementStatus, t]);

  return {
    currentLot,
    nextLot,
    remainingLots,
    lotActionPending,
    settlePending,
    featurePending,
    addLotPending,
    handleOpenLot,
    handleCloseLot,
    handleCancelLot,
    handleNextLot,
    handleSettleLot,
    handleAddLot,
    handleFeatureLot };
}
