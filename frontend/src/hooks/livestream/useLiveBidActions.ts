/**
 * useLiveBidActions — bid, buy-now, unknown-outcome re-check and winner
 * settlement for the live stream viewer.
 *
 * Owns:
 * - Bid submission flow with truthful outcomes (accepted / rejected /
 *   unknown — a timed-out bid may have committed, so it is never confirmed
 *   or dismissed without a real re-check)
 * - Immutable bid-attempt identity: every bid persists
 *   { userId, sessionId, lotId, amount, maxBid, clientBidId } BEFORE the
 *   POST, so a lost response, remount, relaunch or lot rollover can always
 *   be recovered against the attempt — never against the displayed lot.
 *   The armed ceiling (migration 358) is part of that identity: the
 *   same-key retry re-sends it.
 * - The dock's armed-ceiling state: set only from the bid response's
 *   `maxBidActive` contract flag (armed AND leading), retired by lot
 *   rollover or a broadcast naming a different leader — a displaced
 *   bidder's ceiling is dead and never rendered as active.
 * - Buy-now during stream, with the same unknown-outcome discipline: a
 *   network-class failure is ambiguous (the purchase may have committed),
 *   never an error toast and never a success — the warning notice re-checks
 *   through the engine's idempotent replay (winner_id + order_id anchored
 *   on the lot), and a deterministic server refusal keeps its honest error.
 * - Idempotent bid status re-check for the unknown-outcome banner
 * - Won-lot settlement → Checkout navigation — same unknown-outcome
 *   discipline on the settle call (the replay resolves through lot.order_id)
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
import { ApiRequestError, parseApiError } from '../../lib/apiClient';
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
  subscribeToBids,
  type BuyNowResult,
  type LiveBidAttemptRef } from '../../services/liveShoppingApi';
import { track } from '../../analytics';
import type { BidOutcome } from './types';

/**
 * The bidder's armed ceiling as the dock states it (migration 358). Set
 * ONLY from the bid response's `maxBidActive` contract flag — armed AND
 * leading — never inferred on-device. `lotId` pins the lot the ceiling was
 * committed for; `handleMasked` is the bidder's own masked handle from
 * their response, the only identity the displacement check can compare
 * against a broadcast's leader.
 */
export interface ArmedCeiling {
  lotId: string;
  /** GBP major units — the committed ceiling the response echoed. */
  amountGbp: number;
  handleMasked: string | null;
}

/** Which money mutation's outcome is unknown. Both resolve through the
 *  engine's idempotent replay on a same-lot retry — buy-now anchors on
 *  winner_id + order_id, settle on lot.order_id — so the retry can never
 *  double-create; an uncommitted mutation is simply completed now. */
type PurchaseCheckAction = 'buy_now' | 'settle';

interface PurchaseCheckRef {
  action: PurchaseCheckAction;
  /** The lot the mutation was created for — pinned before the POST, the
   *  same rule the bid attempt pins its lot by. */
  lotId: string;
}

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
  // The dock's armed-ceiling line — this bidder's own state, set only from
  // the response's maxBidActive flag (see ArmedCeiling).
  const [armedCeiling, setArmedCeiling] = useState<ArmedCeiling | null>(null);
  // The buy-now / settle unknown-outcome pin — null while no money
  // mutation is awaiting resolution.
  const [purchaseCheck, setPurchaseCheck] = useState<PurchaseCheckRef | null>(null);
  const [purchaseCheckPending, setPurchaseCheckPending] = useState(false);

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

  // ── Armed-ceiling retirement (migration 358) ──
  // The dock's max-bid line states the bidder's own armed ceiling. It is
  // set only from the response's maxBidActive flag and retired by the two
  // signals that can honestly kill it:
  //
  //   1. Lot rollover / terminal status — the ceiling was committed for a
  //      lot that is no longer the pinned, biddable one.
  //   2. Displacement — a same-lot broadcast naming a leader that is
  //      definitively NOT this bidder's masked handle. A displaced
  //      bidder's ceiling is dead the moment they are outbid (the engine's
  //      rule); the broadcast's masked leader handle is the only identity
  //      the client can compare. When the broadcast carries no leader
  //      (older deploy) or the stored handle is absent, absence is NOT
  //      evidence of displacement — the line stays until a response or a
  //      named leader answers.
  useEffect(() => {
    setArmedCeiling((prev) => {
      if (!prev) return prev;
      if (!currentLot) return null;
      const pinnedLotId = currentLot.lotId ?? currentLot.id;
      return prev.lotId === pinnedLotId && currentLot.status === 'active'
        ? prev
        : null;
    });
  }, [currentLot]);

  useEffect(() => {
    if (!armedCeiling) return;
    const { lotId, handleMasked } = armedCeiling;
    const unsub = subscribeToBids(sessionId, (payload) => {
      // Same-lot guard — the session hook's identity rule: the broadcast
      // lotId is the live_lots aggregate id, which may be stated as the
      // lot's `id` or its `listingId`.
      if (payload.lotId !== lotId) return;
      const leader = payload.leadingBidderHandleMasked;
      if (leader && handleMasked && leader !== handleMasked) {
        setArmedCeiling(null);
      }
    });
    return unsub;
  }, [sessionId, armedCeiling]);

  const handleBid = useCallback(async (amount: number, ceiling?: number) => {
    if (!currentLot) return;
    if (!requireAuth('place_bid')) return;
    setBidPending(true);
    setBidOutcome('submitting');
    haptic.medium();

    // The attempt identity is fixed BEFORE the POST: the caller generates
    // the idempotency key, pins the lot the bid is for, and persists the
    // record so a lost response is always recoverable — even after the app
    // restarts or the lot rolls over. The armed ceiling (when the sheet's
    // max-bid control is on) is part of that identity: the same-key retry
    // re-sends it, so the replayed contract matches the committed one.
    const clientBidId = createStableId();
    const attemptLotId = currentLot.lotId ?? currentLot.id;
    const attemptMaxBid = ceiling ?? null;
    const attempt: LiveBidAttemptRef = {
      sessionId,
      lotId: attemptLotId,
      amount,
      clientBidId,
      maxBid: attemptMaxBid,
    };
    saveLiveBidAttempt({
      clientBidId,
      userId: currentUserId,
      sessionId,
      lotId: attemptLotId,
      amount,
      maxBid: attemptMaxBid,
      state: 'sending',
      failureCode: null,
      requestStartedAt: new Date().toISOString(),
      lastCheckedAt: null,
      dismissed: false,
    });
    setLastBidId(clientBidId);
    setLastBidAmount(amount);

    try {
      const result = await placeStreamBid(
        sessionId,
        attemptLotId,
        amount,
        clientBidId,
        ceiling,
      );
      track('live_bid_placed', {
        stream_id: sessionId,
        bid_amount: amount,
        lot_id: attemptLotId,
        client_bid_id: clientBidId,
        max_bid: attemptMaxBid ?? undefined,
      });
      if (result.success) {
        updateLiveBidAttempt(clientBidId, {
          state: 'accepted',
          lastCheckedAt: new Date().toISOString(),
        });
        if (result.lot) mergeLotDelta(setCurrentLot, result.lot);
        setBidOutcome('accepted');
        haptic.success();
        // The dock's armed state reads the response's contract flag — the
        // engine states armed-and-leading there and nowhere else. A plain
        // bid, an instantly-outbid ceiling, or a rejected one all report
        // false/absent and retire any previously armed line: the flag, not
        // a local guess, decides.
        const committedCeiling = result.bid?.maxBid ?? ceiling ?? null;
        if (result.maxBidActive === true && committedCeiling != null) {
          setArmedCeiling({
            lotId: attemptLotId,
            amountGbp: committedCeiling,
            handleMasked: result.bid?.bidderHandleMasked ?? null,
          });
        } else {
          setArmedCeiling(null);
        }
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
      maxBid: persisted.maxBid,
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

  /** Apply a confirmed buy-now outcome: merge the sold-lot delta the
   *  response states (only onto the lot it was bought for — a rollover
   *  mid-request must not stamp the next lot) and hand the order to
   *  Checkout — the same hand-off the winner settlement uses. Shared by
   *  the primary call and the unknown-outcome retry so the two paths can
   *  never resolve differently. */
  const resolveBuyNowResult = useCallback((result: BuyNowResult, boughtLotId: string) => {
    if (result.lot) {
      const delta = result.lot;
      setCurrentLot((prev) => (
        prev && (prev.lotId ?? prev.id) === boughtLotId ? { ...prev, ...delta } : prev
      ));
    }
    const orderId = result.orderId ?? result.lot?.orderId ?? null;
    if (orderId) {
      haptic.success();
      // The order is reservation-bound, so Checkout takes
      // orderId + reservationId.
      navigation.navigate('Checkout', {
        orderId,
        ...(result.reservationId ? { reservationId: result.reservationId } : {}),
      });
      setCurrentLot((prev) => (
        prev && (prev.lotId ?? prev.id) === boughtLotId ? { ...prev, orderId } : prev
      ));
    } else {
      show(t('toast.purchaseComplete'), 'success');
    }
  }, [haptic, navigation, setCurrentLot, show, t]);

  /** Apply a confirmed settlement: hand the order to Checkout and keep the
   *  hold facts the settlement stated on the lot — the dock can say what
   *  the window is instead of repeating "Complete checkout", and a viewer
   *  who returns to the stream without opening Checkout is not left
   *  without an answer. Shared by the primary call and the retry. */
  const applySettledOrder = useCallback((
    orderId: string,
    hold: {
      reservationId: string | null;
      reservationStatus?: BuyNowResult['reservationStatus'];
      reservationExpiresAt?: string | null;
      reservationExpired?: boolean | null;
    },
    settledLotId: string,
  ) => {
    haptic.success();
    // The order is reservation-bound (listing paused for this checkout) —
    // navigating by listingId would hit the wrong flow.
    navigation.navigate('Checkout', {
      orderId,
      ...(hold.reservationId ? { reservationId: hold.reservationId } : {}),
    });
    setCurrentLot((prev) => (
      prev && (prev.lotId ?? prev.id) === settledLotId
        ? {
            ...prev,
            orderId,
            reservationStatus: hold.reservationStatus ?? null,
            reservationExpiresAt: hold.reservationExpiresAt ?? null,
            reservationExpired: hold.reservationExpired ?? null,
          }
        : prev
    ));
  }, [haptic, navigation, setCurrentLot]);

  const handleBuyNow = useCallback(async () => {
    if (!currentLot) return;
    if (!requireAuth('purchase')) return;
    setBuyNowPending(true);
    haptic.medium();
    // The buy-now route needs the live_lots aggregate id — `id` is the
    // listing id for real sessions (same identity rule as settle). Pinned
    // before the POST so an unknown outcome resolves against THIS lot,
    // never whatever lot is on screen when the check runs.
    const attemptLotId = currentLot.lotId ?? currentLot.id;
    try {
      const result = await buyNowDuringStream(sessionId, attemptLotId);
      if (result.success) {
        resolveBuyNowResult(result, attemptLotId);
      } else {
        // A deterministic server refusal (409 LOT_SOLD / NOT_PURCHASABLE /
        // BUY_NOW_NOT_AVAILABLE / window closed, 403 self-buy) — a real
        // answer, safe to surface as an error.
        show(result.error ?? t('toast.couldNotPurchase'), 'error');
        haptic.error();
      }
    } catch {
      // Network-class failure — the POST may still have committed. The
      // outcome is ambiguous: never a failure toast, never a success.
      // Hold the lot identity and offer the idempotent re-check; the
      // engine resolves a committed purchase through winner_id +
      // order_id, so the same-lot retry can never double-create. The
      // realtime lot.sold / lot.order_created events converge the rest
      // of the surface either way.
      setPurchaseCheck({ action: 'buy_now', lotId: attemptLotId });
      haptic.warning();
    } finally {
      setBuyNowPending(false);
    }
  }, [currentLot, haptic, sessionId, show, requireAuth, t, resolveBuyNowResult]);

  const handleCompleteCheckout = useCallback(async () => {
    if (!currentLot) return;
    if (!requireAuth('purchase')) return;
    setSettlePending(true);
    haptic.medium();
    // The settle endpoint needs the live_lots aggregate id — `id` is the
    // listing id for real sessions (lotId falls back to it when the
    // projection carries no linkage, e.g. demo).
    const attemptLotId = currentLot.lotId ?? currentLot.id;
    try {
      const result = await settleLot(sessionId, attemptLotId);
      const orderId = result.orderId ?? currentLot.orderId ?? null;
      if (orderId) {
        applySettledOrder(orderId, result, attemptLotId);
      } else {
        show(t('toast.checkoutError'), 'error');
        haptic.error();
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.status !== undefined) {
        // The server answered — a terminal refusal (LOT_NOT_SETTLABLE,
        // LOT_NO_WINNER, ...). An honest error, not an unknown outcome.
        show(parseApiError(error, t('toast.checkoutError')).message, 'error');
        haptic.error();
      } else {
        // Network-class failure — the settlement may have committed (the
        // order may already exist). Pin the lot and offer the re-check;
        // the engine's replay resolves through lot.order_id.
        setPurchaseCheck({ action: 'settle', lotId: attemptLotId });
        haptic.warning();
      }
    } finally {
      setSettlePending(false);
    }
  }, [currentLot, haptic, requireAuth, sessionId, show, t, applySettledOrder]);

  /**
   * Resolve an unknown buy-now or settlement outcome. The retry is the
   * SAME endpoint with the SAME lot identity — the engine's replay
   * (winner_id + order_id for buy-now, lot.order_id for settle) resolves
   * the committed order instead of creating a second one, and an
   * uncommitted mutation is simply completed now. A terminal refusal
   * clears the notice with the server's honest error; a further transport
   * failure keeps the notice — the outcome stays unknown.
   */
  const handleCheckPurchaseStatus = useCallback(async () => {
    if (!purchaseCheck) return;
    setPurchaseCheckPending(true);
    haptic.light();
    try {
      if (purchaseCheck.action === 'buy_now') {
        const result = await buyNowDuringStream(sessionId, purchaseCheck.lotId);
        if (!result.success) {
          // A terminal refusal in the gap (the lot sold another way, the
          // window closed, the bid outran the price) — honest error.
          show(result.error ?? t('toast.couldNotPurchase'), 'error');
          haptic.error();
          setPurchaseCheck(null);
          return;
        }
        resolveBuyNowResult(result, purchaseCheck.lotId);
        setPurchaseCheck(null);
        return;
      }
      const result = await settleLot(sessionId, purchaseCheck.lotId);
      const orderId = result.orderId ?? null;
      if (orderId) {
        applySettledOrder(orderId, result, purchaseCheck.lotId);
      } else {
        // The settlement stated no order — nothing to hand off, and no
        // order is fabricated.
        show(t('toast.checkoutError'), 'error');
        haptic.error();
      }
      setPurchaseCheck(null);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status !== undefined) {
        show(parseApiError(error, t('toast.checkoutError')).message, 'error');
        haptic.error();
        setPurchaseCheck(null);
      }
      // Transport failure — stay honestly unknown; the check remains.
    } finally {
      setPurchaseCheckPending(false);
    }
  }, [purchaseCheck, sessionId, haptic, show, t, resolveBuyNowResult, applySettledOrder]);

  /** Dismissing the unknown-outcome notice — the dock's Buy Now /
   *  Complete checkout buttons remain the same idempotent retry, and the
   *  realtime sold/order events converge the surface. The outcome itself
   *  is never fabricated one way or the other. */
  const dismissPurchaseCheck = useCallback(() => {
    setPurchaseCheck(null);
  }, []);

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
    /** This bidder's armed ceiling (migration 358) — non-null only while
     *  the response's maxBidActive flag said armed-and-leading and no
     *  displacement signal has retired it. The dock renders its max-bid
     *  line from this; null renders nothing (fail-closed). */
    armedCeiling,
    /** The buy-now / settle unknown-outcome pin — null while no money
     *  mutation awaits resolution. The screen renders the warning notice
     *  from it and re-checks through handleCheckPurchaseStatus. */
    purchaseCheck,
    purchaseCheckPending,
    handleBid,
    handleCheckBidStatus,
    handleBuyNow,
    handleCompleteCheckout,
    handleCheckPurchaseStatus,
    dismissUnknownBid,
    dismissPurchaseCheck };
}
