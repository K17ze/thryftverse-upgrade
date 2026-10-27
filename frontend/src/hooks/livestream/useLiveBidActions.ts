/**
 * useLiveBidActions — bid, buy-now, unknown-outcome re-check and winner
 * settlement for the live stream viewer.
 *
 * Owns:
 * - Bid submission flow with truthful outcomes (accepted / rejected /
 *   unknown — a timed-out bid may have committed, so it is never confirmed
 *   or dismissed without a real re-check)
 * - Immutable bid-attempt identity: every bid persists
 *   { userId, sessionId, lotId, amount, clientBidId } BEFORE the POST, so
 *   a lost response, remount, relaunch or lot rollover can always be
 *   recovered against the attempt — never against the displayed lot.
 * - Buy-now during stream
 * - Idempotent bid status re-check for the unknown-outcome banner
 * - Won-lot settlement → Checkout navigation
 */

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { RootStackParamList, NativeStackNavigationProp } from '../../navigation/types';
import { useHaptic } from '../useHaptic';
import { useSignupWall } from '../useSignupWall';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useStore } from '../../store/useStore';
import { createStableId } from '../../utils/createStableId';
import {
  getLatestPendingLiveBidAttempt,
  getLiveBidAttempt,
  markStaleLiveBidAttempts,
  saveLiveBidAttempt,
  updateLiveBidAttempt,
} from '../../services/liveBidAttemptStore';
import {
  LiveLot,
  placeStreamBid,
  checkBidStatus,
  lookupBidOutcome,
  buyNowDuringStream,
  settleLot,
  type LiveBidAttemptRef } from '../../services/liveShoppingApi';
import { track } from '../../analytics';
import type { BidOutcome } from './types';

interface UseLiveBidActionsOptions {
  sessionId: string;
  currentLot: LiveLot | null;
  setCurrentLot: Dispatch<SetStateAction<LiveLot | null>>;
  /** Called after every bid attempt settles — the bid sheet always closes. */
  closeBidSheet: () => void;
}

/** Merge a server lot projection into the pinned lot without blanking
 *  fields the thin bid/check payloads do not carry. */
function mergeLotDelta(
  setCurrentLot: Dispatch<SetStateAction<LiveLot | null>>,
  accepted: LiveLot,
): void {
  setCurrentLot((prev) => (prev ? {
    ...accepted,
    title: accepted.title || prev.title,
    imageUri: accepted.imageUri || prev.imageUri,
    closesAt: accepted.closesAt ?? prev.closesAt ?? null,
    extensionCount: accepted.extensionCount ?? prev.extensionCount,
  } : accepted));
}

export function useLiveBidActions({
  sessionId,
  currentLot,
  setCurrentLot,
  closeBidSheet,
}: UseLiveBidActionsOptions) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const haptic = useHaptic();
  const { show } = useToast();
  const { requireAuth } = useSignupWall();
  const { t } = useAppTranslation('liveStreamViewer');
  const currentUserId = useStore((s) => s.currentUser?.id) ?? '';

  const [bidPending, setBidPending] = useState(false);
  const [buyNowPending, setBuyNowPending] = useState(false);
  const [bidOutcome, setBidOutcome] = useState<BidOutcome>('idle');
  const [lastBidId, setLastBidId] = useState<string | null>(null);
  const [lastBidAmount, setLastBidAmount] = useState<number>(0);
  const [bidCheckPending, setBidCheckPending] = useState(false);
  const [settlePending, setSettlePending] = useState(false);

  /**
   * Remount / relaunch recovery: a bid whose response was lost (or whose
   * POST may still have been in flight when the app died) resurfaces as
   * 'unknown', keyed to the persisted attempt — never to whatever lot the
   * viewer happens to be looking at now. The read-only lookup resolves a
   * committed bid immediately; an uncommitted one stays honestly unknown
   * until the user taps "Check result" (which re-issues the same key).
   */
  useEffect(() => {
    markStaleLiveBidAttempts();
    if (!currentUserId) return;
    const attempt = getLatestPendingLiveBidAttempt(currentUserId, sessionId);
    if (!attempt) return;
    setLastBidId(attempt.clientBidId);
    setLastBidAmount(attempt.amount);
    setBidOutcome('unknown');
    let cancelled = false;
    void lookupBidOutcome(attempt).then((result) => {
      if (cancelled) return;
      if (result.status === 'accepted') {
        updateLiveBidAttempt(attempt.clientBidId, {
          state: 'accepted',
          lastCheckedAt: new Date().toISOString(),
        });
        if (result.lot) mergeLotDelta(setCurrentLot, result.lot);
        setBidOutcome('accepted');
      } else if (result.status === 'rejected') {
        updateLiveBidAttempt(attempt.clientBidId, {
          state: 'rejected',
          failureCode: result.code ?? null,
          lastCheckedAt: new Date().toISOString(),
        });
        setBidOutcome('rejected');
      }
      // 'unknown' stays unknown — the banner keeps its "Check result" path.
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed to the
    // session + account; a re-run per render would loop the lookup.
  }, [currentUserId, sessionId]);

  const handleBid = useCallback(async (amount: number) => {
    if (!currentLot) return;
    if (!requireAuth('place_bid')) return;
    setBidPending(true);
    setBidOutcome('submitting');
    haptic.medium();

    // The attempt identity is fixed BEFORE the POST: the caller generates
    // the idempotency key, pins the lot the bid is for, and persists the
    // record so a lost response is always recoverable — even after the app
    // restarts or the lot rolls over.
    const clientBidId = createStableId();
    const attemptLotId = currentLot.lotId ?? currentLot.id;
    const attempt: LiveBidAttemptRef = {
      sessionId,
      lotId: attemptLotId,
      amount,
      clientBidId,
    };
    saveLiveBidAttempt({
      clientBidId,
      userId: currentUserId,
      sessionId,
      lotId: attemptLotId,
      amount,
      state: 'sending',
      failureCode: null,
      requestStartedAt: new Date().toISOString(),
      lastCheckedAt: null,
      dismissed: false,
    });
    setLastBidId(clientBidId);
    setLastBidAmount(amount);

    try {
      const result = await placeStreamBid(sessionId, attemptLotId, amount, clientBidId);
      track('live_bid_placed', {
        stream_id: sessionId,
        bid_amount: amount,
        lot_id: attemptLotId,
        client_bid_id: clientBidId,
      });
      if (result.success) {
        updateLiveBidAttempt(clientBidId, {
          state: 'accepted',
          lastCheckedAt: new Date().toISOString(),
        });
        if (result.lot) mergeLotDelta(setCurrentLot, result.lot);
        setBidOutcome('accepted');
        haptic.success();
      } else {
        updateLiveBidAttempt(clientBidId, {
          state: 'rejected',
          failureCode: result.code ?? null,
          lastCheckedAt: new Date().toISOString(),
        });
        setBidOutcome('rejected');
        show(result.error ?? t('toast.bidFailed'), 'error');
        haptic.error();
      }
    } catch {
      // Transport-class failure — the POST may still have committed. The
      // attempt record is already durable; mark it 'unknown' so remount
      // recovery and "Check result" both converge on the server truth.
      updateLiveBidAttempt(clientBidId, { state: 'unknown' });
      setBidOutcome('unknown');
      haptic.warning();
    } finally {
      setBidPending(false);
      closeBidSheet();
    }
  }, [currentLot, currentUserId, haptic, sessionId, show, requireAuth, t, setCurrentLot, closeBidSheet]);

  const handleCheckBidStatus = useCallback(async () => {
    if (!lastBidId) return;

    // Recovery is keyed to the persisted attempt — its lotId is the lot
    // the bid was created for, which may differ from the lot on screen
    // after a rollover. There is no fallback to the displayed lot: the
    // recovery identity must be the durable record, never the currently
    // pinned lot, and a record belonging to a different signed-in user
    // must not be checked under this account.
    const persisted = getLiveBidAttempt(lastBidId);
    if (!persisted || persisted.userId !== currentUserId) return;
    const attempt: LiveBidAttemptRef = {
      sessionId: persisted.sessionId,
      lotId: persisted.lotId,
      amount: persisted.amount,
      clientBidId: persisted.clientBidId,
    };

    setBidCheckPending(true);
    haptic.light();
    try {
      const result = await checkBidStatus(attempt);
      if (result.status === 'accepted') {
        updateLiveBidAttempt(attempt.clientBidId, {
          state: 'accepted',
          lastCheckedAt: new Date().toISOString(),
        });
        if (result.lot) mergeLotDelta(setCurrentLot, result.lot);
        setBidOutcome('accepted');
        haptic.success();
      } else if (result.status === 'rejected') {
        updateLiveBidAttempt(attempt.clientBidId, {
          state: 'rejected',
          failureCode: result.code ?? null,
          lastCheckedAt: new Date().toISOString(),
        });
        setBidOutcome('rejected');
        show(result.error ?? t('toast.bidNotAccepted'), 'error');
        haptic.error();
      } else {
        show(t('toast.stillChecking'), 'info');
      }
    } catch {
      show(t('toast.stillChecking'), 'info');
    } finally {
      setBidCheckPending(false);
    }
  }, [currentUserId, haptic, lastBidId, show, t, setCurrentLot]);

  const handleBuyNow = useCallback(async () => {
    if (!currentLot) return;
    if (!requireAuth('purchase')) return;
    setBuyNowPending(true);
    haptic.medium();
    try {
      // The buy-now route needs the live_lots aggregate id — `id` is the
      // listing id for real sessions (same identity rule as settle).
      const result = await buyNowDuringStream(sessionId, currentLot.lotId ?? currentLot.id);
      if (result.success) {
        // Merge the sold-lot delta over the pinned lot — only the fields
        // the buy-now response carries are replaced (price, winner, order
        // link, status); the realtime lot.sold/lot.order_created events
        // converge everything else.
        if (result.lot) {
          const delta = result.lot;
          setCurrentLot((prev) => (prev ? { ...prev, ...delta } : prev));
        }
        const orderId = result.orderId ?? result.lot?.orderId ?? null;
        if (orderId) {
          haptic.success();
          // Same order machinery as lot settlement — the order is
          // reservation-bound, so Checkout takes orderId + reservationId.
          navigation.navigate('Checkout', {
            orderId,
            ...(result.reservationId ? { reservationId: result.reservationId } : {}),
          });
          setCurrentLot((prev) => (prev ? { ...prev, orderId } : prev));
        } else {
          show(t('toast.purchaseComplete'), 'success');
        }
      } else {
        show(result.error ?? t('toast.couldNotPurchase'), 'error');
      }
    } catch {
      // Network-class failure — the purchase may still have committed.
      // Honest copy only; the realtime sold/order events reconcile truth.
      show(t('toast.couldNotPurchase'), 'error');
    } finally {
      setBuyNowPending(false);
    }
  }, [currentLot, haptic, navigation, sessionId, show, requireAuth, t, setCurrentLot]);

  const handleCompleteCheckout = useCallback(async () => {
    if (!currentLot) return;
    if (!requireAuth('purchase')) return;
    setSettlePending(true);
    haptic.medium();
    try {
      // The settle endpoint needs the live_lots aggregate id — `id` is the
      // listing id for real sessions (lotId falls back to it when the
      // projection carries no linkage, e.g. demo).
      const result = await settleLot(sessionId, currentLot.lotId ?? currentLot.id);
      const orderId = result.orderId ?? currentLot.orderId ?? null;
      if (orderId) {
        haptic.success();
        // The order is reservation-bound (listing paused for this
        // checkout) — navigating by listingId would hit the wrong flow.
        navigation.navigate('Checkout', {
          orderId,
          ...(result.reservationId ? { reservationId: result.reservationId } : {}),
        });
        // The settlement states the hold it created, so the lot keeps it: the
        // dock can say what the window is instead of repeating "Complete
        // checkout", and a viewer who returns to the stream without opening
        // Checkout is not left without an answer.
        setCurrentLot((prev) =>
          prev
            ? {
                ...prev,
                orderId,
                reservationStatus: result.reservationStatus ?? null,
                reservationExpiresAt: result.reservationExpiresAt ?? null,
                reservationExpired: result.reservationExpired ?? null,
              }
            : prev,
        );
      } else {
        show(t('toast.checkoutError'), 'error');
        haptic.error();
      }
    } catch {
      show(t('toast.checkoutError'), 'error');
      haptic.error();
    } finally {
      setSettlePending(false);
    }
  }, [currentLot, haptic, navigation, requireAuth, sessionId, show, t, setCurrentLot]);

  // Dismissing the unknown-outcome banner — clears the banner and marks the
  // persisted attempt dismissed so a remount cannot resurface it. The record
  // itself is kept as an audit trail keyed to its original lot.
  const dismissUnknownBid = useCallback(() => {
    setBidOutcome('idle');
    if (lastBidId) {
      updateLiveBidAttempt(lastBidId, { dismissed: true });
    }
    setLastBidId(null);
  }, [lastBidId]);

  return {
    bidPending,
    buyNowPending,
    bidOutcome,
    bidCheckPending,
    settlePending,
    handleBid,
    handleCheckBidStatus,
    handleBuyNow,
    handleCompleteCheckout,
    dismissUnknownBid };
}
