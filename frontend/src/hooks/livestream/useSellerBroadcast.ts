/**
 * useSellerBroadcast — the seller broadcast session lifecycle.
 *
 * Owns:
 * - Phase state machine (setup → live → summary)
 * - Session create → schedule lots → host token → start (handleGoLive)
 * - Resume of an in-progress session from a route param
 * - Elapsed timer while live
 * - Realtime subscriptions while live (chat, viewer count, bids, lot
 *   lifecycle events, resnapshot recovery) — subscribe/unsubscribe pairs
 *   stay atomic in one effect
 * - End-stream transition into the summary phase
 * - Host LiveKit room join + camera/mic publish (degrades to an honest
 *   'unavailable' state — the session stays live for lots and chat)
 * - Broadcast stats (lots sold, total sales) and lot settlement status
 *
 * Truthful UI (AGENTS §11): everything flows through the real backend
 * routes — when session creation fails the error is reported, never faked.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useHaptic } from '../useHaptic';
import { useLiveKitRoom } from '../../platform/streaming';
import { useRealtimeSafe } from '../../platform/realtime';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ListingApiItem } from '../../services/listingsApi';
import {
  createBroadcastSession,
  startBroadcastSession,
  endBroadcastSession,
  fetchBroadcastSession,
  fetchBroadcastHostToken,
  type BroadcastSession } from '../../services/liveBroadcastApi';
import {
  scheduleLot,
  fetchSessionLots,
  setCurrentLot,
  subscribeToChat,
  subscribeToViewerCount,
  subscribeToBids,
  subscribeToLikes,
  subscribeToPinnedMessage,
  subscribeToStreamEvents,
  fetchStreamChatSnapshot,
  liveSessionTopic,
  type LiveLotAggregate,
  type LiveStreamChatMessage,
  type LotSnapshot,
  type LotSettlementStatus } from '../../services/liveShoppingApi';
import type { SellerPhase } from './types';
import type { LiveSellerLotSetup } from './liveLotConfig';

/**
 * Host camera/mic publish lifecycle. 'unavailable' means the publish
 * attempt failed (permissions, no device, capturer error) — the broadcast
 * session itself stays live; only the media plane is degraded.
 */
export type BroadcastPublishState = 'idle' | 'publishing' | 'published' | 'unavailable';

/**
 * The queue order every lot list on this surface reads in: the engine's own
 * list-read order (`ORDER BY position ASC, lot_number ASC` —
 * routes/liveLotEngine.ts). `position` is the schedule-time queue slot (a
 * mid-stream add appends its slot; existing lots are never renumbered) and
 * `lotNumber` is the tie-break that legacy all-zero rows fall back to — for
 * those the two keys agree, so this comparator never reorders a session that
 * predates position wiring.
 */
const compareQueueOrder = (a: LiveLotAggregate, b: LiveLotAggregate): number =>
  a.position - b.position || a.lotNumber - b.lotNumber;

interface UseSellerBroadcastOptions {
  resumeSessionId: string | undefined;
  selectedListings: ListingApiItem[];
  title: string;
}

export function useSellerBroadcast({ resumeSessionId, selectedListings, title }: UseSellerBroadcastOptions) {
  const haptic = useHaptic();
  const { t } = useAppTranslation('liveSeller');

  // ── Phase & setup state ──
  const [phase, setPhase] = useState<SellerPhase>('setup');
  const [goingLive, setGoingLive] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  // ── Live state ──
  const [session, setSession] = useState<BroadcastSession | null>(null);
  const [lots, setLots] = useState<LiveLotAggregate[]>([]);
  const [currentLotIndex, setCurrentLotIndex] = useState(0);
  const [viewerCount, setViewerCount] = useState(0);
  const [messages, setMessages] = useState<LiveStreamChatMessage[]>([]);
  // Host-pinned chat message — session metadata; null when nothing pinned.
  const [pinnedMessage, setPinnedMessage] = useState<LiveStreamChatMessage | null>(null);
  // Aggregate like counter — null until the first live.like event is
  // observed (the host's BroadcastSession DTO carries no likeCount seed,
  // so the meta chip stays hidden rather than fabricating a count).
  const [likeCount, setLikeCount] = useState<number | null>(null);
  const [liveSeconds, setLiveSeconds] = useState(0);
  const [lotsSold, setLotsSold] = useState(0);
  const [totalSalesMinor, setTotalSalesMinor] = useState(0);
  const [endingStream, setEndingStream] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);
  const [settlementStatus, setSettlementStatus] = useState<LotSettlementStatus | null>(null);
  const [hostCredentials, setHostCredentials] = useState<{ wsUrl: string; token: string } | null>(null);
  const [publishState, setPublishState] = useState<BroadcastPublishState>('idle');
  const [publishError, setPublishError] = useState<string | null>(null);
  // True while the realtime transport is recovering — the chat/lot data on
  // the live surface is stale until replay or a resnapshot lands, and the
  // UI says so rather than presenting it as fresh.
  const [reconnecting, setReconnecting] = useState(false);
  // The show's configured bidding window (seconds), submitted with go-live.
  // The schedule stores no window and the engine keeps none, so this is
  // per-app-session state: a resumed show falls back to the default window
  // at open. Exposed so the lot controls send it as durationSeconds.
  const [lotWindowSeconds, setLotWindowSeconds] = useState<number | null>(null);

  const startedAtRef = useRef<number>(0);
  const sessionId = session?.roomId ?? null;
  const realtimeClient = useRealtimeSafe()?.client ?? null;
  // Dedupe set for replayed `live.bid.placed` events (gap replay after a
  // reconnect can deliver a bid twice). Bounded — only the recent window
  // matters for replay.
  const seenBidIds = useRef(new Set<string>());
  // Epoch guard for resnapshot refetches — a superseded fetch must never
  // overwrite newer lot state.
  const resnapshotEpoch = useRef(0);

  // Host joins the LiveKit room with the host token — the backend issues it
  // with canPublish, so once connected we publish camera + microphone.
  const liveKit = useLiveKitRoom(hostCredentials?.wsUrl ?? null, hostCredentials?.token ?? null);
  // Latest-ref for disconnect — the stream-end subscription below calls it
  // without coupling its lifetime to LiveKit's callback identity.
  const liveKitDisconnectRef = useRef(liveKit.disconnect);
  liveKitDisconnectRef.current = liveKit.disconnect;

  // ── Resume an in-progress session when the route carries one ──
  useEffect(() => {
    if (!resumeSessionId) return;
    let cancelled = false;
    (async () => {
      try {
        const existing = await fetchBroadcastSession(resumeSessionId);
        if (cancelled || !existing || existing.status !== 'live') return;
        const { lots: existingLots } = await fetchSessionLots(resumeSessionId);
        if (cancelled) return;
        setSession(existing);
        setLots(existingLots.sort(compareQueueOrder));
        setPhase('live');
        startedAtRef.current = existing.startedAt ? new Date(existing.startedAt).getTime() : Date.now();
        try {
          const token = await fetchBroadcastHostToken(resumeSessionId);
          if (!cancelled) setHostCredentials({ wsUrl: token.wsUrl, token: token.token });
        } catch {
          // Host token failure degrades to chat/lot-only control — honest,
          // the preview label below already says video is local-only.
        }
      } catch {
        // Resume is best-effort; seller stays on setup.
      }
    })();
    return () => { cancelled = true; };
  }, [resumeSessionId]);

  // ── Elapsed timer while live ──
  useEffect(() => {
    if (phase !== 'live') return;
    const interval = setInterval(() => {
      setLiveSeconds(Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)));
    }, 1000);
    return () => clearInterval(interval);
  }, [phase]);

  // Sale stats are shared between the realtime 'lot_update' (lot.sold)
  // event below and the seller-driven close-lot transition in
  // useSellerLotControls — the lotId set dedupes a sale counted twice
  // (host close fires both paths).
  const countedSaleLotIds = useRef(new Set<string>());
  const recordSale = useCallback((highBidMinor: number, lotId?: string | null) => {
    if (lotId) {
      if (countedSaleLotIds.current.has(lotId)) return;
      countedSaleLotIds.current.add(lotId);
    }
    setLotsSold((prev) => prev + 1);
    setTotalSalesMinor((prev) => prev + highBidMinor);
  }, []);

  // ── Realtime subscriptions while live ──
  useEffect(() => {
    if (phase !== 'live' || !sessionId) return;

    let cancelled = false;
    void fetchStreamChatSnapshot(sessionId).then((snapshot) => {
      if (cancelled) return;
      setMessages(snapshot.messages);
      setPinnedMessage(snapshot.pinnedMessage);
    }).catch(() => {});

    const unsubChat = subscribeToChat(sessionId, (payload) => {
      setMessages((prev) => [...prev.slice(-80), payload.message]);
    });
    const unsubPinned = subscribeToPinnedMessage(sessionId, setPinnedMessage);
    const unsubLikes = subscribeToLikes(sessionId, (payload) => {
      setLikeCount(payload.totalLikes);
    });
    const unsubViewers = subscribeToViewerCount(sessionId, (payload) => {
      setViewerCount(payload.count);
    });

    // Incoming bids — the same `live.bid.placed` contract the viewer dock
    // consumes. `newCurrentPrice` is major units (GBP); the lot aggregate
    // stores minor, so the merge converts. `lotId` is the live_lots
    // aggregate id (bid.listingId is the fallback in subscribeToBids).
    const unsubBids = subscribeToBids(sessionId, (payload) => {
      const bidId = payload.bid?.id;
      if (bidId) {
        if (seenBidIds.current.has(bidId)) return;
        seenBidIds.current.add(bidId);
        if (seenBidIds.current.size > 500) {
          const oldest = seenBidIds.current.values().next().value;
          if (oldest) seenBidIds.current.delete(oldest);
        }
      }
      const targetId = payload.lotId ?? payload.bid?.lotId ?? null;
      if (!targetId) return;
      setLots((prev) => prev.map((lot) => {
        if (lot.id !== targetId && lot.listingId !== targetId) return lot;
        // Bids can only land while the window is open — a racing or
        // replayed event for a terminal/scheduled lot must not
        // fabricate a price or resurrect a bidder.
        if (lot.status !== 'open' && lot.status !== 'closing') return lot;
        const priceMinor = typeof payload.newCurrentPrice === 'number'
          ? Math.round(payload.newCurrentPrice * 100)
          : null;
        // The high bid is monotonic (server rejects anything below
        // high+increment), so an out-of-order lower event never regresses
        // it — and an equal-price replay never steals the bidder slot.
        const isNewHigh = priceMinor != null
          && (priceMinor > lot.highBidMinor || lot.highBidderId == null);
        const next: LiveLotAggregate = { ...lot };
        if (isNewHigh) {
          next.highBidMinor = priceMinor;
          if (payload.bid?.bidderId !== undefined) {
            next.highBidderId = payload.bid.bidderId;
          }
        }
        if (typeof payload.newBidCount === 'number') {
          next.bidCount = Math.max(lot.bidCount ?? 0, payload.newBidCount);
        }
        // A snipe bid can extend the deadline — closes_at only moves
        // forward, so the later timestamp wins.
        if (
          typeof payload.closesAt === 'string'
          && (lot.closesAt == null || payload.closesAt > lot.closesAt)
        ) {
          next.closesAt = payload.closesAt;
        }
        if (typeof payload.extensionCount === 'number') {
          next.extensionCount = Math.max(lot.extensionCount, payload.extensionCount);
        }
        return next;
      }));
    });

    const unsubEvents = subscribeToStreamEvents(sessionId, (event) => {
      // Authoritative lot-engine events (lot.opened/closed/sold/passed/
      // cancelled/settlement_started/order_created) carry the full lot
      // aggregate at payload.lot; lot.extension carries the deadline at
      // the top level. Both merge into lots[] so sweep-driven closes and
      // passes land on the host surface — not just in the sale stats.
      if (event.type !== 'lot_update') return;
      const raw = event.payload as Record<string, unknown>;
      const dto = (raw.lot ?? null) as LiveLotAggregate | null;
      const targetId = dto?.id ?? (raw.lotId as string | undefined);
      const snapshot = (raw.snapshot ?? null) as LotSnapshot | null;
      if (!targetId) return;

      setLots((prev) => prev.map((lot) => {
        if (lot.id !== targetId && lot.listingId !== targetId) return lot;
        // live_lots.version is monotonic — a stale event (out-of-order
        // delivery, replayed gap) must never roll a newer snapshot back.
        // Once applied the merge is authoritative: a re-open legitimately
        // resets highBidMinor to 0.
        if (dto && typeof dto.version === 'number' && dto.version < lot.version) {
          return lot;
        }
        const next: LiveLotAggregate = { ...lot };
        if (dto) {
          next.status = dto.status;
          if (typeof dto.highBidMinor === 'number') next.highBidMinor = dto.highBidMinor;
          // Identity privacy: the shared lot frames carry no winner/leader
          // id (routes/liveLotEngine.ts strips them) — the host's entitled
          // copy of those ids comes from the lot-list read (fetchSessionLots),
          // which the resnapshot path rebuilds from. The order reference
          // stays: it is the lot's commerce fact the settle panel converges on.
          if (dto.orderId !== undefined) next.orderId = dto.orderId;
          if (typeof dto.version === 'number') next.version = dto.version;
          if (dto.opensAt !== undefined) next.opensAt = dto.opensAt;
          if (dto.closesAt !== undefined) next.closesAt = dto.closesAt;
          if (dto.closedAt !== undefined) next.closedAt = dto.closedAt;
          if (typeof dto.extensionCount === 'number') next.extensionCount = dto.extensionCount;
          if (dto.buyNowPriceMinor !== undefined) next.buyNowPriceMinor = dto.buyNowPriceMinor;
          // Re-open starts a fresh bidding round — the previous round's
          // bid telemetry must not linger on the panel.
          if (dto.status === 'open') {
            next.bidCount = undefined;
            next.closeReason = null;
          }
        }
        // Top-level fields (lot.extension carries no lot dto or version)
        // — closes_at only ever moves forward, so a stale extension can
        // never pull the deadline back.
        if (
          raw.closesAt === null
          || (typeof raw.closesAt === 'string'
            && (next.closesAt == null || raw.closesAt > next.closesAt))
        ) {
          next.closesAt = raw.closesAt as string | null;
        }
        if (typeof raw.extensionCount === 'number') {
          next.extensionCount = Math.max(next.extensionCount, raw.extensionCount);
        }
        const reason = (raw.reason ?? raw.closeReason) as string | null | undefined;
        if (reason !== undefined) next.closeReason = reason;
        if (snapshot) next.snapshot = snapshot;
        return next;
      }));

      // Sale stats — lot.closed and lot.sold both carry the closed lot
      // and the hammer price; the lotId set dedupes a sale counted twice
      // (sweep close fires both events; host close also lands here).
      const highBid = typeof raw.highBidMinor === 'number'
        ? raw.highBidMinor
        : dto?.highBidMinor;
      if (dto?.status === 'sold' && typeof highBid === 'number' && highBid > 0) {
        recordSale(highBid, dto.id ?? targetId);
      }
    });

    // Authoritative end-of-stream — live.session.ended carries the
    // server-computed totals (real counts from live_lots + the tracked
    // viewer set). It replaces the locally accumulated stats and moves the
    // surface to summary even when the session ended without a host tap
    // (provider-side close, admin action, sweep).
    const unsubStreamEnd = subscribeToStreamEvents(sessionId, (event) => {
      if (event.type !== 'stream_end') return;
      const payload = event.payload as {
        totalViewers?: number;
        lotsSold?: number;
        totalSales?: number;
      };
      // totalSales is major units on the wire (the route divides the minor
      // tally by 100); the summary renders from minor units.
      if (typeof payload.totalViewers === 'number') setViewerCount(payload.totalViewers);
      if (typeof payload.lotsSold === 'number') setLotsSold(payload.lotsSold);
      if (typeof payload.totalSales === 'number') {
        setTotalSalesMinor(Math.round(payload.totalSales * 100));
      }
      void liveKit.disconnect();
      setPhase('summary');
    });

    // Transport recovery → the feed is stale until replay or a resnapshot
    // lands. 'disconnected' is terminal for the client's backoff, so the
    // flag clears rather than promising a recovery that is not running.
    const unsubTransportState = realtimeClient?.onStateChange((state) => {
      if (cancelled) return;
      if (state === 'reconnecting') {
        setReconnecting(true);
      } else if (state === 'connected' || state === 'disconnected') {
        setReconnecting(false);
      }
    }) ?? null;

    // Canonical resnapshot — when the transport drops more events than it
    // can replay on this topic, refetch the lot list + chat history so a
    // missed sweep close or a burst of bids can never leave stale state
    // on the host surface.
    const unsubResnapshot = realtimeClient?.onResnapshot((topic) => {
      if (cancelled || topic !== liveSessionTopic(sessionId)) return;
      const epoch = ++resnapshotEpoch.current;
      setReconnecting(true);
      void (async () => {
        try {
          const { lots: snapshot } = await fetchSessionLots(sessionId);
          if (cancelled || epoch !== resnapshotEpoch.current) return;
          const sorted = snapshot.sort(compareQueueOrder);
          setLots(sorted);
          // The fetched aggregate list is authoritative — rebuild the
          // sale stats from it rather than trusting the accumulated
          // event deltas, which may have missed closes during the gap.
          const soldLots = sorted.filter((l) => l.status === 'sold');
          setLotsSold(soldLots.length);
          setTotalSalesMinor(
            soldLots.reduce((sum, l) => sum + l.highBidMinor, 0),
          );
          countedSaleLotIds.current = new Set(
            soldLots.map((l) => l.id),
          );
          try {
            const chatSnapshot = await fetchStreamChatSnapshot(sessionId);
            if (cancelled || epoch !== resnapshotEpoch.current) return;
            setMessages(chatSnapshot.messages);
            setPinnedMessage(chatSnapshot.pinnedMessage);
          } catch {
            // Keep last-known chat — subscriptions stay live.
          }
        } catch {
          // Keep last-known state — the subscriptions stay live and the
          // next resnapshot signal recovers.
        } finally {
          if (!cancelled && epoch === resnapshotEpoch.current) {
            setReconnecting(false);
          }
        }
      })();
    }) ?? null;

    return () => {
      cancelled = true;
      unsubChat();
      unsubPinned();
      unsubLikes();
      unsubViewers();
      unsubBids();
      unsubEvents();
      unsubStreamEnd();
      unsubTransportState?.();
      unsubResnapshot?.();
    };
  }, [phase, sessionId, recordSale, realtimeClient]);

  // Winner-initiated settlement lands on the topic as lot.order_created —
  // the merged orderId on the current lot is the observable signal, so the
  // panel swaps Settle → 'Order created' without a host action.
  const activeLot = lots[currentLotIndex] ?? null;
  useEffect(() => {
    if (activeLot?.status === 'sold' && activeLot.orderId) {
      setSettlementStatus((prev) => (
        prev == null || prev === 'none' || prev === 'settling' ? 'order_created' : prev
      ));
    }
  }, [activeLot]);

  // ── Publish camera + mic once the room is connected and the phase is
  //    live. Failure degrades honestly: the session stays live for lots and
  //    chat, and the live-phase UI surfaces the 'unavailable' state. ──
  useEffect(() => {
    if (phase !== 'live' || liveKit.state !== 'connected') {
      setPublishState((prev) => (prev === 'idle' ? prev : 'idle'));
      setPublishError(null);
      return;
    }
    let cancelled = false;
    setPublishState('publishing');
    setPublishError(null);
    (async () => {
      try {
        await liveKit.setCameraEnabled(true);
        await liveKit.setMicrophoneEnabled(true);
        if (!cancelled) setPublishState('published');
      } catch (e) {
        if (!cancelled) {
          setPublishState('unavailable');
          setPublishError(
            e instanceof Error ? e.message : t('live.publishFailed'),
          );
        }
      }
    })();
    return () => { cancelled = true; };
  }, [phase, liveKit.state, liveKit.setCameraEnabled, liveKit.setMicrophoneEnabled, t]);

  // ── Actions ──

  const handleGoLive = useCallback(async (lotSetup?: LiveSellerLotSetup) => {
    if (selectedListings.length === 0 || goingLive) return;
    haptic.medium();
    setGoingLive(true);
    setSetupError(null);
    try {
      // 1. Create the session on the backend.
      const created = await createBroadcastSession({
        title: title.trim() || t('setup.defaultTitle') });
      // 2. Schedule the selected listings as real lots — each carries the
      //    host's configured buy-now / reserve terms (scheduleLotSchema,
      //    migration 357). No setup = auction-only lots, the historical
      //    shape. The setup arrives pre-validated by the form; a lot with
      //    no terms simply sends neither field.
      const scheduled: LiveLotAggregate[] = [];
      for (let i = 0; i < selectedListings.length; i += 1) {
        const listing = selectedListings[i];
        const terms = lotSetup?.lots[listing.id];
        const lot = await scheduleLot(created.roomId, {
          listingId: listing.id,
          lotNumber: i + 1,
          // The queue slot this lot takes — the engine's list read orders by
          // position, so the schedule writes the selection order it holds.
          position: i,
          startPriceMinor: Math.round((listing.priceGbp ?? 0) * 100),
          ...(terms?.buyNowPriceMinor != null ? { buyNowPriceMinor: terms.buyNowPriceMinor } : {}),
          ...(terms?.reservePriceMinor != null ? { reservePriceMinor: terms.reservePriceMinor } : {}),
        });
        scheduled.push(lot);
      }
      // 3. Point viewers at the first lot.
      try {
        await setCurrentLot(created.roomId, scheduled[0].listingId, scheduled[0].lotNumber);
      } catch {
        // Current-lot is best-effort; the seller can still open bidding.
      }
      // 4. Host token → join the LiveKit room; the publish effect above
      //    enables camera + mic once the connection reports 'connected'.
      try {
        const token = await fetchBroadcastHostToken(created.roomId);
        setHostCredentials({ wsUrl: token.wsUrl, token: token.token });
      } catch {
        // Degrade honestly: lots/chat still work without media.
      }
      // 5. Flip the session to live.
      const started = await startBroadcastSession(created.roomId);
      setSession(started);
      setLots(scheduled);
      setCurrentLotIndex(0);
      setViewerCount(0);
      setMessages([]);
      setPinnedMessage(null);
      setLikeCount(null);
      setLotsSold(0);
      setTotalSalesMinor(0);
      setSettlementStatus(null);
      // New session, new event stream — drop the dedupe windows so a
      // previous session's ids can never mask a fresh event.
      seenBidIds.current.clear();
      countedSaleLotIds.current.clear();
      startedAtRef.current = started.startedAt
        ? new Date(started.startedAt).getTime()
        : Date.now();
      setPhase('live');
      // The show's window rides with the go-live: the lot controls send it
      // as durationSeconds when lots open. Set only after the session is
      // live — a failed go-live keeps the previous state untouched.
      setLotWindowSeconds(lotSetup?.windowSeconds ?? null);
      haptic.success();
    } catch (e) {
      setSetupError(e instanceof Error ? e.message : t('setup.goLiveFailed'));
      haptic.error();
    } finally {
      setGoingLive(false);
    }
  }, [selectedListings, goingLive, haptic, title, t]);

  /**
   * Schedule a show for later — creates the session with `scheduledStartAt`
   * and schedules the selected lots, but never fetches a host token and
   * never starts the session. The phase machine stays on 'setup'; the
   * caller renders the scheduled confirmation and navigates away.
   *
   * Returns true when the session was created so the UI can advance to its
   * confirmation state; failures land in `setupError` like go-live errors.
   */
  const handleScheduleShow = useCallback(async (
    scheduledStartAt: string,
    lotSetup?: LiveSellerLotSetup,
  ): Promise<boolean> => {
    if (selectedListings.length === 0 || goingLive || scheduling) return false;
    const start = new Date(scheduledStartAt).getTime();
    if (Number.isNaN(start) || start <= Date.now()) {
      setSetupError(t('setup.futureTimeError'));
      return false;
    }
    haptic.medium();
    setScheduling(true);
    setSetupError(null);
    try {
      // 1. Create the session as a scheduled show — it stays in 'created'
      //    status and appears in the Coming up rail until started.
      const created = await createBroadcastSession({
        title: title.trim() || t('setup.defaultTitle'),
        scheduledStartAt });
      // 2. Schedule the selected listings as real lots (same contract as
      //    go-live — lot scheduling runs on 'created' sessions, buy-now and
      //    reserve included). The configured window is NOT carried: the
      //    seller navigates away from this surface, and the engine stores
      //    no window — a scheduled show's lots open on the default window.
      const scheduled: LiveLotAggregate[] = [];
      for (let i = 0; i < selectedListings.length; i += 1) {
        const listing = selectedListings[i];
        const terms = lotSetup?.lots[listing.id];
        const lot = await scheduleLot(created.roomId, {
          listingId: listing.id,
          lotNumber: i + 1,
          // Same queue-slot contract as go-live — the schedule writes the
          // selection order it holds.
          position: i,
          startPriceMinor: Math.round((listing.priceGbp ?? 0) * 100),
          ...(terms?.buyNowPriceMinor != null ? { buyNowPriceMinor: terms.buyNowPriceMinor } : {}),
          ...(terms?.reservePriceMinor != null ? { reservePriceMinor: terms.reservePriceMinor } : {}),
        });
        scheduled.push(lot);
      }
      // 3. Point the session at the first lot — best-effort, same as go-live.
      try {
        await setCurrentLot(created.roomId, scheduled[0].listingId, scheduled[0].lotNumber);
      } catch {
        // Non-blocking for a scheduled show.
      }
      // No host token, no start — the session is deliberately not live.
      setSession(created);
      setLots(scheduled);
      haptic.success();
      return true;
    } catch (e) {
      setSetupError(e instanceof Error ? e.message : t('setup.scheduleFailed'));
      haptic.error();
      return false;
    } finally {
      setScheduling(false);
    }
  }, [selectedListings, goingLive, scheduling, haptic, title, t]);

  const handleEndStream = useCallback(async () => {
    if (endingStream) return;
    haptic.medium();
    setEndingStream(true);
    setEndError(null);
    try {
      if (sessionId) {
        await endBroadcastSession(sessionId);
      }
      // Leave the LiveKit room — stops camera/mic capture and signals the
      // host's departure to viewers.
      void liveKit.disconnect();
      setPhase('summary');
    } catch {
      // Honest unknown outcome — the session may already be closed server-
      // side. Surface the error and stay on the live surface so the seller
      // can retry rather than fabricating a clean end.
      setEndError(t('endStream.endUnconfirmed'));
      haptic.error();
    } finally {
      setEndingStream(false);
    }
  }, [sessionId, endingStream, haptic, liveKit.disconnect, t]);

  /** Adopt a row the server confirmed for this host but deliberately did not
   *  broadcast — a held message is stored and reads back for its author only,
   *  so it arrives through the send response instead of the room. */
  const adoptHeldMessage = useCallback((message: LiveStreamChatMessage) => {
    setMessages((prev) =>
      prev.some((m) => m.id === message.id) ? prev : [...prev.slice(-80), message]);
  }, []);

  return {
    phase,
    session,
    sessionId,
    lots,
    setLots,
    currentLotIndex,
    setCurrentLotIndex,
    /** The show's configured bidding window — null when no setup was
     *  submitted (resumed session). The lot controls send it as
     *  durationSeconds when a lot opens. */
    lotWindowSeconds,
    settlementStatus,
    setSettlementStatus,
    viewerCount,
    messages,
    pinnedMessage,
    adoptHeldMessage,
    likeCount,
    liveSeconds,
    lotsSold,
    totalSalesMinor,
    endingStream,
    endError,
    goingLive,
    scheduling,
    setupError,
    setSetupError,
    liveKit,
    publishState,
    publishError,
    reconnecting,
    handleGoLive,
    handleScheduleShow,
    handleEndStream,
    recordSale };
}
