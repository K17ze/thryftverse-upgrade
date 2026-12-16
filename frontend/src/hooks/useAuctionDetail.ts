import React from 'react';
import { useToast } from '../context/ToastContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useConnectivity } from '../hooks/useConnectivity';
import { useSignupWall } from '../hooks/useSignupWall';
import { isMutationOutcomeUnknown, parseApiError } from '../lib/apiClient';
import { requestPushPermissionWithSoftAsk } from '../lib/pushPermission';
import { useRealtimeEvent } from '../platform/realtime';
import {
  useBucketedServerClock,
  type AuctionEffectiveState,
} from '../hooks/useServerClock';
import {
  getAuctionDetail,
  placeAuctionBid,
  placeAuctionPreBid,
  cancelAuctionPreBid,
  buyAuctionNow,
  cancelAuction,
  payAuction,
  acceptHighestBid,
  endAuctionEarly,
  acceptSecondChance,
  declineSecondChance,
  addToWatchlist,
  removeFromWatchlist,
  listAuctions,
  retractAuctionBid,
  cancelAuctionBid,
  fetchAuctionPaymentStatus,
  RetractBidError,
  type AuctionDetail,
  type AuctionBidActivity,
  type AuctionDetailResponse,
  type BidRetractionReason,
  type BuyNowResult,
  type MarketAuction,
  type MarketAuctionBidResult,
  type PlaceAuctionPreBidResult,
} from '../services/marketApi';
import {
  resolveEffectiveState,
  detectLifecycleTransition,
} from '../utils/auctionDetailLogic';
import { createStableId } from '../utils/createStableId';
import { useStore } from '../store/useStore';
import {
  captureBidIntent,
  clearBidIntent,
} from '../services/bidIntentStore';
import { waitForPaymentIntentSettlement } from '../services/checkoutPaymentIntent';
import {
  fetchPaymentIntentSheetConfig,
  presentStripePaymentSheet,
} from '../services/paymentSheetFlow';

export interface UseAuctionDetailOptions {
  openBidSheet?: boolean;
  initialBidAmount?: number;
}

/**
 * A confirmation request emitted by the hook for the calling screen to
 * render via `<ConfirmationSheet>`. Hooks cannot render UI, so they expose
 * a request object and the screen binds it to the sheet.
 */
/** Client-authored transaction failures carry a commerce.transaction.*
 *  messageKey so sheets resolve them through transactionErrorText();
 *  `message` stays the honest English fallback (wave-90 contract). */
function txError(message: string, messageKey: string): Error {
  return Object.assign(new Error(message), { messageKey });
}

export interface AuctionConfirmationRequest {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  variant: 'default' | 'danger';
  onConfirm: () => void | Promise<void>;
}

/**
 * Payload of `auction.bid.created` on the `auction:{auctionId}` topic
 * (publish site: backend/api index.ts, POST /auctions/:auctionId/bids).
 * `amountGbp` is the challenger's raw submission — `currentBidGbp` is
 * the post-resolution top bid and can sit above it whenever proxy
 * defence/advance rows fired in the same transaction, so patches
 * prefer `currentBidGbp`. `auctionSequence`/`bidId` are emitted by the
 * proxy-bidding backend; envelopes from before that change omit them,
 * so all three stay optional.
 */
interface AuctionBidCreatedPayload {
  auctionId: string;
  bidderId: string;
  amountGbp: number;
  /** Post-resolution top bid — falls back to `amountGbp` on envelopes
   *  that predate the proxy-bidding publish. */
  currentBidGbp?: number;
  bidCount: number;
  isBuyNow: boolean;
  endsAt: string;
  extended: boolean;
  /** Seconds this bid added — null when no extension applied. Older
   *  envelopes omit it; `extended` remains the durable flag. */
  extendedBySeconds?: number | null;
  /** Total extensions on the lot after this bid — patches the local
   *  auction so the 'extended' state survives without a refetch. */
  extensionCount?: number;
  /** Per-auction LEDGER-ROW sequence — a single bid event can write
   *  several rows (auto-defence + advance), so it is not contiguous
   *  per event and must not feed gap detection; the envelope `seq` is
   *  the per-topic event counter. Still useful for reconciling
   *  `AuctionDetail.auctionSequence` on the patched object. */
  auctionSequence?: number;
  bidId?: number;
}

/**
 * Payload of `auction.bid.retracted` on the `auction:{auctionId}` topic
 * (publish site: backend/api index.ts, the shared bid-withdrawal route
 * behind POST …/retract and the seller's …/cancel). The echo carries the
 * post-withdrawal standing price — the retracted bidder's whole ledger
 * (ceiling + auto rows) is already out of it. The wire no longer names
 * the bidder — the handler only consumes the price/count/minimum echo.
 */
interface AuctionBidRetractedPayload {
  auctionId: string;
  bidCount: number;
  currentBidGbp: number;
  minimumNextBidGbp?: number | null;
}

/**
 * Payload of `auction.prebid.updated` on the `auction:{auctionId}` topic
 * (publish site: backend/api index.ts, POST /auctions/:auctionId/prebids
 * and DELETE …/prebids/mine). Count-only by contract — pre-bid amounts
 * never ride a realtime frame, so the patch touches `preBidCount` and
 * nothing else; the viewer's own row still comes back on the next
 * authoritative detail read.
 */
interface AuctionPreBidUpdatedPayload {
  auctionId: string;
  preBidCount: number;
}

export interface UseAuctionDetailResult {
  // ── Data ──
  auction: AuctionDetail | null;
  bidActivity: AuctionBidActivity[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  relatedAuctions: MarketAuction[];
  relatedLoading: boolean;
  lastFetchAt: number | null;
  setLoading: React.Dispatch<React.SetStateAction<boolean>>;

  // ── Server clock / timing ──
  serverNowRef: React.MutableRefObject<string | null>;
  secondClock: number;
  minuteClock: number;
  needsResync: boolean;
  resyncFailed: boolean;
  isTransitionRefreshing: boolean;
  effectiveState: AuctionEffectiveState | null;

  // ── Bidding / transaction state ──
  bidSheetVisible: boolean;
  setBidSheetVisible: React.Dispatch<React.SetStateAction<boolean>>;
  preBidSheetVisible: boolean;
  setPreBidSheetVisible: React.Dispatch<React.SetStateAction<boolean>>;
  buyNowSheetVisible: boolean;
  setBuyNowSheetVisible: React.Dispatch<React.SetStateAction<boolean>>;
  isSubmittingBid: boolean;
  isSubmittingPreBid: boolean;
  isBuyNowLoading: boolean;
  watchToggling: boolean;
  isCancelLoading: boolean;
  isPayLoading: boolean;
  isAcceptHighestBidLoading: boolean;
  isAcceptSecondChanceLoading: boolean;
  isDeclineSecondChanceLoading: boolean;

  // ── Handlers ──
  fetchDetail: () => Promise<AuctionDetailResponse | null>;
  handleRefresh: () => void;
  handleToggleWatch: () => Promise<void>;
  openBidSheet: () => void;
  closeBidSheet: () => void;
  /** Places the bid and returns the server result so the sheet can
   *  surface the anti-sniping echo (`auction.extended`/`endsAt`)
   *  truthfully — only the committed bid's own response can claim an
   *  extension. */
  handleSubmitBid: (gbpAmount: number, idempotencyKey: string, maxBidGbp?: number) => Promise<MarketAuctionBidResult>;
  openPreBidSheet: () => void;
  closePreBidSheet: () => void;
  /** Place or raise the viewer's scheduled-auction pre-bid. Sheet owns
   *  error/success presentation; this only performs the write and the
   *  authoritative refresh. */
  handleSubmitPreBid: (gbpAmount: number, idempotencyKey: string, maxBidGbp?: number) => Promise<PlaceAuctionPreBidResult>;
  /** Withdraw the pending pre-bid before go-live — throws so the sheet
   *  can render the server-declared reason verbatim. */
  handleWithdrawPreBid: () => Promise<{ ok: true; preBidCount: number }>;
  openBuyNowSheet: () => void;
  closeBuyNowSheet: () => void;
  handleSubmitBuyNow: (gbpAmount: number, idempotencyKey: string) => Promise<BuyNowResult>;
  handleAcceptHighestBid: () => Promise<void>;
  handlePayNow: () => Promise<void>;
  handleAcceptSecondChance: () => Promise<void>;
  handleDeclineSecondChance: () => Promise<void>;
  handleCancelAuction: () => void;
  cancelAuctionConfirmation: AuctionConfirmationRequest | null;
  dismissCancelAuctionConfirmation: () => void;
  /** G-07: seller ends a live auction early — sells to the high bidder.
   *  Exposed as a confirmation request; the sheet owns the commit. */
  handleEndEarlyAuction: () => void;
  endEarlyAuctionConfirmation: AuctionConfirmationRequest | null;
  dismissEndEarlyAuctionConfirmation: () => void;
  isEndEarlyLoading: boolean;
  refreshDetailForTransaction: () => Promise<AuctionDetailResponse | null>;

  // ── Bid retraction (eBay grammar — withdraws ALL of the bidder's
  // rows on the auction, not just the tapped row) ──
  /** The bid row the retract sheet is open against; null closes it. */
  retractTarget: AuctionBidActivity | null;
  /** Server-declared failure mapped to honest copy — stays in the
   *  sheet until the next attempt or dismissal. */
  retractError: string | null;
  isRetractingBid: boolean;
  requestRetractBid: (bid: AuctionBidActivity) => void;
  dismissRetractBid: () => void;
  confirmRetractBid: (reason: BidRetractionReason) => Promise<void>;

  // ── Seller bid removal (POST …/bids/:bidId/cancel — the seller's act
  // on a bidder's row; the stored reason is pinned server-side) ──
  /** The bid row the remove sheet is open against; null closes it. */
  removeBidTarget: AuctionBidActivity | null;
  /** Server-declared failure mapped to honest copy — reads back inside
   *  the sheet, never as a toast that assumes the seller can still act. */
  removeBidError: string | null;
  isRemovingBid: boolean;
  requestRemoveBid: (bid: AuctionBidActivity) => void;
  dismissRemoveBid: () => void;
  confirmRemoveBid: (note?: string) => Promise<void>;
}

export function useAuctionDetail(
  auctionId: string,
  options: UseAuctionDetailOptions = {},
): UseAuctionDetailResult {
  const { show } = useToast();
  const { t } = useAppTranslation('commerce');
  const { isOffline } = useConnectivity();
  const { requireAuth } = useSignupWall();
  const currentUser = useStore((state) => state.currentUser);

  const [auction, setAuction] = React.useState<AuctionDetail | null>(null);
  const [bidActivity, setBidActivity] = React.useState<AuctionBidActivity[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [bidSheetVisible, setBidSheetVisible] = React.useState(false);
  const [preBidSheetVisible, setPreBidSheetVisible] = React.useState(false);
  const [buyNowSheetVisible, setBuyNowSheetVisible] = React.useState(false);
  const [isSubmittingBid, setIsSubmittingBid] = React.useState(false);
  const [isSubmittingPreBid, setIsSubmittingPreBid] = React.useState(false);
  const [isBuyNowLoading, setIsBuyNowLoading] = React.useState(false);
  const [watchToggling, setWatchToggling] = React.useState(false);
  // Per App Store / Google Play 2026 guidelines, push permission is requested
  // only after a meaningful user action — here, after the user watches/favorites
  // an auction for the first time. The ref guards within-session re-prompting;
  // requestPushPermissionWithSoftAsk shows an in-app pre-prompt before the
  // one-shot OS prompt and persists an AsyncStorage flag across sessions.
  const favoritePushAskedRef = React.useRef(false);
  const [isTransitionRefreshing, setIsTransitionRefreshing] = React.useState(false);
  const [relatedAuctions, setRelatedAuctions] = React.useState<MarketAuction[]>([]);
  const [relatedLoading, setRelatedLoading] = React.useState(false);
  const [lastFetchAt, setLastFetchAt] = React.useState<number | null>(null);
  const [isCancelLoading, setIsCancelLoading] = React.useState(false);
  const [cancelAuctionConfirmation, setCancelAuctionConfirmation] =
    React.useState<AuctionConfirmationRequest | null>(null);
  const [isEndEarlyLoading, setIsEndEarlyLoading] = React.useState(false);
  const [endEarlyAuctionConfirmation, setEndEarlyAuctionConfirmation] =
    React.useState<AuctionConfirmationRequest | null>(null);
  const [isPayLoading, setIsPayLoading] = React.useState(false);
  // Stable idempotency keys for payment / second-chance operations.
  // Generated once per logical operation and reused across retries so the
  // backend can deduplicate unknown-outcome requests (AGENTS.md §28).
  const payIdempotencyKeyRef = React.useRef<string | null>(null);
  const secondChanceIdempotencyKeyRef = React.useRef<string | null>(null);
  const [isAcceptSecondChanceLoading, setIsAcceptSecondChanceLoading] = React.useState(false);
  const [isDeclineSecondChanceLoading, setIsDeclineSecondChanceLoading] = React.useState(false);
  const [isAcceptHighestBidLoading, setIsAcceptHighestBidLoading] = React.useState(false);
  // Bidder retract — the reason sheet commits the wire's withdraw-all
  // write; a refused retraction keeps its error in the sheet so the
  // real code reads back, not a toast that assumes it can still run.
  const [retractTarget, setRetractTarget] = React.useState<AuctionBidActivity | null>(null);
  const [retractError, setRetractError] = React.useState<string | null>(null);
  const [isRetractingBid, setIsRetractingBid] = React.useState(false);
  // Seller bid removal — the same withdrawal route core, actor 'seller'.
  // The optional note is courtesy copy for the bidder's notification; the
  // stored retracted_reason ('seller_cancelled') never comes from here.
  const [removeBidTarget, setRemoveBidTarget] = React.useState<AuctionBidActivity | null>(null);
  const [removeBidError, setRemoveBidError] = React.useState<string | null>(null);
  const [isRemovingBid, setIsRemovingBid] = React.useState(false);

  const serverNowRef = React.useRef<string | null>(null);
  const { secondClock, minuteClock, resync, needsResync, resyncFailed, markResyncFailed, clearResyncFailed } =
    useBucketedServerClock(serverNowRef.current);

  const prevLifecycleRef = React.useRef<AuctionEffectiveState | null>(null);

  // ── Realtime bid events ──
  // Subscribe to the auction topic so every bid event updates the detail
  // state instantly, with a full resync behind it for the fields the
  // payload does not carry. The topic id is lowercased to mirror the
  // server's normalizeTopic() — envelope topics arrive normalized, so a
  // mixed-case id would never match the client-side dispatch key.
  // Watermark for realtime gap detection — envelope seq only, keyed by
  // topic so a remount onto a different auction can never compare
  // across counters.
  const lastBidEventSeqRef = React.useRef<{ topic: string; seq: number } | null>(null);
  const bidEvent = useRealtimeEvent<AuctionBidCreatedPayload>(
    auctionId ? `auction:${auctionId.trim().toLowerCase()}` : '',
    'auction.bid.created',
  );
  // Same topic, withdrawal side — a retracted participation repaints
  // the standing price and drops the bidder's ledger rows.
  const retractEvent = useRealtimeEvent<AuctionBidRetractedPayload>(
    auctionId ? `auction:${auctionId.trim().toLowerCase()}` : '',
    'auction.bid.retracted',
  );
  // Scheduled-lot commitments — count only; the frame never carries an
  // amount, so the patch is the public counter plus a resync for the
  // viewer's own private row.
  const preBidEvent = useRealtimeEvent<AuctionPreBidUpdatedPayload>(
    auctionId ? `auction:${auctionId.trim().toLowerCase()}` : '',
    'auction.prebid.updated',
  );

  // Guard against async state updates after the component unmounts.
  // fetchDetail and fetchRelatedAuctions both await network calls and
  // then call setState; without this guard those calls would fire on
  // an unmounted component, causing a memory-leak warning.
  const isMountedRef = React.useRef(true);
  React.useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  // ── Refresh-in-progress guard ────────────────────────────────────
  // Prevents race conditions between 5 independent refresh sources:
  // polling, manual pull-to-refresh, lifecycle transitions, server clock
  // resync, and post-bid refresh. Without this guard, concurrent
  // fetchDetail() calls cause UI flickering, state thrashing, and
  // excessive API load — the root cause of the "worse" auction experience.
  const isFetchingRef = React.useRef(false);
  // Set when a bid event lands while a fetch is in flight — that
  // in-flight response may predate the bid's commit and would stomp
  // the event's instant patch when it resolves. fetchDetail clears the
  // flag in `finally` and runs one trailing pass; each fetch ends the
  // flag, so a dirty window costs exactly one extra request.
  const bidEventPendingRef = React.useRef(false);
  // Latest-closure ref for the trailing refetch — fetchDetail cannot
  // reference itself inside its own useCallback deps, and the ref
  // guarantees the follow-up hits the current auctionId even if the
  // callback's identity changed mid-flight.
  const fetchDetailRef = React.useRef<() => Promise<AuctionDetailResponse | null>>(
    () => Promise.resolve(null),
  );

  const fetchDetail = React.useCallback(async (): Promise<AuctionDetailResponse | null> => {
    // Block concurrent calls — the most recent caller will get null.
    // This is safe because the next polling tick or user action will retry.
    if (isFetchingRef.current) return null;
    isFetchingRef.current = true;
    try {
      const res = await getAuctionDetail(auctionId);
      if (!isMountedRef.current) return null;
      serverNowRef.current = res.serverNow;
      setAuction(res.auction);
      setBidActivity(res.bidActivity);
      setError(null);
      setLastFetchAt(Date.now());
      resync(res.serverNow);
      clearResyncFailed();
      return res;
    } catch (err) {
      if (!isMountedRef.current) return null;
      const parsed = parseApiError(err, t('auction.detail.loadFailed'));
      setError(parsed.message);
      markResyncFailed();
      return null;
    } finally {
      isFetchingRef.current = false;
      if (isMountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
      // A bid event during this fetch marked the snapshot dirty — run
      // one trailing pass so the patch reconciles with ledger truth
      // instead of the stale response standing. The flag clears before
      // the call, so a further event re-arms it rather than chaining.
      if (bidEventPendingRef.current) {
        bidEventPendingRef.current = false;
        void fetchDetailRef.current();
      }
    }
  }, [auctionId, resync, clearResyncFailed, markResyncFailed, t]);
  fetchDetailRef.current = fetchDetail;

  // ── Winner-payment reconciliation ──
  // `GET /auctions/:id/payment-status` is the only authoritative read for a
  // won lot, and the only one that repairs a captured intent whose auction
  // settle never landed. Native previously had no such read: a winner whose
  // pay response was lost could only re-send the payment, and a lot sitting
  // in 'awaiting_payment' after a successful capture never healed.
  const winnerPaymentReconciledRef = React.useRef<string | null>(null);
  const reconcileWinnerPayment = React.useCallback(async (opts?: { silent?: boolean }) => {
    if (!auctionId) return;
    try {
      const status = await fetchAuctionPaymentStatus(auctionId);
      if (!isMountedRef.current) return;
      if (status.paymentStatus === 'paid') {
        if (!opts?.silent) show(t('auction.detail.payConfirmed'), 'success');
        await fetchDetailRef.current();
        return;
      }
      if (status.settlementState === 'requires_reconciliation') {
        show(
          status.settlementReason
            ?? t('auction.detail.paymentReview'),
          'error',
        );
        await fetchDetailRef.current();
      }
    } catch {
      // Advisory read — the pay flow still owns the outcome and its copy.
    }
  }, [auctionId, show, t]);

  // A winner returning to a lot that is still 'awaiting_payment' may have a
  // captured-but-unsettled payment from an earlier session. Reconcile once per
  // auction id so the read cannot loop through fetchDetail.
  // The gate compares the winner id — an entitled read: the wire serves the
  // raw id to the winner and the seller only, and `viewerState` is 'won'
  // only on settled/ended/cancelled rows, so it cannot answer this
  // awaiting_payment window. For every other viewer the id is null and
  // "not you" resolves without an identity leak.
  React.useEffect(() => {
    if (!auction || !currentUser?.id) return;
    if (auction.lifecycle !== 'awaiting_payment') return;
    if (auction.winnerBidderId !== currentUser.id) return;
    if (winnerPaymentReconciledRef.current === auction.id) return;
    winnerPaymentReconciledRef.current = auction.id;
    void reconcileWinnerPayment();
  }, [auction, currentUser?.id, reconcileWinnerPayment]);

  // ── Realtime bid handling ──
  // Every `auction.bid.created` applies its payload to the local auction
  // immediately — a contiguous rival bid must repaint the price and
  // countdown, not wait on the next poll — and then schedules a full
  // fetchDetail for the fields the event does not carry (ledger rows,
  // viewer state, resolved minimum next bid). Gap detection rides the
  // envelope's per-topic event seq — payload.auctionSequence is a
  // per-ledger-row counter that one bid event can advance by more than
  // one (defence + advance rows), so it produced phantom gaps exactly
  // when proxy wars made the instant patch matter. A gap skips the
  // patch and resyncs wholesale through the same fetchDetail; a fetch
  // already in flight is marked dirty so its stale response cannot
  // stomp the patch.
  React.useEffect(() => {
    const payload = bidEvent?.payload;
    if (!payload) return;
    // The topic is already auction-scoped — a frame naming another
    // auction can only be malformed; drop it rather than patch wrongly.
    if (
      typeof payload.auctionId === 'string' &&
      payload.auctionId.toLowerCase() !== auctionId.trim().toLowerCase()
    ) {
      return;
    }

    // The first event on the topic just records the watermark — there
    // is no baseline to compare against until then.
    const seq = bidEvent?.seq ?? null;
    const last = lastBidEventSeqRef.current;
    const missedEvents =
      seq != null &&
      last != null &&
      last.topic === bidEvent?.topic &&
      seq > last.seq + 1;
    if (seq != null && bidEvent) {
      lastBidEventSeqRef.current = { topic: bidEvent.topic, seq };
    }

    if (!missedEvents) {
      setAuction((prev) => {
        if (!prev) return prev;
        if (
          typeof payload.auctionId === 'string' &&
          prev.id.toLowerCase() !== payload.auctionId.toLowerCase()
        ) {
          return prev;
        }
        return {
          ...prev,
          // currentBidGbp is the post-resolution price — proxy
          // defence/advance rows can push it past the raw amountGbp.
          currentBidGbp: payload.currentBidGbp ?? payload.amountGbp,
          bidCount: payload.bidCount,
          // Authoritative post-extension close — the countdown reads
          // this field, so an extended lot repaints immediately.
          endsAt: payload.endsAt,
          // A single bid event can apply at most one extension — when an
          // older envelope omits the count, `extended` bumps it by one.
          extensionCount:
            payload.extensionCount ??
            (payload.extended === true
              ? (prev.extensionCount ?? 0) + 1
              : prev.extensionCount),
          auctionSequence: payload.auctionSequence ?? prev.auctionSequence,
        };
      });
    }

    if (isFetchingRef.current) {
      bidEventPendingRef.current = true;
    }
    void fetchDetail();
  }, [bidEvent, auctionId, fetchDetail]);

  // ── Realtime retraction handling ──
  // `auction.bid.retracted` fires for bidder retractions AND seller
  // bid-cancels (same withdrawal route). The echo carries the standing
  // price after the bidder's rows came out — patch it instantly, then
  // resync wholesale: the marked ledger rows, the recomputed viewer
  // state and the released proxy ceiling only exist on the detail read.
  React.useEffect(() => {
    const payload = retractEvent?.payload;
    if (!payload) return;
    // The topic is already auction-scoped — a frame naming another
    // auction can only be malformed; drop it rather than patch wrongly.
    if (
      typeof payload.auctionId === 'string' &&
      payload.auctionId.toLowerCase() !== auctionId.trim().toLowerCase()
    ) {
      return;
    }

    setAuction((prev) => {
      if (!prev) return prev;
      if (
        typeof payload.auctionId === 'string' &&
        prev.id.toLowerCase() !== payload.auctionId.toLowerCase()
      ) {
        return prev;
      }
      return {
        ...prev,
        currentBidGbp: payload.currentBidGbp,
        bidCount: payload.bidCount,
        minimumNextBidGbp: payload.minimumNextBidGbp ?? prev.minimumNextBidGbp,
      };
    });

    if (isFetchingRef.current) {
      bidEventPendingRef.current = true;
    }
    void fetchDetail();
  }, [retractEvent, auctionId, fetchDetail]);

  // ── Realtime pre-bid count ──
  // `auction.prebid.updated` carries the public pending count only —
  // amounts never ride a frame. Patch the counter instantly, then run
  // the same trailing resync: the viewer's own commitment row and the
  // seller projection only exist on the detail read.
  React.useEffect(() => {
    const payload = preBidEvent?.payload;
    if (!payload) return;
    if (
      typeof payload.auctionId === 'string' &&
      payload.auctionId.toLowerCase() !== auctionId.trim().toLowerCase()
    ) {
      return;
    }
    setAuction((prev) => {
      if (!prev) return prev;
      if (
        typeof payload.auctionId === 'string' &&
        prev.id.toLowerCase() !== payload.auctionId.toLowerCase()
      ) {
        return prev;
      }
      return { ...prev, preBidCount: payload.preBidCount };
    });

    if (isFetchingRef.current) {
      bidEventPendingRef.current = true;
    }
    void fetchDetail();
  }, [preBidEvent, auctionId, fetchDetail]);

  React.useEffect(() => {
    void fetchDetail();
  }, [fetchDetail]);

  const fetchRelatedAuctions = React.useCallback(async (category: string | null, currentId: string) => {
    setRelatedLoading(true);
    try {
      const result = await listAuctions({ status: 'live', category: category ?? undefined, limit: 6 });
      if (!isMountedRef.current) return;
      setRelatedAuctions(result.items.filter((a) => a.id !== currentId).slice(0, 4));
    } catch {
      if (!isMountedRef.current) return;
      setRelatedAuctions([]);
    } finally {
      if (isMountedRef.current) setRelatedLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (auction?.category) {
      void fetchRelatedAuctions(auction.category, auction.id);
    } else if (auction) {
      void fetchRelatedAuctions(null, auction.id);
    }
  }, [auction?.id, auction?.category, fetchRelatedAuctions]);

  React.useEffect(() => {
    if (needsResync) {
      void fetchDetail();
    }
  }, [needsResync, fetchDetail]);

  const effectiveState = React.useMemo(() => {
    if (!auction) return null;
    return resolveEffectiveState(auction, minuteClock);
  }, [auction, minuteClock]);

  React.useEffect(() => {
    if (!effectiveState) return;
    if (
      prevLifecycleRef.current !== null &&
      !isTransitionRefreshing &&
      detectLifecycleTransition(prevLifecycleRef.current, effectiveState)
    ) {
      setIsTransitionRefreshing(true);
      void fetchDetail().finally(() => {
        if (isMountedRef.current) setIsTransitionRefreshing(false);
      });
    }
    prevLifecycleRef.current = effectiveState;
  }, [effectiveState, fetchDetail, isTransitionRefreshing]);

  // Authoritative refresh that returns the fetched snapshot for transaction preflight
  const refreshDetailForTransaction = React.useCallback(async (): Promise<AuctionDetailResponse | null> => {
    return fetchDetail();
  }, [fetchDetail]);

  // Auto-open BidSheet when arriving from an outbid notification
  React.useEffect(() => {
    if (options.openBidSheet && auction && !loading && !bidSheetVisible) {
      // Only auto-open if the auction is still live (bidding is possible)
      const effectiveState = auction.lifecycle;
      if (effectiveState === 'live') {
        setBidSheetVisible(true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.openBidSheet, auction, loading]);

  // ── Real-time polling for live auctions ──────────────────────────
  // During a live auction, poll the backend every 10s so competing bids,
  // outbid status, and bid activity update without manual refresh.
  // Upcoming auctions poll every 45s (price changes are unlikely but
  // the auction may transition to live). Terminal auctions stop polling.
  // The isFetchingRef guard inside fetchDetail prevents overlapping calls.
  const isLive = effectiveState === 'live';
  const isUpcoming = effectiveState === 'upcoming';
  const pollIntervalMs = isLive ? 10_000 : isUpcoming ? 45_000 : 0;

  React.useEffect(() => {
    if (pollIntervalMs === 0) return;
    if (isSubmittingBid || isSubmittingPreBid || isBuyNowLoading) return;
    const interval = setInterval(() => {
      if (isMountedRef.current && !isSubmittingBid && !isSubmittingPreBid && !isBuyNowLoading && !isFetchingRef.current) {
        void fetchDetail();
      }
    }, pollIntervalMs);
    return () => clearInterval(interval);
  }, [pollIntervalMs, isLive, isUpcoming, fetchDetail, isSubmittingBid, isSubmittingPreBid, isBuyNowLoading]);

  // Viewer-state transition haptics (outbid / won) do NOT fire here — this
  // hook owns data, not sensation. They live in useAuctionDetailPresentation
  // (HapticPatterns.outbid / auctionWon), the layer that already resolves
  // viewerState per HAPTIC_GRAMMAR.md's outcome classification.

  const handleRefresh = () => {
    setRefreshing(true);
    void fetchDetail();
  };

  const handleToggleWatch = async () => {
    if (!auction || watchToggling) return;
    if (!requireAuth('save_item')) return;
    setWatchToggling(true);
    const wasWatching = auction.isWatched;
    setAuction({ ...auction, isWatched: !wasWatching });
    try {
      if (wasWatching) {
        await removeFromWatchlist(auctionId);
        show(t('auction.detail.watchRemoved'), 'info');
      } else {
        await addToWatchlist(auctionId);
        // Upcoming auctions: make the notification intent explicit so the
        // user understands watching = "notify me when this goes live."
        // (audit 08 P1: upcoming notification toggle)
        const isUpcomingAuction = effectiveState === 'upcoming';
        show(
          isUpcomingAuction ? t('auction.detail.watchUpcoming') : t('auction.detail.watchAdded'),
          'info',
        );
        // Contextual push permission prompt — ask once after the user adds an
        // item to their watchlist. Best-effort; never blocks the watch flow.
        if (!favoritePushAskedRef.current) {
          favoritePushAskedRef.current = true;
          requestPushPermissionWithSoftAsk('favorite').catch(() => undefined);
        }
      }
    } catch {
      setAuction({ ...auction, isWatched: wasWatching });
      show(t('auction.detail.watchFailed'), 'error');
    } finally {
      setWatchToggling(false);
    }
  };

  const openBidSheet = () => {
    if (!auction) return;
    if (!requireAuth('place_bid')) return;
    if (isOffline) {
      show(t('auction.detail.offlinePlaceBid'), 'info');
      return;
    }
    setBidSheetVisible(true);
  };

  const closeBidSheet = () => {
    setBidSheetVisible(false);
  };

  // PASS 6: Sheet owns transaction feedback. Parent only calls API and returns typed result.
  // No duplicate toast — sheet handles inline error/success presentation.
  const handleSubmitBid = async (gbpAmount: number, idempotencyKey: string, maxBidGbp?: number): Promise<MarketAuctionBidResult> => {
    if (!auction || isSubmittingBid) {
      throw txError('Bid submission is not available right now.', 'bidUnavailable');
    }
    if (isOffline) {
      // Connectivity dropped between sheet-open and submit — fail before
      // the network call so the error state is unambiguous.
      throw txError('You are offline. Reconnect and try again.', 'offlineRetry');
    }
    setIsSubmittingBid(true);

    // The in-flight intent is persisted BEFORE the POST (services/
    // bidIntentStore): a session that dies mid-bid remounts the navigator
    // and destroys the sheet that would reconcile it — the record is the
    // only thing that survives to resolve the outcome after sign-in, via
    // the same lookup-by-key idempotency path the sheet uses in-session.
    const intentUserId = currentUser?.id;
    if (intentUserId) {
      captureBidIntent({
        userId: intentUserId,
        auctionId: auction.id,
        auctionTitle: auction.title,
        amountGbp: gbpAmount,
        idempotencyKey,
        dispatchedAt: new Date().toISOString(),
      });
    }

    try {
      const result = await placeAuctionBid(auction.id, { amountGbp: gbpAmount, idempotencyKey, maxBidGbp });
      // Committed — the outcome is known; the recovery record's job is done.
      if (intentUserId) {
        clearBidIntent(intentUserId, auction.id);
      }
      // Post-success refresh — do not convert to error if refresh fails
      await fetchDetail();
      return result;
    } catch (err) {
      // A definitive refusal (4xx, non-408) also resolves the outcome —
      // nothing committed under this key. Only the AMBIGUOUS window keeps
      // the record: that is precisely the state the post-sign-in resume
      // exists for. Classification rides the shared mutation-outcome
      // predicate, never error prose.
      if (intentUserId) {
        const parsed = parseApiError(err, '');
        if (!isMutationOutcomeUnknown(parsed, isOffline)) {
          clearBidIntent(intentUserId, auction.id);
        }
      }
      // Sheet owns reconciliation refresh — parent does not duplicate
      throw err;
    } finally {
      setIsSubmittingBid(false);
    }
  };

  // ── Scheduled-auction pre-bids ──
  // Same guards as live bidding (auth wall + offline gate); the sheet
  // owns entry/review/submitting/success/error, the write goes to the
  // dedicated prebids route, and the viewer's own row comes back on the
  // authoritative detail refresh.

  const openPreBidSheet = () => {
    if (!auction) return;
    if (!requireAuth('place_bid')) return;
    if (isOffline) {
      show(t('auction.detail.offlinePlacePreBid'), 'info');
      return;
    }
    setPreBidSheetVisible(true);
  };

  const closePreBidSheet = () => {
    setPreBidSheetVisible(false);
  };

  const handleSubmitPreBid = async (
    gbpAmount: number,
    idempotencyKey: string,
    maxBidGbp?: number,
  ): Promise<PlaceAuctionPreBidResult> => {
    if (!auction || isSubmittingPreBid) {
      throw txError('A pre-bid submission is already in progress.', 'preBidInProgress');
    }
    if (isOffline) {
      throw txError('You are offline. Reconnect and try again.', 'offlineRetry');
    }
    setIsSubmittingPreBid(true);
    try {
      const result = await placeAuctionPreBid(auction.id, {
        amountGbp: gbpAmount,
        idempotencyKey,
        maxBidGbp,
      });
      // Post-commit refresh — the viewerPreBid row on the detail read is
      // the proof the commitment persisted.
      await fetchDetail();
      return result;
    } finally {
      setIsSubmittingPreBid(false);
    }
  };

  const handleWithdrawPreBid = async (): Promise<{ ok: true; preBidCount: number }> => {
    if (!auction || isSubmittingPreBid) {
      throw txError('A pre-bid change is already in progress.', 'preBidChangeInProgress');
    }
    if (isOffline) {
      throw txError('You are offline. Reconnect and try again.', 'offlineRetry');
    }
    setIsSubmittingPreBid(true);
    try {
      const result = await cancelAuctionPreBid(auction.id);
      await fetchDetail();
      return result;
    } finally {
      setIsSubmittingPreBid(false);
    }
  };

  const openBuyNowSheet = () => {
    // Ever-bid lots can't buy-now (the wire 409s BUY_NOW_WITHDRAWN) —
    // the dock gate already hides the CTA; this guards the direct path.
    if (!auction?.buyNowPriceGbp || auction.buyNowWithdrawn === true || isBuyNowLoading) return;
    if (!requireAuth('purchase')) return;
    if (isOffline) {
      show(t('auction.detail.offlineBuyNow'), 'info');
      return;
    }
    setBuyNowSheetVisible(true);
  };

  const closeBuyNowSheet = () => {
    setBuyNowSheetVisible(false);
  };

  // PASS 4: Buy Now calls dedicated API, verifies isBuyNow in response
  // PASS 6: Sheet owns feedback — no duplicate toast from parent
  const handleSubmitBuyNow = async (gbpAmount: number, idempotencyKey: string): Promise<BuyNowResult> => {
    if (!auction?.buyNowPriceGbp || isBuyNowLoading) throw txError('Buy Now not available', 'buyNowUnavailable');
    if (isOffline) throw txError('You are offline. Reconnect and try again.', 'offlineRetry');
    setIsBuyNowLoading(true);

    try {
      const result = await buyAuctionNow(auction.id, {
        idempotencyKey,
        expectedPriceGbp: gbpAmount,
      });
      // Verify the response explicitly confirms Buy Now
      if (!result.isBuyNow) {
        throw txError('The response did not confirm the Buy Now winning bid. Try again.', 'buyNowUnconfirmed');
      }
      // Post-success refresh — do not convert to error if refresh fails
      try {
        await fetchDetail();
      } catch {
        // Retain successful transaction result; sheet shows sync-pending message
      }
      return result;
    } catch (err) {
      // Sheet owns reconciliation refresh — parent does not duplicate
      throw err;
    } finally {
      setIsBuyNowLoading(false);
    }
  };

  // ── Post-end lifecycle action handlers ──
  // Each handler guards against double-submit, calls the dedicated API,
  // then refreshes detail so the UI reflects the authoritative backend
  // state. Toasts are minimal and truthful — no verbose explanations.

  const handleAcceptHighestBid = async () => {
    if (!auction || isAcceptHighestBidLoading) return;
    if (!requireAuth('create_listing')) return;
    setIsAcceptHighestBidLoading(true);
    try {
      await acceptHighestBid(auction.id);
      await fetchDetail();
      show(t('auction.detail.highestBidAccepted'), 'success');
    } catch (err) {
      /* A thrown error is not proof the accept failed. This lot sits in a
       * post-end state where pollIntervalMs is 0 — a request that committed
       * and lost its response would read "failed" on a screen that never
       * refreshes again. Re-read first and derive the copy from the
       * authoritative state (the reconcileWinnerPayment grammar): from
       * 'reserve_not_met' the only transition to 'awaiting_payment' is this
       * accept binding the winner, so that state IS the committed outcome —
       * a known-success, not a fabricated one. */
      const refreshed = await fetchDetail();
      if (refreshed?.auction.lifecycle === 'awaiting_payment') {
        show(t('auction.detail.highestBidAccepted'), 'success');
      } else {
        const parsed = parseApiError(err, t('auction.detail.acceptHighestFailed'));
        show(parsed.message, 'error');
      }
    } finally {
      setIsAcceptHighestBidLoading(false);
    }
  };

  // FIN-01: winner payment is a pending → provider-verified transition.
  // The endpoint mints/reuses a payment intent and returns 'pending' with
  // the intent (clientSecret / hosted-checkout nextActionUrl). 'paid' is
  // only truth once the provider confirms capture — never optimistically.
  const handlePayNow = async () => {
    if (!auction || isPayLoading) return;
    if (!requireAuth('purchase')) return;
    setIsPayLoading(true);
    try {
      if (!payIdempotencyKeyRef.current) {
        payIdempotencyKeyRef.current = createStableId('pay');
      }
      const idempotencyKey = payIdempotencyKeyRef.current;
      const result = await payAuction(auction.id, { idempotencyKey });
      // The pay endpoint may also carry the created payment intent (not in
      // the legacy response contract — intersect the type locally so
      // services/marketApi.ts stays untouched).
      const intent = (
        result as Awaited<ReturnType<typeof payAuction>> & {
          intent?: {
            id: string;
            status: string;
            nextActionUrl?: string | null;
            clientSecret?: string | null;
            gatewayId?: string | null;
          } | null;
        }
      ).intent ?? null;

      if (result.paymentStatus === 'paid') {
        await fetchDetail();
        show(t('auction.detail.payConfirmed'), 'success');
        payIdempotencyKeyRef.current = null;
        return;
      }

      if (result.paymentStatus === 'failed') {
        show(t('auction.detail.payFailedRetry'), 'error');
        payIdempotencyKeyRef.current = null;
        await fetchDetail();
        return;
      }

      // pending — collect payment through the SAME native PaymentSheet
      // checkout uses (services/paymentSheetFlow): initialise with the
      // server-issued customer/customer-session credentials, present the
      // sheet, and only then poll the authoritative intent outcome. The
      // created intent alone can never settle — an unconfirmed Stripe
      // intent sits in requires_payment_method forever.
      show(t('auction.detail.completePayment'), 'info');
      if (!intent?.id) {
        await fetchDetail();
        return;
      }

      // The sheet endpoint only serves live Stripe intents — a non-Stripe
      // rail or an intent that raced terminal has no sheet to open, so
      // those outcomes fall through to authoritative polling (the poller
      // still opens hosted 3DS/next-action URLs when required).
      let sheetOutcome: 'completed' | 'cancelled' | 'unavailable' = 'unavailable';
      try {
        const sheetConfig = await fetchPaymentIntentSheetConfig(intent.id);
        if (!isMountedRef.current) return;
        sheetOutcome = await presentStripePaymentSheet(sheetConfig);
      } catch (sheetError) {
        const parsed = parseApiError(sheetError, t('auction.detail.payFailed'));
        if (
          parsed.code === 'PAYMENT_SHEET_UNAVAILABLE'
          || parsed.code === 'PAYMENT_INTENT_FINAL'
        ) {
          sheetOutcome = 'unavailable';
        } else {
          // Init/presentation/network failure — retryable; the intent
          // stays live server-side. Never report success off a thrown error.
          throw sheetError;
        }
      }
      if (!isMountedRef.current) return;

      // Dismissed sheet → honestly unpaid. Keep the idempotency key so the
      // next tap replays the live intent (and re-opens its sheet) instead
      // of minting a second provider payment.
      if (sheetOutcome === 'cancelled') {
        show(t('auction.detail.paymentNotCompleted'), 'info');
        await fetchDetail();
        return;
      }

      const outcome = await waitForPaymentIntentSettlement(
        intent.id,
        () => isMountedRef.current
      );
      if (!isMountedRef.current) return;

      if (outcome === 'succeeded') {
        // Provider capture is confirmed, but the *auction* settle is what makes
        // the win paid — and a capture whose settle never landed is repaired
        // only by the authoritative payment-status read. Reconcile before
        // reporting success so 'Payment confirmed' means the lot settled.
        await reconcileWinnerPayment({ silent: true });
        await fetchDetail();
        show(t('auction.detail.payConfirmed'), 'success');
        payIdempotencyKeyRef.current = null;
        return;
      }
      if (outcome === 'failed') {
        show(t('auction.detail.payFailedRetry'), 'error');
        payIdempotencyKeyRef.current = null;
        await fetchDetail();
        return;
      }
      // Still pending (or polling aborted) — keep the idempotency key so
      // the next tap replays the in-flight attempt rather than minting a
      // second provider payment.
      show(t('auction.detail.paymentPending'), 'info');
      await fetchDetail();
    } catch (err) {
      const parsed = parseApiError(err, t('auction.detail.payFailed'));
      show(parsed.message, 'error');
    } finally {
      setIsPayLoading(false);
    }
  };

  const handleAcceptSecondChance = async () => {
    if (!auction || isAcceptSecondChanceLoading) return;
    if (!requireAuth('purchase')) return;
    setIsAcceptSecondChanceLoading(true);
    try {
      if (!secondChanceIdempotencyKeyRef.current) {
        secondChanceIdempotencyKeyRef.current = createStableId('sc-accept');
      }
      const idempotencyKey = secondChanceIdempotencyKeyRef.current;
      await acceptSecondChance(auction.id, idempotencyKey);
      await fetchDetail();
      show(t('auction.detail.secondChanceAccepted'), 'success');
      secondChanceIdempotencyKeyRef.current = null;
    } catch (err) {
      const parsed = parseApiError(err, t('auction.detail.secondChanceAcceptFailed'));
      show(parsed.message, 'error');
    } finally {
      setIsAcceptSecondChanceLoading(false);
    }
  };

  const handleDeclineSecondChance = async () => {
    if (!auction || isDeclineSecondChanceLoading) return;
    setIsDeclineSecondChanceLoading(true);
    try {
      await declineSecondChance(auction.id);
      await fetchDetail();
      show(t('auction.detail.secondChanceDeclined'), 'info');
    } catch (err) {
      /* Same unknown-outcome discipline as handleAcceptHighestBid, on the
       * offer chain's own authoritative signal: a committed decline moves
       * `secondChanceOfferedTo` off this viewer (next recipient, or the
       * relist outcome nulls it). A response lost after that commit would
       * otherwise read "failed" forever on a state this screen never
       * polls — so the re-read decides: the chain advanced past me means
       * the decline took; the offer still naming me means it did not, and
       * the server's message reads back (a retry is safe — the route still
       * finds me the named recipient and accepts the decline). */
      const refreshed = await fetchDetail();
      // The wire's own recipient flag — recipient-ness without depending
      // on carrying the id (the raw id is served to the recipient, but the
      // flag is the honest question this branch asks).
      const stillRecipient = refreshed?.auction.viewerIsSecondChanceRecipient === true;
      if (refreshed && !stillRecipient) {
        show(t('auction.detail.secondChanceDeclined'), 'info');
      } else {
        const parsed = parseApiError(err, t('auction.detail.secondChanceDeclineFailed'));
        show(parsed.message, 'error');
      }
    } finally {
      setIsDeclineSecondChanceLoading(false);
    }
  };

  const performCancelAuction = async () => {
    if (!auction || isCancelLoading) return;
    setIsCancelLoading(true);
    try {
      await cancelAuction(auction.id);
      await fetchDetail();
      show(t('auction.detail.auctionCancelled'), 'info');
    } catch (err) {
      const parsed = parseApiError(err, t('auction.detail.cancelFailed'));
      show(parsed.message, 'error');
    } finally {
      setIsCancelLoading(false);
    }
  };

  const handleCancelAuction = () => {
    if (!auction || isCancelLoading) return;
    setCancelAuctionConfirmation({
      title: t('auction.detail.cancelTitle'),
      message: t('auction.detail.cancelMessage'),
      confirmLabel: t('auction.detail.cancelConfirm'),
      cancelLabel: t('auction.detail.keepAuction'),
      variant: 'danger',
      onConfirm: performCancelAuction,
    });
  };

  const dismissCancelAuctionConfirmation = React.useCallback(() => {
    setCancelAuctionConfirmation(null);
  }, []);

  // ── G-07: End early — sell to the high bidder ──
  // eBay grammar: ending a live auction early with bids SELLS to the
  // standing high bidder (normal payment flow); with no bids the honest
  // action is cancel. The route re-derives every guard server-side —
  // live window, top bid, reserve-met, seller reach — so the sheet's
  // copy only has to say what the seller is committing to.

  const performEndEarlyAuction = async () => {
    if (!auction || isEndEarlyLoading) return;
    setIsEndEarlyLoading(true);
    try {
      await endAuctionEarly(auction.id);
      await fetchDetail();
      show(t('auction.detail.endedSold'), 'success');
    } catch (err) {
      const parsed = parseApiError(err, t('auction.detail.endEarlyFailed'));
      show(parsed.message, 'error');
    } finally {
      setIsEndEarlyLoading(false);
    }
  };

  const handleEndEarlyAuction = () => {
    if (!auction || isEndEarlyLoading) return;
    setEndEarlyAuctionConfirmation({
      title: t('auction.detail.endEarlyTitle'),
      message:
        auction.bidCount > 0
          ? t('auction.detail.endEarlyMessageBids')
          : t('auction.detail.endEarlyMessageNoBids'),
      confirmLabel: t('auction.detail.endAndSell'),
      cancelLabel: t('auction.detail.keepAuction'),
      variant: 'danger',
      onConfirm: performEndEarlyAuction,
    });
  };

  const dismissEndEarlyAuctionConfirmation = React.useCallback(() => {
    setEndEarlyAuctionConfirmation(null);
  }, []);

  // ── Bid retraction ──
  // The bidder names one of three legitimate reasons before the wire
  // write commits; the route withdraws their whole participation, so
  // any of their live rows can open the same sheet.

  const requestRetractBid = React.useCallback((bid: AuctionBidActivity) => {
    setRetractError(null);
    setRetractTarget(bid);
  }, []);

  const dismissRetractBid = React.useCallback(() => {
    if (isRetractingBid) return;
    setRetractTarget(null);
    setRetractError(null);
  }, [isRetractingBid]);

  /** POST /auctions/:id/bids/:bidId/retract — withdraws ALL of the
   *  bidder's bids server-side; success re-reads the detail so the
   *  standing price and the marked rows reconcile together. A refused
   *  retraction keeps its error inside the sheet (window closed, no
   *  longer live) so the reason reads back verbatim. */
  const confirmRetractBid = React.useCallback(async (reason: BidRetractionReason) => {
    const target = retractTarget;
    if (!auction || !target || isRetractingBid) return;
    setIsRetractingBid(true);
    setRetractError(null);
    try {
      await retractAuctionBid(auction.id, target.id, reason);
      setRetractTarget(null);
      show(t('auction.detail.bidsRetracted'), 'success');
      await fetchDetail();
    } catch (err) {
      const parsed = parseApiError(err, t('auction.detail.retractFailed'));
      const code = err instanceof RetractBidError ? err.code : parsed.code;
      setRetractError(
        code === 'RETRACTION_WINDOW_CLOSED'
          ? t('auction.detail.retractWindowClosed')
          : code === 'AUCTION_NOT_LIVE'
            ? t('auction.detail.retractNotLive')
            : parsed.message,
      );
    } finally {
      setIsRetractingBid(false);
    }
  }, [auction, retractTarget, isRetractingBid, show, fetchDetail, t]);

  // ── Seller bid removal ──
  // The seller removes a bidder's bid on their own live auction. The route
  // withdraws the bidder's whole participation (same core as the bidder's
  // retract), re-resolves the standing price second-price over the survivors
  // and notifies the bidder — the ledger repaints through the
  // `auction.bid.retracted` handler above without waiting on this call.

  const requestRemoveBid = React.useCallback((bid: AuctionBidActivity) => {
    setRemoveBidError(null);
    setRemoveBidTarget(bid);
  }, []);

  const dismissRemoveBid = React.useCallback(() => {
    if (isRemovingBid) return;
    setRemoveBidTarget(null);
    setRemoveBidError(null);
  }, [isRemovingBid]);

  /** POST /auctions/:id/bids/:bidId/cancel with the optional bidder note.
   *  Failure grammar: the route's codes read back INSIDE the sheet (the
   *  seller is still deciding there, not reading a toast over a decision
   *  already made). An unknown-outcome — the request committed and the
   *  response was lost — is re-read before anything is claimed: success is
   *  shown only when the authoritative detail proves the row withdrawn, and
   *  a retry is always safe because the route's retracted_at gate refuses a
   *  second withdrawal of the same participation (BID_ALREADY_RETRACTED). */
  const confirmRemoveBid = React.useCallback(async (note?: string) => {
    const target = removeBidTarget;
    if (!auction || !target || isRemovingBid) return;
    setIsRemovingBid(true);
    setRemoveBidError(null);
    try {
      await cancelAuctionBid(auction.id, target.id, note);
      setRemoveBidTarget(null);
      show(t('auction.removeBid.removed'), 'success');
      await fetchDetail();
    } catch (err) {
      const parsed = parseApiError(err, t('auction.removeBid.failed'));
      const code = err instanceof RetractBidError ? err.code : parsed.code;
      if (code === 'BID_ALREADY_RETRACTED') {
        // The route's gate: the participation was withdrawn between the
        // sheet opening and this commit — the seller's earlier attempt
        // landed, or the bidder withdrew. Re-read so the ledger shows the
        // truth; the seller's own action is not re-claimed as a fresh
        // success (unknown-outcome is not success, §11).
        setRemoveBidTarget(null);
        show(t('auction.removeBid.alreadyRemoved'), 'info');
        await fetchDetail();
      } else if (code === 'AUCTION_NOT_LIVE') {
        setRemoveBidError(t('auction.removeBid.errorNotLive'));
      } else {
        // Uncoded or unexpected failure — possibly an unknown outcome.
        // The authoritative re-read decides: a withdrawn row proves the
        // removal took; anything else reads the server's message back and
        // leaves the retry safe.
        const refreshed = await fetchDetail();
        const row = refreshed?.bidActivity?.find((entry) => entry.id === target.id);
        if (row?.retractedAt) {
          setRemoveBidTarget(null);
          show(t('auction.removeBid.removed'), 'success');
        } else {
          setRemoveBidError(parsed.message);
        }
      }
    } finally {
      setIsRemovingBid(false);
    }
  }, [auction, removeBidTarget, isRemovingBid, show, fetchDetail, t]);

  return {
    auction,
    bidActivity,
    loading,
    refreshing,
    error,
    relatedAuctions,
    relatedLoading,
    lastFetchAt,
    setLoading,
    serverNowRef,
    secondClock,
    minuteClock,
    needsResync,
    resyncFailed,
    isTransitionRefreshing,
    effectiveState,
    bidSheetVisible,
    setBidSheetVisible,
    preBidSheetVisible,
    setPreBidSheetVisible,
    buyNowSheetVisible,
    setBuyNowSheetVisible,
    isSubmittingBid,
    isSubmittingPreBid,
    isBuyNowLoading,
    watchToggling,
    isCancelLoading,
    isPayLoading,
    isAcceptHighestBidLoading,
    isAcceptSecondChanceLoading,
    isDeclineSecondChanceLoading,
    fetchDetail,
    handleRefresh,
    handleToggleWatch,
    openBidSheet,
    closeBidSheet,
    handleSubmitBid,
    openPreBidSheet,
    closePreBidSheet,
    handleSubmitPreBid,
    handleWithdrawPreBid,
    openBuyNowSheet,
    closeBuyNowSheet,
    handleSubmitBuyNow,
    handleAcceptHighestBid,
    handlePayNow,
    handleAcceptSecondChance,
    handleDeclineSecondChance,
    handleCancelAuction,
    cancelAuctionConfirmation,
    dismissCancelAuctionConfirmation,
    handleEndEarlyAuction,
    endEarlyAuctionConfirmation,
    dismissEndEarlyAuctionConfirmation,
    isEndEarlyLoading,
    refreshDetailForTransaction,
    retractTarget,
    retractError,
    isRetractingBid,
    requestRetractBid,
    dismissRetractBid,
    confirmRetractBid,
    removeBidTarget,
    removeBidError,
    isRemovingBid,
    requestRemoveBid,
    dismissRemoveBid,
    confirmRemoveBid,
  };
}
